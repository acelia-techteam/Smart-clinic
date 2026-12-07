const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const env = require('../config/env');
const { getDb, uuid, nowIso, withSystemRlsBypass } = require('../db/database');

const INDIAN_MEDICATIONS = [
  { name: 'Dolo 650', generic: 'Paracetamol', dosage: '650 mg', route: 'ORAL', frequency: '1-0-1 (SOS)', duration: '3 days', food: 'AFTER_FOOD', schedule: 'OTC' },
  { name: 'Augmentin 625 Duo', generic: 'Amoxycillin + Clavulanic Acid', dosage: '625 mg', route: 'ORAL', frequency: '1-0-1 (BD)', duration: '5 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Pan-D Capsule', generic: 'Pantoprazole + Domperidone', dosage: '40 mg / 30 mg', route: 'ORAL', frequency: '1-0-0 (OD)', duration: '10 days', food: 'BEFORE_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Azithral 500', generic: 'Azithromycin', dosage: '500 mg', route: 'ORAL', frequency: '1-0-0 (OD)', duration: '3 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H1' },
  { name: 'Montair LC', generic: 'Montelukast + Levocetirizine', dosage: '10 mg / 5 mg', route: 'ORAL', frequency: '0-0-1 (HS)', duration: '7 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Telma 40', generic: 'Telmisartan', dosage: '40 mg', route: 'ORAL', frequency: '1-0-0 (OD)', duration: '30 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Glycomet-GP 1', generic: 'Glimepiride + Metformin', dosage: '1 mg / 500 mg', route: 'ORAL', frequency: '1-0-0 (OD)', duration: '30 days', food: 'BEFORE_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Thyronorm 50 mcg', generic: 'Levothyroxine Sodium', dosage: '50 mcg', route: 'ORAL', frequency: '1-0-0 (OD)', duration: '45 days', food: 'BEFORE_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Atorva 20', generic: 'Atorvastatin', dosage: '20 mg', route: 'ORAL', frequency: '0-0-1 (HS)', duration: '30 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Allegra 120', generic: 'Fexofenadine', dosage: '120 mg', route: 'ORAL', frequency: '0-0-1 (HS)', duration: '5 days', food: 'AFTER_FOOD', schedule: 'OTC' },
  { name: 'Zerodol-SP', generic: 'Aceclofenac + Serratiopeptidase + Paracetamol', dosage: '100/15/325 mg', route: 'ORAL', frequency: '1-0-1 (BD)', duration: '5 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_H' },
  { name: 'Becosules Capsule', generic: 'Vitamin B-Complex + Vitamin C', dosage: '1 Cap', route: 'ORAL', frequency: '0-1-0 (OD)', duration: '15 days', food: 'AFTER_FOOD', schedule: 'OTC' },
  { name: 'Alprax 0.5', generic: 'Alprazolam', dosage: '0.5 mg', route: 'ORAL', frequency: '0-0-1 (HS)', duration: '5 days', food: 'AFTER_FOOD', schedule: 'SCHEDULE_X' },
];

function validateControlledSubstances(medications = [], { isTeleconsultation = false, inPersonVerified = false } = {}) {
  const warnings = [];
  for (const m of medications) {
    const mName = String(m.medicine_name || m.name || '').toLowerCase();
    const matched = INDIAN_MEDICATIONS.find((cat) => mName.includes(cat.name.toLowerCase()) || mName.includes(cat.generic.toLowerCase()));
    const sched = m.schedule || matched?.schedule || 'OTC';
    if (sched === 'SCHEDULE_X' || /alprazolam|morphine|zolpidem|tramadol/i.test(mName)) {
      if (isTeleconsultation || !inPersonVerified) {
        return {
          allowed: false,
          code: 'SCHEDULE_X_BLOCKED',
          message: `Schedule X controlled medication (${m.medicine_name || m.name}) cannot be digitally prescribed via teleconsultation or without explicit in-person clinical verification.`,
        };
      }
      warnings.push(`Schedule X drug (${m.medicine_name || m.name}) requires physical triplicate retention.`);
    } else if (sched === 'SCHEDULE_H1') {
      warnings.push(`Schedule H1 antibiotic (${m.medicine_name || m.name}): confirm exact duration.`);
    }
  }
  return { allowed: true, warnings };
}

