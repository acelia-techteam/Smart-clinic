const { createAsyncRouter } = require('../utils/asyncRouter');
const env = require('../config/env');
const { getDb, uuid, nowIso, todayDateStr, withSystemRlsBypass } = require('../db/database');
const { checkPgHealth } = require('../db/pgClient');
const { getRedisStatus } = require('../services/redisService');
const { getJobQueueStatus } = require('../services/jobQueueService');
const { getTrafficCircuitState } = require('../services/trafficService');
const { hasLiveSmsGateway, hasLiveEmailGateway } = require('../services/messagingService');
const { ok, fail } = require('../middleware/auth');

const router = createAsyncRouter();

router.get('/health', async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const row = await db.prepare('SELECT COUNT(*) as clinics FROM clinics').get();
    const [pg, redis] = await Promise.all([checkPgHealth(), getRedisStatus()]);
    return ok(res, {
      status: 'HEALTHY',
      mode: env.IS_DEMO_ENV ? 'ISOLATED_DEMO_SANDBOX' : 'STRICT_PRODUCTION',
      engine: db.engine,
      database: pg.connected ? 'PostgreSQL 18 RLS Connected' : 'SQLite WAL Connected',
      postgresql: pg,
      redis,
      job_queue: getJobQueueStatus(),
      clinics_count: row.clinics,
      uptime_seconds: Math.round(process.uptime()),
    });
  });
});

router.get('/system/integrations-status', async (_req, res) => {
  const [pg, redis] = await Promise.all([checkPgHealth(), getRedisStatus()]);
  const smsGw = hasLiveSmsGateway();
  const emailGw = hasLiveEmailGateway();
  return ok(res, {
    environment: env.NODE_ENV,
    demo_mode: env.IS_DEMO_ENV,
    databases: { postgresql: pg, redis },
    job_queue: getJobQueueStatus(),
    traffic_circuit_breaker: getTrafficCircuitState(),
    external_integrations: [
      { code: 'RAZORPAY', configured: Boolean(env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_ID.startsWith('rzp_test_smart')), mode: env.IS_DEMO_ENV ? 'SANDBOX_FALLBACK' : 'UNCONFIGURED_BLOCKED' },
      { code: 'GOOGLE_ROUTES_API', configured: Boolean(env.GOOGLE_MAPS_API_KEY), mode: env.GOOGLE_MAPS_API_KEY ? 'LIVE_CONFIGURED' : 'HAVERSINE_FALLBACK' },
      { code: 'ABDM_ABHA', configured: Boolean(env.ABDM_CLIENT_ID && env.ABDM_CLIENT_SECRET), mode: env.ABDM_CLIENT_ID ? 'SANDBOX_CONFIGURED' : 'FHIR_EXPORT_ONLY_UNREGISTERED' },
      { code: 'WHATSAPP_BUSINESS', configured: Boolean(env.WHATSAPP_API_TOKEN), mode: env.WHATSAPP_API_TOKEN ? 'LIVE_CONFIGURED' : 'SANDBOX_WEBHOOK_LOG_ONLY' },
      { code: 'SMS_DLT_GATEWAY', configured: smsGw.configured, provider: smsGw.provider, mode: smsGw.configured ? `LIVE_${smsGw.provider}_CONFIGURED` : 'DEMO_FIXED_OTP_ONLY' },
      { code: 'EMAIL_SMTP_GATEWAY', configured: emailGw.configured, provider: emailGw.provider, mode: emailGw.configured ? `LIVE_${emailGw.provider}_CONFIGURED` : 'DEMO_FIXED_OTP_ONLY' },
      { code: 'FIREBASE_FCM', configured: Boolean(env.FIREBASE_PROJECT_ID), mode: env.FIREBASE_PROJECT_ID ? 'CONFIGURED' : 'LOCAL_NOTIFICATION_ONLY' },
      { code: 'WEBRTC_TURN', configured: Boolean(env.WEBRTC_TURN_URL), mode: env.WEBRTC_TURN_URL ? 'STUN_AND_TURN' : 'STUN_SIGNALING_ONLY' },
      { code: 'AADHAAR_ESIGN_DSC', configured: Boolean(env.AADHAAR_ESIGN_PROVIDER), mode: env.AADHAAR_ESIGN_PROVIDER ? 'DSC_CONFIGURED' : 'SHA256_TAMPER_DIGEST_ONLY' },
    ],
  });
});

