const { createAsyncRouter } = require('../utils/asyncRouter');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const env = require('../config/env');
const { getDb, withTransaction, uuid, generateSchid, nowIso, todayDateStr } = require('../db/database');
const { authenticate, requireTenant, logAudit, ok, fail, sanitizePhone } = require('../middleware/auth');
const { getOrCreateSession, issueNextToken, computeSessionIntelligence, broadcastQueueUpdate, transitionQueueEntry } = require('../services/queueService');
const { searchMedications, RX_KITS, validateControlledSubstances, generatePrescriptionPdf, generateInvoicePdf, generatePaymentReceiptPdf, finalizePrescription } = require('../services/ehrService');
const { getClinicSubscriptionAndUsage, checkPlanEntitlement, createRazorpaySubscriptionOrder, verifyAndActivateSubscription, cancelClinicSubscription, processPaymentRefund, computeClinicAnalytics } = require('../services/billingService');
const { dispatchPatientNotification } = require('../services/messagingService');
const { validateUploadFile } = require('../middleware/rateLimit');

const router = createAsyncRouter();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.use('/clinic', authenticate());
router.use('/clinics', authenticate());
router.use('/clinic-intelligence', authenticate());

// Platform roles (SUPER_ADMIN, FINANCE_ADMIN, SUPPORT_ADMIN) must never be assignable from inside a clinic.
const CLINIC_STAFF_ROLES = new Set(['CLINIC_OWNER', 'BRANCH_ADMIN', 'DOCTOR', 'RECEPTIONIST']);
const CLOSED_APPOINTMENT_STATES = ['CANCELLED', 'COMPLETED', 'NO_SHOW', 'IN_CONSULTATION'];
const isDeskRole = (req) => req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN';

function redactPatientForRole(req, patient) {
  if (!patient || !isDeskRole(req)) return patient;
  const { chronic_conditions, allergies, past_medical_history, ...demographicsOnly } = patient;
  return { ...demographicsOnly, clinical_fields_restricted: true };
}