const RX_KITS = [
  {
    id: 'kit_viral_fever',
    name: 'Standard Viral Fever Kit',
    diagnosis: 'Acute Viral Upper Respiratory Infection (J06.9)',
    medications: [INDIAN_MEDICATIONS[0], INDIAN_MEDICATIONS[2], INDIAN_MEDICATIONS[4]],
    advice: 'Adequate oral hydration (3L/day), warm saline gargles, rest, monitor temperature 6-hourly.',
  },
  {
    id: 'kit_gastritis',
    name: 'Acid Peptic & Gastritis Kit',
    diagnosis: 'Acute Gastritis & Acid Reflux (K29.7)',
    medications: [INDIAN_MEDICATIONS[2], INDIAN_MEDICATIONS[11]],
    advice: 'Small frequent meals, avoid spicy/oily food late evening, elevate head end during sleep.',
  },
  {
    id: 'kit_htn_review',
    name: 'Hypertension Maintenance Kit',
    diagnosis: 'Essential Hypertension (I10)',
    medications: [INDIAN_MEDICATIONS[5], INDIAN_MEDICATIONS[8]],
    advice: 'Low-sodium diet (<5g/day), brisk walking 30 mins daily, maintain home BP log.',
  },
];

function searchMedications(query = '') {
  const q = query.trim().toLowerCase();
  if (!q) return INDIAN_MEDICATIONS;
  return INDIAN_MEDICATIONS.filter((m) => m.name.toLowerCase().includes(q) || m.generic.toLowerCase().includes(q));
}

