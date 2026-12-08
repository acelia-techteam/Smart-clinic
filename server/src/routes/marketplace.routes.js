const { createAsyncRouter } = require('../utils/asyncRouter');
const crypto = require('crypto');
const { getDb, uuid, nowIso, todayDateStr, withSystemRlsBypass } = require('../db/database');
const { authenticate, requireRole, logAudit, ok, fail } = require('../middleware/auth');
const {
  maskAddressForRole,
  calculateBookingPricing,
  checkProviderBufferAvailability,
  selectBestProvider,
  transitionBookingStatus,
} = require('../services/marketplaceService');

const router = createAsyncRouter();

function toPublicProvider({ payout_upi_id, bank_account_masked, rejection_reason, ...publicFields }) {
  return publicFields;
}

async function getAuthorizedBooking(db, bookingId, user, mode = 'VIEW') {
  const booking = await db.prepare('SELECT * FROM home_visit_bookings WHERE id = ?').get(bookingId);
  if (!booking) return { error: { status: 404, code: 'BOOKING_NOT_FOUND', message: 'Booking not found' } };
  if (user.role === 'SUPER_ADMIN' || (mode === 'VIEW' && user.role === 'FINANCE_ADMIN')) {
    return { booking };
  }
  const prv = user.role === 'HOME_PROVIDER'
    ? await db.prepare('SELECT id, verification_status FROM healthcare_provider_profiles WHERE user_id = ?').get(user.id)
    : null;

  if (mode === 'PATIENT') {
    if (booking.patient_user_id === user.id) return { booking };
    return { error: { status: 403, code: 'FORBIDDEN', message: 'You may only modify your own home healthcare bookings' } };
  }
  if (mode === 'PROVIDER') {
    if (prv && (booking.provider_id === prv.id || (!booking.provider_id && booking.status === 'PENDING_ASSIGNMENT' && prv.verification_status === 'APPROVED'))) {
      return { booking, provider: prv };
    }
    return { error: { status: 403, code: 'FORBIDDEN', message: 'You are not assigned to this home healthcare visit' } };
  }
  const isOwner = booking.patient_user_id === user.id || (prv && booking.provider_id === prv.id);
  if (!isOwner) return { error: { status: 403, code: 'FORBIDDEN', message: 'Unauthorized booking access' } };
  return { booking, provider: prv };
}