// --- DASHBOARDS ---
router.get('/clinic/dashboard/overview', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const today = todayDateStr();
  const dayStart = `${today}T00:00:00.000Z`;
  const dayEnd = `${today}T23:59:59.999Z`;
  const branchScope = req.tenantRole === 'BRANCH_ADMIN' ? req.branchId : null;
  const clinic = await db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId);
  const branches = branchScope
    ? await db.prepare('SELECT * FROM clinic_branches WHERE clinic_id = ? AND id = ? AND is_active = 1').all(req.clinicId, branchScope)
    : await db.prepare('SELECT * FROM clinic_branches WHERE clinic_id = ? AND is_active = 1').all(req.clinicId);
  const doctorsCount = branchScope
    ? (await db.prepare('SELECT COUNT(*) as c FROM doctor_profiles WHERE clinic_id = ? AND primary_branch_id = ? AND is_active = 1').get(req.clinicId, branchScope)).c
    : (await db.prepare('SELECT COUNT(*) as c FROM doctor_profiles WHERE clinic_id = ? AND is_active = 1').get(req.clinicId)).c;
  const todayAppts = branchScope
    ? (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND branch_id = ? AND appointment_date = ? AND status != 'CANCELLED'").get(req.clinicId, branchScope, today)).c
    : (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND appointment_date = ? AND status != 'CANCELLED'").get(req.clinicId, today)).c;
  const waitingNow = branchScope
    ? (await db.prepare("SELECT COUNT(*) as c FROM queue_entries WHERE clinic_id = ? AND branch_id = ? AND queue_status IN ('WAITING','CALLED')").get(req.clinicId, branchScope)).c
    : (await db.prepare("SELECT COUNT(*) as c FROM queue_entries WHERE clinic_id = ? AND queue_status IN ('WAITING','CALLED')").get(req.clinicId)).c;
  const completedToday = branchScope
    ? (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND branch_id = ? AND appointment_date = ? AND status = 'COMPLETED'").get(req.clinicId, branchScope, today)).c
    : (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND appointment_date = ? AND status = 'COMPLETED'").get(req.clinicId, today)).c;
  const todayRevenue = Number((await db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM payment_records WHERE clinic_id = ? AND payment_status = 'COMPLETED' AND created_at >= ? AND created_at <= ?").get(req.clinicId, dayStart, dayEnd)).s);
  const [analytics, sub] = await Promise.all([
    computeClinicAnalytics(req.clinicId),
    getClinicSubscriptionAndUsage(req.clinicId),
  ]);

  return ok(res, {
    clinic,
    branches,
    kpis: {
      today_appointments: todayAppts,
      waiting_in_queue: waitingNow,
      completed_today: completedToday,
      today_revenue_inr: Number(todayRevenue.toFixed(2)),
      active_doctors: doctorsCount,
      avg_wait_minutes: 16,
    },
    analytics,
    subscription: sub,
  });
});

router.get('/clinic/dashboard/receptionist', requireTenant('appointment.view'), async (req, res) => {
  const db = getDb();
  const today = todayDateStr();
  const dayStart = `${today}T00:00:00.000Z`;
  const dayEnd = `${today}T23:59:59.999Z`;
  const branchId = req.query.branch_id || req.branchId;
  const doctors = await db.prepare(`
    SELECT d.id, d.full_name, d.specialty, d.consultation_fee, d.is_available_now, cb.name as branch_name,
           (SELECT COUNT(*) FROM queue_entries qe WHERE qe.doctor_id = d.id AND qe.queue_status IN ('WAITING','CALLED')) as waiting_count,
           (SELECT token_number FROM queue_entries qe WHERE qe.doctor_id = d.id AND qe.queue_status = 'IN_CONSULTATION' LIMIT 1) as current_token
    FROM doctor_profiles d
    LEFT JOIN clinic_branches cb ON cb.id = d.primary_branch_id
    WHERE d.clinic_id = ? AND d.is_active = 1
  `).all(req.clinicId);

  const todayAppointments = await db.prepare(`
    SELECT a.id, a.booking_ref, a.appointment_date, a.appointment_time, a.booking_type, a.appointment_source, a.status, a.consultation_fee,
           p.id as patient_id, p.full_name as patient_name, p.phone_number as patient_phone, p.schid,
           d.full_name as doctor_name, d.id as doctor_id, qe.token_number, qe.queue_status,
           (SELECT pr.id FROM payment_records pr WHERE pr.appointment_id = a.id LIMIT 1) as payment_id
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctor_profiles d ON d.id = a.doctor_id
    LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
    WHERE a.clinic_id = ? AND a.appointment_date = ? ${branchId ? 'AND a.branch_id = ?' : ''}
    ORDER BY COALESCE(qe.token_sequence, 9999) ASC, a.appointment_time ASC
  `).all(...(branchId ? [req.clinicId, today, branchId] : [req.clinicId, today]));

  const todayCollections = await db.prepare(`
    SELECT payment_method, COALESCE(SUM(amount), 0) as total, COUNT(*) as count
    FROM payment_records
    WHERE clinic_id = ? AND payment_status = 'COMPLETED' AND created_at >= ? AND created_at <= ?
    GROUP BY payment_method
  `).all(req.clinicId, dayStart, dayEnd);

  return ok(res, {
    doctors,
    today_appointments: todayAppointments,
    today_collections: todayCollections,
  });
});

router.get('/clinic/dashboard/doctor', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  let doctor = req.query.doctor_id
    ? await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(req.query.doctor_id, req.clinicId)
    : await db.prepare('SELECT * FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId);
  if (!doctor) {
    doctor = await db.prepare('SELECT * FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId);
  }
  if (!doctor) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor profile not found');

  const today = todayDateStr();
  const session = await getOrCreateSession(db, req.clinicId, doctor.primary_branch_id, doctor.id, today);
  const queue = await computeSessionIntelligence(db, session.id);
  const completedCount = queue.entries.filter((e) => e.queue_status === 'COMPLETED').length;
  const pendingDrafts = (await db.prepare("SELECT COUNT(*) as c FROM prescriptions WHERE doctor_id = ? AND status = 'DRAFT'").get(doctor.id)).c;
  const teleRooms = await db.prepare("SELECT tr.*, p.full_name as patient_name FROM teleconsultation_rooms tr JOIN patients p ON p.id = tr.patient_id WHERE tr.doctor_id = ? AND tr.status != 'COMPLETED'").all(doctor.id);

  return ok(res, {
    doctor,
    queue,
    kpis: {
      waiting_count: queue.waiting_count,
      completed_today: completedCount,
      avg_consultation_minutes: queue.avg_consultation_minutes,
      pending_rx_drafts: pendingDrafts,
      active_teleconsults: teleRooms.length,
    },
    teleconsultation_rooms: teleRooms,
  });
});

// --- CLINIC PROFILE & BRANDING ---
router.get('/clinic/profile', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const clinic = await db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId);
  const billing = await db.prepare('SELECT * FROM billing_profiles WHERE clinic_id = ?').get(req.clinicId);
  return ok(res, { clinic, billing_profile: billing });
});

router.patch('/clinic/profile', requireTenant('clinic.update'), async (req, res) => {
  const db = getDb();
  const { name, phone, email, address, city, state, postal_code, website, brand_color, rx_header_note, logo_url } = req.body || {};
  await db.prepare(`
    UPDATE clinics SET
      name = COALESCE(?, name), phone = COALESCE(?, phone), email = COALESCE(?, email),
      address = COALESCE(?, address), city = COALESCE(?, city), state = COALESCE(?, state),
      postal_code = COALESCE(?, postal_code), website = COALESCE(?, website),
      brand_color = COALESCE(?, brand_color), rx_header_note = COALESCE(?, rx_header_note),
      logo_url = COALESCE(?, logo_url), updated_at = ?
    WHERE id = ?
  `).run(name || null, phone || null, email || null, address || null, city || null, state || null, postal_code || null, website || null, brand_color || null, rx_header_note || null, logo_url || null, nowIso(), req.clinicId);
  return ok(res, await db.prepare('SELECT * FROM clinics WHERE id = ?').get(req.clinicId));
});

// --- BRANCHES, DOCTORS & STAFF ---
router.get('/clinics/:clinicId/branches', requireTenant('branch.view'), async (req, res) => {
  const db = getDb();
  const branches = await db.prepare('SELECT * FROM clinic_branches WHERE clinic_id = ? ORDER BY is_main_branch DESC, name ASC').all(req.clinicId);
  const withSchedules = [];
  for (const b of branches) {
    const schedules = await db.prepare('SELECT * FROM clinic_branch_schedules WHERE branch_id = ? ORDER BY day_of_week ASC').all(b.id);
    withSchedules.push({ ...b, schedules });
  }
  return ok(res, withSchedules);
});

router.post('/clinics/:clinicId/branches', requireTenant('branch.manage'), async (req, res) => {
  const check = await checkPlanEntitlement(req.clinicId, { resource: 'branches' });
  if (!check.allowed) return fail(res, 403, check.code, check.message);

  const { name, phone, email, address, city, state, postal_code, latitude, longitude } = req.body || {};
  if (!name || !address || !city) return fail(res, 400, 'VALIDATION_ERROR', 'Branch name, address, and city required');

  const db = getDb();
  const bid = uuid();
  const now = nowIso();
  await db.prepare(`
    INSERT INTO clinic_branches (id, clinic_id, name, is_main_branch, phone, email, address, city, state, postal_code, latitude, longitude, created_at)
    VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(bid, req.clinicId, name, phone || '', email || '', address, city, state || 'Karnataka', postal_code || '560001', latitude || 12.9716, longitude || 77.5946, now);

  for (let d = 0; d < 7; d++) {
    await db.prepare("INSERT INTO clinic_branch_schedules (id, branch_id, day_of_week, opening_time, closing_time, break_start_time, break_end_time, is_closed) VALUES (?, ?, ?, '09:00', '20:00', '13:30', '14:30', ?)")
      .run(uuid(), bid, d, d === 6 ? 1 : 0);
  }
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'BRANCH_CREATED', resourceType: 'BRANCH', resourceId: bid, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM clinic_branches WHERE id = ?').get(bid), undefined, 201);
});

router.patch('/clinics/:clinicId/branches/:bId', requireTenant('branch.manage'), async (req, res) => {
  const db = getDb();
  const { name, phone, email, address, city, state, postal_code, operating_status, is_active } = req.body || {};
  await db.prepare(`
    UPDATE clinic_branches SET
      name = COALESCE(?, name), phone = COALESCE(?, phone), email = COALESCE(?, email),
      address = COALESCE(?, address), city = COALESCE(?, city), state = COALESCE(?, state),
      postal_code = COALESCE(?, postal_code), operating_status = COALESCE(?, operating_status),
      is_active = COALESCE(?, is_active)
    WHERE id = ? AND clinic_id = ?
  `).run(name || null, phone || null, email || null, address || null, city || null, state || null, postal_code || null, operating_status || null, typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null, req.params.bId, req.clinicId);
  const updated = await db.prepare('SELECT * FROM clinic_branches WHERE id = ? AND clinic_id = ?').get(req.params.bId, req.clinicId);
  if (!updated) return fail(res, 404, 'BRANCH_NOT_FOUND', 'Branch not found');
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'BRANCH_UPDATED', resourceType: 'BRANCH', resourceId: req.params.bId, ip: req.ip });
  return ok(res, updated);
});

router.put('/clinics/:clinicId/branches/:bId/schedules', requireTenant('schedule.manage'), async (req, res) => {
  const { schedules } = req.body || {};
  if (!Array.isArray(schedules)) return fail(res, 400, 'VALIDATION_ERROR', 'schedules array required');
  const db = getDb();
  const branch = await db.prepare('SELECT id FROM clinic_branches WHERE id = ? AND clinic_id = ?').get(req.params.bId, req.clinicId);
  if (!branch) return fail(res, 404, 'BRANCH_NOT_FOUND', 'Branch not found');
  for (const s of schedules) {
    await db.prepare(`
      INSERT INTO clinic_branch_schedules (id, branch_id, day_of_week, opening_time, closing_time, break_start_time, break_end_time, is_closed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(branch_id, day_of_week) DO UPDATE SET
        opening_time = excluded.opening_time, closing_time = excluded.closing_time,
        break_start_time = excluded.break_start_time, break_end_time = excluded.break_end_time, is_closed = excluded.is_closed
    `).run(uuid(), req.params.bId, s.day_of_week, s.opening_time, s.closing_time, s.break_start_time || null, s.break_end_time || null, s.is_closed ? 1 : 0);
  }
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'BRANCH_SCHEDULES_UPDATED', resourceType: 'BRANCH', resourceId: req.params.bId, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM clinic_branch_schedules WHERE branch_id = ? ORDER BY day_of_week ASC').all(req.params.bId));
});

router.get('/clinics/:clinicId/doctors', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const docs = await db.prepare(`
    SELECT d.*, cb.name as branch_name, u.phone_number, u.email
    FROM doctor_profiles d
    LEFT JOIN clinic_branches cb ON cb.id = d.primary_branch_id
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.clinic_id = ?
    ORDER BY d.full_name ASC
  `).all(req.clinicId);
  const out = [];
  for (const d of docs) {
    const schedules = await db.prepare('SELECT * FROM doctor_schedules WHERE doctor_profile_id = ? ORDER BY day_of_week ASC').all(d.id);
    out.push({ ...d, schedules });
  }
  return ok(res, out);
});

router.post('/clinics/:clinicId/doctors', requireTenant('doctor.onboard'), async (req, res) => {
  const check = await checkPlanEntitlement(req.clinicId, { resource: 'doctors' });
  if (!check.allowed) return fail(res, 403, check.code, check.message);

  const { full_name, phone_number, email, qualification, specialty, medical_registration_number, registration_council, experience_years, consultation_fee, teleconsult_fee, consultation_duration_minutes, primary_branch_id } = req.body || {};
  if (!full_name || !phone_number || !medical_registration_number) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Doctor name, phone number, and medical registration number are required');
  }

  const db = getDb();
  const phone = sanitizePhone(phone_number);
  const now = nowIso();
  const docId = await withTransaction(async (tx) => {
    let user = await tx.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
    if (!user) {
      const uid = uuid();
      const initialPassword = env.IS_DEMO_ENV ? 'SmartClinic@2026' : `${crypto.randomBytes(12).toString('base64url')}!1Aa`;
      await tx.prepare("INSERT INTO users (id, phone_number, email, password_hash, full_name, role, dpdp_consent_accepted, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'DOCTOR', 1, ?, ?)")
        .run(uid, phone, email || null, bcrypt.hashSync(initialPassword, 10), full_name, now, now);
      user = await tx.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    }

    const branchId = primary_branch_id || (await tx.prepare('SELECT id FROM clinic_branches WHERE clinic_id = ? LIMIT 1').get(req.clinicId))?.id;
    await tx.prepare("INSERT OR IGNORE INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at) VALUES (?, ?, ?, 'role_doctor', ?, 'ACTIVE', ?)")
      .run(uuid(), req.clinicId, user.id, branchId, now);

    const did = uuid();
    await tx.prepare(`
      INSERT INTO doctor_profiles (id, user_id, clinic_id, primary_branch_id, full_name, qualification, specialty, medical_registration_number, registration_council, experience_years, consultation_fee, teleconsult_fee, consultation_duration_minutes, verification_status, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 1, ?)
    `).run(did, user.id, req.clinicId, branchId, full_name, qualification || 'MBBS, MD', specialty || 'General Physician', medical_registration_number, registration_council || 'State Medical Council', experience_years || 5, consultation_fee || 500, teleconsult_fee || 400, consultation_duration_minutes || 15, now);

    await tx.prepare('INSERT INTO queue_policies (id, clinic_id, branch_id, doctor_id, avg_consultation_minutes) VALUES (?, ?, ?, ?, ?)')
      .run(uuid(), req.clinicId, branchId, did, consultation_duration_minutes || 15);
    for (let day = 0; day < 7; day++) {
      await tx.prepare("INSERT INTO doctor_schedules (id, doctor_profile_id, branch_id, day_of_week, start_time, end_time, break_start_time, break_end_time, is_available) VALUES (?, ?, ?, ?, '09:00', '18:00', '13:30', '14:30', ?)")
        .run(uuid(), did, branchId, day, day === 6 ? 0 : 1);
    }
    return did;
  });

  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'DOCTOR_ONBOARDED', resourceType: 'DOCTOR', resourceId: docId, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM doctor_profiles WHERE id = ?').get(docId), undefined, 201);
});

router.patch('/clinics/:clinicId/doctors/:dId', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(req.params.dId, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  const isOwnerOrAdmin = ['CLINIC_OWNER', 'BRANCH_ADMIN', 'SUPER_ADMIN'].includes(req.tenantRole);
  const isSelfDoctor = doc.user_id === req.user.id;
  if (!isOwnerOrAdmin && !isSelfDoctor) {
    return fail(res, 403, 'PERMISSION_DENIED', 'Only clinic management or the doctor may modify doctor profile settings');
  }
  const { consultation_fee, teleconsult_fee, consultation_duration_minutes, is_available_now, bio, primary_branch_id, qualification, specialty, registration_council } = req.body || {};
  await db.prepare(`
    UPDATE doctor_profiles SET
      consultation_fee = COALESCE(?, consultation_fee),
      teleconsult_fee = COALESCE(?, teleconsult_fee),
      consultation_duration_minutes = COALESCE(?, consultation_duration_minutes),
      is_available_now = COALESCE(?, is_available_now),
      bio = COALESCE(?, bio),
      primary_branch_id = COALESCE(?, primary_branch_id),
      qualification = COALESCE(?, qualification),
      specialty = COALESCE(?, specialty),
      registration_council = COALESCE(?, registration_council)
    WHERE id = ? AND clinic_id = ?
  `).run(consultation_fee ?? null, teleconsult_fee ?? null, consultation_duration_minutes ?? null, typeof is_available_now === 'boolean' ? (is_available_now ? 1 : 0) : null, bio ?? null, primary_branch_id ?? null, qualification ?? null, specialty ?? null, registration_council ?? null, req.params.dId, req.clinicId);
  return ok(res, await db.prepare('SELECT * FROM doctor_profiles WHERE id = ?').get(req.params.dId));
});

router.put('/clinics/:clinicId/doctors/:dId/schedules', requireTenant('schedule.manage'), async (req, res) => {
  const { schedules } = req.body || {};
  if (!Array.isArray(schedules)) return fail(res, 400, 'VALIDATION_ERROR', 'schedules array required');
  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(req.params.dId, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

  await db.prepare('DELETE FROM doctor_schedules WHERE doctor_profile_id = ?').run(doc.id);
  for (const s of schedules) {
    await db.prepare('INSERT INTO doctor_schedules (id, doctor_profile_id, branch_id, day_of_week, start_time, end_time, break_start_time, break_end_time, is_available) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uuid(), doc.id, s.branch_id || doc.primary_branch_id, s.day_of_week, s.start_time, s.end_time, s.break_start_time || null, s.break_end_time || null, s.is_available ? 1 : 0);
  }
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'DOCTOR_SCHEDULES_UPDATED', resourceType: 'DOCTOR', resourceId: doc.id, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM doctor_schedules WHERE doctor_profile_id = ? ORDER BY day_of_week ASC').all(doc.id));
});

router.get('/clinics/:clinicId/doctors/:dId/credentials', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const doc = await db.prepare('SELECT id FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(req.params.dId, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  return ok(res, await db.prepare('SELECT *, credential_type AS document_type FROM doctor_credentials WHERE doctor_profile_id = ? ORDER BY created_at DESC').all(doc.id));
});

router.post('/clinics/:clinicId/doctors/:dId/credentials', requireTenant('doctor.onboard'), upload.single('file'), async (req, res) => {
  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(req.params.dId, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  if (req.file) {
    const uv = validateUploadFile(req.file, 10 * 1024 * 1024);
    if (!uv.valid) return fail(res, 400, uv.code || 'INVALID_FILE_TYPE', uv.message);
  }
  const { credential_type, document_type, file_name } = req.body || {};
  const cleanName = path.basename(req.file?.originalname || file_name || 'medical_registration.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const dir = path.join(env.STORAGE_DIR, 'documents', `doctor_${doc.id}`);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fullPath = path.join(dir, `${uuid()}_${cleanName}`);
  const buf = req.file?.buffer || Buffer.from(`%PDF-1.4\n% Doctor Credential: ${cleanName}\n`, 'utf8');
  fs.writeFileSync(fullPath, buf);

  const cid = uuid();
  await db.prepare(`
    INSERT INTO doctor_credentials (id, doctor_profile_id, credential_type, file_name, storage_path, file_size, mime_type, verification_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
  `).run(
    cid,
    doc.id,
    (credential_type || document_type || 'MEDICAL_COUNCIL_CERTIFICATE').toUpperCase(),
    cleanName,
    fullPath,
    req.file?.size ?? buf.length,
    req.file?.mimetype || 'application/pdf',
    nowIso()
  );
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'DOCTOR_CREDENTIAL_UPLOADED', resourceType: 'DOCTOR', resourceId: doc.id, ip: req.ip });
  return ok(res, await db.prepare('SELECT *, credential_type AS document_type FROM doctor_credentials WHERE id = ?').get(cid), undefined, 201);
});

router.get('/clinics/:clinicId/members', requireTenant('staff.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT cm.id, cm.clinic_id, cm.user_id, cm.branch_id, cm.status, cm.custom_permissions_json, cm.created_at,
           u.full_name, u.email, u.phone_number, r.name as role_name, cb.name as branch_name
    FROM clinic_memberships cm
    JOIN users u ON u.id = cm.user_id
    JOIN roles r ON r.id = cm.role_id
    LEFT JOIN clinic_branches cb ON cb.id = cm.branch_id
    WHERE cm.clinic_id = ?
    ORDER BY cm.created_at DESC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.post('/clinics/:clinicId/members', requireTenant('staff.manage'), async (req, res) => {
  const check = await checkPlanEntitlement(req.clinicId, { resource: 'staff' });
  if (!check.allowed) return fail(res, 403, check.code, check.message);

  const { full_name, phone_number, email, role_name, branch_id } = req.body || {};
  if (!full_name || !phone_number) return fail(res, 400, 'VALIDATION_ERROR', 'Name and phone required');
  const db = getDb();
  const phone = sanitizePhone(phone_number);
  const now = nowIso();
  const requestedRole = role_name || 'RECEPTIONIST';
  if (!CLINIC_STAFF_ROLES.has(requestedRole)) return fail(res, 400, 'INVALID_ROLE', 'Invalid staff role');
  const roleRow = await db.prepare('SELECT * FROM roles WHERE name = ?').get(requestedRole);
  if (!roleRow) return fail(res, 400, 'INVALID_ROLE', 'Invalid staff role');

  let user = await db.prepare('SELECT * FROM users WHERE phone_number = ?').get(phone);
  if (!user) {
    const uid = uuid();
    const initialPassword = env.IS_DEMO_ENV ? 'SmartClinic@2026' : `${crypto.randomBytes(12).toString('base64url')}!1Aa`;
    await db.prepare('INSERT INTO users (id, phone_number, email, password_hash, full_name, role, dpdp_consent_accepted, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
      .run(uid, phone, email || null, bcrypt.hashSync(initialPassword, 10), full_name, roleRow.name, now, now);
    user = await db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  }
  const mid = uuid();
  await db.prepare(`
    INSERT INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)
    ON CONFLICT (clinic_id, user_id, role_id) DO UPDATE SET branch_id = excluded.branch_id, status = 'ACTIVE'
  `).run(mid, req.clinicId, user.id, roleRow.id, branch_id || null, now);

  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'STAFF_MEMBER_ADDED', resourceType: 'STAFF', resourceId: mid, ip: req.ip });
  return ok(res, { id: mid, user_id: user.id, full_name: user.full_name, role_name: roleRow.name }, undefined, 201);
});

router.patch('/clinics/:clinicId/members/:mId', requireTenant('staff.manage'), async (req, res) => {
  const db = getDb();
  const { status, custom_permissions, branch_id } = req.body || {};
  await db.prepare(`
    UPDATE clinic_memberships SET
      status = COALESCE(?, status),
      branch_id = COALESCE(?, branch_id),
      custom_permissions_json = COALESCE(?, custom_permissions_json)
    WHERE id = ? AND clinic_id = ?
  `).run(status || null, branch_id || null, custom_permissions ? JSON.stringify(custom_permissions) : null, req.params.mId, req.clinicId);
  const member = await db.prepare('SELECT * FROM clinic_memberships WHERE id = ? AND clinic_id = ?').get(req.params.mId, req.clinicId);
  if (!member) return fail(res, 404, 'MEMBER_NOT_FOUND', 'Staff member not found');
  return ok(res, member);
});

// --- PATIENTS (STRICT RECEPTIONIST PHI PROTECTION) ---
router.get('/clinic/patients', requireTenant('patient.view'), async (req, res) => {
  const db = getDb();
  const q = `%${(req.query.query || '').trim()}%`;
  const maskPhi = req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN';
  const rows = await db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.id) as visit_count,
      (SELECT MAX(appointment_date) FROM appointments a WHERE a.patient_id = p.id) as last_visit_date
    FROM patients p
    WHERE p.clinic_id = ? AND (p.full_name LIKE ? OR p.phone_number LIKE ? OR p.schid LIKE ?)
    ORDER BY p.created_at DESC
  `).all(req.clinicId, q, q, q);

  const sanitized = rows.map((p) => {
    if (!maskPhi) return p;
    const { chronic_conditions, allergies, past_medical_history, ...demographicsOnly } = p;
    return { ...demographicsOnly, clinical_fields_restricted: true };
  });
  return ok(res, sanitized);
});

router.post('/clinic/patients', requireTenant('patient.create'), async (req, res) => {
  const { full_name, phone_number, email, gender, date_of_birth, age, blood_group, address, city, emergency_contact_name, emergency_contact_phone } = req.body || {};
  if (!full_name || !phone_number) return fail(res, 400, 'VALIDATION_ERROR', 'Patient full name and mobile number are required');
  const db = getDb();
  const phone = sanitizePhone(phone_number);
  const dup = await db.prepare('SELECT id FROM patients WHERE clinic_id = ? AND phone_number = ?').get(req.clinicId, phone);
  if (dup) return fail(res, 409, 'PATIENT_EXISTS', 'Patient with this mobile number is already registered in this clinic');

  const id = uuid();
  await db.prepare(`
    INSERT INTO patients (id, clinic_id, schid, full_name, phone_number, email, gender, date_of_birth, age, blood_group, address, city, emergency_contact_name, emergency_contact_phone, registered_by_user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.clinicId, generateSchid(), full_name, phone, email || null, gender || 'Other', date_of_birth || null, age || null, blood_group || null, address || '', city || 'Bengaluru', emergency_contact_name || '', emergency_contact_phone || '', req.user.id, nowIso());

  return ok(res, await db.prepare('SELECT * FROM patients WHERE id = ?').get(id), undefined, 201);
});

router.patch('/clinic/patients/:id', requireTenant('patient.update'), async (req, res) => {
  const db = getDb();
  const existing = await db.prepare('SELECT * FROM patients WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!existing) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found');
  const { full_name, email, gender, date_of_birth, age, address, city, emergency_contact_name, emergency_contact_phone } = req.body || {};
  await db.prepare(`
    UPDATE patients SET
      full_name = COALESCE(?, full_name),
      email = COALESCE(?, email),
      gender = COALESCE(?, gender),
      date_of_birth = COALESCE(?, date_of_birth),
      age = COALESCE(?, age),
      address = COALESCE(?, address),
      city = COALESCE(?, city),
      emergency_contact_name = COALESCE(?, emergency_contact_name),
      emergency_contact_phone = COALESCE(?, emergency_contact_phone)
    WHERE id = ? AND clinic_id = ?
  `).run(full_name || null, email || null, gender || null, date_of_birth || null, age ?? null, address || null, city || null, emergency_contact_name || null, emergency_contact_phone || null, existing.id, req.clinicId);
  return ok(res, redactPatientForRole(req, await db.prepare('SELECT * FROM patients WHERE id = ?').get(existing.id)));
});

router.get('/clinic/patients/:id', requireTenant('patient.view'), async (req, res) => {
  const db = getDb();
  const patient = await db.prepare('SELECT * FROM patients WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!patient) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found');

  const visits = await db.prepare(`
    SELECT a.*, d.full_name as doctor_name, d.specialty
    FROM appointments a
    JOIN doctor_profiles d ON d.id = a.doctor_id
    WHERE a.patient_id = ? AND a.clinic_id = ?
    ORDER BY a.appointment_date DESC, a.created_at DESC
  `).all(patient.id, req.clinicId);

  if (req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN') {
    const { chronic_conditions, allergies, past_medical_history, ...demographicsOnly } = patient;
    const maskedVisits = visits.map(({ chief_complaint, ...rest }) => rest);
    return ok(res, { patient: { ...demographicsOnly, clinical_fields_restricted: true }, visits: maskedVisits, prescriptions: [], documents: [] });
  }

  const prescriptions = await db.prepare(`
    SELECT p.*, pv.diagnosis, pv.finalized_at, d.full_name as doctor_name
    FROM prescriptions p
    LEFT JOIN prescription_versions pv ON pv.id = p.current_version_id
    JOIN doctor_profiles d ON d.id = p.doctor_id
    WHERE p.patient_id = ? AND p.clinic_id = ?
    ORDER BY p.created_at DESC
  `).all(patient.id, req.clinicId);
  const documents = await db.prepare('SELECT * FROM medical_documents WHERE patient_id = ? AND clinic_id = ? ORDER BY created_at DESC').all(patient.id, req.clinicId);

  return ok(res, { patient, visits, prescriptions, documents });
});

router.get('/clinic/patients/:id/medical-summary', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const patient = await db.prepare('SELECT * FROM patients WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!patient) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found');
  const recentNotes = await db.prepare(`
    SELECT cn.*, a.appointment_date, d.full_name as doctor_name
    FROM consultation_notes cn
    JOIN appointments a ON a.id = cn.appointment_id
    JOIN doctor_profiles d ON d.id = cn.doctor_id
    WHERE cn.patient_id = ? AND cn.clinic_id = ?
    ORDER BY cn.updated_at DESC LIMIT 5
  `).all(patient.id, req.clinicId);
  return ok(res, {
    patient_id: patient.id,
    full_name: patient.full_name,
    schid: patient.schid,
    blood_group: patient.blood_group,
    allergies: patient.allergies,
    chronic_conditions: patient.chronic_conditions,
    past_medical_history: patient.past_medical_history,
    recent_consultations: recentNotes,
  });
});

// --- APPOINTMENTS, WALK-INS & QUEUE ---
router.get('/clinic/appointments', requireTenant('appointment.view'), async (req, res) => {
  const db = getDb();
  const date = req.query.date || '';
  const doctorId = req.query.doctor_id || '';
  const status = req.query.status || '';
  const branchScope = req.tenantRole === 'BRANCH_ADMIN' ? req.branchId : (req.query.branch_id || null);
  let sql = `
    SELECT a.*, p.full_name as patient_name, p.phone_number as patient_phone, p.schid,
           d.full_name as doctor_name, d.specialty, cb.name as branch_name,
           qe.token_number, qe.queue_status, qe.id as queue_entry_id,
           (SELECT id FROM payment_records pr WHERE pr.appointment_id = a.id LIMIT 1) as payment_id
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctor_profiles d ON d.id = a.doctor_id
    LEFT JOIN clinic_branches cb ON cb.id = a.branch_id
    LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
    WHERE a.clinic_id = ?
  `;
  const params = [req.clinicId];
  if (branchScope) { sql += ' AND a.branch_id = ?'; params.push(branchScope); }
  if (date) { sql += ' AND a.appointment_date = ?'; params.push(date); }
  if (doctorId) { sql += ' AND a.doctor_id = ?'; params.push(doctorId); }
  if (status) { sql += ' AND a.status = ?'; params.push(status); }
  sql += ' ORDER BY a.appointment_date DESC, COALESCE(qe.token_sequence, 9999) ASC, a.appointment_time ASC';
  const rows = await db.prepare(sql).all(...params);
  if (req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN') {
    return ok(res, rows.map(({ chief_complaint, ...rest }) => rest));
  }
  return ok(res, rows);
});

router.get('/clinic/appointments/:id', requireTenant('appointment.view'), async (req, res) => {
  const db = getDb();
  const appt = await db.prepare(`
    SELECT a.*, p.full_name as patient_name, p.phone_number as patient_phone, p.schid, p.gender, p.age,
           p.allergies, p.chronic_conditions, p.blood_group,
           d.full_name as doctor_name, d.specialty, d.medical_registration_number, cb.name as branch_name,
           qe.id as queue_entry_id, qe.token_number, qe.queue_status, qe.estimated_wait_minutes
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctor_profiles d ON d.id = a.doctor_id
    LEFT JOIN clinic_branches cb ON cb.id = a.branch_id
    LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
    WHERE a.id = ? AND a.clinic_id = ?
  `).get(req.params.id, req.clinicId);
  if (!appt) return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');

  if (req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN') {
    delete appt.allergies;
    delete appt.chronic_conditions;
    delete appt.chief_complaint;
  }

  const canViewClinical = !['RECEPTIONIST', 'BRANCH_ADMIN'].includes(req.tenantRole);
  const notes = canViewClinical
    ? await db.prepare('SELECT * FROM consultation_notes WHERE appointment_id = ?').get(appt.id)
    : null;
  const rx = canViewClinical
    ? await db.prepare('SELECT p.*, pv.diagnosis, pv.diagnosis_type, pv.advice_and_precautions, pv.follow_up_date, pv.document_checksum, pv.verification_token FROM prescriptions p LEFT JOIN prescription_versions pv ON pv.id = p.current_version_id WHERE p.appointment_id = ?').get(appt.id)
    : null;
  if (rx && rx.current_version_id) {
    rx.medications = await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(rx.current_version_id);
  }
  const payment = await db.prepare('SELECT * FROM payment_records WHERE appointment_id = ?').get(appt.id);
  const teleRoom = await db.prepare('SELECT * FROM teleconsultation_rooms WHERE appointment_id = ?').get(appt.id);
  if (teleRoom) {
    delete teleRoom.doctor_token;
    delete teleRoom.patient_token;
  }

  return ok(res, { appointment: appt, notes, prescription: rx, payment, teleconsultation_room: teleRoom });
});

router.post('/clinic/appointments', requireTenant('appointment.create'), async (req, res) => {
  const check = await checkPlanEntitlement(req.clinicId, { resource: 'monthly_appointments' });
  if (!check.allowed) return fail(res, 403, check.code, check.message);

  const { patient_id, doctor_id, branch_id, appointment_date, appointment_time, booking_type, is_teleconsultation, chief_complaint } = req.body || {};
  if (!patient_id || !doctor_id || !appointment_date) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id, doctor_id, and appointment_date required');

  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  if (branch_id && !(await db.prepare('SELECT id FROM clinic_branches WHERE id = ? AND clinic_id = ?').get(branch_id, req.clinicId))) {
    return fail(res, 404, 'BRANCH_NOT_FOUND', 'Branch not found');
  }

  if (appointment_time) {
    const clash = await db.prepare(`
      SELECT id FROM appointments
      WHERE clinic_id = ? AND doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ('CANCELLED','NO_SHOW')
    `).get(req.clinicId, doctor_id, appointment_date, appointment_time);
    if (clash) return fail(res, 409, 'SLOT_CONFLICT', 'Selected time slot is already booked');
  }

  const apptId = uuid();
  const ref = `APT-${todayDateStr().slice(0, 4)}-${crypto.randomInt(1000, 9999)}-${apptId.slice(0, 4)}`;
  const useBranch = branch_id || doc.primary_branch_id;
  try {
    await db.prepare(`
      INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, appointment_date, appointment_time, booking_type, appointment_source, is_teleconsultation, status, consultation_fee, chief_complaint, created_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ONLINE', ?, 'CONFIRMED', ?, ?, ?, ?)
    `).run(apptId, ref, req.clinicId, useBranch, doctor_id, patient_id, appointment_date, appointment_time || null, booking_type || 'FIXED_SLOT', is_teleconsultation ? 1 : 0, is_teleconsultation ? doc.teleconsult_fee : doc.consultation_fee, chief_complaint || '', req.user.id, nowIso());
  } catch (err) {
    if (err?.code === '23505' || /UNIQUE/i.test(err?.message || '')) {
      return fail(res, 409, 'SLOT_CONFLICT', 'Selected time slot is already booked');
    }
    throw err;
  }

  return ok(res, await db.prepare('SELECT * FROM appointments WHERE id = ?').get(apptId), undefined, 201);
});

router.patch('/clinic/appointments/:id', requireTenant('appointment.update'), async (req, res) => {
  const { appointment_date, appointment_time, doctor_id } = req.body || {};
  const db = getDb();
  const appt = await db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
  if (CLOSED_APPOINTMENT_STATES.includes(appt.status)) {
    return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot reschedule a ${appt.status} appointment`);
  }
  if (doctor_id && !(await db.prepare('SELECT id FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, req.clinicId))) {
    return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  }

  const targetDate = appointment_date || appt.appointment_date;
  const targetTime = appointment_time || appt.appointment_time;
  const targetDoc = doctor_id || appt.doctor_id;

  if (targetTime) {
    const clash = await db.prepare("SELECT id FROM appointments WHERE id != ? AND doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(appt.id, targetDoc, targetDate, targetTime);
    if (clash) return fail(res, 409, 'SLOT_CONFLICT', 'New slot is already booked');
  }

  try {
    await db.prepare('UPDATE appointments SET appointment_date = ?, appointment_time = ?, doctor_id = ? WHERE id = ?')
      .run(targetDate, targetTime, targetDoc, appt.id);
  } catch (err) {
    if (err?.code === '23505' || /UNIQUE/i.test(err?.message || '')) {
      return fail(res, 409, 'SLOT_CONFLICT', 'New slot is already booked');
    }
    throw err;
  }
  return ok(res, await db.prepare('SELECT * FROM appointments WHERE id = ?').get(appt.id));
});

router.post('/clinic/appointments/:id/check-in', requireTenant('appointment.update'), async (req, res) => {
  const check = await checkPlanEntitlement(req.clinicId, {});
  if (!check.allowed) return fail(res, 403, check.code, check.message);
  const db = getDb();
  const appt = await db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
  if (CLOSED_APPOINTMENT_STATES.includes(appt.status)) {
    return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot check in a ${appt.status} appointment`);
  }
  const now = nowIso();

  const result = await withTransaction(async (tx) => {
    await tx.prepare("UPDATE appointments SET status = 'CHECKED_IN', checked_in_at = ? WHERE id = ?").run(now, appt.id);
    let entry = await tx.prepare('SELECT * FROM queue_entries WHERE appointment_id = ?').get(appt.id);
    if (!entry) {
      const session = await getOrCreateSession(tx, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.appointment_date);
      const tok = await issueNextToken(tx, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.appointment_date, 'A');
      const eid = uuid();
      await tx.prepare(`
        INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', 'CHECKED_IN', 15, ?)
      `).run(eid, session.id, appt.clinic_id, appt.branch_id, appt.doctor_id, appt.id, appt.patient_id, tok.token_number, tok.token_sequence, appt.booking_type, now);
      entry = await tx.prepare('SELECT * FROM queue_entries WHERE id = ?').get(eid);
    } else {
      await tx.prepare("UPDATE queue_entries SET journey_stage = 'CHECKED_IN' WHERE id = ?").run(entry.id);
      entry = await tx.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entry.id);
    }
    return entry;
  });

  await broadcastQueueUpdate(appt.clinic_id, appt.doctor_id, 'queue.patient_joined', { token_number: result.token_number });
  return ok(res, result);
});

router.post('/clinic/appointments/:id/cancel', requireTenant('appointment.update'), async (req, res) => {
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) return fail(res, 400, 'REASON_REQUIRED', 'Cancellation reason required');
  const db = getDb();
  const appt = await db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');

  if (CLOSED_APPOINTMENT_STATES.includes(appt.status)) {
    return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot cancel a ${appt.status} appointment`);
  }

  await db.prepare("UPDATE appointments SET status = 'CANCELLED', cancellation_reason = ? WHERE id = ?").run(reason, appt.id);
  const entry = await db.prepare('SELECT * FROM queue_entries WHERE appointment_id = ?').get(appt.id);
  if (entry && !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(entry.queue_status)) {
    await db.prepare("UPDATE queue_entries SET queue_status = 'CANCELLED', journey_stage = 'APPOINTMENT_CANCELLED', cancelled_at = ? WHERE id = ?").run(nowIso(), entry.id);
    await broadcastQueueUpdate(appt.clinic_id, appt.doctor_id, 'queue.patient_cancelled', { token_number: entry.token_number });
  }
  return ok(res, await db.prepare('SELECT * FROM appointments WHERE id = ?').get(appt.id));
});

async function handleWalkIn(req, res) {
  const check = await checkPlanEntitlement(req.clinicId, { resource: 'monthly_appointments' });
  if (!check.allowed) return fail(res, 403, check.code, check.message);

  const { full_name, phone_number, gender, age, doctor_id, branch_id, chief_complaint, collect_payment, payment_method, payment_reference, amount } = req.body || {};
  if (!full_name || !phone_number || !doctor_id) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Patient name, phone number, and doctor are required');
  }

  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

  const phone = sanitizePhone(phone_number);
  const today = todayDateStr();
  const now = nowIso();
  const useBranch = branch_id || doc.primary_branch_id;
  const policy = await db.prepare('SELECT * FROM queue_policies WHERE clinic_id = ? AND doctor_id = ? LIMIT 1').get(req.clinicId, doctor_id);
  if (policy && policy.allow_walk_ins === 0) {
    return fail(res, 403, 'WALK_INS_DISABLED', 'Walk-in registration is disabled in doctor queue policy');
  }
  if (policy && policy.max_daily_capacity) {
    const todayTotal = (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND doctor_id = ? AND appointment_date = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(req.clinicId, doctor_id, today)).c;
    if (todayTotal >= policy.max_daily_capacity) {
      return fail(res, 409, 'DAILY_CAPACITY_REACHED', `Doctor daily OPD capacity (${policy.max_daily_capacity}) reached`);
    }
  }
  const payableFee = amount !== undefined && Number(amount) >= 0 ? Number(amount) : doc.consultation_fee;

  const result = await withTransaction(async (tx) => {
    let patient = await tx.prepare('SELECT * FROM patients WHERE clinic_id = ? AND phone_number = ?').get(req.clinicId, phone);
    if (!patient) {
      const pid = uuid();
      await tx.prepare('INSERT INTO patients (id, clinic_id, schid, full_name, phone_number, gender, age, registered_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(pid, req.clinicId, generateSchid(), full_name, phone, gender || 'Other', age || null, req.user.id, now);
      patient = await tx.prepare('SELECT * FROM patients WHERE id = ?').get(pid);
    }

    const apptId = uuid();
    const ref = `WLK-${today.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(100, 999)}-${apptId.slice(0, 4)}`;
    await tx.prepare(`
      INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, appointment_date, booking_type, appointment_source, status, consultation_fee, chief_complaint, checked_in_at, created_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'WALK_IN', 'WALK_IN', 'CHECKED_IN', ?, ?, ?, ?, ?)
    `).run(apptId, ref, req.clinicId, useBranch, doctor_id, patient.id, today, doc.consultation_fee, chief_complaint || 'Walk-in OPD Consultation', now, req.user.id, now);

    const session = await getOrCreateSession(tx, req.clinicId, useBranch, doctor_id, today);
    const tok = await issueNextToken(tx, req.clinicId, useBranch, doctor_id, today, 'A');
    const entryId = uuid();
    await tx.prepare(`
      INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'WALK_IN', 'WAITING', 'CHECKED_IN', 15, ?)
    `).run(entryId, session.id, req.clinicId, useBranch, doctor_id, apptId, patient.id, tok.token_number, tok.token_sequence, now);

    await tx.prepare("INSERT INTO queue_state_history (id, queue_entry_id, actor_user_id, from_status, to_status, reason, created_at) VALUES (?, ?, ?, null, 'WAITING', 'Walk-in registered', ?)")
      .run(uuid(), entryId, req.user.id, now);

    let receipt = null;
    if (collect_payment) {
      const payId = uuid();
      const rcpCount = (await tx.prepare('SELECT COUNT(*) as c FROM payment_records').get()).c + 1;
      const rcpNo = `RCP-${today.slice(0, 7).replace('-', '')}-${String(rcpCount).padStart(4, '0')}-${payId.slice(0, 12)}`;
      try {
        await tx.prepare(`
          INSERT INTO payment_records (id, clinic_id, patient_id, appointment_id, receipt_number, amount, payment_method, payment_status, payment_reference, notes, recorded_by_user_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, 'Walk-in OPD Fee', ?, ?)
        `).run(payId, req.clinicId, patient.id, apptId, rcpNo, payableFee, payment_method || 'CASH', payment_reference || null, req.user.id, now);
      } catch (err) {
        if (err?.code === '23505' || /UNIQUE/i.test(err?.message || '')) {
          const dupErr = new Error('A payment with this reference number has already been recorded');
          dupErr.status = 409;
          dupErr.code = 'DUPLICATE_PAYMENT_REFERENCE';
          throw dupErr;
        }
        throw err;
      }
      receipt = await tx.prepare('SELECT * FROM payment_records WHERE id = ?').get(payId);
    }

    return {
      patient,
      appointment: await tx.prepare('SELECT * FROM appointments WHERE id = ?').get(apptId),
      queue_entry: await tx.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entryId),
      receipt,
    };
  });

  await broadcastQueueUpdate(req.clinicId, doctor_id, 'queue.patient_joined', { token_number: result.queue_entry.token_number });
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'WALK_IN_REGISTERED', resourceType: 'QUEUE_ENTRY', resourceId: result.queue_entry.id, ip: req.ip });
  return ok(res, { ...result, patient: redactPatientForRole(req, result.patient) }, undefined, 201);
}

router.post('/clinic/queue/walk-in', requireTenant('appointment.create'), handleWalkIn);
router.post('/clinic/walk-ins', requireTenant('appointment.create'), handleWalkIn);

router.get('/clinic/queue/live', requireTenant('appointment.view'), async (req, res) => {
  const db = getDb();
  const today = req.query.date || todayDateStr();
  let doctorId = req.query.doctor_id;
  if (!doctorId) {
    let doc = null;
    if (req.user.role === 'DOCTOR') {
      doc = await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId);
    } else if (req.tenantRole === 'BRANCH_ADMIN' && req.branchId) {
      doc = await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? AND primary_branch_id = ? LIMIT 1').get(req.clinicId, req.branchId);
    }
    if (!doc) {
      doc = await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId);
    }
    doctorId = doc?.id;
  }
  if (!doctorId) return ok(res, { session: null, entries: [] });

  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ?').get(doctorId);
  const branchId = req.query.branch_id || doc.primary_branch_id;
  const session = await getOrCreateSession(db, req.clinicId, branchId, doctorId, today);
  const intel = await computeSessionIntelligence(db, session.id);

  if (req.tenantRole === 'RECEPTIONIST' || req.tenantRole === 'BRANCH_ADMIN') {
    intel.entries = intel.entries.map(({ allergies, chronic_conditions, chief_complaint, ...rest }) => rest);
  }
  return ok(res, { ...intel, doctor: doc });
});

