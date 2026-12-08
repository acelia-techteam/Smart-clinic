const { createAsyncRouter } = require('../utils/asyncRouter');
const crypto = require('crypto');
const fs = require('fs');
const { getDb, withTransaction, withSystemRlsBypass, uuid, generateSchid, nowIso, todayDateStr } = require('../db/database');
const { authenticate, requireRole, requireTenant, logAudit, ok, fail, sanitizePhone } = require('../middleware/auth');
const { getOrCreateSession, issueNextToken, broadcastQueueUpdate, transitionQueueEntry } = require('../services/queueService');
const { computeSuperAdminRevenueAnalytics, computeFinancialReconciliation, checkPlanEntitlement } = require('../services/billingService');
const { createS3PresignedUrl, isCloudObjectStorageConfigured } = require('../services/fileStorageService');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = createAsyncRouter();

// --- 1. BRANCH ADMINISTRATOR PORTAL (/api/v1/branch/*) ---
router.get('/branch/overview', authenticate(), requireRole('BRANCH_ADMIN', 'CLINIC_OWNER', 'SUPER_ADMIN'), requireTenant('branch.view'), async (req, res) => {
  const db = getDb();
  const branchId = req.branchId || (await db.prepare('SELECT id FROM clinic_branches WHERE clinic_id = ? LIMIT 1').get(req.clinicId))?.id;
  const branch = await db.prepare('SELECT * FROM clinic_branches WHERE id = ? AND clinic_id = ?').get(branchId, req.clinicId);
  if (!branch) return fail(res, 404, 'BRANCH_NOT_FOUND', 'Branch not found');

  const today = todayDateStr();
  const cutoff = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  const doctors = await db.prepare('SELECT * FROM doctor_profiles WHERE primary_branch_id = ? AND clinic_id = ?').all(branch.id, req.clinicId);
  const appointments = await db.prepare(`
    SELECT a.id, a.booking_ref, a.clinic_id, a.branch_id, a.doctor_id, a.patient_id, a.appointment_date, a.appointment_time,
           a.booking_type, a.appointment_source, a.status, a.consultation_fee,
           p.full_name as patient_name, p.phone_number as patient_phone, d.full_name as doctor_name, qe.token_number, qe.queue_status
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctor_profiles d ON d.id = a.doctor_id
    LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
    WHERE a.branch_id = ? AND a.appointment_date = ?
    ORDER BY COALESCE(qe.token_sequence, 9999) ASC
  `).all(branch.id, today);
  const staff = await db.prepare(`
    SELECT cm.id, u.full_name, u.phone_number, r.name as role_name, cm.status
    FROM clinic_memberships cm
    JOIN users u ON u.id = cm.user_id
    JOIN roles r ON r.id = cm.role_id
    WHERE cm.clinic_id = ? AND cm.branch_id = ?
  `).all(req.clinicId, branch.id);
  const inventoryAlerts = (await db.prepare('SELECT COUNT(*) as c FROM pharmacy_inventory WHERE clinic_id = ? AND (stock_qty <= reorder_level OR expiry_date <= ?)').get(req.clinicId, cutoff)).c;

  return ok(res, { branch, doctors, today_appointments: appointments, staff, inventory_alerts: inventoryAlerts });
});

// --- 2. FINANCE ADMINISTRATOR PORTAL (/api/v1/finance/*) ---
router.get('/finance/overview', authenticate(), requireRole('FINANCE_ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const [rev, reconciliation] = await Promise.all([
      computeSuperAdminRevenueAnalytics(),
      computeFinancialReconciliation(),
    ]);
    const invoices = await db.prepare(`
      SELECT si.*, c.name as clinic_name, sp.billing_interval, pl.name as plan_name
      FROM subscription_invoices si
      JOIN clinics c ON c.id = si.clinic_id
      JOIN subscription_payments sp ON sp.id = si.payment_id
      JOIN subscription_plans pl ON pl.id = sp.plan_id
      ORDER BY si.issued_at DESC LIMIT 50
    `).all();
    const settlements = await db.prepare(`
      SELECT b.id, b.booking_ref, b.scheduled_date, b.service_fee, b.travel_charge, b.gst_amount, b.platform_commission, b.provider_payout, b.status, b.settlement_status,
             hp.full_name as provider_name, hp.payout_upi_id
      FROM home_visit_bookings b
      LEFT JOIN healthcare_provider_profiles hp ON hp.id = b.provider_id
      ORDER BY b.created_at DESC
    `).all();
    const refunds = await db.prepare("SELECT id, booking_ref, patient_name, total_payable as amount, status, refund_status, cancellation_reason FROM home_visit_bookings WHERE status = 'CANCELLED' OR refund_status != 'NONE'").all();

    return ok(res, { analytics: rev, reconciliation, invoices, settlements, refunds });
  });
});