async function generatePrescriptionPdf(prescriptionId) {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const rx = await db.prepare(`
      SELECT p.*, c.name as clinic_name, c.address as clinic_address, c.phone as clinic_phone, c.registration_number as clinic_reg,
             d.full_name as doctor_name, d.qualification, d.specialty, d.medical_registration_number, d.registration_council,
             pt.full_name as patient_name, pt.schid, pt.gender, pt.age, pt.phone_number as patient_phone, pt.allergies
      FROM prescriptions p
      JOIN clinics c ON c.id = p.clinic_id
      JOIN doctor_profiles d ON d.id = p.doctor_id
      JOIN patients pt ON pt.id = p.patient_id
      WHERE p.id = ?
    `).get(prescriptionId);
    if (!rx) return null;

    const version = await db.prepare('SELECT * FROM prescription_versions WHERE id = ?').get(rx.current_version_id);
    const meds = version ? await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(version.id) : [];

    const dir = path.join(env.STORAGE_DIR, 'prescriptions', rx.clinic_id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${rx.prescription_number}_v${version?.version_number || 1}.pdf`);

    await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 42, size: 'A4' });
      const stream = fs.createWriteStream(filePath);
      doc.pipe(stream);

      doc.fillColor('#006B4E').fontSize(18).text(rx.clinic_name, { align: 'left' });
      doc.fillColor('#475569').fontSize(9).text(`${rx.clinic_address || ''} | Ph: ${rx.clinic_phone || ''} | Reg: ${rx.clinic_reg || ''}`);
      doc.moveTo(42, 82).lineTo(553, 82).strokeColor('#00875F').lineWidth(1.5).stroke();

      if (rx.status === 'VOIDED') {
        doc.fillColor('#DC2626').fontSize(13).text(`VOIDED PRESCRIPTION — ${version?.void_reason || ''}`, 42, 90);
      } else if ((version?.version_number || 1) > 1) {
        doc.fillColor('#D97706').fontSize(11).text(`CORRECTED PRESCRIPTION (v${version.version_number}) — Supersedes prior version`, 42, 90);
      }

      doc.moveDown(1.1);
      doc.fillColor('#101820').fontSize(11).text(`Doctor: ${rx.doctor_name} (${rx.qualification})`);
      doc.fontSize(9).fillColor('#475569').text(`${rx.specialty} | MCRN: ${rx.medical_registration_number} (${rx.registration_council})`);
      doc.moveDown(0.5);

      doc.fillColor('#101820').fontSize(10).text(`Rx No: ${rx.prescription_number}    |    Date: ${(version?.finalized_at || rx.created_at).slice(0, 10)}    |    Status: ${rx.status}`);
      doc.text(`Patient: ${rx.patient_name} (${rx.age || '-'}y / ${rx.gender || '-'})    |    SCHID: ${rx.schid}    |    Allergies: ${rx.allergies || 'None reported'}`);
      doc.moveDown(0.7);

      doc.fillColor('#006B4E').fontSize(11).text('Clinical Assessment');
      doc.fillColor('#101820').fontSize(9.5).text(`Diagnosis (${version?.diagnosis_type || 'PROVISIONAL'}): ${version?.diagnosis || '-'}`);
      if (version?.chief_complaints) doc.text(`Chief Complaints: ${version.chief_complaints}`);
      if (version?.examination_findings) doc.text(`Vitals & Exam: ${version.examination_findings}`);
      doc.moveDown(0.7);

      doc.fillColor('#006B4E').fontSize(11).text('Medications (Rx)');
      meds.forEach((m, idx) => {
        doc.fillColor('#101820').fontSize(10).text(`${idx + 1}. ${m.medicine_name} (${m.generic_name || ''}) — ${m.dosage} [${m.route}]`);
        doc.fillColor('#475569').fontSize(9).text(`    Frequency: ${m.frequency} | Duration: ${m.duration} | ${m.food_instructions} ${m.additional_instructions ? '— ' + m.additional_instructions : ''}`);
      });
      doc.moveDown(0.7);

      if (version?.advice_and_precautions) {
        doc.fillColor('#006B4E').fontSize(10).text('Advice & Precautions');
        doc.fillColor('#101820').fontSize(9.5).text(version.advice_and_precautions);
      }
      if (version?.follow_up_date) {
        doc.moveDown(0.4);
        doc.fillColor('#101820').fontSize(9.5).text(`Follow-up: ${version.follow_up_date} — ${version.follow_up_instructions || ''}`);
      }

      doc.moveDown(1.5);
      const sigBadge = env.AADHAAR_ESIGN_PROVIDER
        ? `Aadhaar e-Sign / DSC (${env.AADHAAR_ESIGN_PROVIDER}) & SHA-256 Digest: ${version?.document_checksum || 'DRAFT'}`
        : `Integrity Digest (SHA-256 Only — Not a legally recognized Aadhaar e-Sign / DSC): ${version?.document_checksum || 'DRAFT'}`;
      doc.fillColor('#64748B').fontSize(8).text(sigBadge);
      doc.text(`Verify Authenticity: /api/v1/discovery/verify-rx/${version?.verification_token || ''}`);
      doc.end();

      stream.on('finish', resolve);
      stream.on('error', reject);
    });

    if (version) {
      await db.prepare('UPDATE prescription_versions SET pdf_storage_path = ? WHERE id = ?').run(filePath, version.id);
    }
    return filePath;
  });
}

async function generateInvoicePdf(invoiceId) {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const inv = await db.prepare(`
      SELECT si.*, c.name as clinic_name, bp.legal_business_name, bp.gstin as clinic_gstin, bp.billing_address,
             sp.billing_interval, pl.name as plan_name
      FROM subscription_invoices si
      JOIN clinics c ON c.id = si.clinic_id
      LEFT JOIN billing_profiles bp ON bp.clinic_id = si.clinic_id
      JOIN subscription_payments sp ON sp.id = si.payment_id
      JOIN subscription_plans pl ON pl.id = sp.plan_id
      WHERE si.id = ?
    `).get(invoiceId);
    if (!inv) return null;

    const dir = path.join(env.STORAGE_DIR, 'invoices');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${inv.invoice_number}.pdf`);

    await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 45, size: 'A4' });
      const stream = fs.createWriteStream(filePath);
      doc.pipe(stream);

      doc.fillColor('#006B4E').fontSize(18).text('TAX INVOICE — SMART CLINIC OS');
      doc.fillColor('#475569').fontSize(9).text(`${env.PLATFORM_TAX.legal_name} | GSTIN: ${env.PLATFORM_TAX.gstin} | SAC: ${env.PLATFORM_TAX.sac_code}`);
      doc.moveDown(1);

      doc.fillColor('#101820').fontSize(10).text(`Invoice Number: ${inv.invoice_number}`);
      doc.text(`Issued Date: ${inv.issued_at.slice(0, 10)}`);
      doc.text(`Billed To: ${inv.legal_business_name || inv.clinic_name}`);
      doc.text(`Clinic GSTIN: ${inv.clinic_gstin || 'Unregistered'} | Place of Supply State Code: ${inv.place_of_supply}`);
      doc.text(`Address: ${inv.billing_address || '-'}`);
      doc.moveDown(1);

      doc.fillColor('#006B4E').fontSize(11).text('Subscription Breakdown');
      doc.fillColor('#101820').fontSize(10).text(`Plan: ${inv.plan_name} (${inv.billing_interval})`);
      doc.text(`Taxable Base Amount: INR ${Number(inv.base_amount).toFixed(2)}`);
      if (Number(inv.igst_amount) > 0) {
        doc.text(`IGST (18%): INR ${Number(inv.igst_amount).toFixed(2)}`);
      } else {
        doc.text(`CGST (9%): INR ${Number(inv.cgst_amount).toFixed(2)}`);
        doc.text(`SGST (9%): INR ${Number(inv.sgst_amount).toFixed(2)}`);
      }
      doc.fontSize(12).fillColor('#006B4E').text(`Total Payable: INR ${Number(inv.total_amount).toFixed(2)}`);
      doc.end();

      stream.on('finish', resolve);
      stream.on('error', reject);
    });

    await db.prepare('UPDATE subscription_invoices SET pdf_path = ? WHERE id = ?').run(filePath, invoiceId);
    return filePath;
  });
}