router.post('/clinic/queue/call-next', requireTenant('queue.manage'), async (req, res) => {
  let { session_id, doctor_id } = req.body || {};
  const db = getDb();
  if (!session_id && !doctor_id) {
    if (req.user.role === 'DOCTOR') {
      doctor_id = (await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId))?.id;
    } else if (req.tenantRole === 'BRANCH_ADMIN' && req.branchId) {
      doctor_id = (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? AND primary_branch_id = ? LIMIT 1').get(req.clinicId, req.branchId))?.id;
    }
    if (!doctor_id) {
      doctor_id = (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId))?.id;
    }
  }
  const session = session_id
    ? await db.prepare('SELECT * FROM queue_sessions WHERE id = ? AND clinic_id = ?').get(session_id, req.clinicId)
    : await db.prepare('SELECT * FROM queue_sessions WHERE clinic_id = ? AND doctor_id = ? AND session_date = ?').get(req.clinicId, doctor_id, todayDateStr());

  if (!session) return fail(res, 404, 'SESSION_NOT_FOUND', 'Active queue session not found');
  if (session.is_paused) return fail(res, 400, 'QUEUE_PAUSED', 'Resume the queue session before calling the next token');

  const nextEntry = await db.prepare(`
    SELECT * FROM queue_entries
    WHERE session_id = ? AND queue_status = 'WAITING'
    ORDER BY priority_flag DESC, token_sequence ASC LIMIT 1
  `).get(session.id);

  if (!nextEntry) return fail(res, 404, 'QUEUE_EMPTY', 'No waiting patients remaining in queue');

  const result = await transitionQueueEntry({ entryId: nextEntry.id, toStatus: 'CALLED', actor: req.user, clinicId: req.clinicId, reason: 'Called next in OPD queue' });
  await broadcastQueueUpdate(session.clinic_id, session.doctor_id, 'queue.patient_called', { token_number: result.entry.token_number });
  return ok(res, result.entry);
});