router.get('/discovery/specialties', async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const rows = await db.prepare("SELECT DISTINCT specialty, COUNT(*) as doctor_count FROM doctor_profiles WHERE is_active = 1 AND verification_status = 'APPROVED' GROUP BY specialty").all();
    return ok(res, rows);
  });
});

router.get('/discovery/clinics', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const search = `%${(req.query.search || '').trim()}%`;
    const city = (req.query.city || '').trim();
    const specialty = (req.query.specialty || '').trim();

    let sql = `
      SELECT c.*,
        (SELECT COUNT(*) FROM clinic_branches cb WHERE cb.clinic_id = c.id AND cb.is_active = 1) as branch_count,
        (SELECT COUNT(*) FROM doctor_profiles dp WHERE dp.clinic_id = c.id AND dp.verification_status = 'APPROVED') as doctor_count,
        (SELECT COUNT(*) FROM queue_entries qe WHERE qe.clinic_id = c.id AND qe.queue_status IN ('WAITING','CALLED')) as live_waiting_count
      FROM clinics c
      WHERE c.verification_status = 'APPROVED' AND c.is_active = 1
        AND (c.name LIKE ? OR c.city LIKE ? OR c.address LIKE ?)
    `;
    const params = [search, search, search];
    if (city) {
      sql += ' AND LOWER(c.city) = LOWER(?)';
      params.push(city);
    }
    if (specialty) {
      sql += ' AND EXISTS (SELECT 1 FROM doctor_profiles dp WHERE dp.clinic_id = c.id AND LOWER(dp.specialty) LIKE LOWER(?))';
      params.push(`%${specialty}%`);
    }
    sql += ' ORDER BY c.name ASC';
    const rows = await db.prepare(sql).all(...params);
    return ok(res, rows);
  });
});

router.get('/discovery/clinics/:id', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await db.prepare("SELECT * FROM clinics WHERE (id = ? OR slug = ?) AND verification_status = 'APPROVED'").get(req.params.id, req.params.id);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic not found');
    const branches = await db.prepare('SELECT * FROM clinic_branches WHERE clinic_id = ? AND is_active = 1').all(clinic.id);
    const doctors = await db.prepare("SELECT * FROM doctor_profiles WHERE clinic_id = ? AND verification_status = 'APPROVED' AND is_active = 1").all(clinic.id);
    return ok(res, { ...clinic, branches, doctors });
  });
});

router.get('/discovery/doctors', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const search = `%${(req.query.search || '').trim()}%`;
    const specialty = (req.query.specialty || '').trim();
    const clinicId = (req.query.clinic_id || '').trim();
    const city = (req.query.city || '').trim();

    let sql = `
      SELECT d.*, c.name as clinic_name, c.city as clinic_city, c.address as clinic_address,
             cb.name as branch_name, cb.latitude as branch_lat, cb.longitude as branch_lng,
             (SELECT COUNT(*) FROM queue_entries qe WHERE qe.doctor_id = d.id AND qe.queue_status IN ('WAITING','CALLED')) as patients_waiting
      FROM doctor_profiles d
      JOIN clinics c ON c.id = d.clinic_id
      LEFT JOIN clinic_branches cb ON cb.id = d.primary_branch_id
      WHERE d.verification_status = 'APPROVED' AND d.is_active = 1 AND c.is_active = 1
        AND (d.full_name LIKE ? OR d.specialty LIKE ? OR c.name LIKE ?)
    `;
    const params = [search, search, search];
    if (specialty) {
      sql += ' AND LOWER(d.specialty) LIKE LOWER(?)';
      params.push(`%${specialty}%`);
    }
    if (clinicId) {
      sql += ' AND d.clinic_id = ?';
      params.push(clinicId);
    }
    if (city) {
      sql += ' AND LOWER(c.city) = LOWER(?)';
      params.push(city);
    }
    sql += ' ORDER BY d.rating_avg DESC, d.experience_years DESC';
    const rows = await db.prepare(sql).all(...params);
    return ok(res, rows.map((r) => ({ ...r, estimated_wait_mins: (r.patients_waiting || 0) * (r.consultation_duration_minutes || 15) })));
  });
});

