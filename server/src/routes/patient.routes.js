const { createAsyncRouter } = require('../utils/asyncRouter');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');
const { getDb, withTransaction, runWithTenantContext, withSystemRlsBypass, uuid, generateSchid, nowIso, todayDateStr } = require('../db/database');
const { authenticate, logAudit, ok, fail } = require('../middleware/auth');
const { getOrCreateSession, issueNextToken, computeSessionIntelligence, broadcastQueueUpdate } = require('../services/queueService');
const { estimateTravelRoute, resolveJourneyStatus } = require('../services/trafficService');
const { generatePrescriptionPdf } = require('../services/ehrService');
const { checkPlanEntitlement } = require('../services/billingService');
const { validateUploadFile } = require('../middleware/rateLimit');

const router = createAsyncRouter();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.use('/patient', authenticate());

async function getPatientRecordsForUser(db, user) {
  return db.prepare('SELECT * FROM patients WHERE user_id = ? OR phone_number = ?').all(user.id, user.phone_number);
}

async function isPatientOwnedRecord(db, user, patientId) {
  if (user.role === 'SUPER_ADMIN') return true;
  const pat = await db.prepare('SELECT id, user_id, phone_number FROM patients WHERE id = ?').get(patientId);
  return Boolean(pat && (pat.user_id === user.id || (user.phone_number && pat.phone_number === user.phone_number)));
}

router.get('/patient/dependents', async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM patient_dependents WHERE patient_user_id = ? ORDER BY created_at ASC').all(req.user.id));
});

