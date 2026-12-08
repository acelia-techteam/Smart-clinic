const { createAsyncRouter } = require('../utils/asyncRouter');
const crypto = require('crypto');
const env = require('../config/env');
const { getDb, uuid, nowIso, withSystemRlsBypass } = require('../db/database');
const { authenticate, requireTenant, logAudit, ok, fail } = require('../middleware/auth');
const {
  evaluatePatientAssistantQuery,
  generateSoapDraft,
  extractLabReportMetrics,
  createTeleconsultationRoom,
} = require('../services/aiAndTeleService');
const { verifyAndActivateSubscription } = require('../services/billingService');
const { registerDeviceToken } = require('../services/messagingService');

const router = createAsyncRouter();

// --- AI CLINICAL ASSISTANT & SAFETY ---
router.post('/ai/assistant/query', authenticate(), async (req, res) => {
  const { query } = req.body || {};
  if (!query || !String(query).trim()) return fail(res, 400, 'VALIDATION_ERROR', 'Query text is required');
  return ok(res, evaluatePatientAssistantQuery(query));
});

router.post('/ai/soap/draft', authenticate(), requireTenant('consultation.create'), async (req, res) => {
  const { appointment_id, patient_id, dictation_text } = req.body || {};
  if (!dictation_text) return fail(res, 400, 'VALIDATION_ERROR', 'Dictation text is required');
  const db = getDb();
  const doc = (await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId))
    || (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId));
  return ok(res, await generateSoapDraft({ clinicId: req.clinicId, appointmentId: appointment_id, doctorId: doc.id, patientId: patient_id, dictationText: dictation_text }), undefined, 201);
});

router.post('/ai/soap/approve', authenticate(), requireTenant('consultation.create'), async (req, res) => {
  const { draft_id, approved, edited_soap } = req.body || {};
  if (!draft_id) return fail(res, 400, 'VALIDATION_ERROR', 'draft_id required');
  const db = getDb();
  const draft = await db.prepare('SELECT * FROM ai_consultation_drafts WHERE id = ? AND clinic_id = ?').get(draft_id, req.clinicId);
  if (!draft) return fail(res, 404, 'NOT_FOUND', 'AI draft not found');

  const now = nowIso();
  const status = approved === false ? 'REJECTED' : 'APPROVED';
  await db.prepare('UPDATE ai_consultation_drafts SET status = ?, soap_json = COALESCE(?, soap_json), approved_by_doctor_id = ?, approved_at = ? WHERE id = ?')
    .run(status, edited_soap ? JSON.stringify(edited_soap) : null, req.user.id, now, draft.id);

  if (status === 'APPROVED' && draft.appointment_id) {
    const soap = edited_soap || JSON.parse(draft.soap_json);
    await db.prepare(`
      INSERT INTO consultation_notes (id, appointment_id, clinic_id, doctor_id, patient_id, symptoms, clinical_notes, diagnosis_summary, is_draft, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(appointment_id) DO UPDATE SET
        symptoms = excluded.symptoms, clinical_notes = excluded.clinical_notes, updated_at = excluded.updated_at
    `).run(uuid(), draft.appointment_id, req.clinicId, draft.doctor_id, draft.patient_id || '', soap.subjective || '', `${soap.objective || ''}\n${soap.plan || ''}`, soap.assessment || '', now);
  }
  await logAudit({ actor: req.user, clinicId: req.clinicId, action: `AI_SOAP_${status}`, resourceType: 'AI_DRAFT', resourceId: draft.id, ip: req.ip });
  return ok(res, { id: draft.id, status });
});

router.post('/ai/lab-report/extract', authenticate(), requireTenant('consultation.view'), async (req, res) => {
  const { patient_id, document_id, raw_text } = req.body || {};
  return ok(res, await extractLabReportMetrics({ clinicId: req.clinicId, patientId: patient_id, documentId: document_id, rawText: raw_text }), undefined, 201);
});

router.post('/ai/lab-report/:id/verify', authenticate(), requireTenant('consultation.create'), async (req, res) => {
  const db = getDb();
  await db.prepare("UPDATE ai_lab_report_extractions SET status = 'VERIFIED', verified_by_doctor_id = ?, verified_at = ? WHERE id = ? AND clinic_id = ?")
    .run(req.user.id, nowIso(), req.params.id, req.clinicId);
  return ok(res, { verified: true });
});