router.get('/finance/reconciliation', authenticate(), requireRole('FINANCE_ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
  return ok(res, await computeFinancialReconciliation());
});

router.post('/finance/settlements/:bookingId/disburse', authenticate(), requireRole('FINANCE_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  const db = getDb();
  const b = await db.prepare('SELECT id, status, settlement_status FROM home_visit_bookings WHERE id = ?').get(req.params.bookingId);
  if (!b) return fail(res, 404, 'BOOKING_NOT_FOUND', 'Settlement booking not found');
  if (b.status !== 'COMPLETED') return fail(res, 400, 'VISIT_NOT_COMPLETED', 'Provider payout cannot be disbursed before visit completion and DEC-004 checklist verification');
  if (b.settlement_status === 'SETTLED') return fail(res, 409, 'ALREADY_SETTLED', 'Provider payout has already been disbursed');
  await db.prepare("UPDATE home_visit_bookings SET settlement_status = 'SETTLED', updated_at = ? WHERE id = ?").run(nowIso(), b.id);
  await logAudit({ actor: req.user, action: 'FINANCE_SETTLEMENT_DISBURSED', resourceType: 'HOME_VISIT', resourceId: b.id, ip: req.ip });
  return ok(res, { settled: true, booking_id: b.id });
});

router.post('/finance/refunds/:id/process', authenticate(), requireRole('FINANCE_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  const db = getDb();
  const b = await db.prepare('SELECT id, status, refund_status FROM home_visit_bookings WHERE id = ?').get(req.params.id);
  if (!b) return fail(res, 404, 'BOOKING_NOT_FOUND', 'Refund record not found');
  if (b.status !== 'CANCELLED') return fail(res, 400, 'REFUND_NOT_ELIGIBLE', 'Only CANCELLED bookings are eligible for cancellation refund processing');
  await db.prepare("UPDATE home_visit_bookings SET refund_status = 'REFUNDED', updated_at = ? WHERE id = ?").run(nowIso(), b.id);
  await logAudit({ actor: req.user, action: 'FINANCE_REFUND_PROCESSED', resourceType: 'REFUND', resourceId: b.id, ip: req.ip });
  return ok(res, { refunded: true, booking_id: b.id });
});

// --- 3. CUSTOMER SUPPORT ADMINISTRATOR PORTAL (/api/v1/support-admin/*) ---
router.get('/support-admin/tickets', authenticate(), requireRole('SUPPORT_ADMIN', 'SUPER_ADMIN'), async (_req, res) => {
  const db = getDb();
  const tickets = await db.prepare(`
    SELECT st.*, u.full_name as user_name, u.email as user_email, u.phone_number as user_phone
    FROM support_tickets st
    LEFT JOIN users u ON u.id = st.user_id
    ORDER BY st.updated_at DESC
  `).all();
  const clinics = await db.prepare('SELECT id, name, city, verification_status, phone FROM clinics ORDER BY created_at DESC').all();
  const inquiries = await db.prepare('SELECT * FROM public_inquiries ORDER BY created_at DESC LIMIT 30').all();
  return ok(res, { tickets, clinics, inquiries });
});