router.post('/clinic/queue/entries/:id/call-next', requireTenant('queue.manage'), async (req, res) => {
  const db = getDb();
  const target = await db.prepare('SELECT * FROM queue_entries WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!target) return fail(res, 404, 'NOT_FOUND', 'Queue entry not found');
  const session = await db.prepare('SELECT * FROM queue_sessions WHERE id = ?').get(target.session_id);
  if (session?.is_paused) return fail(res, 400, 'QUEUE_PAUSED', 'Resume the queue session before calling the next token');
  try {
    let callTarget = target;
    if (target.queue_status !== 'WAITING') {
      callTarget = await db.prepare("SELECT * FROM queue_entries WHERE session_id = ? AND queue_status = 'WAITING' ORDER BY priority_flag DESC, token_sequence ASC LIMIT 1").get(target.session_id);
      if (!callTarget) return fail(res, 404, 'QUEUE_EMPTY', 'No waiting patients remaining in queue');
    }
    const result = await transitionQueueEntry({ entryId: callTarget.id, toStatus: 'CALLED', actor: req.user, clinicId: req.clinicId, reason: 'Called from branch/clinic desk' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_called', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/start', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({
      entryId: req.params.id,
      toStatus: 'IN_CONSULTATION',
      actor: req.user,
      clinicId: req.clinicId,
      reason: 'Doctor started consultation',
      roleCheck: (role) => ['DOCTOR', 'CLINIC_OWNER', 'SUPER_ADMIN'].includes(role),
    });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.consultation_started', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/complete', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({
      entryId: req.params.id,
      toStatus: 'COMPLETED',
      actor: req.user,
      clinicId: req.clinicId,
      reason: 'Consultation completed',
      roleCheck: (role) => ['DOCTOR', 'CLINIC_OWNER', 'SUPER_ADMIN'].includes(role),
    });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.consultation_completed', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/skip', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'SKIPPED', actor: req.user, clinicId: req.clinicId, reason: req.body?.reason || 'Patient did not respond' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_skipped', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/recall', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'CALLED', actor: req.user, clinicId: req.clinicId, reason: 'Recalled skipped token' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_called', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/hold', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'ON_HOLD', actor: req.user, clinicId: req.clinicId, reason: req.body?.reason || 'Sent for lab/vitals check' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_on_hold', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/resume', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'WAITING', actor: req.user, clinicId: req.clinicId, reason: 'Resumed to waiting queue' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_resumed', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/cancel', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'CANCELLED', actor: req.user, clinicId: req.clinicId, reason: req.body?.reason || 'Cancelled at clinic' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_cancelled', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.post('/clinic/queue/entries/:id/no-show', requireTenant('queue.manage'), async (req, res) => {
  try {
    const result = await transitionQueueEntry({ entryId: req.params.id, toStatus: 'NO_SHOW', actor: req.user, clinicId: req.clinicId, reason: req.body?.reason || 'Marked no-show at clinic desk' });
    await broadcastQueueUpdate(result.entry.clinic_id, result.entry.doctor_id, 'queue.patient_no_show', { token_number: result.entry.token_number });
    return ok(res, result.entry);
  } catch (err) {
    return fail(res, err.status || 400, 'QUEUE_ACTION_FAILED', err.message);
  }
});

router.get('/clinic/queue/policies', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT qp.*, d.full_name as doctor_name, d.specialty, d.consultation_fee, d.teleconsult_fee
    FROM queue_policies qp
    JOIN doctor_profiles d ON d.id = qp.doctor_id
    WHERE qp.clinic_id = ?
    ORDER BY d.full_name ASC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.put('/clinic/queue/policies', requireTenant('schedule.manage'), async (req, res) => {
  const { doctor_id, allow_live_queue, allow_walk_ins, max_daily_capacity, avg_consultation_minutes, grace_period_minutes, walk_in_ratio_pct, slot_ratio_pct, patient_convenience_fee_inr } = req.body || {};
  if (!doctor_id) return fail(res, 400, 'VALIDATION_ERROR', 'doctor_id required');
  const db = getDb();
  const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, req.clinicId);
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  const walkPct = walk_in_ratio_pct !== undefined ? Math.min(100, Math.max(0, Number(walk_in_ratio_pct))) : 40;
  const slotPct = slot_ratio_pct !== undefined ? Math.min(100, Math.max(0, Number(slot_ratio_pct))) : (100 - walkPct);
  await db.prepare(`
    INSERT INTO queue_policies (id, clinic_id, branch_id, doctor_id, allow_live_queue, allow_walk_ins, max_daily_capacity, avg_consultation_minutes, grace_period_minutes, walk_in_ratio_pct, slot_ratio_pct, patient_convenience_fee_inr)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(clinic_id, branch_id, doctor_id) DO UPDATE SET
      allow_live_queue = excluded.allow_live_queue,
      allow_walk_ins = excluded.allow_walk_ins,
      max_daily_capacity = excluded.max_daily_capacity,
      avg_consultation_minutes = excluded.avg_consultation_minutes,
      grace_period_minutes = excluded.grace_period_minutes,
      walk_in_ratio_pct = excluded.walk_in_ratio_pct,
      slot_ratio_pct = excluded.slot_ratio_pct,
      patient_convenience_fee_inr = excluded.patient_convenience_fee_inr
  `).run(
    uuid(),
    req.clinicId,
    doc.primary_branch_id,
    doc.id,
    allow_live_queue === false ? 0 : 1,
    allow_walk_ins === false ? 0 : 1,
    Number(max_daily_capacity || 60),
    Number(avg_consultation_minutes || doc.consultation_duration_minutes || 15),
    Number(grace_period_minutes || 15),
    walkPct,
    slotPct,
    Number(patient_convenience_fee_inr || 0)
  );
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'QUEUE_POLICY_UPDATED', resourceType: 'DOCTOR', resourceId: doc.id, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM queue_policies WHERE clinic_id = ? AND doctor_id = ?').get(req.clinicId, doc.id));
});

router.post('/clinic/queue/entries/:id/priority', requireTenant('queue.manage'), async (req, res) => {
  const { priority_flag, reason } = req.body || {};
  if (priority_flag && (!reason || String(reason).trim().length < 4)) {
    return fail(res, 400, 'REASON_REQUIRED', 'Clinical reason is mandatory when flagging priority queue override');
  }
  const db = getDb();
  const entry = await db.prepare('SELECT * FROM queue_entries WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!entry) return fail(res, 404, 'NOT_FOUND', 'Queue entry not found');

  await db.prepare('UPDATE queue_entries SET priority_flag = ?, priority_reason = ?, priority_assigned_by_id = ? WHERE id = ?')
    .run(priority_flag ? 1 : 0, reason || null, req.user.id, entry.id);
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'QUEUE_PRIORITY_OVERRIDE', resourceType: 'QUEUE_ENTRY', resourceId: entry.id, details: { priority_flag, reason }, ip: req.ip });
  await broadcastQueueUpdate(req.clinicId, entry.doctor_id, 'queue.position_updated');
  return ok(res, await db.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entry.id));
});

router.post('/clinic/queue/sessions/:sessionId/pause', requireTenant('queue.manage'), async (req, res) => {
  const db = getDb();
  const sess = await db.prepare('SELECT * FROM queue_sessions WHERE id = ? AND clinic_id = ?').get(req.params.sessionId, req.clinicId);
  if (!sess) return fail(res, 404, 'NOT_FOUND', 'Queue session not found');
  const reason = req.body?.reason || 'Doctor temporary break';
  const now = nowIso();
  await db.prepare('UPDATE queue_sessions SET is_paused = 1, pause_reason = ? WHERE id = ?').run(reason, sess.id);
  await db.prepare('INSERT INTO queue_pause_history (id, queue_session_id, actor_user_id, pause_reason, paused_at) VALUES (?, ?, ?, ?, ?)').run(uuid(), sess.id, req.user.id, reason, now);
  await broadcastQueueUpdate(sess.clinic_id, sess.doctor_id, 'queue.paused', { pause_reason: reason });
  return ok(res, await db.prepare('SELECT * FROM queue_sessions WHERE id = ?').get(sess.id));
});

router.post('/clinic/queue/sessions/:sessionId/resume', requireTenant('queue.manage'), async (req, res) => {
  const db = getDb();
  const sess = await db.prepare('SELECT * FROM queue_sessions WHERE id = ? AND clinic_id = ?').get(req.params.sessionId, req.clinicId);
  if (!sess) return fail(res, 404, 'NOT_FOUND', 'Queue session not found');
  await db.prepare('UPDATE queue_sessions SET is_paused = 0, pause_reason = null WHERE id = ?').run(sess.id);
  await db.prepare('UPDATE queue_pause_history SET resumed_at = ? WHERE queue_session_id = ? AND resumed_at IS NULL').run(nowIso(), sess.id);
  await broadcastQueueUpdate(sess.clinic_id, sess.doctor_id, 'queue.resumed');
  return ok(res, await db.prepare('SELECT * FROM queue_sessions WHERE id = ?').get(sess.id));
});

router.post('/clinic/queue/delay-alert', requireTenant('queue.manage'), async (req, res) => {
  const { doctor_id, delay_minutes, reason, branch_id } = req.body || {};
  if (!doctor_id || delay_minutes === undefined || !reason) return fail(res, 400, 'VALIDATION_ERROR', 'doctor_id, delay_minutes, and reason required');
  const db = getDb();
  const now = nowIso();
  await db.prepare('INSERT INTO delay_event_logs (id, clinic_id, doctor_id, branch_id, delay_minutes, reason, created_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(uuid(), req.clinicId, doctor_id, branch_id || null, Number(delay_minutes), reason, req.user.id, now);
  await db.prepare('UPDATE queue_sessions SET doctor_delay_minutes = ?, delay_reason = ? WHERE clinic_id = ? AND doctor_id = ? AND session_date = ?')
    .run(Number(delay_minutes), reason, req.clinicId, doctor_id, todayDateStr());

  const waiting = await db.prepare(`
    SELECT DISTINCT p.user_id, a.id as appointment_id
    FROM queue_entries qe
    JOIN patients p ON p.id = qe.patient_id
    JOIN appointments a ON a.id = qe.appointment_id
    WHERE qe.clinic_id = ? AND qe.doctor_id = ? AND qe.queue_status IN ('WAITING','CALLED') AND p.user_id IS NOT NULL
  `).all(req.clinicId, doctor_id);

  for (const w of waiting) {
    await dispatchPatientNotification({
      userId: w.user_id,
      clinicId: req.clinicId,
      title: `OPD Schedule Update (+${delay_minutes} mins)`,
      body: `${reason}. Your Smart Departure window has been automatically recalculated.`,
      category: 'DELAY',
      actionUrl: '/patient/queue',
      idempotencyKey: `delay_${w.appointment_id}_${Number(delay_minutes)}_${todayDateStr()}`,
      channels: ['IN_APP', 'PUSH'],
    });
  }

  await broadcastQueueUpdate(req.clinicId, doctor_id, 'queue.delay_broadcast', { delay_minutes: Number(delay_minutes), reason });
  return ok(res, { broadcasted: true, notified_patients: waiting.length });
});

// --- CONSULTATION NOTES & EHR PRESCRIPTIONS (DOCTOR ONLY) ---
router.get('/clinic/appointments/:id/notes', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const note = await db.prepare('SELECT * FROM consultation_notes WHERE appointment_id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  return ok(res, note || null);
});

router.put('/clinic/appointments/:id/notes', requireTenant('consultation.create'), async (req, res) => {
  const db = getDb();
  const appt = await db.prepare('SELECT * FROM appointments WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');

  const { vitals, symptoms, clinical_notes, diagnosis_summary, icd10_code, follow_up_date, follow_up_notes, is_draft } = req.body || {};
  const now = nowIso();
  await db.prepare(`
    INSERT INTO consultation_notes (id, appointment_id, clinic_id, doctor_id, patient_id, vitals_json, symptoms, clinical_notes, diagnosis_summary, icd10_code, follow_up_date, follow_up_notes, is_draft, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(appointment_id) DO UPDATE SET
      vitals_json = excluded.vitals_json,
      symptoms = excluded.symptoms,
      clinical_notes = excluded.clinical_notes,
      diagnosis_summary = excluded.diagnosis_summary,
      icd10_code = excluded.icd10_code,
      follow_up_date = excluded.follow_up_date,
      follow_up_notes = excluded.follow_up_notes,
      is_draft = excluded.is_draft,
      updated_at = excluded.updated_at
  `).run(uuid(), appt.id, req.clinicId, appt.doctor_id, appt.patient_id, JSON.stringify(vitals || {}), symptoms || '', clinical_notes || '', diagnosis_summary || '', icd10_code || '', follow_up_date || null, follow_up_notes || '', is_draft === false ? 0 : 1, now);

  if (follow_up_date) {
    const existingFu = await db.prepare('SELECT id FROM follow_up_records WHERE appointment_id = ?').get(appt.id);
    if (!existingFu) {
      await db.prepare('INSERT INTO follow_up_records (id, clinic_id, patient_id, doctor_id, appointment_id, scheduled_date, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), req.clinicId, appt.patient_id, appt.doctor_id, appt.id, follow_up_date, follow_up_notes || diagnosis_summary || 'Clinical follow-up', now);
    }
  }

  return ok(res, await db.prepare('SELECT * FROM consultation_notes WHERE appointment_id = ?').get(appt.id));
});

router.get('/clinic/ehr/medications/search', requireTenant('consultation.view'), async (req, res) => {
  return ok(res, { medications: searchMedications(req.query.q || ''), kits: RX_KITS });
});

router.get('/clinic/ehr/prescriptions', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT p.*, pv.version_number, pv.diagnosis, pv.diagnosis_type, pv.advice_and_precautions, pv.follow_up_date,
           pv.document_checksum, pv.verification_token, pv.finalized_at,
           pt.full_name as patient_name, pt.schid, d.full_name as doctor_name, d.medical_registration_number
    FROM prescriptions p
    LEFT JOIN prescription_versions pv ON pv.id = p.current_version_id
    JOIN patients pt ON pt.id = p.patient_id
    JOIN doctor_profiles d ON d.id = p.doctor_id
    WHERE p.clinic_id = ?
    ORDER BY p.updated_at DESC
  `).all(req.clinicId);
  const out = [];
  for (const r of rows) {
    const medications = r.current_version_id ? await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(r.current_version_id) : [];
    out.push({ ...r, medications });
  }
  return ok(res, out);
});

router.post('/clinic/ehr/prescriptions', requireTenant('prescription.create'), async (req, res) => {
  const { appointment_id, patient_id, doctor_id, diagnosis, diagnosis_type, chief_complaints, clinical_history, examination_findings, treatment_plan, advice_and_precautions, follow_up_instructions, follow_up_date, medications, in_person_verified } = req.body || {};
  if (!patient_id || !diagnosis) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id and diagnosis are required');

  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');

  const appt = appointment_id ? await db.prepare('SELECT is_teleconsultation FROM appointments WHERE id = ? AND clinic_id = ?').get(appointment_id, req.clinicId) : null;
  const rxCheck = validateControlledSubstances(medications || [], {
    isTeleconsultation: Boolean(appt?.is_teleconsultation),
    inPersonVerified: Boolean(in_person_verified),
  });
  if (!rxCheck.allowed) return fail(res, 400, rxCheck.code, rxCheck.message);
  const resolvedDoc = doctor_id
    ? await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, req.clinicId)
    : (await db.prepare('SELECT * FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId)) || (await db.prepare('SELECT * FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId));
  if (!resolvedDoc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Prescribing doctor not found in active clinic');

  const now = nowIso();
  const rxId = uuid();
  const verId = uuid();
  const count = (await db.prepare('SELECT COUNT(*) as c FROM prescriptions').get()).c + 1;
  const rxNo = `RX-${now.slice(0, 7).replace('-', '')}-${String(count).padStart(4, '0')}-${rxId.slice(0, 8)}`;

  await withTransaction(async (tx) => {
    await tx.prepare(`
      INSERT INTO prescriptions (id, clinic_id, appointment_id, patient_id, doctor_id, prescription_number, status, current_version_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)
    `).run(rxId, req.clinicId, appointment_id || null, patient_id, resolvedDoc.id, rxNo, verId, now, now);

    await tx.prepare(`
      INSERT INTO prescription_versions (id, prescription_id, version_number, diagnosis, diagnosis_type, chief_complaints, clinical_history, examination_findings, treatment_plan, advice_and_precautions, follow_up_instructions, follow_up_date, is_latest, created_at)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(verId, rxId, diagnosis, diagnosis_type || 'PROVISIONAL', chief_complaints || '', clinical_history || '', examination_findings || '', treatment_plan || '', advice_and_precautions || '', follow_up_instructions || '', follow_up_date || null, now);

    for (const m of (medications || [])) {
      await tx.prepare('INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), verId, m.medicine_name || m.name, m.generic_name || m.generic || '', m.dosage || '1 tab', m.route || 'ORAL', m.frequency || '1-0-1', m.duration || '5 days', m.food_instructions || m.food || 'AFTER_FOOD', m.additional_instructions || '');
    }
  });

  const created = await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rxId);
  return ok(res, { ...created, medications: await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(verId) }, undefined, 201);
});

router.patch('/clinic/ehr/prescriptions/:id', requireTenant('prescription.create'), async (req, res) => {
  const db = getDb();
  const rx = await db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!rx) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
  if (rx.status !== 'DRAFT') return fail(res, 400, 'IMMUTABLE_RX', 'Finalized/published prescriptions cannot be edited; create a corrected version instead');

  const { diagnosis, diagnosis_type, chief_complaints, examination_findings, advice_and_precautions, follow_up_date, follow_up_instructions, medications, in_person_verified } = req.body || {};
  if (Array.isArray(medications)) {
    const appt = rx.appointment_id ? await db.prepare('SELECT is_teleconsultation FROM appointments WHERE id = ?').get(rx.appointment_id) : null;
    const rxCheck = validateControlledSubstances(medications, {
      isTeleconsultation: Boolean(appt?.is_teleconsultation),
      inPersonVerified: Boolean(in_person_verified),
    });
    if (!rxCheck.allowed) return fail(res, 400, rxCheck.code, rxCheck.message);
  }
  const now = nowIso();
  await db.prepare(`
    UPDATE prescription_versions SET
      diagnosis = COALESCE(?, diagnosis), diagnosis_type = COALESCE(?, diagnosis_type),
      chief_complaints = COALESCE(?, chief_complaints), examination_findings = COALESCE(?, examination_findings),
      advice_and_precautions = COALESCE(?, advice_and_precautions), follow_up_date = COALESCE(?, follow_up_date),
      follow_up_instructions = COALESCE(?, follow_up_instructions)
    WHERE id = ?
  `).run(diagnosis || null, diagnosis_type || null, chief_complaints || null, examination_findings || null, advice_and_precautions || null, follow_up_date || null, follow_up_instructions || null, rx.current_version_id);

  if (Array.isArray(medications)) {
    await db.prepare('DELETE FROM prescription_medications WHERE version_id = ?').run(rx.current_version_id);
    for (const m of medications) {
      await db.prepare('INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), rx.current_version_id, m.medicine_name || m.name, m.generic_name || m.generic || '', m.dosage || '1 tab', m.route || 'ORAL', m.frequency || '1-0-1', m.duration || '5 days', m.food_instructions || m.food || 'AFTER_FOOD', m.additional_instructions || '');
    }
  }
  await db.prepare('UPDATE prescriptions SET updated_at = ? WHERE id = ?').run(now, rx.id);
  return ok(res, await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rx.id));
});