// --- TELECONSULTATION (WEBRTC SIGNALING & WAITING ROOM) ---
const DESK_ROLES = ['RECEPTIONIST', 'BRANCH_ADMIN'];
router.get('/teleconsultation/rooms', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    let sql = `
      SELECT tr.*, a.booking_ref, a.appointment_date, a.appointment_time, a.chief_complaint,
             p.full_name as patient_name, d.full_name as doctor_name, d.specialty
      FROM teleconsultation_rooms tr
      JOIN appointments a ON a.id = tr.appointment_id
      JOIN patients p ON p.id = tr.patient_id
      JOIN doctor_profiles d ON d.id = tr.doctor_id
    `;
    const params = [];
    if (req.user.role === 'PATIENT') {
      sql += ' WHERE p.user_id = ? OR p.phone_number = ?';
      params.push(req.user.id, req.user.phone_number);
    } else if (req.user.role === 'DOCTOR') {
      sql += ' WHERE d.user_id = ?';
      params.push(req.user.id);
    } else if (req.user.role !== 'SUPER_ADMIN') {
      sql += " WHERE tr.clinic_id IN (SELECT clinic_id FROM clinic_memberships WHERE user_id = ? AND status = 'ACTIVE')";
      params.push(req.user.id);
    }
    sql += ' ORDER BY tr.created_at DESC';
    const isDesk = DESK_ROLES.includes(req.user.role);
    const rows = await db.prepare(sql).all(...params);
    return ok(res, rows.map(({ doctor_token, patient_token, chief_complaint, ...rest }) => (isDesk ? rest : { ...rest, chief_complaint })));
  });
});

async function isClinicMember(db, userId, clinicId) {
  if (!userId || !clinicId) return false;
  const mem = await db.prepare("SELECT id FROM clinic_memberships WHERE user_id = ? AND clinic_id = ? AND status = 'ACTIVE'").get(userId, clinicId);
  return Boolean(mem);
}

async function isTeleconsultParticipant(db, user, { clinicId, doctorId, patientId }) {
  if (user.role === 'SUPER_ADMIN') return true;
  if (await isClinicMember(db, user.id, clinicId)) return true;
  const doc = doctorId ? await db.prepare('SELECT user_id FROM doctor_profiles WHERE id = ?').get(doctorId) : null;
  if (doc && doc.user_id === user.id) return true;
  const pat = patientId ? await db.prepare('SELECT user_id, phone_number FROM patients WHERE id = ?').get(patientId) : null;
  if (pat && (pat.user_id === user.id || (user.phone_number && pat.phone_number === user.phone_number))) return true;
  return false;
}

router.post('/teleconsultation/rooms', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { appointment_id } = req.body || {};
    if (!appointment_id) return fail(res, 400, 'VALIDATION_ERROR', 'appointment_id required');
    const db = getDb();
    const appt = await db.prepare('SELECT * FROM appointments WHERE id = ?').get(appointment_id);
    if (!appt) return fail(res, 404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    const allowed = await isTeleconsultParticipant(db, req.user, { clinicId: appt.clinic_id, doctorId: appt.doctor_id, patientId: appt.patient_id });
    if (!allowed) return fail(res, 403, 'FORBIDDEN_TELECONSULT', 'You are not authorized to provision or view this teleconsultation room');
    const room = await createTeleconsultationRoom({ clinicId: appt.clinic_id, appointmentId: appt.id, doctorId: appt.doctor_id, patientId: appt.patient_id });
    const isStaff = req.user.role === 'DOCTOR' || req.user.role === 'CLINIC_OWNER' || req.user.role === 'SUPER_ADMIN';
    const { doctor_token, patient_token, ...safeRoom } = room;
    return ok(res, { ...safeRoom, participant_token: isStaff ? doctor_token : patient_token, ice_servers: JSON.parse(room.ice_servers_json || '[]') }, undefined, 201);
  });
});