router.post('/patient/dependents', async (req, res) => {
  const db = getDb();
  const count = (await db.prepare('SELECT COUNT(*) as c FROM patient_dependents WHERE patient_user_id = ?').get(req.user.id)).c;
  if (count >= 8) return fail(res, 400, 'MAX_DEPENDENTS', 'Maximum 8 family dependents allowed per account');

  const { full_name, relationship, gender, date_of_birth, blood_group, allergies, guardian_consent_signed, guardian_name } = req.body || {};
  if (!full_name || !relationship || !date_of_birth) return fail(res, 400, 'VALIDATION_ERROR', 'Full name, relationship, and DOB are required');

  const ageYears = (Date.now() - new Date(date_of_birth).getTime()) / (365.25 * 86400000);
  const isMinor = ageYears < 18;
  if (isMinor && !guardian_consent_signed) {
    return fail(res, 400, 'GUARDIAN_CONSENT_REQUIRED', 'DPDP Act 2023 requires parental/guardian consent for minor dependents (< 18 yrs)');
  }

  const id = uuid();
  const now = nowIso();
  await db.prepare(`
    INSERT INTO patient_dependents (id, patient_user_id, full_name, relationship, gender, date_of_birth, blood_group, allergies, is_minor, guardian_consent_signed, guardian_name, guardian_consent_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user.id, full_name, relationship, gender || 'Other', date_of_birth, blood_group || null, allergies || '', isMinor ? 1 : 0, guardian_consent_signed ? 1 : 0, guardian_name || req.user.full_name, guardian_consent_signed ? now : null, now);

  return ok(res, await db.prepare('SELECT * FROM patient_dependents WHERE id = ?').get(id), undefined, 201);
});

router.post('/patient/book-slot', async (req, res) => {
  const { clinic_id, branch_id, doctor_id, appointment_date, appointment_time, dependent_id, is_teleconsultation, chief_complaint } = req.body || {};
  if (!clinic_id || !doctor_id || !appointment_date) return fail(res, 400, 'VALIDATION_ERROR', 'clinic_id, doctor_id, and appointment_date required');

  const subCheck = await withSystemRlsBypass(() => checkPlanEntitlement(clinic_id, { resource: 'monthly_appointments' }));
  if (!subCheck.allowed) return fail(res, 403, subCheck.code, subCheck.message);

  const { doc, policy, dayCount } = await withSystemRlsBypass(async () => {
    const db = getDb();
    const d = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, clinic_id);
    const p = d ? await db.prepare('SELECT * FROM queue_policies WHERE clinic_id = ? AND doctor_id = ? LIMIT 1').get(clinic_id, doctor_id) : null;
    const cnt = d ? (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND doctor_id = ? AND appointment_date = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(clinic_id, doctor_id, appointment_date)).c : 0;
    return { doc: d, policy: p, dayCount: cnt };
  });
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  if (policy && policy.max_daily_capacity && dayCount >= policy.max_daily_capacity) {
    return fail(res, 409, 'DAILY_CAPACITY_REACHED', `Doctor daily OPD capacity (${policy.max_daily_capacity}) reached`);
  }

  const now = nowIso();
  const useBranch = branch_id || doc.primary_branch_id;
  let result;
  try {
    result = await runWithTenantContext({ clinicId: clinic_id, userId: req.user.id, role: 'PATIENT', bypassRls: true }, () =>
      withTransaction(async (tx) => {
        if (appointment_time) {
          const clash = await tx.prepare("SELECT id FROM appointments WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(doctor_id, appointment_date, appointment_time);
          if (clash) return { conflict: true };
        }
        let patient = await tx.prepare('SELECT * FROM patients WHERE clinic_id = ? AND (user_id = ? OR phone_number = ?) LIMIT 1').get(clinic_id, req.user.id, req.user.phone_number);
        if (!patient) {
          const pid = uuid();
          await tx.prepare('INSERT INTO patients (id, user_id, clinic_id, schid, full_name, phone_number, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .run(pid, req.user.id, clinic_id, generateSchid(), req.user.full_name, req.user.phone_number, req.user.email, now);
          patient = await tx.prepare('SELECT * FROM patients WHERE id = ?').get(pid);
        }

        const apptId = uuid();
        const ref = `APT-${appointment_date.slice(0, 4)}-${crypto.randomInt(1000, 9999)}-${apptId.slice(0, 4)}`;
        const fee = is_teleconsultation ? doc.teleconsult_fee : doc.consultation_fee;
        await tx.prepare(`
          INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, dependent_id, appointment_date, appointment_time, booking_type, appointment_source, is_teleconsultation, status, consultation_fee, chief_complaint, created_by_user_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'FIXED_SLOT', 'ONLINE', ?, 'CONFIRMED', ?, ?, ?, ?)
        `).run(apptId, ref, clinic_id, useBranch, doctor_id, patient.id, dependent_id || null, appointment_date, appointment_time || null, is_teleconsultation ? 1 : 0, fee, chief_complaint || '', req.user.id, now);

        return tx.prepare('SELECT * FROM appointments WHERE id = ?').get(apptId);
      })
    );
  } catch (err) {
    if (err?.code === '23505' || /UNIQUE/i.test(err?.message || '')) {
      return fail(res, 409, 'SLOT_TAKEN', 'Selected slot was just booked. Choose another slot.');
    }
    throw err;
  }

  if (result?.conflict) {
    return fail(res, 409, 'SLOT_TAKEN', 'Selected slot was just booked. Choose another slot.');
  }

  await logAudit({ actor: req.user, clinicId: clinic_id, action: 'PATIENT_BOOKED_SLOT', resourceType: 'APPOINTMENT', resourceId: result.id, ip: req.ip });
  return ok(res, result, undefined, 201);
});

router.post('/patient/join-live', async (req, res) => {
  const { clinic_id, branch_id, doctor_id, dependent_id, chief_complaint } = req.body || {};
  if (!clinic_id || !doctor_id) return fail(res, 400, 'VALIDATION_ERROR', 'clinic_id and doctor_id required');
  const subCheck = await withSystemRlsBypass(() => checkPlanEntitlement(clinic_id, { resource: 'monthly_appointments' }));
  if (!subCheck.allowed) return fail(res, 403, subCheck.code, subCheck.message);

  const today = todayDateStr();
  const { doc, policy, dayCount } = await withSystemRlsBypass(async () => {
    const db = getDb();
    const d = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ? AND clinic_id = ?').get(doctor_id, clinic_id);
    const p = d ? await db.prepare('SELECT * FROM queue_policies WHERE clinic_id = ? AND doctor_id = ? LIMIT 1').get(clinic_id, doctor_id) : null;
    const cnt = d ? (await db.prepare("SELECT COUNT(*) as c FROM appointments WHERE clinic_id = ? AND doctor_id = ? AND appointment_date = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(clinic_id, doctor_id, today)).c : 0;
    return { doc: d, policy: p, dayCount: cnt };
  });
  if (!doc) return fail(res, 404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  if (policy && policy.allow_live_queue === 0) {
    return fail(res, 403, 'LIVE_QUEUE_DISABLED', 'Remote live queue joining is disabled for this doctor');
  }
  if (policy && policy.max_daily_capacity && dayCount >= policy.max_daily_capacity) {
    return fail(res, 409, 'DAILY_CAPACITY_REACHED', `Doctor daily OPD capacity (${policy.max_daily_capacity}) reached`);
  }

  const now = nowIso();
  const useBranch = branch_id || doc.primary_branch_id;

  const out = await runWithTenantContext({ clinicId: clinic_id, userId: req.user.id, role: 'PATIENT', bypassRls: true }, () =>
    withTransaction(async (tx) => {
      let patient = await tx.prepare('SELECT * FROM patients WHERE clinic_id = ? AND (user_id = ? OR phone_number = ?) LIMIT 1').get(clinic_id, req.user.id, req.user.phone_number);
      if (!patient) {
        const pid = uuid();
        await tx.prepare('INSERT INTO patients (id, user_id, clinic_id, schid, full_name, phone_number, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(pid, req.user.id, clinic_id, generateSchid(), req.user.full_name, req.user.phone_number, req.user.email, now);
        patient = await tx.prepare('SELECT * FROM patients WHERE id = ?').get(pid);
      }

      const dup = await tx.prepare("SELECT * FROM queue_entries WHERE patient_id = ? AND doctor_id = ? AND queue_status IN ('WAITING','CALLED','IN_CONSULTATION')").get(patient.id, doctor_id);
      if (dup) throw Object.assign(new Error(`You already hold active token ${dup.token_number} for this doctor`), { status: 409 });

      const apptId = uuid();
      const ref = `QUE-${today.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(100, 999)}-${apptId.slice(0, 4)}`;
      await tx.prepare(`
        INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, dependent_id, appointment_date, booking_type, appointment_source, status, consultation_fee, chief_complaint, created_by_user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'LIVE_QUEUE', 'ONLINE', 'BOOKED', ?, ?, ?, ?)
      `).run(apptId, ref, clinic_id, useBranch, doctor_id, patient.id, dependent_id || null, today, doc.consultation_fee, chief_complaint || 'Live OPD Consultation', req.user.id, now);

      const session = await getOrCreateSession(tx, clinic_id, useBranch, doctor_id, today);
      const tok = await issueNextToken(tx, clinic_id, useBranch, doctor_id, today, 'A');
      const entryId = uuid();
      await tx.prepare(`
        INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'LIVE_QUEUE', 'WAITING', 'WAITING_AT_HOME', 20, ?)
      `).run(entryId, session.id, clinic_id, useBranch, doctor_id, apptId, patient.id, tok.token_number, tok.token_sequence, now);

      const intel = await computeSessionIntelligence(tx, session.id);
      const mine = intel.entries.find((e) => e.id === entryId);
      return { appointment: await tx.prepare('SELECT * FROM appointments WHERE id = ?').get(apptId), queue_entry: mine };
    })
  );

  await broadcastQueueUpdate(clinic_id, doctor_id, 'queue.patient_joined', { token_number: out.queue_entry.token_number });
  return ok(res, out, undefined, 201);
});

router.get('/patient/queue-ticket', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patRows = await getPatientRecordsForUser(db, req.user);
    if (!patRows.length) return ok(res, null);
    const patIds = patRows.map((p) => p.id);

    const entry = await db.prepare(`
      SELECT qe.*, a.booking_ref, a.appointment_date, a.appointment_time, a.chief_complaint,
             c.name as clinic_name, cb.name as branch_name, cb.address as branch_address, cb.latitude as branch_lat, cb.longitude as branch_lng,
             d.full_name as doctor_name, d.specialty, d.is_available_now
      FROM queue_entries qe
      JOIN appointments a ON a.id = qe.appointment_id
      JOIN clinics c ON c.id = qe.clinic_id
      JOIN clinic_branches cb ON cb.id = qe.branch_id
      JOIN doctor_profiles d ON d.id = qe.doctor_id
      WHERE qe.patient_id IN (${patIds.map(() => '?').join(',')})
        AND qe.queue_status IN ('WAITING','CALLED','IN_CONSULTATION','ON_HOLD','SKIPPED')
      ORDER BY qe.issued_at DESC LIMIT 1
    `).get(...patIds);

    if (!entry) return ok(res, null);

    const intel = await computeSessionIntelligence(db, entry.session_id);
    const enrichedMe = intel.entries.find((e) => e.id === entry.id) || entry;
    const aheadCount = intel.entries.filter((e) => ['WAITING', 'CALLED'].includes(e.queue_status) && e.token_sequence < entry.token_sequence).length;
    const totalInSession = intel.entries.filter((e) => !['CANCELLED', 'NO_SHOW'].includes(e.queue_status)).length;
    const completedCount = intel.entries.filter((e) => e.queue_status === 'COMPLETED').length;

    return ok(res, {
      ...entry,
      estimated_wait_minutes: enrichedMe.estimated_wait_minutes,
      estimated_wait_range: enrichedMe.estimated_wait_range,
      active_token: intel.active_token,
      next_token: intel.next_token,
      patients_ahead: aheadCount,
      confidence: intel.confidence,
      avg_consultation_minutes: intel.avg_consultation_minutes,
      is_paused: Boolean(intel.session.is_paused),
      pause_reason: intel.session.pause_reason,
      doctor_delay_minutes: intel.session.doctor_delay_minutes,
      delay_reason: intel.session.delay_reason,
      queue_progress_pct: totalInSession ? Math.round((completedCount / totalInSession) * 100) : 0,
    });
  });
});

router.get('/patient/traffic/departure-recommendation/:appointmentId', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare(`
      SELECT a.*, cb.latitude as dest_lat, cb.longitude as dest_lng, cb.address as dest_address, cb.name as branch_name,
             qe.id as queue_entry_id, qe.session_id, qe.token_number, qe.queue_status, qe.journey_stage, qe.estimated_wait_minutes,
             d.full_name as doctor_name, p.user_id as patient_user_id, p.phone_number as patient_phone
      FROM appointments a
      JOIN clinic_branches cb ON cb.id = a.branch_id
      JOIN doctor_profiles d ON d.id = a.doctor_id
      JOIN patients p ON p.id = a.patient_id
      LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
      WHERE a.id = ?
    `).get(req.params.appointmentId);

    if (!appt) return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    const isOwner = req.user.role === 'SUPER_ADMIN' || appt.patient_user_id === req.user.id || appt.patient_phone === req.user.phone_number;
    if (!isOwner) return fail(res, 403, 'FORBIDDEN', 'You can only view departure recommendations for your own appointments');

    const hasExplicitGps = Boolean(req.query.origin_lat && req.query.origin_lng);
    const locationConsentGranted = req.query.location_consent !== 'false';
    const originLat = hasExplicitGps && locationConsentGranted ? Number(req.query.origin_lat) : 12.9610;
    const originLng = hasExplicitGps && locationConsentGranted ? Number(req.query.origin_lng) : 77.6387;
    const originAddr = req.query.origin_address || 'Domlur 2nd Stage, Bengaluru';
    const bufferMins = Number(req.query.arrival_buffer_minutes || 15);

    const route = await estimateTravelRoute(originLat, originLng, appt.dest_lat || 12.9784, appt.dest_lng || 77.6408);

    let waitMins = appt.estimated_wait_minutes ?? 22;
    let confidence = 'MEDIUM';
    let isPaused = false;
    let delayMins = 0;

    if (appt.session_id) {
      const intel = await computeSessionIntelligence(db, appt.session_id);
      const mine = intel.entries.find((e) => e.id === appt.queue_entry_id);
      if (mine) waitMins = mine.estimated_wait_minutes;
      confidence = intel.confidence;
      isPaused = Boolean(intel.session.is_paused);
      delayMins = intel.session.doctor_delay_minutes || 0;
    }

    const expectedTurnAt = new Date(Date.now() + waitMins * 60000).toISOString();
    const depMs = new Date(expectedTurnAt).getTime() - route.duration_seconds * 1000 - bufferMins * 60000;
    const recommendedDepartureAt = new Date(depMs).toISOString();

    const statusCode = resolveJourneyStatus({
      queueStatus: appt.queue_status || 'WAITING',
      isPaused,
      doctorDelayMinutes: delayMins,
      recommendedDepartureAt,
      journeyStage: appt.journey_stage,
    });

    const now = nowIso();
    await db.prepare(`
      INSERT INTO departure_recommendations (id, appointment_id, patient_id, origin_lat, origin_lng, origin_address, arrival_buffer_minutes, traffic_duration_seconds, traffic_condition, traffic_source, expected_turn_at, recommended_departure_at, status_code, confidence, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(appointment_id) DO UPDATE SET
        origin_lat = excluded.origin_lat, origin_lng = excluded.origin_lng, origin_address = excluded.origin_address,
        arrival_buffer_minutes = excluded.arrival_buffer_minutes, traffic_duration_seconds = excluded.traffic_duration_seconds,
        traffic_condition = excluded.traffic_condition, traffic_source = excluded.traffic_source,
        expected_turn_at = excluded.expected_turn_at, recommended_departure_at = excluded.recommended_departure_at,
        status_code = excluded.status_code, confidence = excluded.confidence, updated_at = excluded.updated_at
    `).run(uuid(), appt.id, appt.patient_id, originLat, originLng, originAddr, bufferMins, route.duration_seconds, route.traffic_condition, route.source, expectedTurnAt, recommendedDepartureAt, statusCode, confidence, now);

    return ok(res, {
      appointment_id: appt.id,
      token_number: appt.token_number,
      status_code: statusCode,
      confidence,
      location_consent_granted: locationConsentGranted,
      estimated_wait_minutes: waitMins,
      expected_consultation_time: expectedTurnAt,
      recommended_departure_time: recommendedDepartureAt,
      arrival_buffer_minutes: bufferMins,
      doctor_delay_minutes: delayMins,
      is_paused: isPaused,
      route,
      last_updated: now,
    });
  });
});

router.post('/patient/traffic/update-origin', async (req, res) => {
  const { appointment_id, journey_stage } = req.body || {};
  if (!appointment_id) return fail(res, 400, 'VALIDATION_ERROR', 'appointment_id required');
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare('SELECT id, patient_id FROM appointments WHERE id = ?').get(appointment_id);
    if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
    if (!(await isPatientOwnedRecord(db, req.user, appt.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You can only update your own appointment journey');
    }
    if (journey_stage) {
      await db.prepare('UPDATE queue_entries SET journey_stage = ? WHERE appointment_id = ?').run(journey_stage, appointment_id);
    }
    return ok(res, { updated: true, journey_stage });
  });
});

router.get('/patient/appointments', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patRows = await getPatientRecordsForUser(db, req.user);
    if (!patRows.length) return ok(res, []);
    const patIds = patRows.map((p) => p.id);
    const filter = (req.query.filter || '').toUpperCase();

    let sql = `
      SELECT a.*, c.name as clinic_name, cb.name as branch_name, cb.address as branch_address,
             d.full_name as doctor_name, d.specialty, d.qualification,
             qe.token_number, qe.queue_status, qe.estimated_wait_minutes,
             tr.room_code as teleconsult_room_code
      FROM appointments a
      JOIN clinics c ON c.id = a.clinic_id
      JOIN clinic_branches cb ON cb.id = a.branch_id
      JOIN doctor_profiles d ON d.id = a.doctor_id
      LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
      LEFT JOIN teleconsultation_rooms tr ON tr.appointment_id = a.id
      WHERE a.patient_id IN (${patIds.map(() => '?').join(',')})
    `;
    if (filter === 'UPCOMING') sql += " AND a.status IN ('CONFIRMED','BOOKED','CHECKED_IN','IN_CONSULTATION')";
    else if (filter === 'COMPLETED') sql += " AND a.status = 'COMPLETED'";
    else if (filter === 'CANCELLED') sql += " AND a.status IN ('CANCELLED','NO_SHOW')";
    sql += ' ORDER BY a.appointment_date DESC, a.created_at DESC';

    return ok(res, await db.prepare(sql).all(...patIds));
  });
});

router.get('/patient/appointments/:id', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare(`
      SELECT a.*, c.name as clinic_name, cb.name as branch_name, cb.address as branch_address,
             d.full_name as doctor_name, d.specialty, d.qualification,
             qe.token_number, qe.queue_status, qe.estimated_wait_minutes,
             tr.room_code as teleconsult_room_code, pr.receipt_number, pr.amount as paid_amount, pr.payment_method
      FROM appointments a
      JOIN clinics c ON c.id = a.clinic_id
      JOIN clinic_branches cb ON cb.id = a.branch_id
      JOIN doctor_profiles d ON d.id = a.doctor_id
      LEFT JOIN queue_entries qe ON qe.appointment_id = a.id
      LEFT JOIN teleconsultation_rooms tr ON tr.appointment_id = a.id
      LEFT JOIN payment_records pr ON pr.appointment_id = a.id
      WHERE a.id = ?
    `).get(req.params.id);
    if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
    if (!(await isPatientOwnedRecord(db, req.user, appt.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You may only access your own appointments');
    }
    return ok(res, appt);
  });
});

router.post('/patient/appointments/:id/reschedule', async (req, res) => {
  const { appointment_date, appointment_time } = req.body || {};
  if (!appointment_date || !appointment_time) return fail(res, 400, 'VALIDATION_ERROR', 'New date and time required');
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
    if (!(await isPatientOwnedRecord(db, req.user, appt.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You may only reschedule your own appointments');
    }
    const clash = await db.prepare("SELECT id FROM appointments WHERE id != ? AND doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status NOT IN ('CANCELLED','NO_SHOW')").get(appt.id, appt.doctor_id, appointment_date, appointment_time);
    if (clash) return fail(res, 409, 'SLOT_CONFLICT', 'Requested slot is unavailable');
    if (!['CONFIRMED', 'BOOKED'].includes(appt.status)) {
      return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot reschedule a ${appt.status} appointment`);
    }
    await db.prepare('UPDATE appointments SET appointment_date = ?, appointment_time = ? WHERE id = ?').run(appointment_date, appointment_time, appt.id);
    return ok(res, await db.prepare('SELECT * FROM appointments WHERE id = ?').get(appt.id));
  });
});