router.patch('/support-admin/tickets/:id', authenticate(), requireRole('SUPPORT_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  const { status, admin_reply } = req.body || {};
  const allowedStatuses = ['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'];
  if (status && !allowedStatuses.includes(status)) {
    return fail(res, 400, 'INVALID_STATUS', 'Invalid ticket status');
  }
  const db = getDb();
  const existing = await db.prepare('SELECT id FROM support_tickets WHERE id = ?').get(req.params.id);
  if (!existing) return fail(res, 404, 'TICKET_NOT_FOUND', 'Support ticket not found');
  await db.prepare('UPDATE support_tickets SET status = COALESCE(?, status), admin_reply = COALESCE(?, admin_reply), updated_at = ? WHERE id = ?')
    .run(status || null, admin_reply || null, nowIso(), req.params.id);
  await logAudit({ actor: req.user, action: 'SUPPORT_TICKET_UPDATED', resourceType: 'SUPPORT_TICKET', resourceId: req.params.id, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id));
});

// --- 4. PHARMACY INVENTORY, BATCH & EXPIRY TRACKING ---
router.get('/clinic/inventory', authenticate(), requireTenant('inventory.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare('SELECT * FROM pharmacy_inventory WHERE clinic_id = ? ORDER BY expiry_date ASC').all(req.clinicId);
  const cutoff = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  return ok(res, rows.map((r) => ({
    ...r,
    is_low_stock: r.stock_qty <= r.reorder_level,
    is_expiring_soon: String(r.expiry_date) <= cutoff,
  })));
});

router.post('/clinic/inventory', authenticate(), requireTenant('inventory.manage'), async (req, res) => {
  const { medicine_name, generic_name, batch_no, expiry_date, stock_qty, reorder_level, unit_price, schedule_class } = req.body || {};
  if (!medicine_name || !batch_no || !expiry_date) return fail(res, 400, 'VALIDATION_ERROR', 'medicine_name, batch_no, and expiry_date required');
  const db = getDb();
  const id = uuid();
  await db.prepare(`
    INSERT INTO pharmacy_inventory (id, clinic_id, medicine_name, generic_name, batch_no, expiry_date, stock_qty, reorder_level, unit_price, schedule_class, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(clinic_id, medicine_name, batch_no) DO UPDATE SET
      stock_qty = pharmacy_inventory.stock_qty + excluded.stock_qty,
      expiry_date = excluded.expiry_date,
      updated_at = excluded.updated_at
  `).run(id, req.clinicId, medicine_name, generic_name || '', batch_no, expiry_date, Number(stock_qty || 0), Number(reorder_level || 20), Number(unit_price || 0), schedule_class || 'OTC', nowIso());
  return ok(res, await db.prepare('SELECT * FROM pharmacy_inventory WHERE clinic_id = ? AND medicine_name = ? AND batch_no = ?').get(req.clinicId, medicine_name, batch_no), undefined, 201);
});