router.get('/discovery/doctors/:id', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const doc = await db.prepare(`
      SELECT d.*, c.name as clinic_name, c.city as clinic_city, c.address as clinic_address, c.phone as clinic_phone,
             cb.name as branch_name, cb.id as branch_id, cb.latitude as branch_lat, cb.longitude as branch_lng
      FROM doctor_profiles d
      JOIN clinics c ON c.id = d.clinic_id
      LEFT JOIN clinic_branches cb ON cb.id = d.primary_branch_id
      WHERE d.id = ?
    `).get(req.params.id);
    if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const schedules = await db.prepare('SELECT * FROM doctor_schedules WHERE doctor_profile_id = ? ORDER BY day_of_week ASC').all(doc.id);
    const policy = await db.prepare('SELECT * FROM queue_policies WHERE doctor_id = ?').get(doc.id);
    const waiting = (await db.prepare("SELECT COUNT(*) as c FROM queue_entries WHERE doctor_id = ? AND queue_status IN ('WAITING','CALLED')").get(doc.id)).c;
    return ok(res, { ...doc, schedules, policy, patients_waiting: waiting, estimated_wait_mins: waiting * (doc.consultation_duration_minutes || 15) });
  });
});

router.get('/discovery/slots', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const doctorId = req.query.doctor_id;
    const dateStr = req.query.date || todayDateStr();
    if (!doctorId) return fail(res, 400, 'MISSING_DOCTOR', 'doctor_id is required');

    const doc = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ?').get(doctorId);
    if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

    const dayOfWeek = (new Date(`${dateStr}T00:00:00`).getDay() + 6) % 7;
    const sched = await db.prepare('SELECT * FROM doctor_schedules WHERE doctor_profile_id = ? AND day_of_week = ? LIMIT 1').get(doctorId, dayOfWeek);
    if (!sched || !sched.is_available) return ok(res, []);

    const bookedRows = await db.prepare(`
      SELECT appointment_time FROM appointments
      WHERE doctor_id = ? AND appointment_date = ? AND appointment_time IS NOT NULL AND status NOT IN ('CANCELLED','NO_SHOW')
    `).all(doctorId, dateStr);
    const bookedSet = new Set(bookedRows.map((b) => b.appointment_time));

    const dur = doc.consultation_duration_minutes || 15;
    const toMins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    const start = toMins(sched.start_time || '09:00');
    const end = toMins(sched.end_time || '19:00');
    const bStart = sched.break_start_time ? toMins(sched.break_start_time) : null;
    const bEnd = sched.break_end_time ? toMins(sched.break_end_time) : null;

    const slots = [];
    for (let t = start; t + dur <= end; t += dur) {
      const label = fmt(t);
      const inBreak = bStart !== null && bEnd !== null && t >= bStart && t < bEnd;
      const isBooked = bookedSet.has(label);
      slots.push({
        time: label,
        is_available: !inBreak && !isBooked,
        reason: inBreak ? 'BREAK' : isBooked ? 'BOOKED' : null,
      });
    }
    return ok(res, slots);
  });
});

router.get('/discovery/verify-rx/:token', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const row = await db.prepare(`
      SELECT pv.version_number, pv.document_checksum, pv.finalized_at, pv.void_reason,
             p.prescription_number, p.status,
             d.full_name as doctor_name, d.medical_registration_number, d.registration_council,
             c.name as clinic_name
      FROM prescription_versions pv
      JOIN prescriptions p ON p.id = pv.prescription_id
      JOIN doctor_profiles d ON d.id = p.doctor_id
      JOIN clinics c ON c.id = p.clinic_id
      WHERE pv.verification_token = ?
    `).get(req.params.token);

    if (!row) return fail(res, 404, 'RX_NOT_FOUND', 'Verification token not found');
    return ok(res, {
      is_valid: row.status !== 'VOIDED' && row.status !== 'DRAFT',
      status: row.status,
      prescription_number: row.prescription_number,
      version_number: row.version_number,
      doctor_name: row.doctor_name,
      medical_registration_number: row.medical_registration_number,
      registration_council: row.registration_council,
      clinic_name: row.clinic_name,
      issue_date: row.finalized_at,
      checksum: row.document_checksum,
    });
  });
});