router.post('/patient/appointments/:id/cancel', async (req, res) => {
  const { reason } = req.body || {};
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
    if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');
    if (!(await isPatientOwnedRecord(db, req.user, appt.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You may only cancel your own appointments');
    }
    if (!['CONFIRMED', 'BOOKED', 'CHECKED_IN'].includes(appt.status)) {
      return fail(res, 400, 'INVALID_APPOINTMENT_STATE', `Cannot cancel a ${appt.status} appointment`);
    }
    await db.prepare("UPDATE appointments SET status = 'CANCELLED', cancellation_reason = ? WHERE id = ?").run(reason || 'Cancelled by patient', appt.id);
    await db.prepare("UPDATE queue_entries SET queue_status = 'CANCELLED', journey_stage = 'APPOINTMENT_CANCELLED', cancelled_at = ? WHERE appointment_id = ?").run(nowIso(), appt.id);
    await broadcastQueueUpdate(appt.clinic_id, appt.doctor_id, 'queue.patient_cancelled');
    return ok(res, { cancelled: true });
  });
});

// --- PATIENT EHR, PRESCRIPTIONS, DOCUMENTS & SHARING ---
router.get('/patient/prescriptions', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patRows = await getPatientRecordsForUser(db, req.user);
    if (!patRows.length) return ok(res, []);
    const patIds = patRows.map((p) => p.id);

    const rows = await db.prepare(`
      SELECT p.*, pv.version_number, pv.diagnosis, pv.diagnosis_type, pv.chief_complaints, pv.examination_findings,
             pv.advice_and_precautions, pv.follow_up_date, pv.follow_up_instructions, pv.document_checksum, pv.verification_token, pv.finalized_at,
             c.name as clinic_name, d.full_name as doctor_name, d.specialty, d.medical_registration_number, d.registration_council
      FROM prescriptions p
      JOIN prescription_versions pv ON pv.id = p.current_version_id
      JOIN clinics c ON c.id = p.clinic_id
      JOIN doctor_profiles d ON d.id = p.doctor_id
      WHERE p.patient_id IN (${patIds.map(() => '?').join(',')}) AND p.status IN ('PUBLISHED','VOIDED')
      ORDER BY p.updated_at DESC
    `).all(...patIds);

    const enriched = [];
    for (const r of rows) {
      const meds = await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(r.current_version_id);
      enriched.push({ ...r, medications: meds });
    }
    return ok(res, enriched);
  });
});