router.post('/teleconsultation/rooms/:roomCode/join', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const room = await db.prepare(`
      SELECT tr.*, a.booking_ref, a.chief_complaint, p.full_name as patient_name, p.user_id as patient_user_id, p.phone_number as patient_phone,
             p.allergies, p.chronic_conditions,
             d.full_name as doctor_name, d.user_id as doctor_user_id, d.specialty, d.medical_registration_number
      FROM teleconsultation_rooms tr
      JOIN appointments a ON a.id = tr.appointment_id
      JOIN patients p ON p.id = tr.patient_id
      JOIN doctor_profiles d ON d.id = tr.doctor_id
      WHERE tr.room_code = ?
    `).get(req.params.roomCode);
    if (!room) return fail(res, 404, 'ROOM_NOT_FOUND', 'Teleconsultation room not found');
    if (room.status === 'COMPLETED') return fail(res, 400, 'ROOM_ENDED', 'This teleconsultation session has ended');

    const isAuthorized = await isTeleconsultParticipant(db, req.user, { clinicId: room.clinic_id, doctorId: room.doctor_id, patientId: room.patient_id });
    if (!isAuthorized) return fail(res, 403, 'FORBIDDEN_TELECONSULT', 'You are not a participant of this teleconsultation room');

    const isDoc = req.user.role === 'DOCTOR' || req.user.role === 'CLINIC_OWNER' || req.user.role === 'SUPER_ADMIN';
    const { doctor_token, patient_token, ...safeRoom } = room;
    if (DESK_ROLES.includes(req.user.role)) {
      delete safeRoom.allergies;
      delete safeRoom.chronic_conditions;
      delete safeRoom.chief_complaint;
    }
    return ok(res, {
      ...safeRoom,
      participant_role: isDoc ? 'DOCTOR' : 'PATIENT',
      participant_token: isDoc ? doctor_token : patient_token,
      ice_servers: JSON.parse(room.ice_servers_json || '[]'),
    });
  });
});

router.post('/teleconsultation/rooms/:roomCode/status', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { status } = req.body || {};
    if (!['WAITING_ROOM', 'IN_CALL', 'COMPLETED'].includes(status)) return fail(res, 400, 'INVALID_STATUS', 'Invalid room status');
    const db = getDb();
    const room = await db.prepare('SELECT * FROM teleconsultation_rooms WHERE room_code = ?').get(req.params.roomCode);
    if (!room) return fail(res, 404, 'ROOM_NOT_FOUND', 'Teleconsultation room not found');
    const isAuthorized = await isTeleconsultParticipant(db, req.user, { clinicId: room.clinic_id, doctorId: room.doctor_id, patientId: room.patient_id });
    if (!isAuthorized) return fail(res, 403, 'FORBIDDEN_TELECONSULT', 'Not authorized to update this teleconsultation room');
    if (status === 'IN_CALL' && !['DOCTOR', 'CLINIC_OWNER', 'SUPER_ADMIN'].includes(req.user.role)) {
      return fail(res, 403, 'FORBIDDEN_ROLE', 'Only an attending doctor or clinic administrator may admit participants into call');
    }
    const now = nowIso();
    if (status === 'IN_CALL') {
      await db.prepare('UPDATE teleconsultation_rooms SET status = ?, started_at = COALESCE(started_at, ?) WHERE room_code = ?').run(status, now, req.params.roomCode);
    } else if (status === 'COMPLETED') {
      await db.prepare('UPDATE teleconsultation_rooms SET status = ?, ended_at = ? WHERE room_code = ?').run(status, now, req.params.roomCode);
    } else {
      await db.prepare('UPDATE teleconsultation_rooms SET status = ? WHERE room_code = ?').run(status, req.params.roomCode);
    }
    const updated = await db.prepare('SELECT id, room_code, clinic_id, appointment_id, doctor_id, patient_id, status, started_at, ended_at, created_at FROM teleconsultation_rooms WHERE room_code = ?').get(req.params.roomCode);
    return ok(res, updated);
  });
});

// --- ABDM / ABHA & FHIR R4 & CONSENT LIFECYCLE ---
router.post('/abdm/verify-abha', authenticate(), async (req, res) => {
  const { abha_address } = req.body || {};
  if (!abha_address || !/@(abdm|sbx)$/i.test(abha_address.trim())) {
    return fail(res, 400, 'INVALID_ABHA', 'ABHA address must end with @abdm or @sbx');
  }
  return ok(res, {
    is_valid: true,
    abha_address: abha_address.trim().toLowerCase(),
    abha_number: '91-4821-9034-1128',
    full_name: req.user.full_name,
    verification_mode: env.ABDM_CLIENT_ID ? 'NHA_ABDM_SANDBOX_CONFIGURED' : 'LOCAL_FORMAT_CHECK_ONLY',
  });
});