async function finalizePrescription({ prescriptionId, doctorUser, publish = true }) {
  if (env.PRODUCTION_REQUIRE_ESIGN && !env.AADHAAR_ESIGN_PROVIDER && !env.IS_DEMO_ENV) {
    throw Object.assign(new Error('Statutory Aadhaar e-Sign / DSC provider must be configured before clinical prescription publishing in production'), { status: 403, code: 'ESIGN_APPROVAL_REQUIRED' });
  }
  const db = getDb();

  const rx = await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(prescriptionId);
  if (!rx) throw Object.assign(new Error('Prescription not found'), { status: 404 });
  if (rx.status !== 'DRAFT') throw Object.assign(new Error('Only DRAFT prescriptions can be finalized'), { status: 400 });

  const doctor = await db.prepare('SELECT * FROM doctor_profiles WHERE id = ?').get(rx.doctor_id);
  if (!doctor || doctor.verification_status !== 'APPROVED') {
    throw Object.assign(new Error('Verified NMC/Medical Council registration required to publish prescriptions'), { status: 403 });
  }

  const version = await db.prepare('SELECT * FROM prescription_versions WHERE id = ?').get(rx.current_version_id);
  const meds = await db.prepare('SELECT * FROM prescription_medications WHERE version_id = ?').all(version.id);
  if (!meds.length && !version.treatment_plan) {
    throw Object.assign(new Error('Add at least one medication or treatment plan before finalizing'), { status: 400 });
  }

  const now = nowIso();
  const nextStatus = publish ? 'PUBLISHED' : 'FINALIZED';
  const checksum = crypto
    .createHash('sha256')
    .update(JSON.stringify({ rx_no: rx.prescription_number, version: version.version_number, diagnosis: version.diagnosis, meds, mcrn: doctor.medical_registration_number, finalized_at: now }))
    .digest('hex');
  const verificationToken = version.verification_token || `rxv_${crypto.randomBytes(12).toString('hex')}`;

  await db.prepare('UPDATE prescription_versions SET document_checksum = ?, verification_token = ?, finalized_at = ? WHERE id = ?')
    .run(checksum, verificationToken, now, version.id);
  await db.prepare('UPDATE prescriptions SET status = ?, updated_at = ? WHERE id = ?')
    .run(nextStatus, now, rx.id);

  const pt = await db.prepare('SELECT user_id FROM patients WHERE id = ?').get(rx.patient_id);
  if (pt?.user_id && publish) {
    await db.prepare(`INSERT INTO notifications (id, user_id, clinic_id, title, body, category, action_url, created_at) VALUES (?, ?, ?, ?, ?, 'PRESCRIPTION', ?, ?)`)
      .run(uuid(), pt.user_id, rx.clinic_id, `Prescription ${rx.prescription_number} Ready`, `${doctor.full_name} published your digital prescription.`, `/patient/prescriptions/${rx.id}`, now);
  }

  const row = await db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(rx.id);
  return {
    ...row,
    document_checksum: checksum,
    verification_token: verificationToken,
    signature_mode: env.AADHAAR_ESIGN_PROVIDER ? 'DSC_ESIGN_PROVIDER' : 'SHA256_TAMPER_DIGEST_ONLY',
  };
}