// Zero-PHI public lobby display feed for TV screens (/display/[clinicId])
router.get('/discovery/display/:clinicId', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await db.prepare('SELECT id, name, city, phone FROM clinics WHERE id = ? OR slug = ?').get(req.params.clinicId, req.params.clinicId);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic not found');

    const doctors = await db.prepare("SELECT id, full_name, specialty, primary_branch_id FROM doctor_profiles WHERE clinic_id = ? AND verification_status = 'APPROVED' AND is_active = 1 ORDER BY full_name ASC").all(clinic.id);
    const doctorId = req.query.doctor_id || doctors[0]?.id || null;
    const doctor = doctors.find((d) => d.id === doctorId) || doctors[0] || null;
    if (!doctor) {
      return ok(res, { clinic, doctors, doctor: null, session: null, active_token: null, next_token: null, waiting_count: 0, entries: [] });
    }

    const today = todayDateStr();
    const session = await db.prepare('SELECT id, is_paused, pause_reason, doctor_delay_minutes, delay_reason FROM queue_sessions WHERE clinic_id = ? AND doctor_id = ? AND session_date = ?')
      .get(clinic.id, doctor.id, today);

    const rows = session
      ? await db.prepare("SELECT id, token_number, token_sequence, booking_type, queue_status, estimated_wait_minutes FROM queue_entries WHERE session_id = ? AND queue_status IN ('IN_CONSULTATION','CALLED','WAITING') ORDER BY priority_flag DESC, token_sequence ASC").all(session.id)
      : [];

    const activeRow = rows.find((r) => r.queue_status === 'IN_CONSULTATION') || rows.find((r) => r.queue_status === 'CALLED') || null;
    const nextRow = rows.find((r) => r.queue_status === 'WAITING') || null;

    return ok(res, {
      clinic,
      doctors,
      doctor,
      session: session || { is_paused: false, pause_reason: null, doctor_delay_minutes: 0 },
      active_token: activeRow?.token_number || null,
      next_token: nextRow?.token_number || null,
      waiting_count: rows.filter((r) => r.queue_status === 'WAITING').length,
      entries: rows.map((r) => ({
        id: r.id,
        token_number: r.token_number,
        booking_type: r.booking_type,
        queue_status: r.queue_status,
        estimated_wait_minutes: r.estimated_wait_minutes,
      })),
    });
  });
});

router.get('/public/summary', async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinics = (await db.prepare("SELECT COUNT(*) as c FROM clinics WHERE verification_status = 'APPROVED'").get()).c;
    const doctors = (await db.prepare("SELECT COUNT(*) as c FROM doctor_profiles WHERE verification_status = 'APPROVED'").get()).c;
    const services = (await db.prepare('SELECT COUNT(*) as c FROM healthcare_services').get()).c;
    const plans = await db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY monthly_price_inr ASC').all();
    return ok(res, { verified_clinics: clinics, verified_doctors: doctors, home_care_services: services, plans });
  });
});

router.get('/clinic/subscriptions/plans', async (_req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    return ok(res, await db.prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY monthly_price_inr ASC').all());
  });
});

router.get('/public/blog', async (_req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM blog_posts ORDER BY published_at DESC').all());
});

router.get('/public/blog/:slug', async (req, res) => {
  const db = getDb();
  const post = await db.prepare('SELECT * FROM blog_posts WHERE slug = ?').get(req.params.slug);
  if (!post) return fail(res, 404, 'POST_NOT_FOUND', 'Article not found');
  return ok(res, post);
});

router.post('/public/demo-requests', async (req, res) => {
  const { full_name, email, phone, clinic_name, city, message } = req.body || {};
  if (!full_name || !email) return fail(res, 400, 'VALIDATION_ERROR', 'Name and email are required');
  const db = getDb();
  const id = uuid();
  await db.prepare('INSERT INTO public_inquiries (id, inquiry_type, full_name, email, phone, clinic_name, city, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, 'DEMO_REQUEST', full_name, email, phone || '', clinic_name || '', city || '', message || '', nowIso());
  return ok(res, { id, status: 'RECEIVED', message: 'Demo request recorded. Our onboarding team will reach out.' }, undefined, 201);
});

router.post('/public/contact', async (req, res) => {
  const { full_name, email, phone, message } = req.body || {};
  if (!full_name || !email || !message) return fail(res, 400, 'VALIDATION_ERROR', 'Name, email, and message are required');
  const db = getDb();
  const id = uuid();
  await db.prepare('INSERT INTO public_inquiries (id, inquiry_type, full_name, email, phone, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, 'CONTACT', full_name, email, phone || '', message, nowIso());
  return ok(res, { id, status: 'RECEIVED', message: 'Inquiry submitted successfully.' }, undefined, 201);
});

module.exports = router;