router.get('/patient/prescriptions/:id/pdf', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const rx = await db.prepare('SELECT id, patient_id FROM prescriptions WHERE id = ?').get(req.params.id);
    if (!rx) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
    if (!(await isPatientOwnedRecord(db, req.user, rx.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You may only access your own prescriptions');
    }
    const filePath = await generatePrescriptionPdf(req.params.id);
    if (!filePath) return fail(res, 404, 'NOT_FOUND', 'Prescription not found');
    return res.sendFile(path.resolve(filePath));
  });
});

router.get('/patient/documents', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patRows = await getPatientRecordsForUser(db, req.user);
    if (!patRows.length) return ok(res, []);
    const patIds = patRows.map((p) => p.id);
    return ok(res, await db.prepare(`SELECT md.*, c.name as clinic_name FROM medical_documents md LEFT JOIN clinics c ON c.id = md.clinic_id WHERE md.patient_id IN (${patIds.map(() => '?').join(',')}) ORDER BY md.created_at DESC`).all(...patIds));
  });
});

router.post('/patient/documents', upload.single('file'), async (req, res) => {
  const fileCheck = validateUploadFile(req.file, 15 * 1024 * 1024);
  if (!fileCheck.valid) return fail(res, 400, 'INVALID_UPLOAD', fileCheck.message);
  const { title, document_type, notes } = req.body || {};
  if (!title) return fail(res, 400, 'VALIDATION_ERROR', 'Document title required');

  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patient = await db.prepare('SELECT * FROM patients WHERE user_id = ? OR phone_number = ? LIMIT 1').get(req.user.id, req.user.phone_number);
    if (!patient) return fail(res, 400, 'NO_PATIENT_PROFILE', 'Patient profile required');

    const dir = path.join(env.STORAGE_DIR, 'documents', patient.id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const fname = `${uuid()}_${(req.file?.originalname || 'upload.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const fullPath = path.join(dir, fname);
    const buf = req.file?.buffer || Buffer.from(`Patient Uploaded Record: ${title}`);
    fs.writeFileSync(fullPath, buf);

    const id = uuid();
    await db.prepare(`
      INSERT INTO medical_documents (id, clinic_id, patient_id, title, document_type, file_storage_path, file_size_bytes, mime_type, document_checksum, notes, uploaded_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, patient.clinic_id, patient.id, title, document_type || 'LAB_REPORT', fullPath, buf.length, req.file?.mimetype || 'application/pdf', crypto.createHash('sha256').update(buf).digest('hex'), notes || '', req.user.id, nowIso());
    return ok(res, await db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(id), undefined, 201);
  });
});