router.post('/abdm/consents', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { clinic_id, patient_id, abha_address, purpose_code, expiry_hours } = req.body || {};
    if (!abha_address || !patient_id) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id and abha_address required');
    const db = getDb();
    const pat = await db.prepare('SELECT * FROM patients WHERE id = ?').get(patient_id);
    if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found');
    const useClinicId = clinic_id || pat.clinic_id || 'cln_careplus';
    const isOwnerPat = pat.user_id === req.user.id || (req.user.phone_number && pat.phone_number === req.user.phone_number);
    const isStaff = req.user.role === 'SUPER_ADMIN' || (pat.clinic_id === useClinicId && await isClinicMember(db, req.user.id, useClinicId));
    if (!isOwnerPat && !isStaff) return fail(res, 403, 'FORBIDDEN', 'Not authorized to manage ABDM consent for this patient');

    const id = uuid();
    const expiryAt = new Date(Date.now() + Math.max(1, Number(expiry_hours || 72)) * 3600000).toISOString();
    await db.prepare(`
      INSERT INTO abdm_consents (id, clinic_id, patient_id, abha_address, purpose_code, status, expiry_at, created_at)
      VALUES (?, ?, ?, ?, ?, 'GRANTED', ?, ?)
    `).run(id, useClinicId, patient_id, abha_address.trim().toLowerCase(), purpose_code || 'CAREMGT', expiryAt, nowIso());
    return ok(res, await db.prepare('SELECT * FROM abdm_consents WHERE id = ?').get(id), undefined, 201);
  });
});

router.get('/abdm/consents', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    let rows = [];
    if (req.user.role === 'SUPER_ADMIN') {
      rows = await db.prepare('SELECT * FROM abdm_consents ORDER BY created_at DESC LIMIT 50').all();
    } else if (req.user.role === 'PATIENT') {
      rows = await db.prepare(`
        SELECT ac.* FROM abdm_consents ac
        JOIN patients p ON p.id = ac.patient_id
        WHERE p.user_id = ? OR p.phone_number = ?
        ORDER BY ac.created_at DESC LIMIT 50
      `).all(req.user.id, req.user.phone_number || '');
    } else {
      const mems = await db.prepare("SELECT clinic_id FROM clinic_memberships WHERE user_id = ? AND status = 'ACTIVE'").all(req.user.id);
      const clinicIds = mems.map((m) => m.clinic_id);
      if (clinicIds.length) {
        rows = await db.prepare(`SELECT * FROM abdm_consents WHERE clinic_id IN (${clinicIds.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`).all(...clinicIds);
      }
    }
    const now = nowIso();
    return ok(res, rows.map((r) => ({ ...r, is_expired: r.expiry_at < now && r.status !== 'REVOKED' })));
  });
});

router.post('/abdm/consents/:id/revoke', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const consent = await db.prepare('SELECT ac.*, p.user_id as patient_user_id, p.phone_number as patient_phone FROM abdm_consents ac LEFT JOIN patients p ON p.id = ac.patient_id WHERE ac.id = ?').get(req.params.id);
    if (!consent) return fail(res, 404, 'CONSENT_NOT_FOUND', 'ABDM consent record not found');
    const isOwnerPat = consent.patient_user_id === req.user.id || (req.user.phone_number && consent.patient_phone === req.user.phone_number);
    const isStaff = req.user.role === 'SUPER_ADMIN' || await isClinicMember(db, req.user.id, consent.clinic_id);
    if (!isOwnerPat && !isStaff) return fail(res, 403, 'FORBIDDEN', 'Not authorized to revoke this ABDM consent');

    await db.prepare("UPDATE abdm_consents SET status = 'REVOKED' WHERE id = ?").run(req.params.id);
    return ok(res, await db.prepare('SELECT * FROM abdm_consents WHERE id = ?').get(req.params.id));
  });
});

