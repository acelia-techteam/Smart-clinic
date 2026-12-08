const crypto = require('crypto');
const env = require('../config/env');
const { getDb, withTransaction, withSystemRlsBypass, uuid, nowIso, countRowsAcrossTenants } = require('../db/database');
const { generateInvoicePdf } = require('./ehrService');

async function getClinicSubscriptionAndUsage(clinicId) {
  const db = getDb();
  const sub = await db.prepare(`
    SELECT cs.*, sp.code as plan_code, sp.name as plan_name, sp.monthly_price_inr, sp.annual_price_inr,
           sp.max_branches, sp.max_doctors, sp.max_staff, sp.max_monthly_appointments, sp.storage_limit_gb, sp.features_json
    FROM clinic_subscriptions cs
    JOIN subscription_plans sp ON sp.id = cs.plan_id
    WHERE cs.clinic_id = ?
  `).get(clinicId);

  const branchesCount = (await db.prepare('SELECT COUNT(*) as c FROM clinic_branches WHERE clinic_id = ? AND is_active = 1').get(clinicId)).c;
  const doctorsCount = (await db.prepare('SELECT COUNT(*) as c FROM doctor_profiles WHERE clinic_id = ? AND is_active = 1').get(clinicId)).c;
  const staffCount = (await db.prepare("SELECT COUNT(*) as c FROM clinic_memberships WHERE clinic_id = ? AND status = 'ACTIVE'").get(clinicId)).c;
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01`;
  const monthEnd = `${new Date().toISOString().slice(0, 7)}-31`;
  const monthlyAppts = (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND appointment_date >= ? AND appointment_date <= ? AND status != 'CANCELLED'").get(clinicId, monthStart, monthEnd)).c;

  const features = sub ? JSON.parse(sub.features_json || '{}') : {};
  return {
    subscription: sub || null,
    features,
    usage: {
      branches: { used: branchesCount, limit: sub?.max_branches ?? 1 },
      doctors: { used: doctorsCount, limit: sub?.max_doctors ?? 1 },
      staff: { used: staffCount, limit: sub?.max_staff ?? 2 },
      monthly_appointments: { used: monthlyAppts, limit: sub?.max_monthly_appointments ?? 100 },
      storage_gb: { used: 0.4, limit: sub?.storage_limit_gb ?? 1 },
    },
  };
}

async function checkPlanEntitlement(clinicId, { resource = null, feature = null }) {
  const info = await getClinicSubscriptionAndUsage(clinicId);
  if (!info.subscription) return { allowed: true };
  if (['PAST_DUE', 'SUSPENDED', 'CANCELLED', 'EXPIRED'].includes(info.subscription.status)) {
    return { allowed: false, code: 'SUBSCRIPTION_INACTIVE', message: 'Subscription is inactive. EHR remains read-only; renew plan to resume OPD actions.' };
  }
  if (info.subscription.status === 'TRIALING' && info.subscription.current_period_end && String(info.subscription.current_period_end) < new Date().toISOString()) {
    return { allowed: false, code: 'TRIAL_EXPIRED', message: 'Free trial period has expired. EHR remains read-only; upgrade plan to resume OPD actions.' };
  }
  const { cancel_at_period_end: cancelling, current_period_end: periodEnd } = info.subscription;
  if (cancelling && periodEnd && new Date(periodEnd) < new Date()) {
    return { allowed: false, code: 'SUBSCRIPTION_INACTIVE', message: 'Subscription ended after cancellation. Renew the plan to resume OPD actions.' };
  }
  if (resource && info.usage[resource]) {
    const { used, limit } = info.usage[resource];
    if (limit !== -1 && used >= limit) {
      return { allowed: false, code: 'PLAN_LIMIT_EXCEEDED', message: `Plan limit reached for ${resource} (${used}/${limit}). Upgrade your subscription.` };
    }
  }
  if (feature && !info.features[feature]) {
    return { allowed: false, code: 'FEATURE_UNAVAILABLE', message: `Feature ${feature} requires upgrading to Professional or Enterprise plan.` };
  }
  return { allowed: true };
}

const DEMO_RAZORPAY_KEY_ID = 'rzp_test_smartclinicos';
const hasRazorpayKeys = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_KEY_ID !== DEMO_RAZORPAY_KEY_ID);
// Offline checkout for local demos. Never available once real keys are configured.
const isSimulatedCheckout = () => env.IS_DEMO_ENV && !hasRazorpayKeys();

async function createGatewayOrder({ amountPaise, receipt, notes }) {
  if (isSimulatedCheckout()) return { id: `order_${crypto.randomBytes(8).toString('hex')}`, gateway: 'SIMULATED' };
  if (!hasRazorpayKeys()) throw Object.assign(new Error('Online payments are not configured'), { status: 503 });

  const unavailable = () => Object.assign(new Error('Payment gateway is unavailable. Please try again.'), { status: 502 });
  let res;
  try {
    res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    console.error('[Razorpay] order request failed:', err.message);
    throw unavailable();
  }
  const order = await res.json().catch(() => ({}));
  if (!res.ok || !order.id) {
    console.error('[Razorpay] order rejected:', res.status, order.error?.description || '');
    throw unavailable();
  }
  return { id: order.id, gateway: 'RAZORPAY' };
}

async function createRazorpaySubscriptionOrder(clinicId, planId, billingInterval = 'MONTHLY', couponCode = '') {
  const db = getDb();
  const plan = await db.prepare('SELECT * FROM subscription_plans WHERE id = ? OR code = ?').get(planId, planId);
  if (!plan) throw Object.assign(new Error('Subscription plan not found'), { status: 404 });

  const rawBase = Number(billingInterval === 'ANNUAL' ? plan.annual_price_inr : plan.monthly_price_inr);
  let discountAmount = 0;
  let appliedCoupon = null;
  if (couponCode) {
    const cpn = await db.prepare("SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1 AND expires_at > ? AND used_count < max_uses").get(couponCode.trim(), nowIso());
    if (!cpn) throw Object.assign(new Error('Invalid or expired coupon code'), { status: 400 });
    discountAmount = Number(((rawBase * cpn.discount_pct) / 100).toFixed(2));
    appliedCoupon = { code: cpn.code, discount_pct: cpn.discount_pct, discount_amount: discountAmount };
  }
  const baseAmount = Math.max(0, Number((rawBase - discountAmount).toFixed(2)));
  const gstAmount = Number((baseAmount * 0.18).toFixed(2));
  const totalAmount = Number((baseAmount + gstAmount).toFixed(2));
  const paymentId = uuid();
  const gatewayOrder = await createGatewayOrder({
    amountPaise: Math.round(totalAmount * 100),
    receipt: paymentId,
    notes: { clinic_id: clinicId },
  });
  const orderId = gatewayOrder.id;
  // Counted only once the gateway has accepted the order, so a failed attempt does not use it up.
  if (appliedCoupon) {
    const inc = await db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ? AND used_count < max_uses').run(appliedCoupon.code);
    if (!inc.changes) throw Object.assign(new Error('Coupon usage limit has been exhausted'), { status: 409 });
  }

  await db.prepare(`
    INSERT INTO subscription_payments (id, clinic_id, plan_id, billing_interval, razorpay_order_id, base_amount_inr, gst_amount_inr, total_amount_inr, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CREATED', ?)
  `).run(paymentId, clinicId, plan.id, billingInterval, orderId, baseAmount, gstAmount, totalAmount, nowIso());

  return {
    payment_record_id: paymentId,
    razorpay_order_id: orderId,
    razorpay_key_id: env.RAZORPAY_KEY_ID,
    gateway: gatewayOrder.gateway,
    currency: 'INR',
    amount_paise: Math.round(totalAmount * 100),
    plan: { id: plan.id, code: plan.code, name: plan.name, billing_interval: billingInterval },
    coupon: appliedCoupon,
    breakdown: { original_base_inr: rawBase, discount_inr: discountAmount, base_amount_inr: baseAmount, gst_amount_inr: gstAmount, total_amount_inr: totalAmount },
  };
}

async function verifyAndActivateSubscription({ clinicId, orderId, paymentId, signature, actorUserId = null, webhookVerified = false, paidPaise }) {
  return withTransaction(async (db) => {
    const sp = await db.prepare('SELECT * FROM subscription_payments WHERE razorpay_order_id = ? AND clinic_id = ?').get(orderId, clinicId);
    if (!sp) throw Object.assign(new Error('Subscription order not found'), { status: 404 });

    // Idempotent return if already activated for same order
    if (sp.status === 'SUCCESS') {
      const existingSub = await db.prepare('SELECT * FROM clinic_subscriptions WHERE clinic_id = ?').get(clinicId);
      const existingInv = await db.prepare('SELECT * FROM subscription_invoices WHERE payment_id = ?').get(sp.id);
      return { idempotent: true, subscription: existingSub, invoice: existingInv };
    }

    // Webhook notes are set at checkout by the payer, so the captured amount must cover this order.
    if (webhookVerified && !env.IS_DEMO_ENV && !(Number(paidPaise) >= Math.round(Number(sp.total_amount_inr) * 100))) {
      throw Object.assign(new Error('Captured amount does not cover the subscription order'), { status: 400 });
    }

    if (!signature) {
      if (!isSimulatedCheckout() && !webhookVerified) {
        throw Object.assign(new Error('Razorpay payment signature is required'), { status: 400 });
      }
    } else if (!(isSimulatedCheckout() && signature.startsWith('demo_sig_'))) {
      if (!env.RAZORPAY_KEY_SECRET) {
        throw Object.assign(new Error('RAZORPAY_KEY_SECRET not configured'), { status: 500 });
      }
      const expected = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(String(signature), 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw Object.assign(new Error('Invalid payment signature'), { status: 400 });
      }
    }

    const now = nowIso();
    const rzpPayId = paymentId || `pay_${crypto.randomBytes(6).toString('hex')}`;
    await db.prepare("UPDATE subscription_payments SET razorpay_payment_id = ?, status = 'SUCCESS' WHERE id = ?").run(rzpPayId, sp.id);

    const days = sp.billing_interval === 'ANNUAL' ? 365 : 30;
    const periodEnd = new Date(Date.now() + days * 86400000).toISOString();

    await db.prepare(`
      INSERT INTO clinic_subscriptions (id, clinic_id, plan_id, billing_interval, status, current_period_start, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, 0, ?)
      ON CONFLICT(clinic_id) DO UPDATE SET
        plan_id = excluded.plan_id,
        billing_interval = excluded.billing_interval,
        status = 'ACTIVE',
        current_period_start = excluded.current_period_start,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = 0,
        updated_at = excluded.updated_at
    `).run(uuid(), clinicId, sp.plan_id, sp.billing_interval, now, periodEnd, now);

    const billing = await db.prepare('SELECT * FROM billing_profiles WHERE clinic_id = ?').get(clinicId);
    const placeOfSupply = billing?.place_of_supply || '29';
    const isIntrastate = placeOfSupply === env.PLATFORM_TAX.state_code;
    const gstTotal = Number(sp.gst_amount_inr);
    const cgst = isIntrastate ? Number((gstTotal / 2).toFixed(2)) : 0;
    const sgst = isIntrastate ? Number((gstTotal / 2).toFixed(2)) : 0;
    const igst = isIntrastate ? 0 : gstTotal;

    const existingInv = await db.prepare('SELECT * FROM subscription_invoices WHERE payment_id = ?').get(sp.id);
    let invoiceId = existingInv?.id;
    if (!existingInv) {
      invoiceId = uuid();
      const ym = now.slice(0, 7).replace('-', '');
      const count = (await countRowsAcrossTenants(db, 'subscription_invoices')) + 1;
      const invNo = `INV-${ym}-${String(count).padStart(4, '0')}`;
      await db.prepare(`
        INSERT INTO subscription_invoices (id, clinic_id, payment_id, invoice_number, base_amount, cgst_amount, sgst_amount, igst_amount, total_amount, place_of_supply, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(invoiceId, clinicId, sp.id, invNo, sp.base_amount_inr, cgst, sgst, igst, sp.total_amount_inr, placeOfSupply, now);
    }

    await db.prepare(`
      INSERT INTO subscription_audit_logs (id, clinic_id, actor_user_id, action, reason, details_json, created_at)
      VALUES (?, ?, ?, 'SUBSCRIPTION_ACTIVATED', 'Payment verified and invoice generated', ?, ?)
    `).run(uuid(), clinicId, actorUserId, JSON.stringify({ plan_id: sp.plan_id, order_id: orderId, invoice_id: invoiceId }), now);

    setImmediate(() => generateInvoicePdf(invoiceId).catch(() => {}));

    return {
      subscription: await db.prepare('SELECT * FROM clinic_subscriptions WHERE clinic_id = ?').get(clinicId),
      invoice: await db.prepare('SELECT * FROM subscription_invoices WHERE id = ?').get(invoiceId),
    };
  });
}