router.get('/patient/documents/:id/download', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const doc = await db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(req.params.id);
    if (!doc) return fail(res, 404, 'DOC_NOT_FOUND', 'Document not found');
    if (!(await isPatientOwnedRecord(db, req.user, doc.patient_id))) {
      return fail(res, 403, 'FORBIDDEN', 'You may only download your own medical documents');
    }
    if (fs.existsSync(doc.file_storage_path)) return res.download(doc.file_storage_path, `${doc.title}.pdf`);
    return res.type('text/plain').send(`Smart Clinic OS Health Vault Record\nTitle: ${doc.title}\nType: ${doc.document_type}\nNotes: ${doc.notes}\nChecksum: ${doc.document_checksum}`);
  });
});

router.get('/patient/timeline', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patRows = await getPatientRecordsForUser(db, req.user);
    if (!patRows.length) return ok(res, []);
    const patIds = patRows.map((p) => p.id);
    const ph = patIds.map(() => '?').join(',');

    const rxs = await db.prepare(`SELECT p.id, p.prescription_number as ref, pv.diagnosis as title, p.status, p.updated_at as event_date, d.full_name as subtitle, 'PRESCRIPTION' as kind FROM prescriptions p JOIN prescription_versions pv ON pv.id = p.current_version_id JOIN doctor_profiles d ON d.id = p.doctor_id WHERE p.patient_id IN (${ph})`).all(...patIds);
    const docs = await db.prepare(`SELECT id, document_type as ref, title, 'UPLOADED' as status, created_at as event_date, notes as subtitle, 'DOCUMENT' as kind FROM medical_documents WHERE patient_id IN (${ph})`).all(...patIds);
    const appts = await db.prepare(`SELECT a.id, a.booking_ref as ref, d.full_name as title, a.status, a.created_at as event_date, a.chief_complaint as subtitle, 'APPOINTMENT' as kind FROM appointments a JOIN doctor_profiles d ON d.id = a.doctor_id WHERE a.patient_id IN (${ph})`).all(...patIds);

    const combined = [...rxs, ...docs, ...appts].sort((a, b) => String(b.event_date || '').localeCompare(String(a.event_date || '')));
    return ok(res, combined);
  });
});