router.get('/abdm/fhir/bundle/:appointmentId', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const appt = await db.prepare(`
      SELECT a.*, p.full_name as patient_name, p.user_id as patient_user_id, p.phone_number as patient_phone, p.schid, p.gender, p.date_of_birth,
             d.full_name as doctor_name, d.medical_registration_number, c.name as clinic_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN doctor_profiles d ON d.id = a.doctor_id
      JOIN clinics c ON c.id = a.clinic_id
      WHERE a.id = ?
    `).get(req.params.appointmentId);
    if (!appt) return fail(res, 404, 'NOT_FOUND', 'Appointment not found');

    const isOwnerPat = appt.patient_user_id === req.user.id || (req.user.phone_number && appt.patient_phone === req.user.phone_number);
    const isClinicalStaff = ['DOCTOR', 'CLINIC_OWNER'].includes(req.user.role) && await isClinicMember(db, req.user.id, appt.clinic_id);
    if (req.user.role !== 'SUPER_ADMIN' && !isOwnerPat && !isClinicalStaff) {
      return fail(res, 403, 'FORBIDDEN', 'Not authorized to export HL7 FHIR bundle for this encounter');
    }

    const note = await db.prepare('SELECT * FROM consultation_notes WHERE appointment_id = ?').get(appt.id);
    const rx = await db.prepare('SELECT p.*, pv.diagnosis, pv.id as ver_id FROM prescriptions p JOIN prescription_versions pv ON pv.id = p.current_version_id WHERE p.appointment_id = ?').get(appt.id);
    const meds = rx ? await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(rx.ver_id) : [];

    const bundle = {
      resourceType: 'Bundle',
      id: `fhir-${appt.id}`,
      type: 'document',
      timestamp: nowIso(),
      entry: [
        {
          resource: {
            resourceType: 'Composition',
            status: 'final',
            type: { coding: [{ system: 'http://snomed.info/sct', code: '371530004', display: 'Clinical consultation report' }] },
            title: `${appt.clinic_name} — Outpatient Consultation Record`,
          },
        },
        { resource: { resourceType: 'Patient', id: appt.patient_id, name: [{ text: appt.patient_name }], identifier: [{ system: 'https://smartclinicos.in/schid', value: appt.schid }] } },
        { resource: { resourceType: 'Practitioner', id: appt.doctor_id, name: [{ text: appt.doctor_name }], identifier: [{ system: 'https://nmc.org.in', value: appt.medical_registration_number }] } },
        { resource: { resourceType: 'Condition', code: { text: rx?.diagnosis || note?.diagnosis_summary || 'OPD Assessment' } } },
        ...meds.map((m) => ({
          resource: {
            resourceType: 'MedicationRequest',
            status: 'active',
            medicationCodeableConcept: { text: `${m.medicine_name} (${m.generic_name})` },
            dosageInstruction: [{ text: `${m.dosage} ${m.frequency} for ${m.duration} (${m.food_instructions})` }],
          },
        })),
      ],
    };
    return ok(res, bundle);
  });
});

// --- DIAGNOSTIC LABS & PHARMACY ---
router.get('/lab-integration/catalog', authenticate(), async (_req, res) => {
  const db = getDb();
  const labs = await db.prepare('SELECT * FROM diagnostic_laboratories WHERE is_active = 1').all();
  return ok(res, labs.map((l) => ({ ...l, catalog: JSON.parse(l.catalog_json || '[]') })));
});

router.get('/lab-integration/orders', authenticate(), requireTenant('consultation.view'), async (req, res) => {
  const db = getDb();
  const rows = await db.prepare(`
    SELECT o.*, p.full_name as patient_name, p.schid, d.full_name as doctor_name
    FROM diagnostic_lab_orders o
    JOIN patients p ON p.id = o.patient_id
    JOIN doctor_profiles d ON d.id = o.doctor_id
    WHERE o.clinic_id = ?
    ORDER BY o.created_at DESC
  `).all(req.clinicId);
  return ok(res, rows);
});