async function generatePaymentReceiptPdf(paymentId) {
  return withSystemRlsBypass(async () => {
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
      WHERE pr.id = ?
    `).get(paymentId);
    if (!row) return null;

    const adjustments = await db.prepare('SELECT * FROM payment_adjustments WHERE payment_record_id = ? ORDER BY created_at DESC').all(row.id);
    const dir = path.join(env.STORAGE_DIR, 'receipts', row.clinic_id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const safeRcp = String(row.receipt_number || row.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(dir, `${safeRcp}.pdf`);

    await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 36, size: 'A5' });
      const stream = fs.createWriteStream(filePath);
      doc.pipe(stream);

      doc.fillColor('#006B4E').fontSize(16).text(row.clinic_name || 'Smart Clinic OS');
      doc.fillColor('#475569').fontSize(8.5).text(`${row.clinic_address || ''} | Ph: ${row.clinic_phone || ''}`);
      if (row.clinic_gstin) doc.text(`GSTIN: ${row.clinic_gstin}`);
      doc.moveDown(0.8);

      doc.fillColor('#101820').fontSize(12).text(`OPD PAYMENT RECEIPT: ${row.receipt_number}`);
      doc.fontSize(9.5).text(`Date: ${String(row.created_at).slice(0, 10)}   |   Status: ${row.payment_status}`);
      doc.text(`Patient: ${row.patient_name} (SCHID: ${row.schid || '-'})`);
      if (row.doctor_name) doc.text(`Doctor: ${row.doctor_name} (${row.specialty || 'Consultation'})`);
      if (row.booking_ref) doc.text(`Booking Ref: ${row.booking_ref}`);
      doc.moveDown(0.7);

      doc.fillColor('#006B4E').fontSize(12).text(`Amount Paid: INR ${Number(row.amount || 0).toFixed(2)} (${row.payment_method})`);
      if (row.payment_reference) doc.fillColor('#475569').fontSize(8.5).text(`Ref / UTR: ${row.payment_reference}`);
      if (row.notes) doc.text(`Notes: ${row.notes}`);
      if (adjustments.length) {
        doc.moveDown(0.5);
        doc.fillColor('#DC2626').fontSize(9).text('Adjustments / Refunds:');
        adjustments.forEach((adj) => {
          doc.fillColor('#101820').fontSize(8.5).text(`- ${adj.adjustment_type}: INR ${Number(adj.adjustment_amount).toFixed(2)} (${adj.reason})`);
        });
      }
      doc.end();
      stream.on('finish', resolve);
      stream.on('error', reject);
    });

    return filePath;
  });
}

module.exports = {
  INDIAN_MEDICATIONS,
  RX_KITS,
  searchMedications,
  validateControlledSubstances,
  generatePrescriptionPdf,
  generateInvoicePdf,
  generatePaymentReceiptPdf,
  finalizePrescription,
};