router.patch('/clinic/inventory/:id', authenticate(), requireTenant('inventory.manage'), async (req, res) => {
  const { dispense_qty, stock_qty } = req.body || {};
  const db = getDb();
  const row = await db.prepare('SELECT * FROM pharmacy_inventory WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!row) return fail(res, 404, 'BATCH_NOT_FOUND', 'Inventory batch not found');
  const nextQty = dispense_qty ? Math.max(0, row.stock_qty - Number(dispense_qty)) : Number(stock_qty ?? row.stock_qty);
  await db.prepare('UPDATE pharmacy_inventory SET stock_qty = ?, updated_at = ? WHERE id = ?').run(nextQty, nowIso(), row.id);
  return ok(res, await db.prepare('SELECT * FROM pharmacy_inventory WHERE id = ?').get(row.id));
});

// --- 5. CSV PATIENT IMPORT & DUPLICATE DETECTION / MERGE ---
router.post('/clinic/patients/import-csv', authenticate(), requireTenant('patient.create'), async (req, res) => {
  const { csv_text } = req.body || {};
  if (!csv_text) return fail(res, 400, 'VALIDATION_ERROR', 'csv_text is required');
  const lines = String(csv_text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return fail(res, 400, 'VALIDATION_ERROR', 'CSV must include header row and at least one patient row');

  const db = getDb();
  let imported = 0;
  let skippedDuplicates = 0;
  const now = nowIso();

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',').map((s) => s.replace(/^"|"$/g, '').trim());
    const [fullName, rawPhone, gender, age] = parts;
    if (!fullName || !rawPhone) continue;
    const phone = sanitizePhone(rawPhone);
    const exists = await db.prepare('SELECT id FROM patients WHERE clinic_id = ? AND phone_number = ?').get(req.clinicId, phone);
    if (exists) {
      skippedDuplicates += 1;
      continue;
    }
    await db.prepare('INSERT INTO patients (id, clinic_id, schid, full_name, phone_number, gender, age, registered_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uuid(), req.clinicId, generateSchid(), fullName, phone, gender || 'Other', age ? Number(age) : null, req.user.id, now);
    imported += 1;
  }

  return ok(res, { imported, skipped_duplicates: skippedDuplicates });
});

router.get('/clinic/patients/duplicates', authenticate(), requireTenant('patient.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare('SELECT id, schid, full_name, phone_number, created_at FROM patients WHERE clinic_id = ? AND is_active = 1 ORDER BY full_name ASC').all(req.clinicId);
  const byName = new Map();
  for (const r of rows) {
    const key = r.full_name.trim().toLowerCase();
    const list = byName.get(key) || [];
    list.push(r);
    byName.set(key, list);
  }
  const candidateGroups = Array.from(byName.values()).filter((g) => g.length > 1);
  return ok(res, { duplicate_groups: candidateGroups });
});

router.post('/clinic/patients/merge', authenticate(), requireTenant('patient.update'), async (req, res) => {
  const { primary_patient_id, duplicate_patient_id } = req.body || {};
  if (!primary_patient_id || !duplicate_patient_id || primary_patient_id === duplicate_patient_id) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Distinct primary_patient_id and duplicate_patient_id required');
  }
  const db = getDb();
  const pri = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(primary_patient_id, req.clinicId);
  const dup = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(duplicate_patient_id, req.clinicId);
  if (!pri || !dup) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Both primary and duplicate patients must exist inside this clinic');
  await withTransaction(async (tx) => {
    await tx.prepare('UPDATE appointments SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE queue_entries SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE consultation_notes SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE prescriptions SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE medical_documents SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE follow_up_records SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE referrals SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE payment_records SET patient_id = ? WHERE patient_id = ? AND clinic_id = ?').run(primary_patient_id, duplicate_patient_id, req.clinicId);
    await tx.prepare('UPDATE patients SET is_active = 0 WHERE id = ? AND clinic_id = ?').run(duplicate_patient_id, req.clinicId);
  });
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'PATIENTS_MERGED', resourceType: 'PATIENT', resourceId: primary_patient_id, details: { merged_duplicate: duplicate_patient_id }, ip: req.ip });
  return ok(res, { merged: true, primary_patient_id });
});

// --- 6. SUBSCRIPTION COUPONS, GRACE PERIOD PROCESSOR, QR CHECK-IN & KIOSK ---
router.post('/clinic/subscriptions/apply-coupon', authenticate(), requireTenant('subscription.manage'), async (req, res) => {
  const { code, plan_id, billing_interval } = req.body || {};
  const db = getDb();
  const cpn = await db.prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1 AND expires_at > ? AND used_count < max_uses').get(String(code || '').trim(), nowIso());
  if (!cpn) return fail(res, 404, 'INVALID_COUPON', 'Coupon code is invalid or expired');
  const plan = await db.prepare('SELECT * FROM subscription_plans WHERE id = ? OR code = ?').get(plan_id, plan_id);
  const rawBase = Number(plan ? (billing_interval === 'ANNUAL' ? plan.annual_price_inr : plan.monthly_price_inr) : 4999);
  const discount = Number(((rawBase * cpn.discount_pct) / 100).toFixed(2));
  const discountedBase = Number((rawBase - discount).toFixed(2));
  const gst = Number((discountedBase * 0.18).toFixed(2));
  return ok(res, {
    code: cpn.code,
    description: cpn.description,
    discount_pct: cpn.discount_pct,
    original_base_inr: rawBase,
    discount_inr: discount,
    discounted_base_inr: discountedBase,
    gst_inr: gst,
    total_inr: Number((discountedBase + gst).toFixed(2)),
  });
});