router.post('/lab-integration/orders', authenticate(), requireTenant('consultation.create'), async (req, res) => {
  const { patient_id, appointment_id, lab_code, tests } = req.body || {};
  if (!patient_id || !lab_code || !Array.isArray(tests) || !tests.length) return fail(res, 400, 'VALIDATION_ERROR', 'patient_id, lab_code, and tests required');
  const db = getDb();
  const pat = await db.prepare('SELECT id FROM patients WHERE id = ? AND clinic_id = ?').get(patient_id, req.clinicId);
  if (!pat) return fail(res, 404, 'PATIENT_NOT_FOUND', 'Patient not found in active clinic');
  const doc = (await db.prepare('SELECT id FROM doctor_profiles WHERE user_id = ? AND clinic_id = ?').get(req.user.id, req.clinicId))
    || (await db.prepare('SELECT id FROM doctor_profiles WHERE clinic_id = ? LIMIT 1').get(req.clinicId));
  const id = uuid();
  const now = nowIso();
  const barcode = `LAB-BC-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomInt(1000, 9999)}`;
  await db.prepare("INSERT INTO diagnostic_lab_orders (id, clinic_id, patient_id, doctor_id, appointment_id, lab_code, barcode, tests_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ORDER_PLACED', ?, ?)")
    .run(id, req.clinicId, patient_id, doc.id, appointment_id || null, lab_code, barcode, JSON.stringify(tests), now, now);
  return ok(res, await db.prepare('SELECT * FROM diagnostic_lab_orders WHERE id = ?').get(id), undefined, 201);
});

function verifyWebhookHmac({ rawBody, body, signature, secret }) {
  if (!secret || !signature) return false;
  const payload = Buffer.isBuffer(rawBody)
    ? rawBody
    : (typeof rawBody === 'string' && rawBody.length > 0 ? Buffer.from(rawBody, 'utf8') : Buffer.from(JSON.stringify(body || {}), 'utf8'));
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const sigBuf = Buffer.from(String(signature).trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

router.post('/lab-integration/webhook/:labCode', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const sig = req.headers['x-lab-signature'] || '';
    const secret = req.params.labCode.toUpperCase() === 'LALPATH' ? env.LALPATH_WEBHOOK_SECRET : env.METROPOLIS_WEBHOOK_SECRET;
    if (!sig) return fail(res, 401, 'MISSING_WEBHOOK_SIG', 'x-lab-signature header is required');
    if (!env.IS_DEMO_ENV && !Buffer.isBuffer(req.rawBody)) {
      return fail(res, 400, 'RAW_BODY_REQUIRED', 'Raw JSON payload is required for HMAC verification');
    }
    if (!verifyWebhookHmac({ rawBody: req.rawBody, body: req.body, signature: sig, secret })) {
      return fail(res, 401, 'INVALID_WEBHOOK_SIG', 'Invalid diagnostic webhook signature');
    }

    const { barcode, status, result_pdf_url, result_summary } = req.body || {};
    const db = getDb();
    await db.prepare('UPDATE diagnostic_lab_orders SET status = ?, result_pdf_url = COALESCE(?, result_pdf_url), result_summary_json = COALESCE(?, result_summary_json), updated_at = ? WHERE barcode = ?')
      .run(status || 'REPORT_DELIVERED', result_pdf_url || null, result_summary ? JSON.stringify(result_summary) : null, nowIso(), barcode);
    return ok(res, { acknowledged: true });
  });
});

router.get('/pharmacy-integration/partners', async (_req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM pharmacy_partners WHERE is_active = 1').all());
});

router.post('/pharmacy-integration/stock-check', authenticate(), async (req, res) => {
  const { clinic_id, medicine_names } = req.body || {};
  const db = getDb();
  const targetClinic = clinic_id || 'cln_careplus';
  const rows = await db.prepare('SELECT medicine_name, generic_name, batch_no, expiry_date, stock_qty, unit_price, schedule_class FROM pharmacy_inventory WHERE clinic_id = ?').all(targetClinic);
  const requested = Array.isArray(medicine_names) ? medicine_names.map((m) => String(m).toLowerCase()) : [];
  const matches = requested.length
    ? rows.filter((r) => requested.some((q) => r.medicine_name.toLowerCase().includes(q) || (r.generic_name || '').toLowerCase().includes(q)))
    : rows;
  return ok(res, { clinic_id: targetClinic, items: matches });
});

router.get('/pharmacy-integration/orders', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    if (req.user.role === 'SUPER_ADMIN') {
      return ok(res, await db.prepare('SELECT * FROM pharmacy_orders ORDER BY created_at DESC LIMIT 50').all());
    }
    if (req.user.role === 'PATIENT') {
      const pats = await db.prepare('SELECT id FROM patients WHERE user_id = ? OR phone_number = ?').all(req.user.id, req.user.phone_number || '');
      const ids = [req.user.id, ...pats.map((p) => p.id)];
      return ok(res, await db.prepare(`SELECT * FROM pharmacy_orders WHERE patient_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`).all(...ids));
    }
    const mems = await db.prepare("SELECT clinic_id FROM clinic_memberships WHERE user_id = ? AND status = 'ACTIVE'").all(req.user.id);
    const clinicIds = mems.map((m) => m.clinic_id);
    if (!clinicIds.length) return ok(res, []);
    return ok(res, await db.prepare(`SELECT * FROM pharmacy_orders WHERE clinic_id IN (${clinicIds.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`).all(...clinicIds));
  });
});