async function cancelClinicSubscription({ clinicId, immediate = false, reason = 'Owner requested cancellation', actorUserId = null }) {
  return withTransaction(async (db) => {
    const sub = await db.prepare('SELECT * FROM clinic_subscriptions WHERE clinic_id = ?').get(clinicId);
    if (!sub) throw Object.assign(new Error('Active subscription not found'), { status: 404 });
    const now = nowIso();
    if (immediate) {
      await db.prepare("UPDATE clinic_subscriptions SET status = 'CANCELLED', cancel_at_period_end = 1, updated_at = ? WHERE clinic_id = ?").run(now, clinicId);
    } else {
      await db.prepare('UPDATE clinic_subscriptions SET cancel_at_period_end = 1, updated_at = ? WHERE clinic_id = ?').run(now, clinicId);
    }
    await db.prepare(`
      INSERT INTO subscription_audit_logs (id, clinic_id, actor_user_id, action, reason, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), clinicId, actorUserId, immediate ? 'SUBSCRIPTION_CANCELLED' : 'SUBSCRIPTION_AUTO_RENEW_OFF', reason, JSON.stringify({ immediate }), now);
    return db.prepare('SELECT * FROM clinic_subscriptions WHERE clinic_id = ?').get(clinicId);
  });
}

async function processPaymentRefund({ clinicId, paymentRecordId, amount, reason, authorizedByUserId }) {
  return withTransaction(async (db) => {
    const rec = await db.prepare('SELECT * FROM payment_records WHERE id = ? AND clinic_id = ?').get(paymentRecordId, clinicId);
    if (!rec) throw Object.assign(new Error('Payment record not found'), { status: 404 });
    const prevAdj = (await db.prepare("SELECT COALESCE(SUM(adjustment_amount), 0) as s FROM payment_adjustments WHERE payment_record_id = ? AND adjustment_type = 'REFUND'").get(rec.id)).s;
    const reqAmount = Number(amount);
    if (reqAmount <= 0 || reqAmount + prevAdj > Number(rec.amount)) {
      throw Object.assign(new Error(`Invalid refund amount; maximum refundable balance is ${(Number(rec.amount) - prevAdj).toFixed(2)}`), { status: 400 });
    }
    const adjId = uuid();
    const now = nowIso();
    await db.prepare(`
      INSERT INTO payment_adjustments (id, payment_record_id, adjustment_type, adjustment_amount, reason, authorized_by_user_id, created_at)
      VALUES (?, ?, 'REFUND', ?, ?, ?, ?)
    `).run(adjId, rec.id, reqAmount, reason, authorizedByUserId, now);
    if (reqAmount + prevAdj >= Number(rec.amount)) {
      await db.prepare("UPDATE payment_records SET payment_status = 'REFUNDED' WHERE id = ?").run(rec.id);
    } else {
      await db.prepare("UPDATE payment_records SET payment_status = 'PARTIALLY_REFUNDED' WHERE id = ?").run(rec.id);
    }
    return db.prepare('SELECT * FROM payment_adjustments WHERE id = ?').get(adjId);
  });
}

async function computeFinancialReconciliation() {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinicOpdRow = await db.prepare("SELECT COALESCE(SUM(amount), 0) as gross, COUNT(*) as tx_count FROM payment_records WHERE payment_status IN ('COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED')").get();
    const opdRefundsRow = await db.prepare("SELECT COALESCE(SUM(adjustment_amount), 0) as refunded FROM payment_adjustments WHERE adjustment_type = 'REFUND'").get();
    const saasRow = await db.prepare("SELECT COALESCE(SUM(base_amount_inr), 0) as net_base, COALESCE(SUM(gst_amount_inr), 0) as gst, COALESCE(SUM(total_amount_inr), 0) as total FROM subscription_payments WHERE status = 'SUCCESS'").get();
    const mktRow = await db.prepare("SELECT COALESCE(SUM(service_fee), 0) as svc_fee, COALESCE(SUM(travel_charge), 0) as travel, COALESCE(SUM(gst_amount), 0) as gst, COALESCE(SUM(total_payable), 0) as gmv, COALESCE(SUM(platform_commission), 0) as commission, COALESCE(SUM(provider_payout), 0) as provider_payout FROM home_visit_bookings WHERE status != 'CANCELLED'").get();

    return {
      clinic_opd_revenue_ledger: {
        gross_collected_inr: Number((clinicOpdRow.gross || 0).toFixed(2)),
        refunds_issued_inr: Number((opdRefundsRow.refunded || 0).toFixed(2)),
        net_clinic_collections_inr: Number(((clinicOpdRow.gross || 0) - (opdRefundsRow.refunded || 0)).toFixed(2)),
        transactions: clinicOpdRow.tx_count || 0,
      },
      platform_saas_revenue_ledger: {
        taxable_base_inr: Number((saasRow.net_base || 0).toFixed(2)),
        gst_liability_inr: Number((saasRow.gst || 0).toFixed(2)),
        gross_saas_collected_inr: Number((saasRow.total || 0).toFixed(2)),
      },
      home_healthcare_marketplace_ledger: {
        gross_gmv_inr: Number((mktRow.gmv || 0).toFixed(2)),
        platform_commission_15pct_inr: Number((mktRow.commission || 0).toFixed(2)),
        provider_payout_85pct_plus_travel_inr: Number((mktRow.provider_payout || 0).toFixed(2)),
        gst_collected_inr: Number((mktRow.gst || 0).toFixed(2)),
      },
    };
  });
}

async function computeClinicAnalytics(clinicId) {
  const db = getDb();
  const opdTotal = Number((await db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM payment_records WHERE clinic_id = ? AND payment_status = 'COMPLETED'").get(clinicId)).s);
  const byMethod = await db.prepare("SELECT payment_method, COALESCE(SUM(amount), 0) as total, COUNT(*) as count FROM payment_records WHERE clinic_id = ? AND payment_status = 'COMPLETED' GROUP BY payment_method").all(clinicId);
  const saasExpense = Number((await db.prepare("SELECT COALESCE(SUM(total_amount_inr), 0) as s FROM subscription_payments WHERE clinic_id = ? AND status = 'SUCCESS'").get(clinicId)).s);
  const expensesTotal = Number((await db.prepare('SELECT COALESCE(SUM(amount), 0) as s FROM clinic_expenses WHERE clinic_id = ?').get(clinicId)).s);
  const totalPatients = (await db.prepare('SELECT COUNT(*) as c FROM patients WHERE clinic_id = ?').get(clinicId)).c;
  const apptStats = await db.prepare(`
    SELECT COUNT(*) as total,
      SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) as cancelled,
      SUM(CASE WHEN appointment_source = 'WALK_IN' THEN 1 ELSE 0 END) as walk_in,
      SUM(CASE WHEN appointment_source != 'WALK_IN' THEN 1 ELSE 0 END) as online
    FROM appointments WHERE clinic_id = ?
  `).get(clinicId);
  const doctorCaseload = await db.prepare(`
    SELECT d.id, d.full_name, d.specialty, COUNT(a.id) as visits, COALESCE(SUM(pr.amount), 0) as collections
    FROM doctor_profiles d
    LEFT JOIN appointments a ON a.doctor_id = d.id AND a.status != 'CANCELLED'
    LEFT JOIN payment_records pr ON pr.appointment_id = a.id AND pr.payment_status = 'COMPLETED'
    WHERE d.clinic_id = ?
    GROUP BY d.id, d.full_name, d.specialty
  `).all(clinicId);

  return {
    patient_consultation_collections: Number(opdTotal.toFixed(2)),
    platform_saas_subscription_expense: Number(saasExpense.toFixed(2)),
    other_clinic_expenses: Number(expensesTotal.toFixed(2)),
    net_clinic_operational_margin: Number((opdTotal - saasExpense - expensesTotal).toFixed(2)),
    payment_method_breakdown: byMethod,
    total_registered_patients: totalPatients,
    appointments: {
      total: apptStats.total || 0,
      completed: apptStats.completed || 0,
      cancelled: apptStats.cancelled || 0,
      completion_rate_pct: apptStats.total ? Math.round(((apptStats.completed || 0) / apptStats.total) * 100) : 0,
      cancellation_rate_pct: apptStats.total ? Math.round(((apptStats.cancelled || 0) / apptStats.total) * 100) : 0,
      channel_distribution: { walk_in: apptStats.walk_in || 0, online: apptStats.online || 0 },
    },
    doctor_caseload: doctorCaseload,
  };
}

async function computeSuperAdminRevenueAnalytics() {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const activeSubs = await db.prepare(`
      SELECT cs.*, sp.code, sp.name, sp.monthly_price_inr, sp.annual_price_inr
      FROM clinic_subscriptions cs
      JOIN subscription_plans sp ON sp.id = cs.plan_id
    `).all();

    let mrr = 0;
    let activePaying = 0;
    let cancelledCount = 0;
    let trialCount = 0;
    const planDist = {};

    for (const s of activeSubs) {
      planDist[s.code] = (planDist[s.code] || 0) + 1;
      if (s.code === 'TRIAL') trialCount += 1;
      if (s.status === 'CANCELLED') cancelledCount += 1;
      if (s.status === 'ACTIVE' && s.code !== 'TRIAL') {
        activePaying += 1;
        mrr += s.billing_interval === 'ANNUAL' ? Number(s.annual_price_inr) / 12 : Number(s.monthly_price_inr);
      }
    }

    const mrrRounded = Number(mrr.toFixed(2));
    const totalCollected = Number((await db.prepare("SELECT COALESCE(SUM(total_amount_inr), 0) as s FROM subscription_payments WHERE status = 'SUCCESS'").get()).s);
    const gmvRow = await db.prepare("SELECT COALESCE(SUM(total_payable), 0) as gmv, COALESCE(SUM(platform_commission), 0) as comm FROM home_visit_bookings WHERE status != 'CANCELLED'").get();

    return {
      mrr_inr: mrrRounded,
      arr_inr: Number((mrrRounded * 12).toFixed(2)),
      active_paying_clinics: activePaying,
      total_subscriptions: activeSubs.length,
      churn_rate_pct: activeSubs.length ? Number(((cancelledCount / activeSubs.length) * 100).toFixed(1)) : 0,
      trial_to_paid_conversion_pct: trialCount ? Number(((activePaying / (activePaying + trialCount)) * 100).toFixed(1)) : 100,
      total_saas_revenue_inr: Number(totalCollected.toFixed(2)),
      marketplace_gmv_inr: Number((gmvRow.gmv || 0).toFixed(2)),
      marketplace_commission_inr: Number((gmvRow.comm || 0).toFixed(2)),
      plan_distribution: planDist,
    };
  });
}

module.exports = {
  getClinicSubscriptionAndUsage,
  checkPlanEntitlement,
  createRazorpaySubscriptionOrder,
  verifyAndActivateSubscription,
  cancelClinicSubscription,
  processPaymentRefund,
  computeFinancialReconciliation,
  computeClinicAnalytics,
  computeSuperAdminRevenueAnalytics,
};
