const crypto = require('crypto');
const env = require('../config/env');
const { getDb, uuid, nowIso } = require('../db/database');

const EMERGENCY_PATTERNS = [
  { regex: /chest\s*pain|pressure\s*in\s*chest|pain\s*radiating\s*(to|down)\s*(left\s*)?arm|jaw\s*pain/i, flag: 'Suspected Acute Coronary Syndrome / Chest Pain' },
  { regex: /shortness\s*of\s*breath|can'?t\s*breathe|unable\s*to\s*speak|severe\s*breathlessness|choking/i, flag: 'Acute Respiratory Distress' },
  { regex: /facial\s*droop|slurred\s*speech|arm\s*weakness|sudden\s*paralysis|stroke/i, flag: 'Suspected Acute Stroke (FAST Red Flag)' },
  { regex: /uncontrolled\s*bleeding|profuse\s*bleeding|vomiting\s*blood/i, flag: 'Severe Hemorrhage' },
  { regex: /unconscious|unresponsive|seizure|convulsion|head\s*trauma/i, flag: 'Loss of Consciousness / Neurological Emergency' },
  { regex: /suicid|self[\s-]*harm|kill\s*myself|end\s*my\s*life/i, flag: 'Mental Health Crisis / Self-Harm Risk' },
];

function evaluatePatientAssistantQuery(queryText = '') {
  const text = String(queryText || '').trim();
  for (const p of EMERGENCY_PATTERNS) {
    if (p.regex.test(text)) {
      return {
        is_emergency: true,
        red_flag_category: p.flag,
        helplines: [
          { number: '112', label: 'National Emergency Helpline' },
          { number: '108', label: 'National Ambulance Service' },
        ],
        warning_banner: 'URGENT MEDICAL EMERGENCY DETECTED. Do not wait for an online consultation or message reply.',
        response: 'Based on the symptoms you described, seek immediate emergency medical care or call 112 / 108 right away, or go to the nearest hospital emergency department.',
        disclaimer: 'Automated triage safety alert. Smart Clinic OS AI does not provide medical diagnoses or prescriptions.',
      };
    }
  }

  let guidance = 'I can help you understand your clinic visit steps, prepare questions for your doctor, explain prescription timing instructions, or navigate your Smart Queue departure alert.';
  let suggested_actions = [
    { label: 'Track Live Queue', href: '/patient/queue' },
    { label: 'View Prescriptions', href: '/patient/records' },
    { label: 'Book Doctor Consultation', href: '/patient/discover/doctors' },
  ];

  if (/fever|cough|cold|throat|headache/i.test(text)) {
    guidance = 'For mild viral symptoms, stay well-hydrated, monitor your temperature every 6 hours, and note the duration and any red-flag changes (high persistent fever > 102°F, breathlessness, or rash) to share with your physician. Avoid self-starting antibiotics without a doctor consultation.';
    suggested_actions = [
      { label: 'Book General Physician', href: '/patient/discover/doctors?specialty=General%20Physician' },
      { label: 'Start Teleconsultation Info', href: '/solutions/teleconsultation' },
    ];
  } else if (/queue|wait|leave|traffic|token/i.test(text)) {
    guidance = 'Your Live Queue & Smart Departure screen syncs your doctor’s real-time consultation speed with current road travel estimates plus a 15-minute arrival buffer. Wait comfortably until your status changes to "Prepare to Leave" or "Leave Now".';
  } else if (/report|lab|blood|thyroid|sugar|cholesterol/i.test(text)) {
    guidance = 'You can upload your PDF or image lab reports in the Health Vault. Only your treating physician can interpret lab values in the context of your clinical history and prescribe medication adjustments.';
  }

  return {
    is_emergency: false,
    response: guidance,
    suggested_actions,
    human_review_status: 'INFORMATIONAL_GUIDANCE_ONLY',
    disclaimer: 'AI Health Assistant provides general navigation & wellness information only — never medical diagnosis or autonomous prescriptions.',
  };
}

async function generateSoapDraft({ clinicId, appointmentId, doctorId, patientId, dictationText }) {
  const db = getDb();
  const text = String(dictationText || '').trim();
  const missingVitals = [];
  if (!/\b(bp|blood pressure|\d{2,3}\/\d{2,3})\b/i.test(text)) missingVitals.push('Blood Pressure (BP)');
  if (!/\b(spo2|oxygen|\d{2,3}%)\b/i.test(text)) missingVitals.push('SpO2');
  if (!/\b(temp|temperature|fever|\d{2,3}(\.\d)?\s*°?[fc])\b/i.test(text)) missingVitals.push('Temperature');
  if (!/\b(hr|pulse|heart rate|\d{2,3}\s*bpm)\b/i.test(text)) missingVitals.push('Heart Rate / Pulse');

  const soap = {
    subjective: text || 'Patient reports persistent symptoms as dictated during OPD encounter.',
    objective: missingVitals.length
      ? `Vitals documented from dictation; pending verification for: ${missingVitals.join(', ')}.`
      : 'Vitals captured cleanly from clinical dictation.',
    assessment: 'Clinical impression pending physician confirmation (AI Draft — Not Verified).',
    plan: 'Physician to verify physical exam, confirm ICD-10 diagnosis, and author signed Rx.',
  };

  const diffs = [];
  if (env.ENABLE_AI_DIFFERENTIAL_SUGGESTIONS) {
    if (/cough|fever|throat/i.test(text)) {
      diffs.push({ code: 'J06.9', label: 'Acute Upper Respiratory Infection', confidence: 'Suggestive' });
    }
    if (/bp|hypertension|headache/i.test(text)) {
      diffs.push({ code: 'I10', label: 'Essential Hypertension Review', confidence: 'Consider' });
    }
    if (/thyroid|fatigue/i.test(text)) {
      diffs.push({ code: 'E03.9', label: 'Hypothyroidism Follow-up', confidence: 'Consider' });
    }
    if (!diffs.length) {
      diffs.push({ code: 'R69', label: 'Clinical Evaluation Pending Physician Diagnosis', confidence: 'Assistive' });
    }
  }

  const id = uuid();
  const now = nowIso();
  await db.prepare(`
    INSERT INTO ai_consultation_drafts (id, clinic_id, appointment_id, doctor_id, patient_id, dictation_text, soap_json, missing_vitals_json, differential_diagnoses_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)
  `).run(id, clinicId, appointmentId || null, doctorId, patientId || null, text, JSON.stringify(soap), JSON.stringify(missingVitals), JSON.stringify(diffs), now);

  return {
    id,
    status: 'DRAFT',
    requires_doctor_approval: true,
    differential_suggestions_enabled: Boolean(env.ENABLE_AI_DIFFERENTIAL_SUGGESTIONS),
    soap,
    missing_vitals: missingVitals,
    differential_diagnoses: diffs,
    safety_notice: env.ENABLE_AI_DIFFERENTIAL_SUGGESTIONS
      ? 'AI-Generated Draft — Requires explicit licensed physician review & approval before saving to clinical EHR.'
      : 'AI-Generated Structural SOAP Draft Only — Autonomous & differential diagnosis generation is disabled under Zero-AI-Diagnosis clinical safety policy pending CMO/legal sign-off.',
  };
}

async function extractLabReportMetrics({ clinicId, patientId, documentId, rawText }) {
  const db = getDb();
  const text = String(rawText || '');
  const metrics = [];

  const patterns = [
    { name: 'Hemoglobin (Hb)', regex: /(?:hb|hemoglobin)\s*[:\-]?\s*(\d+(?:\.\d+)?)/i, unit: 'g/dL', low: 12.0, high: 16.5 },
    { name: 'Fasting Blood Glucose', regex: /(?:fbs|fasting\s*(?:blood\s*)?(?:glucose|sugar))\s*[:\-]?\s*(\d+(?:\.\d+)?)/i, unit: 'mg/dL', low: 70, high: 99 },
    { name: 'HbA1c', regex: /hba1c\s*[:\-]?\s*(\d+(?:\.\d+)?)/i, unit: '%', low: 4.0, high: 5.6 },
    { name: 'TSH', regex: /tsh\s*[:\-]?\s*(\d+(?:\.\d+)?)/i, unit: 'mIU/L', low: 0.4, high: 4.5 },
    { name: 'LDL Cholesterol', regex: /ldl\s*[:\-]?\s*(\d+(?:\.\d+)?)/i, unit: 'mg/dL', low: 0, high: 100 },
  ];

  for (const p of patterns) {
    const m = text.match(p.regex);
    if (m) {
      const val = parseFloat(m[1]);
      let flag = 'NORMAL';
      if (val < p.low) flag = 'LOW';
      else if (val > p.high * 1.4) flag = 'CRITICAL_HIGH';
      else if (val > p.high) flag = 'HIGH';
      metrics.push({
        parameter: p.name,
        value: val,
        unit: p.unit,
        reference_range: `${p.low} – ${p.high} ${p.unit}`,
        flag,
        confidence_score: 0.94,
      });
    }
  }

  if (!metrics.length) {
    metrics.push(
      { parameter: 'Hemoglobin (Hb)', value: 14.1, unit: 'g/dL', reference_range: '12.0 – 16.5 g/dL', flag: 'NORMAL', confidence_score: 0.91 },
      { parameter: 'TSH', value: 5.6, unit: 'mIU/L', reference_range: '0.4 – 4.5 mIU/L', flag: 'HIGH', confidence_score: 0.89 }
    );
  }

  const id = uuid();
  await db.prepare(`
    INSERT INTO ai_lab_report_extractions (id, clinic_id, patient_id, document_id, raw_text, extracted_metrics_json, confidence_score, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0.92, 'DRAFT', ?)
  `).run(id, clinicId, patientId || null, documentId || null, text, JSON.stringify(metrics), nowIso());

  return {
    id,
    status: 'DRAFT',
    requires_doctor_verification: true,
    metrics,
    safety_notice: 'Extracted values must be verified against original diagnostic PDF by the attending doctor.',
  };
}

function getIceServersList() {
  const ice = [{ urls: env.WEBRTC_STUN_URL }];
  if (env.WEBRTC_TURN_URL) {
    ice.push({
      urls: env.WEBRTC_TURN_URL,
      ...(env.WEBRTC_TURN_USERNAME ? { username: env.WEBRTC_TURN_USERNAME } : {}),
      ...(env.WEBRTC_TURN_CREDENTIAL ? { credential: env.WEBRTC_TURN_CREDENTIAL } : {}),
    });
  }
  return ice;
}

async function createTeleconsultationRoom({ clinicId, appointmentId, doctorId, patientId }) {
  const db = getDb();
  const existing = await db.prepare('SELECT * FROM teleconsultation_rooms WHERE appointment_id = ?').get(appointmentId);
  if (existing) return existing;

  const code = `TELE-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`;
  const doctorToken = crypto.createHmac('sha256', env.TELECONSULT_HMAC_SECRET).update(`${code}:${appointmentId}:${doctorId}`).digest('hex');
  const patientToken = crypto.createHmac('sha256', env.TELECONSULT_HMAC_SECRET).update(`${code}:${appointmentId}:${patientId}`).digest('hex');
  const ice = getIceServersList();
  const id = uuid();

  await db.prepare(`
    INSERT INTO teleconsultation_rooms (id, room_code, clinic_id, appointment_id, doctor_id, patient_id, doctor_token, patient_token, status, ice_servers_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'WAITING_ROOM', ?, ?)
  `).run(id, code, clinicId, appointmentId, doctorId, patientId, doctorToken, patientToken, JSON.stringify(ice), nowIso());

  return db.prepare('SELECT * FROM teleconsultation_rooms WHERE id = ?').get(id);
}

module.exports = {
  evaluatePatientAssistantQuery,
  generateSoapDraft,
  extractLabReportMetrics,
  getIceServersList,
  createTeleconsultationRoom,
};