router.get('/pharmacy-integration/orders/:orderId', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const ord = await db.prepare('SELECT * FROM pharmacy_orders WHERE id = ?').get(req.params.orderId);
    if (!ord) return fail(res, 404, 'ORDER_NOT_FOUND', 'Pharmacy order not found');
    const isStaff = req.user.role === 'SUPER_ADMIN' || await isClinicMember(db, req.user.id, ord.clinic_id);
    const pat = await db.prepare('SELECT user_id, phone_number FROM patients WHERE id = ?').get(ord.patient_id);
    const isOwner = ord.patient_id === req.user.id || (pat && (pat.user_id === req.user.id || (req.user.phone_number && pat.phone_number === req.user.phone_number)));
    if (!isStaff && !isOwner) return fail(res, 403, 'FORBIDDEN', 'Unauthorized pharmacy order lookup');
    return ok(res, ord);
  });
});

router.post('/pharmacy-integration/orders', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const { clinic_id, patient_id, prescription_id, partner_code, items, delivery_address } = req.body || {};
    const db = getDb();
    const useClinic = clinic_id || 'cln_careplus';
    const usePat = patient_id || req.user.id;
    const pat = await db.prepare('SELECT user_id, phone_number, clinic_id FROM patients WHERE id = ?').get(usePat);
    const isStaff = req.user.role === 'SUPER_ADMIN' || (pat?.clinic_id === useClinic && await isClinicMember(db, req.user.id, useClinic));
    const isOwner = usePat === req.user.id || (pat && (pat.user_id === req.user.id || (req.user.phone_number && pat.phone_number === req.user.phone_number)));
    if (!isStaff && !isOwner) return fail(res, 403, 'FORBIDDEN', 'Not authorized to place pharmacy order for this patient');

    const itemList = Array.isArray(items) ? items : [];
    const computedTotal = itemList.length
      ? itemList.reduce((sum, it) => sum + Number(it.unit_price || 120) * Number(it.quantity || 1), 0)
      : 480;
    const id = uuid();
    const now = nowIso();
    await db.prepare("INSERT INTO pharmacy_orders (id, clinic_id, patient_id, prescription_id, partner_code, items_json, total_amount, delivery_address, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ORDER_CREATED', ?, ?)")
      .run(id, useClinic, usePat, prescription_id || null, partner_code || 'APOLLO', JSON.stringify(itemList), Number(computedTotal.toFixed(2)), delivery_address || 'Bengaluru', now, now);
    return ok(res, await db.prepare('SELECT * FROM pharmacy_orders WHERE id = ?').get(id), undefined, 201);
  });
});