router.post('/patient/qr-checkin', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { clinic_id, appointment_id } = req.body || {};
    const db = getDb();
    let appt = null;
    if (appointment_id) {
      appt = await db.prepare(`
        SELECT a.*, p.user_id as pat_user_id, p.phone_number as pat_phone
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        WHERE a.id = ?
      `).get(appointment_id);
      if (!appt) return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
      const isOwner = req.user.role === 'SUPER_ADMIN' || appt.pat_user_id === req.user.id || appt.pat_phone === req.user.phone_number;
      if (!isOwner) return fail(res, 403, 'FORBIDDEN', 'You can only check into your own appointments');
      if (!['CONFIRMED', 'BOOKED', 'CHECKED_IN'].includes(appt.status)) {
        return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot check in a ${appt.status} appointment`);
      }
    } else {
      appt = await db.prepare("SELECT a.* FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE (p.user_id = ? OR p.phone_number = ?) AND a.clinic_id = ? AND a.status IN ('CONFIRMED','BOOKED','CHECKED_IN') ORDER BY a.created_at DESC LIMIT 1")
        .get(req.user.id, req.user.phone_number, clinic_id || 'cln_careplus');
    }
    if (!appt) return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'No eligible appointment found for QR check-in');

    const entCheck = await checkPlanEntitlement(appt.clinic_id, {});
    if (!entCheck.allowed) return fail(res, 403, entCheck.code, entCheck.message);

    const now = nowIso();
    const queueEntry = await withTransaction(async (tx) => {
      await tx.prepare("UPDATE appointments SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ?").run(now, appt.id);
      let entry = await tx.prepare('SELECT * FROM queue_entries WHERE appointment_id = ?').get(appt.id);
      if (!entry) {
        const session = await getOrCreateSession(tx, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.appointment_date || todayDateStr());
        const tok = await issueNextToken(tx, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.appointment_date || todayDateStr(), 'A');
        const eid = uuid();
        await tx.prepare(`
          INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', 'CHECKED_IN', 15, ?)
        `).run(eid, session.id, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.id, appt.patient_id, tok.token_number, tok.token_sequence, appt.booking_type || 'FIXED_SLOT', now);
        entry = await tx.prepare('SELECT * FROM queue_entries WHERE id = ?').get(eid);
      } else {
        await tx.prepare("UPDATE queue_entries SET journey_stage = 'CHECKED_IN' WHERE id = ?").run(entry.id);
        entry = await tx.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entry.id);
      }
      return entry;
    });

    await broadcastQueueUpdate(appt.clinic_id, appt.doctor_id, 'queue.patient_checked_in', { appointment_id: appt.id, token_number: queueEntry.token_number });
    return ok(res, { checked_in: true, appointment_id: appt.id, booking_ref: appt.booking_ref, token_number: queueEntry.token_number, queue_entry_id: queueEntry.id });
  });
});

router.get('/kiosk/:clinicId', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await db.prepare('SELECT id, name, address, city, phone FROM clinics WHERE id = ? OR slug = ?').get(req.params.clinicId, req.params.clinicId);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic not found');
    const doctors = await db.prepare("SELECT id, full_name, specialty, consultation_fee, primary_branch_id FROM doctor_profiles WHERE clinic_id = ? AND verification_status = 'APPROVED' AND is_active = 1").all(clinic.id);
    const today = todayDateStr();
    const liveQueue = [];
    for (const d of doctors) {
      const session = await db.prepare('SELECT id, is_paused, doctor_delay_minutes FROM queue_sessions WHERE clinic_id = ? AND doctor_id = ? AND session_date = ?').get(clinic.id, d.id, today);
      const entries = session
        ? await db.prepare("SELECT token_number, queue_status, estimated_wait_minutes FROM queue_entries WHERE session_id = ? AND queue_status IN ('IN_CONSULTATION','CALLED','WAITING') ORDER BY priority_flag DESC, token_sequence ASC LIMIT 8").all(session.id)
        : [];
      for (const e of entries) {
        liveQueue.push({
          doctor_id: d.id,
          doctor_name: d.full_name,
          specialty: d.specialty,
          token_number: e.token_number,
          patient_name_masked: `Token ${e.token_number}`,
          queue_status: e.queue_status,
          estimated_wait_minutes: e.estimated_wait_minutes || 15,
        });
      }
    }
    return ok(res, { clinic, doctors, live_queue: liveQueue });
  });
});

// Tighter than the general API limit to slow down guessing of mobile numbers.
// Counted per clinic too, so one busy lobby cannot lock out another behind the same proxy address.
const kioskCheckinLimit = createRateLimiter({ windowMs: 60000, max: 20, name: 'kiosk', keyBy: (req) => req.params.clinicId });

router.post('/kiosk/:clinicId/checkin', kioskCheckinLimit, async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { phone_number, full_name, doctor_id, booking_ref, chief_complaint } = req.body || {};
    if (!phone_number && !booking_ref) return fail(res, 400, 'VALIDATION_ERROR', 'Mobile number or booking reference required');
    const db = getDb();
    const clinic = await db.prepare('SELECT * FROM clinics WHERE id = ? OR slug = ?').get(req.params.clinicId, req.params.clinicId);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic not found');

    const phone = phone_number ? sanitizePhone(phone_number) : null;
    const today = todayDateStr();
    const now = nowIso();

    const existingAppt = booking_ref
      ? await db.prepare(`
          SELECT a.*, p.full_name as patient_name, d.full_name as doctor_name, qe.token_number
          FROM appointments a
          JOIN patients p ON p.id = a.patient_id
          JOIN doctor_profiles d ON d.id = a.doctor_id
          LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
          WHERE a.clinic_id = ? AND LOWER(a.booking_ref) = LOWER(?) AND a.status IN ('CONFIRMED','BOOKED','CHECKED_IN')
          LIMIT 1
        `).get(clinic.id, String(booking_ref).trim())
      : await db.prepare(`
          SELECT a.*, p.full_name as patient_name, d.full_name as doctor_name, qe.token_number
          FROM appointments a
          JOIN patients p ON p.id = a.patient_id
          JOIN doctor_profiles d ON d.id = a.doctor_id
          LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
          WHERE a.clinic_id = ? AND p.phone_number = ? AND a.appointment_date = ? AND a.status IN ('CONFIRMED','BOOKED','CHECKED_IN')
          ORDER BY a.created_at DESC LIMIT 1
        `).get(clinic.id, phone, today);

    if (existingAppt) {
      const tokenNumber = await withTransaction(async (tx) => {
        await tx.prepare("UPDATE appointments SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ?").run(now, existingAppt.id);
        if (existingAppt.token_number) {
          await tx.prepare("UPDATE queue_entries SET journey_stage = 'CHECKED_IN' WHERE appointment_id = ?").run(existingAppt.id);
          return existingAppt.token_number;
        }
        const session = await getOrCreateSession(tx, clinic.id, existingAppt.branch_id, existingAppt.doctor_id, existingAppt.appointment_date || today);
        const tok = await issueNextToken(tx, clinic.id, existingAppt.branch_id, existingAppt.doctor_id, existingAppt.appointment_date || today, 'A');
        await tx.prepare(`
          INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', 'CHECKED_IN', 15, ?)
        `).run(uuid(), session.id, clinic.id, existingAppt.branch_id, existingAppt.doctor_id, existingAppt.id, existingAppt.patient_id, tok.token_number, tok.token_sequence, existingAppt.booking_type || 'FIXED_SLOT', now);
        return tok.token_number;
      });
      await broadcastQueueUpdate(clinic.id, existingAppt.doctor_id, 'queue.patient_joined', { token_number: tokenNumber });
      // No name, doctor or booking details: anyone can type any mobile number here.
      return ok(res, { mode: 'EXISTING_APPOINTMENT', token_number: tokenNumber });
    }

    if (!phone) {
      return fail(res, 404, 'BOOKING_NOT_FOUND', 'Booking reference not found. Provide your mobile number for walk-in registration.');
    }
    const entCheck = await checkPlanEntitlement(clinic.id, { resource: 'monthly_appointments' });
    if (!entCheck.allowed) return fail(res, 403, entCheck.code, entCheck.message);

    const doc = doctor_id
      ? await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, clinic.id)
      : await db.prepare("SELECT * FROM doctor_profiles WHERE clinic_id = ? AND verification_status = 'APPROVED' LIMIT 1").get(clinic.id);
    if (!doc) return fail(res, 400, 'NO_DOCTOR_AVAILABLE', 'No active doctor available for kiosk token');

    const policy = await db.prepare('SELECT * FROM queue_policies WHERE clinic_id = ? AND doctor_id = ? LIMIT 1').get(clinic.id, doc.id);
    if (policy && policy.allow_walk_ins === 0) {
      return fail(res, 403, 'WALK_INS_DISABLED', 'Walk-in registration is paused for this doctor');
    }

    const result = await withTransaction(async (tx) => {
      let patient = await tx.prepare('SELECT * FROM patients WHERE clinic_id = ? AND phone_number = ?').get(clinic.id, phone);
      if (!patient) {
        const pid = uuid();
        await tx.prepare('INSERT INTO patients (id, clinic_id, schid, full_name, phone_number, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(pid, clinic.id, generateSchid(), full_name || 'Kiosk Walk-In Guest', phone, now);
        patient = await tx.prepare('SELECT * FROM patients WHERE id = ?').get(pid);
      }
      const apptId = uuid();
      const ref = `KSK-${today.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(100, 999)}-${apptId.slice(0, 4)}`;
      await tx.prepare(`
        INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, appointment_date, booking_type, appointment_source, status, consultation_fee, chief_complaint, checked_in_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'WALK_IN', 'KIOSK', 'CHECKED_IN', ?, ?, ?, ?)
      `).run(apptId, ref, clinic.id, doc.primary_branch_id, doc.id, patient.id, today, doc.consultation_fee, chief_complaint || 'Self-Service Kiosk Check-In', now, now);

      const session = await getOrCreateSession(tx, clinic.id, doc.primary_branch_id, doc.id, today);
      const tok = await issueNextToken(tx, clinic.id, doc.primary_branch_id, doc.id, today, 'A');
      await tx.prepare(`
        INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'WALK_IN', 'WAITING', 'CHECKED_IN', 15, ?)
      `).run(uuid(), session.id, clinic.id, doc.primary_branch_id, doc.id, apptId, patient.id, tok.token_number, tok.token_sequence, now);
      return { mode: 'KIOSK_WALK_IN', token_number: tok.token_number, booking_ref: ref, doctor_name: doc.full_name };
    });

    await broadcastQueueUpdate(clinic.id, doc.id, 'queue.patient_joined', { token_number: result.token_number });
    return ok(res, result, undefined, 201);
  });
});

router.post('/integrations/whatsapp/inbound', async (req, res) => {
  const { phone_number, message } = req.body || {};
  if (!phone_number || !message) return fail(res, 400, 'VALIDATION_ERROR', 'phone_number and message required');
  const txt = String(message).trim().toLowerCase();
  if (txt.includes('book') || txt.includes('queue')) {
    return ok(res, {
      channel: 'WHATSAPP_SANDBOX',
      reply: 'Welcome to CarePlus Multi-Specialty Clinic on WhatsApp. Reply with Doctor Name or tap https://smartclinicos.in/patient/queue to book & track live wait times.',
    });
  }
  return ok(res, { channel: 'WHATSAPP_SANDBOX', reply: 'Thank you for messaging Smart Clinic OS. Reply BOOK for appointment scheduling.' });
});

router.post('/clinic/queue/process-grace-period', authenticate(), requireTenant('queue.manage'), async (req, res) => {
  const db = getDb();
  const explicitGrace = req.body?.grace_minutes !== undefined ? Number(req.body.grace_minutes) : null;
  const expired = await db.prepare("SELECT qe.*, qp.grace_period_minutes FROM queue_entries qe LEFT JOIN queue_policies qp ON qp.clinic_id = qe.clinic_id AND qp.doctor_id = qe.doctor_id WHERE qe.clinic_id = ? AND qe.queue_status = 'CALLED' AND qe.called_at IS NOT NULL").all(req.clinicId);
  let marked = 0;
  const affectedDoctors = new Set();
  for (const e of expired) {
    const mins = explicitGrace ?? (e.grace_period_minutes || 15);
    const cutoffIso = new Date(Date.now() - mins * 60000).toISOString();
    if (String(e.called_at) < cutoffIso) {
      await transitionQueueEntry({
        entryId: e.id,
        toStatus: 'NO_SHOW',
        actor: req.user,
        reason: `Grace period (${mins} min) expired`,
      });
      marked += 1;
      affectedDoctors.add(e.doctor_id);
    }
  }
  for (const docId of affectedDoctors) {
    await broadcastQueueUpdate(req.clinicId, docId, 'queue.grace_processed', { marked_no_show: marked });
  }
  return ok(res, { marked_no_show: marked });
});

// --- 7. SHORT-LIVED SIGNED FILE DOWNLOAD URLS ---
const SIGNABLE_TABLES = { MEDICAL_DOCUMENT: 'medical_documents', PRESCRIPTION: 'prescriptions' };

// The patient who owns the record, or clinic staff of that clinic who may read clinical data.
async function canReadClinicalRecord(db, user, record) {
  if (user.role === 'SUPER_ADMIN') return true;
  const pat = await db.prepare('SELECT user_id, phone_number FROM patients WHERE id = ?').get(record.patient_id);
  if (pat && (pat.user_id === user.id || (user.phone_number && pat.phone_number === user.phone_number))) return true;
  const staff = await db.prepare(`
    SELECT cm.id FROM clinic_memberships cm
    JOIN role_permissions rp ON rp.role_id = cm.role_id
    JOIN permissions pm ON pm.id = rp.permission_id
    WHERE cm.user_id = ? AND cm.clinic_id = ? AND cm.status = 'ACTIVE' AND pm.code = 'consultation.view'
    LIMIT 1
  `).get(user.id, record.clinic_id);
  return Boolean(staff);
}

router.post('/files/sign', authenticate(), async (req, res) => {
  const { resource_type, resource_id, ttl_seconds } = req.body || {};
  if (!resource_type || !resource_id) return fail(res, 400, 'VALIDATION_ERROR', 'resource_type and resource_id required');
  const table = Object.hasOwn(SIGNABLE_TABLES, resource_type) ? SIGNABLE_TABLES[resource_type] : null;
  if (!table) return fail(res, 400, 'VALIDATION_ERROR', 'Unsupported resource_type');
  const ttl = Math.min(900, Math.max(60, Number(ttl_seconds || 900)));

  return withSystemRlsBypass(async () => {
    const db = getDb();
    const record = await db.prepare(`SELECT id, clinic_id, patient_id FROM ${table} WHERE id = ?`).get(resource_id);
    if (!record) return fail(res, 404, 'RESOURCE_NOT_FOUND', 'Record not found');
    if (!(await canReadClinicalRecord(db, req.user, record))) {
      return fail(res, 403, 'FORBIDDEN', 'Not authorized to download this record');
    }

    if (isCloudObjectStorageConfigured()) {
      // The object key is derived here; a caller-supplied key would expose any object in the bucket.
      const s3 = createS3PresignedUrl({ objectKey: `records/${resource_type.toLowerCase()}/${record.id}`, ttlSeconds: ttl });
      if (s3) return ok(res, s3);
    }

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    await db.prepare('INSERT INTO signed_download_tokens (token, resource_type, resource_id, clinic_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(token, resource_type, record.id, record.clinic_id, expiresAt, nowIso());
    return ok(res, { storage_mode: 'LOCAL_ENCRYPTED_VAULT_FALLBACK', signed_url: `/api/v1/files/signed/${token}`, expires_in_seconds: ttl });
  });
});

router.get('/files/signed/:token', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const row = await db.prepare('SELECT * FROM signed_download_tokens WHERE token = ?').get(req.params.token);
    if (!row || row.expires_at < nowIso()) return fail(res, 403, 'SIGNED_URL_EXPIRED', 'Signed download link expired or invalid');
    if (row.resource_type === 'MEDICAL_DOCUMENT') {
      const doc = await db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(row.resource_id);
      if (doc && fs.existsSync(doc.file_storage_path)) return res.download(doc.file_storage_path, `${doc.title}.pdf`);
    }
    return ok(res, { verified: true, resource_type: row.resource_type, resource_id: row.resource_id });
  });
});

module.exports = router;