// --- PUBLIC MARKETPLACE DISCOVERY ---
router.get('/marketplace/categories', async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const rows = await db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM healthcare_services s WHERE s.category_code = c.code) as service_count
      FROM healthcare_service_categories c
    `).all();
    return ok(res, rows);
  });
});

router.get('/marketplace/services', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const cat = (req.query.category_code || '').trim();
    const search = `%${(req.query.search || '').trim()}%`;
    let sql = `
      SELECT s.*, c.name as category_name
      FROM healthcare_services s
      JOIN healthcare_service_categories c ON c.code = s.category_code
      WHERE (s.name LIKE ? OR s.description LIKE ?)
    `;
    const params = [search, search];
    if (cat) { sql += ' AND s.category_code = ?'; params.push(cat); }
    return ok(res, await db.prepare(sql).all(...params));
  });
});

router.get('/marketplace/providers', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const cat = (req.query.category_code || '').trim();
    const postal = (req.query.postal_code || '').trim();
    const search = `%${(req.query.search || '').trim()}%`;

    let sql = `
      SELECT hp.*, GROUP_CONCAT(hs.name, ' | ') as service_names
      FROM healthcare_provider_profiles hp
      LEFT JOIN provider_services ps ON ps.provider_id = hp.id AND ps.is_active = 1
      LEFT JOIN healthcare_services hs ON hs.code = ps.service_code
      WHERE hp.verification_status = 'APPROVED' AND (hp.full_name LIKE ? OR hp.specialty LIKE ?)
    `;
    const params = [search, search];
    if (cat) { sql += ' AND hs.category_code = ?'; params.push(cat); }
    if (postal) { sql += ' AND hp.postal_codes_json LIKE ?'; params.push(`%${postal}%`); }
    sql += ' GROUP BY hp.id ORDER BY hp.rating_avg DESC';
    return ok(res, (await db.prepare(sql).all(...params)).map(toPublicProvider));
  });
});

router.get('/marketplace/providers/:id', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE id = ?').get(req.params.id);
    if (!prv) return fail(res, 404, 'PROVIDER_NOT_FOUND', 'Provider not found');
    const services = await db.prepare(`
      SELECT hs.*, COALESCE(ps.custom_price, hs.base_price) as effective_price
      FROM provider_services ps
      JOIN healthcare_services hs ON hs.code = ps.service_code
      WHERE ps.provider_id = ? AND ps.is_active = 1
    `).all(prv.id);
    const availability = await db.prepare('SELECT * FROM provider_availability WHERE provider_id = ? ORDER BY day_of_week ASC').all(prv.id);
    const reviews = await db.prepare(`
      SELECT pr.*, u.full_name as patient_name
      FROM provider_reviews pr
      JOIN users u ON u.id = pr.patient_user_id
      WHERE pr.provider_id = ?
      ORDER BY pr.created_at DESC
    `).all(prv.id);
    return ok(res, { ...toPublicProvider(prv), services, availability, reviews });
  });
});

router.get('/marketplace/availability', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { provider_id, scheduled_date, service_code } = req.query;
    const db = getDb();
    const dateStr = scheduled_date || todayDateStr();
    const svc = service_code ? await db.prepare('SELECT duration_minutes FROM healthcare_services WHERE code = ?').get(service_code) : null;
    const dur = svc?.duration_minutes || 45;
    const slots = ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00'];

    if (!provider_id) return ok(res, slots.map((t) => ({ time: t, available: true })));
    const result = [];
    for (const t of slots) {
      const chk = await checkProviderBufferAvailability(db, provider_id, dateStr, t, dur);
      result.push({ time: t, available: chk.available, reason: chk.reason || null });
    }
    return ok(res, result);
  });
});

// --- PATIENT HOME CARE BOOKINGS & REVIEWS ---
router.get('/marketplace/bookings', authenticate(), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT b.*, hs.name as service_name, hs.category_code, hp.full_name as provider_name, hp.specialty as provider_specialty, hp.council_registration_number
    FROM home_visit_bookings b
    JOIN healthcare_services hs ON hs.code = b.service_code
    LEFT JOIN healthcare_provider_profiles hp ON hp.id = b.provider_id
    WHERE b.patient_user_id = ?
    ORDER BY b.created_at DESC
  `).all(req.user.id);
  const masked = [];
  for (const r of rows) masked.push(await maskAddressForRole(r, req.user));
  return ok(res, masked);
});