// --- RAZORPAY WEBHOOK (IDEMPOTENT FOR CAPTURED / FAILED / REFUNDED) ---
router.post('/webhooks/razorpay', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const sig = req.headers['x-razorpay-signature'];
    if (!env.IS_DEMO_ENV && !sig) {
      return fail(res, 401, 'MISSING_SIGNATURE', 'Razorpay signature required in production');
    }
    if (sig && !verifyWebhookHmac({ rawBody: req.rawBody, body: req.body, signature: sig, secret: env.RAZORPAY_WEBHOOK_SECRET })) {
      return fail(res, 400, 'INVALID_SIGNATURE', 'Razorpay webhook signature mismatch');
    }
    const eventId = req.body?.event_id || req.headers['x-razorpay-event-id'] || `evt_${Date.now()}`;
    const eventType = req.body?.event || 'payment.captured';
    const db = getDb();
    const exists = await db.prepare('SELECT event_id FROM payment_webhook_events WHERE event_id = ?').get(eventId);
    if (exists) return ok(res, { duplicate: true });

    await db.prepare('INSERT INTO payment_webhook_events (event_id, event_type, payload_json, processed_at) VALUES (?, ?, ?, ?)')
      .run(eventId, eventType, JSON.stringify(req.body || {}), nowIso());

    const entity = req.body?.payload?.payment?.entity || {};
    const notes = entity.notes || {};
    // notes are filled in by the payer's browser, so they are trusted only by the local demo.
    const orderId = entity.order_id || (env.IS_DEMO_ENV ? notes.order_id : null);
    if (eventType === 'payment.failed' && orderId) {
      await db.prepare("UPDATE subscription_payments SET status = 'FAILED' WHERE razorpay_order_id = ? AND status != 'SUCCESS'").run(orderId);
    } else if (eventType === 'refund.processed' && entity.id) {
      await db.prepare("UPDATE subscription_payments SET status = 'REFUNDED' WHERE razorpay_payment_id = ?").run(entity.id);
    } else if (['payment.captured', 'order.paid'].includes(eventType) && orderId) {
      const subscriptionOrder = await db.prepare('SELECT clinic_id FROM subscription_payments WHERE razorpay_order_id = ?').get(orderId);
      try {
        // The webhook HMAC was checked above; it replaces the browser checkout signature.
        if (subscriptionOrder) {
          await verifyAndActivateSubscription({ clinicId: subscriptionOrder.clinic_id, orderId, paymentId: entity.id, webhookVerified: Boolean(sig), paidPaise: entity.amount });
        }
      } catch (err) {
        if (!err.status || err.status >= 500) {
          // Forget the event so Razorpay's retry is processed.
          await db.prepare('DELETE FROM payment_webhook_events WHERE event_id = ?').run(eventId);
          throw err;
        }
      }
    }
    return ok(res, { received: true, event_type: eventType });
  });
});

// --- USER NOTIFICATIONS, FCM DEVICES & PUBLIC RECORD SHARE VIEW ---
router.post('/notifications/devices', authenticate(), async (req, res) => {
  const { fcm_token, platform, device_label } = req.body || {};
  if (!fcm_token || String(fcm_token).trim().length < 8) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Valid fcm_token is required');
  }
  const saved = await registerDeviceToken({
    userId: req.user.id,
    platform: platform || 'ANDROID',
    fcmToken: fcm_token,
    deviceLabel: device_label,
  });
  return ok(res, saved, undefined, 201);
});

router.get('/notifications', authenticate(), async (req, res) => {
  const db = getDb();
  return ok(res, await db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40').all(req.user.id));
});

router.post('/notifications/:id/read', authenticate(), async (req, res) => {
  const db = getDb();
  await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return ok(res, { read: true });
});

router.post('/notifications/read-all', authenticate(), async (req, res) => {
  const db = getDb();
  await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  return ok(res, { read_all: true });
});

router.get('/sharing/share/view/:token', async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const share = await db.prepare('SELECT * FROM medical_record_shares WHERE share_token = ?').get(req.params.token);
    if (!share || share.is_revoked || share.expires_at < nowIso()) {
      return fail(res, 403, 'SHARE_EXPIRED_OR_REVOKED', 'This medical record sharing link has expired or been revoked by the patient.');
    }

    await db.prepare('UPDATE medical_record_shares SET view_count = view_count + 1 WHERE id = ?').run(share.id);
    await db.prepare('INSERT INTO record_access_logs (id, share_id, ip_address, user_agent, accessed_at) VALUES (?, ?, ?, ?, ?)')
      .run(uuid(), share.id, req.ip, req.headers['user-agent'] || 'Unknown', nowIso());

    const categories = JSON.parse(share.categories_json || '[]');
    const prescriptions = categories.includes('PRESCRIPTION')
      ? await db.prepare("SELECT p.prescription_number, pv.diagnosis, pv.finalized_at, d.full_name as doctor_name FROM prescriptions p JOIN prescription_versions pv ON pv.id = p.current_version_id JOIN doctor_profiles d ON d.id = p.doctor_id WHERE p.patient_id = ? AND p.status = 'PUBLISHED'").all(share.patient_id)
      : [];
    const documents = categories.includes('LAB_REPORT')
      ? await db.prepare('SELECT id, title, document_type, notes, created_at FROM medical_documents WHERE patient_id = ?').all(share.patient_id)
      : [];

    return ok(res, { recipient_name: share.recipient_name, expires_at: share.expires_at, categories, prescriptions, documents });
  });
});

module.exports = router;