// Secure Record Sharing
router.post('/sharing/share', authenticate(), async (req, res) => {
  const { recipient_name, categories, expires_in_hours } = req.body || {};
  if (!recipient_name) return fail(res, 400, 'VALIDATION_ERROR', 'Recipient name required');
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const patient = await db.prepare('SELECT * FROM patients WHERE user_id = ? OR phone_number = ? LIMIT 1').get(req.user.id, req.user.phone_number);
    const id = uuid();
    const token = crypto.randomBytes(16).toString('hex');
    const hrs = Math.min(720, Math.max(1, Number(expires_in_hours || 24)));
    const expiresAt = new Date(Date.now() + hrs * 3600000).toISOString();

    await db.prepare(`
      INSERT INTO medical_record_shares (id, patient_id, user_id, share_token, recipient_name, categories_json, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, patient?.id || req.user.id, req.user.id, token, recipient_name, JSON.stringify(categories || ['PRESCRIPTION', 'LAB_REPORT']), expiresAt, nowIso());

    return ok(res, await db.prepare('SELECT * FROM medical_record_shares WHERE id = ?').get(id), undefined, 201);
  });
});

router.get('/sharing/shares/my', authenticate(), async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM medical_record_shares WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id));
});

router.delete('/sharing/share/:id', authenticate(), async (req, res) => {
  const db = getDb();
  await db.prepare('UPDATE medical_record_shares SET is_revoked = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return ok(res, { revoked: true });
});

// Notifications, Preferences, Support & Account Deletion
router.get('/patient/notifications/preferences', async (req, res) => {
  const db = getDb();
  let row = await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user.id);
  if (!row) {
    await db.prepare('INSERT INTO notification_preferences (id, user_id, updated_at) VALUES (?, ?, ?)').run(uuid(), req.user.id, nowIso());
    row = await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user.id);
  }
  return ok(res, row);
});

router.put('/patient/notifications/preferences', async (req, res) => {
  const { whatsapp_opt_in, sms_opt_in, push_opt_in, quiet_hours_start, quiet_hours_end } = req.body || {};
  const db = getDb();
  await db.prepare(`
    INSERT INTO notification_preferences (id, user_id, whatsapp_opt_in, sms_opt_in, push_opt_in, quiet_hours_start, quiet_hours_end, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      whatsapp_opt_in = excluded.whatsapp_opt_in, sms_opt_in = excluded.sms_opt_in, push_opt_in = excluded.push_opt_in,
      quiet_hours_start = excluded.quiet_hours_start, quiet_hours_end = excluded.quiet_hours_end, updated_at = excluded.updated_at
  `).run(uuid(), req.user.id, whatsapp_opt_in ? 1 : 0, sms_opt_in ? 1 : 0, push_opt_in ? 1 : 0, quiet_hours_start || '22:00', quiet_hours_end || '07:00', nowIso());
  return ok(res, await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user.id));
});

router.get('/patient/support-tickets', async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id));
});

router.post('/patient/support-tickets', async (req, res) => {
  const { subject, category, description } = req.body || {};
  if (!subject || !description) return fail(res, 400, 'VALIDATION_ERROR', 'Subject and description required');
  const db = getDb();
  const id = uuid();
  const now = nowIso();
  await db.prepare("INSERT INTO support_tickets (id, ticket_ref, user_id, role, subject, category, description, created_at, updated_at) VALUES (?, ?, ?, 'PATIENT', ?, ?, ?, ?, ?)")
    .run(id, `TKT-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`, req.user.id, subject, category || 'PATIENT_HELP', description, now, now);
  return ok(res, await db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id), undefined, 201);
});

router.get('/patient/account/export', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const user = await db.prepare('SELECT id, full_name, email, phone_number, role, language_pref, theme_pref, dpdp_consent_accepted, dpdp_consent_at, created_at FROM users WHERE id = ?').get(req.user.id);
    const patRows = await getPatientRecordsForUser(db, req.user);
    const patIds = patRows.map((p) => p.id);
    const dependents = await db.prepare('SELECT id, full_name, relationship, gender, date_of_birth, blood_group, allergies, is_minor, guardian_consent_signed, guardian_name, guardian_consent_at FROM patient_dependents WHERE patient_user_id = ?').all(req.user.id);
    const appointments = patIds.length
      ? await db.prepare(`SELECT id, booking_ref, clinic_id, doctor_id, appointment_date, appointment_time, booking_type, status, chief_complaint, created_at FROM appointments WHERE patient_id IN (${patIds.map(() => '?').join(',')}) ORDER BY created_at DESC`).all(...patIds)
      : [];
    const prescriptions = patIds.length
      ? await db.prepare(`SELECT p.id, p.prescription_number, p.clinic_id, p.status, pv.diagnosis, pv.diagnosis_type, pv.advice_and_precautions, pv.finalized_at FROM prescriptions p JOIN prescription_versions pv ON pv.id = p.current_version_id WHERE p.patient_id IN (${patIds.map(() => '?').join(',')}) ORDER BY p.created_at DESC`).all(...patIds)
      : [];
    const documents = patIds.length
      ? await db.prepare(`SELECT id, title, document_type, mime_type, file_size_bytes, document_checksum, created_at FROM medical_documents WHERE patient_id IN (${patIds.map(() => '?').join(',')}) ORDER BY created_at DESC`).all(...patIds)
      : [];
    const shares = await db.prepare('SELECT id, recipient_name, categories_json, expires_at, is_revoked, view_count, created_at FROM medical_record_shares WHERE user_id = ?').all(req.user.id);
    const consents = patIds.length
      ? await db.prepare(`SELECT id, clinic_id, abha_address, purpose_code, status, expiry_at, created_at FROM abdm_consents WHERE patient_id IN (${patIds.map(() => '?').join(',')})`).all(...patIds)
      : [];
    const notificationPreferences = await db.prepare('SELECT whatsapp_opt_in, sms_opt_in, push_opt_in, quiet_hours_start, quiet_hours_end, updated_at FROM notification_preferences WHERE user_id = ?').get(req.user.id);

    await logAudit({ actor: req.user, action: 'DPDP_DATA_EXPORTED', resourceType: 'USER', resourceId: req.user.id, ip: req.ip });
    return ok(res, {
      framework: 'DPDP_ACT_2023_DATA_PORTABILITY',
      exported_at: nowIso(),
      user,
      patient_profiles: patRows,
      dependents,
      appointments,
      prescriptions,
      medical_documents_metadata: documents,
      share_links: shares,
      abdm_consents: consents,
      notification_preferences: notificationPreferences || null,
    });
  });
});

router.delete('/patient/account', async (req, res) => {
  const now = nowIso();
  await withTransaction(async (tx) => {
    await tx.prepare("UPDATE users SET full_name = 'Erased Patient Account', email = NULL, is_active = 0, updated_at = ? WHERE id = ?").run(now, req.user.id);
    await tx.prepare('UPDATE patients SET email = NULL, is_active = 0 WHERE user_id = ?').run(req.user.id);
    await tx.prepare('UPDATE medical_record_shares SET is_revoked = 1 WHERE user_id = ?').run(req.user.id);
    await tx.prepare('UPDATE device_tokens SET is_active = 0 WHERE user_id = ?').run(req.user.id);
  });
  await logAudit({ actor: req.user, action: 'DPDP_RIGHT_TO_ERASURE', resourceType: 'USER', resourceId: req.user.id, ip: req.ip });
  return ok(res, {
    erased: true,
    shares_revoked: true,
    device_tokens_deactivated: true,
    message: 'Discovery identity anonymized and share/device tokens revoked; statutory clinical records archived securely for 7 years per IMC regulations.',
  });
});

module.exports = router;