router.post('/clinic/ehr/prescriptions/:id/finalize', requireTenant('prescription.publish'), async (req, res) => {
  try {
    const owned = await getDb().prepare('SELECT id FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
    if (!owned) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
    const publish = req.body?.publish !== false;
    const updated = await finalizePrescription({ prescriptionId: req.params.id, doctorUser: req.user, publish });
    await generatePrescriptionPdf(updated.id);
    await logAudit({ actor: req.user, clinicId: req.clinicId, action: publish ? 'PRESCRIPTION_PUBLISHED' : 'PRESCRIPTION_FINALIZED', resourceType: 'PRESCRIPTION', resourceId: updated.id, ip: req.ip });
    return ok(res, updated);
  } catch (err) {
    return fail(res, err.status || 400, err.code || 'RX_FINALIZE_FAILED', err.message);
  }
});

router.post('/clinic/ehr/prescriptions/:id/correction', requireTenant('prescription.publish'), async (req, res) => {
  const { correction_reason, diagnosis, medications, advice_and_precautions, in_person_verified } = req.body || {};
  if (!correction_reason || String(correction_reason).trim().length < 5) {
    return fail(res, 400, 'REASON_REQUIRED', 'Mandatory correction reason required');
  }
  const db = getDb();
  const rx = await db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!rx) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
  if (!['FINALIZED', 'PUBLISHED'].includes(rx.status)) {
    return fail(res, 400, 'INVALID_RX_STATE', 'Only FINALIZED or PUBLISHED prescriptions can receive a versioned correction');
  }
  if (Array.isArray(medications)) {
    const appt = rx.appointment_id ? await db.prepare('SELECT is_teleconsultation FROM appointments WHERE id = ?').get(rx.appointment_id) : null;
    const rxCheck = validateControlledSubstances(medications, {
      isTeleconsultation: Boolean(appt?.is_teleconsultation),
      inPersonVerified: Boolean(in_person_verified),
    });
    if (!rxCheck.allowed) return fail(res, 400, rxCheck.code, rxCheck.message);
  }
  const prev = await db.prepare('SELECT * FROM prescription_versions WHERE id = ?').get(rx.current_version_id);
  const nextVerNum = (prev?.version_number || 1) + 1;
  const verId = uuid();
  const now = nowIso();
  const checksum = crypto.createHash('sha256').update(`${rx.prescription_number}|v${nextVerNum}|${now}`).digest('hex');

  await withTransaction(async (tx) => {
    await tx.prepare('UPDATE prescription_versions SET is_latest = 0 WHERE prescription_id = ?').run(rx.id);
    await tx.prepare(`
      INSERT INTO prescription_versions (id, prescription_id, version_number, diagnosis, diagnosis_type, chief_complaints, examination_findings, advice_and_precautions, correction_reason, document_checksum, verification_token, is_latest, finalized_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(verId, rx.id, nextVerNum, diagnosis || prev.diagnosis, prev.diagnosis_type, prev.chief_complaints, prev.examination_findings, advice_and_precautions || prev.advice_and_precautions, correction_reason, checksum, `rxv_${crypto.randomBytes(10).toString('hex')}`, now, now);

    const prevMeds = medications || await tx.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(prev.id);
    for (const m of prevMeds) {
      await tx.prepare('INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), verId, m.medicine_name || m.name, m.generic_name || '', m.dosage, m.route || 'ORAL', m.frequency, m.duration, m.food_instructions || 'AFTER_FOOD', m.additional_instructions || '');
    }
    await tx.prepare("UPDATE prescriptions SET status = 'PUBLISHED', current_version_id = ?, updated_at = ? WHERE id = ?").run(verId, now, rx.id);
  });

  await generatePrescriptionPdf(rx.id);
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'PRESCRIPTION_CORRECTED', resourceType: 'PRESCRIPTION', resourceId: rx.id, details: { version: nextVerNum, correction_reason }, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rx.id));
});

router.post('/clinic/ehr/prescriptions/:id/void', requireTenant('prescription.publish'), async (req, res) => {
  const { void_reason } = req.body || {};
  if (!void_reason || String(void_reason).trim().length < 5) return fail(res, 400, 'REASON_REQUIRED', 'Void reason required');
  const db = getDb();
  const rx = await db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!rx) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
  if (rx.status === 'VOIDED') return fail(res, 400, 'ALREADY_VOIDED', 'Prescription is already voided');

  await db.prepare("UPDATE prescriptions SET status = 'VOIDED', updated_at = ? WHERE id = ?").run(nowIso(), rx.id);
  await db.prepare('UPDATE prescription_versions SET void_reason = ? WHERE id = ?').run(void_reason, rx.current_version_id);
  await generatePrescriptionPdf(rx.id);
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'PRESCRIPTION_VOIDED', resourceType: 'PRESCRIPTION', resourceId: rx.id, details: { void_reason }, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rx.id));
});

router.get('/clinic/ehr/prescriptions/:id/pdf', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const rx = await db.prepare('SELECT * FROM prescriptions WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!rx) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
  const filePath = await generatePrescriptionPdf(rx.id);
  return res.sendFile(path.resolve(filePath));
});

router.get('/clinic/ehr/documents', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const docs = await db.prepare(`
    SELECT md.*, p.full_name as patient_name, p.schid
    FROM medical_documents md
    JOIN patients p ON p.id = md.patient_id
    WHERE md.clinic_id = ?
    ORDER BY md.created_at DESC
  `).all(req.clinicId);
  return ok(res, docs);
});

router.post('/clinic/ehr/documents', requireTenant('consultation.create'), upload.single('file'), async (req, res) => {
  const fileCheck = validateUploadFile(req.file, 15 * 1024 * 1024);
  if (!fileCheck.valid) return fail(res, 400, 'INVALID_UPLOAD', fileCheck.message);
  const { patient_id, title, document_type, notes } = req.body || {};
  if (!patient_id || !title) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id and title required');
  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  const dir = path.join(env.STORAGE_DIR, 'documents', req.clinicId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fname = `${uuid()}_${(req.file?.originalname || 'report.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const fullPath = path.join(dir, fname);
  const buf = req.file?.buffer || Buffer.from(`%PDF-1.4\n% Smart Clinic OS Diagnostic Document: ${title}\n`);
  fs.writeFileSync(fullPath, buf);

  const id = uuid();
  await db.prepare(`
    INSERT INTO medical_documents (id, clinic_id, patient_id, title, document_type, file_storage_path, file_size_bytes, mime_type, document_checksum, notes, uploaded_by_user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.clinicId, patient_id, title, document_type || 'LAB_REPORT', fullPath, buf.length, req.file?.mimetype || 'application/pdf', crypto.createHash('sha256').update(buf).digest('hex'), notes || '', req.user.id, nowIso());
  return ok(res, await db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(id), undefined, 201);
});

router.get('/clinic/ehr/documents/:id/download', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const doc = await db.prepare('SELECT * FROM medical_documents WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!doc) return fail(res, 404, 'DOC_NOT_FOUND', 'Document not found');
  if (fs.existsSync(doc.file_storage_path)) return res.download(doc.file_storage_path, `${doc.title}.pdf`);
  return res.type('text/plain').send(`Smart Clinic OS Clinical Vault\nTitle: ${doc.title}\nType: ${doc.document_type}\nChecksum: ${doc.document_checksum}`);
});

router.get('/clinic/ehr/follow-ups', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT f.*, p.full_name as patient_name, p.phone_number, d.full_name as doctor_name
    FROM follow_up_records f
    JOIN patients p ON p.id = f.patient_id
    JOIN doctor_profiles d ON d.id = f.doctor_id
    WHERE f.clinic_id = ?
    ORDER BY f.scheduled_date ASC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.post('/clinic/ehr/follow-ups', requireTenant('consultation.create'), async (req, res) => {
  const { patient_id, doctor_id, appointment_id, scheduled_date, reason } = req.body || {};
  if (!patient_id || !scheduled_date || !reason) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id, scheduled_date, and reason required');
  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  const docId = doctor_id
    || (await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId))?.id
    || (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId))?.id;
  const id = uuid();
  await db.prepare('INSERT INTO follow_up_records (id, clinic_id, patient_id, doctor_id, appointment_id, scheduled_date, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.clinicId, patient_id, docId, appointment_id || null, scheduled_date, reason, nowIso());
  return ok(res, await db.prepare('SELECT * FROM follow_up_records WHERE id = ?').get(id), undefined, 201);
});

router.get('/clinic/ehr/referrals', requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT r.*, p.full_name as patient_name, d.full_name as from_doctor_name
    FROM referrals r
    JOIN patients p ON p.id = r.patient_id
    JOIN doctor_profiles d ON d.id = r.from_doctor_id
    WHERE r.clinic_id = ?
    ORDER BY r.created_at DESC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.post('/clinic/ehr/referrals', requireTenant('consultation.create'), async (req, res) => {
  const { patient_id, referred_to_specialty, referred_to_doctor_or_facility, clinical_reason, urgency } = req.body || {};
  if (!patient_id || !referred_to_specialty || !clinical_reason) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id, specialty, and clinical reason required');
  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  const docId = (await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId))?.id
    || (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId))?.id;
  const id = uuid();
  await db.prepare('INSERT INTO referrals (id, clinic_id, patient_id, from_doctor_id, referred_to_specialty, referred_to_doctor_or_facility, clinical_reason, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.clinicId, patient_id, docId, referred_to_specialty, referred_to_doctor_or_facility || 'Partner Specialist Center', clinical_reason, urgency || 'ROUTINE', nowIso());
  return ok(res, await db.prepare('SELECT * FROM referrals WHERE id = ?').get(id), undefined, 201);
});

// --- BILLING, PAYMENTS, REFUNDS, EXPENSES & SUBSCRIPTIONS ---
router.get('/clinic/payments', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  const branchScope = req.tenantRole === 'BRANCH_ADMIN' ? req.branchId : null;
  let sql = `
    SELECT pr.*, p.full_name as patient_name, p.phone_number as patient_phone, p.schid, a.booking_ref, a.branch_id, d.full_name as doctor_name
    FROM payment_records pr
    JOIN patients p ON p.id = pr.patient_id
    LEFT JOIN appointments a ON a.id = pr.appointment_id
    LEFT JOIN doctor_profiles d ON d.id = a.doctor_id
    WHERE pr.clinic_id = ?
  `;
  const params = [req.clinicId];
  if (branchScope) {
    sql += ' AND a.branch_id = ?';
    params.push(branchScope);
  }
  sql += ' ORDER BY pr.created_at DESC';
  return ok(res, await db.prepare(sql).all(...params));
});

router.post('/clinic/payments', requireTenant('billing.manage'), async (req, res) => {
  const { patient_id, appointment_id, amount, payment_method, payment_reference, notes } = req.body || {};
  if (!patient_id || !amount || Number(amount) <= 0) return fail(res, 400, 'VALIDATION_ERROR', 'Valid patient_id and positive amount required');
  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  if (appointment_id && !(await db.prepare('SELECT id FROM appointments WHERE id = ? AND clinic_id = ? AND patient_id = ?').get(appointment_id, req.clinicId, patient_id))) {
    return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found for this patient');
  }
  const now = nowIso();
  const id = uuid();
  const count = (await db.prepare('SELECT COUNT(*) as c FROM payment_records').get()).c + 1;
  const rcpNo = `RCP-${now.slice(0, 7).replace('-', '')}-${String(count).padStart(4, '0')}-${id.slice(0, 12)}`;
  try {
    await db.prepare(`
      INSERT INTO payment_records (id, clinic_id, patient_id, appointment_id, receipt_number, amount, payment_method, payment_status, payment_reference, notes, recorded_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?)
    `).run(id, req.clinicId, patient_id, appointment_id || null, rcpNo, Number(amount), payment_method || 'UPI', payment_reference || null, notes || 'OPD Consultation Fee', req.user.id, now);
  } catch (err) {
    if (err?.code === '23505' || /UNIQUE/i.test(err?.message || '')) {
      return fail(res, 409, 'DUPLICATE_PAYMENT_REFERENCE', 'A payment with this reference number has already been recorded');
    }
    throw err;
  }

  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'PAYMENT_RECORDED', resourceType: 'PAYMENT', resourceId: id, details: { receipt_number: rcpNo, amount }, ip: req.ip });
  return ok(res, await db.prepare('SELECT * FROM payment_records WHERE id = ?').get(id), undefined, 201);
});

router.get('/clinic/payments/:id/receipt', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  const row = await db.prepare(`
    SELECT pr.*, c.name as clinic_name, c.address as clinic_address, c.phone as clinic_phone, c.gstin as clinic_gstin,
           p.full_name as patient_name, p.phone_number as patient_phone, p.schid,
           a.booking_ref, a.appointment_date, d.full_name as doctor_name, d.specialty
    FROM payment_records pr
    JOIN clinics c ON c.id = pr.clinic_id
    JOIN patients p ON p.id = pr.patient_id
    LEFT JOIN appointments a ON a.id = pr.appointment_id
    LEFT JOIN doctor_profiles d ON d.id = a.doctor_id
    WHERE pr.id = ? AND pr.clinic_id = ?
  `).get(req.params.id, req.clinicId);
  if (!row) return fail(res, 404, 'RECEIPT_NOT_FOUND', 'Receipt not found');
  const adjustments = await db.prepare('SELECT * FROM payment_adjustments WHERE payment_record_id = ? ORDER BY created_at DESC').all(row.id);
  return ok(res, { ...row, adjustments });
});

router.get('/clinic/payments/:id/receipt/pdf', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  const row = await db.prepare('SELECT id FROM payment_records WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!row) return fail(res, 404, 'RECEIPT_NOT_FOUND', 'Receipt not found');
  const filePath = await generatePaymentReceiptPdf(row.id);
  if (!filePath || !fs.existsSync(filePath)) return fail(res, 404, 'RECEIPT_PDF_FAILED', 'Unable to generate receipt PDF');
  return res.sendFile(path.resolve(filePath));
});

router.post('/clinic/payments/:id/adjustments', requireTenant('billing.manage'), async (req, res) => {
  const { adjustment_type, adjustment_amount, reason } = req.body || {};
  if (!reason || !adjustment_amount) return fail(res, 400, 'VALIDATION_ERROR', 'Adjustment amount and reason required');
  if ((adjustment_type || 'REFUND') === 'REFUND') {
    const out = await processPaymentRefund({
      clinicId: req.clinicId,
      paymentRecordId: req.params.id,
      amount: adjustment_amount,
      reason,
      authorizedByUserId: req.user.id,
    });
    return ok(res, { id: out.id, status: 'ADJUSTED', adjustment: out }, undefined, 201);
  }
  const db = getDb();
  const pay = await db.prepare('SELECT * FROM payment_records WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!pay) return fail(res, 404, 'NOT_FOUND', 'Payment record not found');
  const id = uuid();
  await db.prepare('INSERT INTO payment_adjustments (id, payment_record_id, adjustment_type, adjustment_amount, reason, authorized_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, pay.id, adjustment_type, Number(adjustment_amount), reason, req.user.id, nowIso());
  return ok(res, { id, status: 'ADJUSTED' }, undefined, 201);
});

router.get('/clinic/expenses', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM clinic_expenses WHERE clinic_id = ? ORDER BY expense_date DESC').all(req.clinicId));
});

router.post('/clinic/expenses', requireTenant('billing.manage'), async (req, res) => {
  const { category, title, amount, expense_date, notes } = req.body || {};
  if (!title || !amount) return fail(res, 400, 'VALIDATION_ERROR', 'Expense title and amount required');
  const db = getDb();
  const id = uuid();
  await db.prepare('INSERT INTO clinic_expenses (id, clinic_id, category, title, amount, expense_date, notes, recorded_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.clinicId, category || 'OPERATIONS', title, Number(amount), expense_date || todayDateStr(), notes || '', req.user.id, nowIso());
  return ok(res, await db.prepare('SELECT * FROM clinic_expenses WHERE id = ?').get(id), undefined, 201);
});

router.get('/clinic/analytics', requireTenant('clinic.view'), async (req, res) => {
  return ok(res, await computeClinicAnalytics(req.clinicId));
});

router.get('/clinic/subscriptions/current', requireTenant('clinic.view'), async (req, res) => {
  return ok(res, await getClinicSubscriptionAndUsage(req.clinicId));
});

router.post('/clinic/subscriptions/create-order', requireTenant('subscription.manage'), async (req, res) => {
  try {
    const { plan_id, billing_interval, coupon_code } = req.body || {};
    return ok(res, await createRazorpaySubscriptionOrder(req.clinicId, plan_id, billing_interval || 'MONTHLY', coupon_code || ''));
  } catch (err) {
    return fail(res, err.status || 400, 'ORDER_ERROR', err.message);
  }
});

router.post('/clinic/subscriptions/verify-payment', requireTenant('subscription.manage'), async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    const out = await verifyAndActivateSubscription({
      clinicId: req.clinicId,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      actorUserId: req.user.id,
    });
    return ok(res, out);
  } catch (err) {
    return fail(res, err.status || 400, 'PAYMENT_VERIFY_FAILED', err.message);
  }
});

router.post('/clinic/subscriptions/cancel', requireTenant('subscription.manage'), async (req, res) => {
  const { immediate, reason } = req.body || {};
  const updated = await cancelClinicSubscription({
    clinicId: req.clinicId,
    immediate: Boolean(immediate),
    reason: reason || 'Clinic owner cancellation',
    actorUserId: req.user.id,
  });
  return ok(res, updated);
});

router.get('/clinic/subscriptions/invoices', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT si.*, sp.billing_interval, pl.name as plan_name
    FROM subscription_invoices si
    JOIN subscription_payments sp ON sp.id = si.payment_id
    JOIN subscription_plans pl ON pl.id = sp.plan_id
    WHERE si.clinic_id = ?
    ORDER BY si.issued_at DESC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.get('/clinic/subscriptions/invoices/:id/download', requireTenant('billing.view'), async (req, res) => {
  const db = getDb();
  const inv = await db.prepare('SELECT * FROM subscription_invoices WHERE id = ? AND clinic_id = ?').get(req.params.id, req.clinicId);
  if (!inv) return fail(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found');
  const filePath = await generateInvoicePdf(inv.id);
  return res.sendFile(path.resolve(filePath));
});

router.get('/clinic/subscriptions/billing-profile', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  return ok(res, (await db.prepare('SELECT * FROM billing_profiles WHERE clinic_id = ?').get(req.clinicId)) || {});
});

router.put('/clinic/subscriptions/billing-profile', requireTenant('subscription.manage'), async (req, res) => {
  const { legal_business_name, gstin, pan, place_of_supply, billing_address } = req.body || {};
  if (!legal_business_name || !billing_address) return fail(res, 400, 'VALIDATION_ERROR', 'Legal business name and billing address required');
  const db = getDb();
  await db.prepare(`
    INSERT INTO billing_profiles (id, clinic_id, legal_business_name, gstin, pan, place_of_supply, billing_address, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(clinic_id) DO UPDATE SET
      legal_business_name = excluded.legal_business_name, gstin = excluded.gstin, pan = excluded.pan,
      place_of_supply = excluded.place_of_supply, billing_address = excluded.billing_address, updated_at = excluded.updated_at
  `).run(uuid(), req.clinicId, legal_business_name, gstin || null, pan || null, place_of_supply || '29', billing_address, nowIso());
  return ok(res, await db.prepare('SELECT * FROM billing_profiles WHERE clinic_id = ?').get(req.clinicId));
});

// --- AUTOMATION, INTELLIGENCE, REVIEWS, SUPPORT, EXPORT ---
router.get('/clinic/automation/settings', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  let row = await db.prepare('SELECT * FROM automation_settings WHERE clinic_id = ?').get(req.clinicId);
  if (!row) {
    await db.prepare('INSERT INTO automation_settings (id, clinic_id, updated_at) VALUES (?, ?, ?)').run(uuid(), req.clinicId, nowIso());
    row = await db.prepare('SELECT * FROM automation_settings WHERE clinic_id = ?').get(req.clinicId);
  }
  return ok(res, row);
});

router.put('/clinic/automation/settings', requireTenant('clinic.update'), async (req, res) => {
  const db = getDb();
  const s = req.body || {};
  await db.prepare(`
    UPDATE automation_settings SET
      reminders_enabled = COALESCE(?, reminders_enabled),
      queue_alerts_enabled = COALESCE(?, queue_alerts_enabled),
      turn_approaching_threshold = COALESCE(?, turn_approaching_threshold),
      delay_alerts_enabled = COALESCE(?, delay_alerts_enabled),
      traffic_departure_enabled = COALESCE(?, traffic_departure_enabled),
      default_arrival_buffer_minutes = COALESCE(?, default_arrival_buffer_minutes),
      whatsapp_enabled = COALESCE(?, whatsapp_enabled),
      sms_enabled = COALESCE(?, sms_enabled),
      updated_at = ?
    WHERE clinic_id = ?
  `).run(
    typeof s.reminders_enabled === 'boolean' ? (s.reminders_enabled ? 1 : 0) : null,
    typeof s.queue_alerts_enabled === 'boolean' ? (s.queue_alerts_enabled ? 1 : 0) : null,
    s.turn_approaching_threshold ?? null,
    typeof s.delay_alerts_enabled === 'boolean' ? (s.delay_alerts_enabled ? 1 : 0) : null,
    typeof s.traffic_departure_enabled === 'boolean' ? (s.traffic_departure_enabled ? 1 : 0) : null,
    s.default_arrival_buffer_minutes ?? null,
    typeof s.whatsapp_enabled === 'boolean' ? (s.whatsapp_enabled ? 1 : 0) : null,
    typeof s.sms_enabled === 'boolean' ? (s.sms_enabled ? 1 : 0) : null,
    nowIso(),
    req.clinicId
  );
  return ok(res, await db.prepare('SELECT * FROM automation_settings WHERE clinic_id = ?').get(req.clinicId));
});

router.get('/clinic/automation/logs', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare('SELECT * FROM automation_job_logs WHERE clinic_id = ? ORDER BY created_at DESC LIMIT 50').all(req.clinicId);
  return ok(res, rows);
});

router.post('/clinic/automation/run-reminders', requireTenant('queue.manage'), async (req, res) => {
  const db = getDb();
  const settings = await db.prepare('SELECT * FROM automation_settings WHERE clinic_id = ?').get(req.clinicId);
  if (settings && !settings.reminders_enabled) {
    return ok(res, { dispatched: 0, skipped_reason: 'REMINDERS_DISABLED' });
  }
  const today = todayDateStr();
  const appts = await db.prepare(`
    SELECT a.id, a.booking_ref, a.appointment_date, a.appointment_time, p.user_id, d.full_name as doctor_name
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctor_profiles d ON d.id = a.doctor_id
    WHERE a.clinic_id = ? AND a.appointment_date >= ? AND a.status IN ('CONFIRMED', 'BOOKED') AND p.user_id IS NOT NULL
    ORDER BY a.appointment_date ASC LIMIT 25
  `).all(req.clinicId, today);
  let dispatched = 0;
  for (const a of appts) {
    const out = await dispatchPatientNotification({
      userId: a.user_id,
      clinicId: req.clinicId,
      title: `Appointment Reminder (${a.booking_ref})`,
      body: `Reminder for your visit with ${a.doctor_name} on ${a.appointment_date}${a.appointment_time ? ` at ${a.appointment_time}` : ''}.`,
      category: 'REMINDER',
      actionUrl: '/patient/appointments',
      idempotencyKey: `rem_${a.id}_${today}`,
      channels: ['IN_APP', 'PUSH'],
    });
    if (!out.deduplicated) dispatched += 1;
  }
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: 'AUTOMATION_REMINDERS_SWEPT', resourceType: 'AUTOMATION', resourceId: req.clinicId, details: { dispatched }, ip: req.ip });
  return ok(res, { scanned: appts.length, dispatched });
});

router.get('/clinic-intelligence/forecast', requireTenant('clinic.view'), async (_req, res) => {
  return ok(res, {
    horizon_days: 7,
    predicted_daily_volume: [
      { day: 'Mon', predicted_patients: 44, walk_in_share: 18 },
      { day: 'Tue', predicted_patients: 39, walk_in_share: 14 },
      { day: 'Wed', predicted_patients: 47, walk_in_share: 20 },
      { day: 'Thu', predicted_patients: 42, walk_in_share: 16 },
      { day: 'Fri', predicted_patients: 51, walk_in_share: 22 },
      { day: 'Sat', predicted_patients: 58, walk_in_share: 26 },
      { day: 'Sun', predicted_patients: 16, walk_in_share: 10 },
    ],
    heatmap_hours: [
      { hour: '09:00', congestion: 78 },
      { hour: '10:00', congestion: 94 },
      { hour: '11:00', congestion: 88 },
      { hour: '12:00', congestion: 62 },
      { hour: '16:00', congestion: 58 },
      { hour: '17:00', congestion: 85 },
      { hour: '18:00', congestion: 91 },
      { hour: '19:00', congestion: 67 },
    ],
    staffing_recommendation: 'Peak congestion between 10:00–11:30 AM and 5:30–7:00 PM. Recommend 2 active reception counters on Fri/Sat mornings.',
  });
});

router.get('/clinic/support-tickets', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM support_tickets WHERE clinic_id = ? ORDER BY created_at DESC').all(req.clinicId));
});

router.post('/clinic/support-tickets', requireTenant('clinic.view'), async (req, res) => {
  const { subject, category, priority, description } = req.body || {};
  if (!subject || !description) return fail(res, 400, 'VALIDATION_ERROR', 'Subject and description required');
  const db = getDb();
  const id = uuid();
  const ref = `TKT-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const now = nowIso();
  await db.prepare('INSERT INTO support_tickets (id, ticket_ref, user_id, clinic_id, role, subject, category, priority, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, ref, req.user.id, req.clinicId, req.user.role, subject, category || 'GENERAL', priority || 'MEDIUM', description, now, now);
  return ok(res, await db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id), undefined, 201);
});

router.get('/clinic/data/export', requireTenant('clinic.view'), async (req, res) => {
  const db = getDb();
  const patients = await db.prepare('SELECT schid, full_name, phone_number, gender, age, city, created_at FROM patients WHERE clinic_id = ?').all(req.clinicId);
  const lines = ['schid,full_name,phone_number,gender,age,city,created_at'];
  // Quote every field, and defuse values a spreadsheet would run as a formula (names can come from the public kiosk).
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=@\t\r]|^[+-](?!\d+$)/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  for (const p of patients) {
    lines.push([p.schid, p.full_name, p.phone_number, p.gender, p.age, p.city, p.created_at].map(cell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="clinic-patients-export.csv"');
  return res.send(lines.join('\n'));
});

module.exports = router;