router.post('/marketplace/bookings', authenticate(), async (req, res) => {
  const { service_code, provider_id, assignment_mode, scheduled_date, scheduled_time, postal_code, city, street_address, distance_km } = req.body || {};
  if (!service_code || !scheduled_date || !scheduled_time || !street_address || !postal_code) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Service, date, time, postal code, and address are required');
  }

  const db = getDb();
  const svc = await db.prepare('SELECT * FROM healthcare_services WHERE code = ?').get(service_code);
  if (!svc) return fail(res, 404, 'SERVICE_NOT_FOUND', 'Healthcare service not found');

  let assignedProvider = null;
  let initStatus = 'REQUESTED';
  if (assignment_mode === 'PLATFORM_ASSISTED' || !provider_id) {
    assignedProvider = await selectBestProvider(db, service_code, postal_code, scheduled_date, scheduled_time);
    initStatus = assignedProvider ? 'REQUESTED' : 'PENDING_ASSIGNMENT';
  } else {
    const chk = await checkProviderBufferAvailability(db, provider_id, scheduled_date, scheduled_time, svc.duration_minutes);
    if (!chk.available) return fail(res, 409, 'PROVIDER_UNAVAILABLE', chk.reason);
    assignedProvider = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE id = ?').get(provider_id);
  }

  const customRow = assignedProvider
    ? await db.prepare('SELECT custom_price FROM provider_services WHERE provider_id = ? AND service_code = ?').get(assignedProvider.id, service_code)
    : null;
  const baseFee = customRow?.custom_price || svc.base_price;
  const pricing = calculateBookingPricing(baseFee, Number(distance_km || 4.5));
  const id = uuid();
  const now = nowIso();
  const count = (await db.prepare('SELECT COUNT(*) as c FROM home_visit_bookings').get()).c + 1;
  const ref = `HV-${now.slice(0, 7).replace('-', '')}-${String(count).padStart(4, '0')}-${crypto.randomBytes(4).toString('hex')}`;
  const arrivalOtp = String(crypto.randomInt(1000, 9999));

  await db.prepare(`
    INSERT INTO home_visit_bookings (id, booking_ref, patient_user_id, patient_name, patient_phone, service_code, provider_id, assignment_mode, scheduled_date, scheduled_time, postal_code, city, street_address, distance_km, service_fee, travel_charge, gst_amount, total_payable, platform_commission, provider_payout, arrival_otp, status, settlement_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ESCROW_HELD', ?, ?)
  `).run(id, ref, req.user.id, req.user.full_name, req.user.phone_number, service_code, assignedProvider?.id || null, assignment_mode || 'PATIENT_SELECTED', scheduled_date, scheduled_time, postal_code, city || 'Bengaluru', street_address, Number(distance_km || 4.5), pricing.service_fee, pricing.travel_charge, pricing.gst_amount, pricing.total_payable, pricing.platform_commission, pricing.provider_payout, arrivalOtp, initStatus, now, now);

  await db.prepare('INSERT INTO home_visit_status_history (id, booking_id, from_status, to_status, actor_user_id, notes, created_at) VALUES (?, ?, null, ?, ?, ?, ?)')
    .run(uuid(), id, initStatus, req.user.id, 'Home care booking created with escrow hold', now);

  const created = await db.prepare('SELECT * FROM home_visit_bookings WHERE id = ?').get(id);
  return ok(res, await maskAddressForRole(created, req.user), undefined, 201);
});

router.get('/marketplace/bookings/:id', authenticate(), async (req, res) => {
  const db = getDb();
  const authz = await getAuthorizedBooking(db, req.params.id, req.user, 'VIEW');
  if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
  const booking = await db.prepare(`
    SELECT b.*, hs.name as service_name, hs.checklist_json, hs.duration_minutes,
           hp.full_name as provider_name, hp.specialty as provider_specialty, hp.council_registration_number, hp.rating_avg
    FROM home_visit_bookings b
    JOIN healthcare_services hs ON hs.code = b.service_code
    LEFT JOIN healthcare_provider_profiles hp ON hp.id = b.provider_id
    WHERE b.id = ?
  `).get(req.params.id);
  if (!booking) return fail(res, 404, 'BOOKING_NOT_FOUND', 'Booking not found');
  const history = await db.prepare('SELECT * FROM home_visit_status_history WHERE booking_id = ? ORDER BY created_at ASC').all(booking.id);
  const serviceRecord = await db.prepare('SELECT * FROM home_visit_service_records WHERE booking_id = ?').get(booking.id);
  return ok(res, { booking: await maskAddressForRole(booking, req.user), history, service_record: serviceRecord });
});

router.post('/marketplace/bookings/:id/cancel', authenticate(), async (req, res) => {
  const db = getDb();
  const authz = await getAuthorizedBooking(db, req.params.id, req.user, 'PATIENT');
  if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
  const b = authz.booking;
  if (['COMPLETED', 'CANCELLED'].includes(b.status)) return fail(res, 400, 'CANNOT_CANCEL', 'Booking cannot be cancelled');
  const now = nowIso();
  await db.prepare("UPDATE home_visit_bookings SET status = 'CANCELLED', cancellation_reason = ?, refund_status = 'INITIATED', updated_at = ? WHERE id = ?")
    .run(req.body?.reason || 'Cancelled by patient', now, b.id);
  await db.prepare("INSERT INTO home_visit_status_history (id, booking_id, from_status, to_status, actor_user_id, notes, created_at) VALUES (?, ?, ?, 'CANCELLED', ?, ?, ?)")
    .run(uuid(), b.id, b.status, req.user.id, req.body?.reason || 'Cancelled', now);
  return ok(res, { cancelled: true, refund_status: 'INITIATED' });
});

router.post('/marketplace/review', authenticate(), async (req, res) => {
  const { booking_id, rating, comment } = req.body || {};
  if (!booking_id || !rating || rating < 1 || rating > 5) return fail(res, 400, 'VALIDATION_ERROR', 'Valid booking_id and rating (1-5) required');
  const db = getDb();
  const authz = await getAuthorizedBooking(db, booking_id, req.user, 'PATIENT');
  if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
  const b = authz.booking;
  if (b.status !== 'COMPLETED') return fail(res, 400, 'CANNOT_REVIEW_UNCOMPLETED_VISIT', 'Only COMPLETED visits can be reviewed');

  const dup = await db.prepare('SELECT id FROM provider_reviews WHERE booking_id = ?').get(b.id);
  if (dup) return fail(res, 409, 'DUPLICATE_REVIEW', 'You have already reviewed this visit');

  await db.prepare('INSERT INTO provider_reviews (id, booking_id, provider_id, patient_user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(uuid(), b.id, b.provider_id, req.user.id, Number(rating), comment || '', nowIso());

  const stats = await db.prepare('SELECT AVG(rating) as avg_r, COUNT(*) as cnt FROM provider_reviews WHERE provider_id = ?').get(b.provider_id);
  await db.prepare('UPDATE healthcare_provider_profiles SET rating_avg = ?, rating_count = ? WHERE id = ?')
    .run(Number(Number(stats.avg_r || 4.8).toFixed(2)), stats.cnt, b.provider_id);
  return ok(res, { reviewed: true }, undefined, 201);
});

router.post('/marketplace/complaints', authenticate(), async (req, res) => {
  const { booking_id, subject, description } = req.body || {};
  if (!booking_id || !subject || !description) return fail(res, 400, 'VALIDATION_ERROR', 'Booking, subject, and description required');
  const db = getDb();
  const authz = await getAuthorizedBooking(db, booking_id, req.user, 'VIEW');
  if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
  const id = uuid();
  await db.prepare('INSERT INTO provider_complaints (id, booking_id, user_id, subject, description, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, booking_id, req.user.id, subject, description, nowIso());
  return ok(res, await db.prepare('SELECT * FROM provider_complaints WHERE id = ?').get(id), undefined, 201);
});

// --- PROVIDER PORTAL ENDPOINTS ---
router.get('/marketplace/provider/dashboard', authenticate(), async (req, res) => {
  const db = getDb();
  let prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE user_id = ?').get(req.user.id);
  if (!prv && req.user.role === 'SUPER_ADMIN') {
    prv = await db.prepare('SELECT * FROM healthcare_provider_profiles LIMIT 1').get();
  }
  if (!prv) return fail(res, 404, 'PROVIDER_PROFILE_NOT_FOUND', 'Provider profile not found');

  const bookings = await db.prepare(`
    SELECT b.*, hs.name as service_name, hs.duration_minutes, hs.checklist_json
    FROM home_visit_bookings b
    JOIN healthcare_services hs ON hs.code = b.service_code
    WHERE b.provider_id = ?
    ORDER BY b.scheduled_date DESC, b.scheduled_time ASC
  `).all(prv.id);

  const sanitizedBookings = [];
  for (const b of bookings) sanitizedBookings.push(await maskAddressForRole(b, req.user));
  const credentials = await db.prepare('SELECT * FROM provider_credentials WHERE provider_id = ?').all(prv.id);
  const services = await db.prepare(`
    SELECT ps.*, hs.name, hs.base_price, hs.category_code, hs.duration_minutes
    FROM provider_services ps
    JOIN healthcare_services hs ON hs.code = ps.service_code
    WHERE ps.provider_id = ?
  `).all(prv.id);
  const availability = await db.prepare('SELECT * FROM provider_availability WHERE provider_id = ? ORDER BY day_of_week ASC').all(prv.id);
  const reviews = await db.prepare('SELECT pr.*, u.full_name as patient_name FROM provider_reviews pr JOIN users u ON u.id = pr.patient_user_id WHERE pr.provider_id = ? ORDER BY pr.created_at DESC').all(prv.id);

  const totalEarnings = bookings.filter((b) => b.status === 'COMPLETED').reduce((s, b) => s + Number(b.provider_payout || 0), 0);
  const totalCommission = bookings.filter((b) => b.status === 'COMPLETED').reduce((s, b) => s + Number(b.platform_commission || 0), 0);
  const pendingEscrow = bookings.filter((b) => !['COMPLETED', 'CANCELLED'].includes(b.status)).reduce((s, b) => s + Number(b.provider_payout || 0), 0);

  return ok(res, {
    provider: prv,
    credentials,
    services,
    availability,
    reviews,
    bookings: sanitizedBookings,
    earnings: {
      completed_payout_inr: Number(totalEarnings.toFixed(2)),
      platform_commission_inr: Number(totalCommission.toFixed(2)),
      pending_escrow_inr: Number(pendingEscrow.toFixed(2)),
      completed_visits_count: bookings.filter((b) => b.status === 'COMPLETED').length,
    },
  });
});

router.patch('/marketplace/provider/profile', authenticate(), async (req, res) => {
  const db = getDb();
  const prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE user_id = ?').get(req.user.id);
  if (!prv) return fail(res, 404, 'NOT_FOUND', 'Provider profile not found');
  const { specialty, qualification, council_registration_number, experience_years, city, service_radius_km, postal_codes, payout_upi_id, bank_account_masked, is_available, submit_for_review } = req.body || {};
  await db.prepare(`
    UPDATE healthcare_provider_profiles SET
      specialty = COALESCE(?, specialty),
      qualification = COALESCE(?, qualification),
      council_registration_number = COALESCE(?, council_registration_number),
      experience_years = COALESCE(?, experience_years),
      city = COALESCE(?, city),
      service_radius_km = COALESCE(?, service_radius_km),
      postal_codes_json = COALESCE(?, postal_codes_json),
      payout_upi_id = COALESCE(?, payout_upi_id),
      bank_account_masked = COALESCE(?, bank_account_masked),
      is_available = COALESCE(?, is_available),
      verification_status = CASE WHEN ? = 1 THEN 'SUBMITTED' ELSE verification_status END
    WHERE id = ?
  `).run(specialty || null, qualification || null, council_registration_number || null, experience_years ?? null, city || null, service_radius_km ?? null, postal_codes ? JSON.stringify(postal_codes) : null, payout_upi_id || null, bank_account_masked || null, typeof is_available === 'boolean' ? (is_available ? 1 : 0) : null, submit_for_review ? 1 : 0, prv.id);
  return ok(res, await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE id = ?').get(prv.id));
});

router.post('/marketplace/provider/credentials', authenticate(), async (req, res) => {
  const db = getDb();
  const prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE user_id = ?').get(req.user.id);
  if (!prv) return fail(res, 404, 'NOT_FOUND', 'Provider profile not found');
  const { credential_type, file_name } = req.body || {};
  const id = uuid();
  await db.prepare("INSERT INTO provider_credentials (id, provider_id, credential_type, file_name, storage_path, verification_status, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)")
    .run(id, prv.id, credential_type || 'COUNCIL_REGISTRATION', file_name || 'council_certificate.pdf', `documents/providers/${prv.id}/${id}.pdf`, nowIso());
  return ok(res, await db.prepare('SELECT * FROM provider_credentials WHERE id = ?').get(id), undefined, 201);
});

router.put('/marketplace/provider/services', authenticate(), async (req, res) => {
  const db = getDb();
  const prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE user_id = ?').get(req.user.id);
  if (!prv) return fail(res, 404, 'NOT_FOUND', 'Provider profile not found');
  const { services } = req.body || {};
  if (!Array.isArray(services)) return fail(res, 400, 'VALIDATION_ERROR', 'services array required');
  await db.prepare('DELETE FROM provider_services WHERE provider_id = ?').run(prv.id);
  for (const s of services) {
    await db.prepare('INSERT INTO provider_services (id, provider_id, service_code, custom_price, is_active) VALUES (?, ?, ?, ?, 1)').run(uuid(), prv.id, s.service_code, s.custom_price || null);
  }
  return ok(res, { updated: true });
});

router.put('/marketplace/provider/availability', authenticate(), async (req, res) => {
  const db = getDb();
  const prv = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE user_id = ?').get(req.user.id);
  if (!prv) return fail(res, 404, 'NOT_FOUND', 'Provider profile not found');
  const { availability } = req.body || {};
  if (!Array.isArray(availability)) return fail(res, 400, 'VALIDATION_ERROR', 'availability array required');
  for (const a of availability) {
    await db.prepare(`
      INSERT INTO provider_availability (id, provider_id, day_of_week, start_time, end_time, is_available)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(provider_id, day_of_week) DO UPDATE SET
        start_time = excluded.start_time, end_time = excluded.end_time, is_available = excluded.is_available
    `).run(uuid(), prv.id, a.day_of_week, a.start_time || '09:00', a.end_time || '18:00', a.is_available ? 1 : 0);
  }
  return ok(res, await db.prepare('SELECT * FROM provider_availability WHERE provider_id = ? ORDER BY day_of_week ASC').all(prv.id));
});

router.post('/marketplace/provider/bookings/:id/status', authenticate(), async (req, res) => {
  try {
    const db = getDb();
    const authz = await getAuthorizedBooking(db, req.params.id, req.user, 'PROVIDER');
    if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
    const { status, arrival_otp, notes } = req.body || {};
    if (status === 'COMPLETED') {
      return fail(res, 400, 'CHECKLIST_REQUIRED', 'Complete the visit with clinical notes and checklist (DEC-004)');
    }
    const updated = await transitionBookingStatus({
      bookingId: req.params.id,
      toStatus: status,
      actorUser: req.user,
      arrivalOtp: arrival_otp,
      notes,
    });
    return ok(res, await maskAddressForRole(updated, req.user));
  } catch (err) {
    return fail(res, err.status || 400, 'VISIT_TRANSITION_FAILED', err.message);
  }
});

router.post('/marketplace/provider/bookings/:id/complete', authenticate(), async (req, res) => {
  const { vitals, observations, checklist, follow_up_recommendation } = req.body || {};
  if (!observations) return fail(res, 400, 'VALIDATION_ERROR', 'Clinical service observations required');
  if (!Array.isArray(checklist) || checklist.length === 0) {
    return fail(res, 400, 'CHECKLIST_REQUIRED', 'Provider clinical completion checklist is required before payout release (DEC-004)');
  }
  const db = getDb();
  const authz = await getAuthorizedBooking(db, req.params.id, req.user, 'PROVIDER');
  if (authz.error) return fail(res, authz.error.status, authz.error.code, authz.error.message);
  const b = authz.booking;
  if (!['ARRIVED', 'SERVICE_IN_PROGRESS'].includes(b.status)) {
    return fail(res, 400, 'ARRIVAL_OTP_REQUIRED', 'Patient 4-digit arrival OTP verification must be completed before marking visit completed (DEC-004)');
  }
  const now = nowIso();
  await db.prepare(`
    INSERT INTO home_visit_service_records (id, booking_id, provider_id, vitals_json, observations, checklist_json, follow_up_recommendation, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (booking_id) DO UPDATE SET
      vitals_json = excluded.vitals_json,
      observations = excluded.observations,
      checklist_json = excluded.checklist_json,
      follow_up_recommendation = excluded.follow_up_recommendation,
      completed_at = excluded.completed_at
  `).run(uuid(), b.id, b.provider_id, JSON.stringify(vitals || {}), observations, JSON.stringify(checklist || []), follow_up_recommendation || '', now);

  await db.prepare("UPDATE home_visit_bookings SET status = 'COMPLETED', settlement_status = 'T1_SCHEDULED', updated_at = ? WHERE id = ?").run(now, b.id);
  await db.prepare("INSERT INTO home_visit_status_history (id, booking_id, from_status, to_status, actor_user_id, notes, created_at) VALUES (?, ?, ?, 'COMPLETED', ?, 'Clinical service notes recorded', ?)")
    .run(uuid(), b.id, b.status, req.user.id, now);
  return ok(res, await db.prepare('SELECT * FROM home_visit_bookings WHERE id = ?').get(b.id));
});

// --- ADMIN MARKETPLACE MANAGEMENT ---
router.get('/marketplace/admin/overview', authenticate(), requireRole('SUPER_ADMIN'), async (_req, res) => {
  const db = getDb();
  const stats = await db.prepare(`
    SELECT COUNT(*) as total_bookings,
           COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN total_payable ELSE 0 END), 0) as gmv_inr,
           COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN platform_commission ELSE 0 END), 0) as commission_inr
    FROM home_visit_bookings
  `).get();
  const activeProviders = (await db.prepare("SELECT COUNT(*) as c FROM healthcare_provider_profiles WHERE verification_status = 'APPROVED'").get()).c;
  return ok(res, { ...stats, active_providers: activeProviders });
});

router.get('/marketplace/admin/providers', authenticate(), requireRole('SUPER_ADMIN'), async (_req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT hp.*, u.email, u.phone_number,
           (SELECT COUNT(*) FROM provider_credentials pc WHERE pc.provider_id = hp.id) as credential_count
    FROM healthcare_provider_profiles hp
    JOIN users u ON u.id = hp.user_id
    ORDER BY hp.created_at DESC
  `).all();
  return ok(res, rows);
});

router.post('/marketplace/admin/providers/:id/verify', authenticate(), requireRole('SUPER_ADMIN'), async (req, res) => {
  const { status, reason } = req.body || {};
  if (!['APPROVED', 'REJECTED', 'SUSPENDED', 'NEEDS_CORRECTION'].includes(status)) {
    return fail(res, 400, 'INVALID_STATUS', 'Invalid verification status');
  }
  const db = getDb();
  await db.prepare('UPDATE healthcare_provider_profiles SET verification_status = ?, rejection_reason = ? WHERE id = ?').run(status, reason || null, req.params.id);
  if (status === 'APPROVED') {
    await db.prepare("UPDATE provider_credentials SET verification_status = 'VERIFIED' WHERE provider_id = ?").run(req.params.id);
  }
  await logAudit({ actor: req.user, action: `PROVIDER_${status}`, resourceType: 'HOME_PROVIDER', resourceId: req.params.id, details: { reason }, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE id = ?').get(req.params.id));
});

module.exports = router;
