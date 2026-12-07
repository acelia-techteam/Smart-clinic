const { createAsyncRouter } = require('../utils/asyncRouter');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const env = require('../config/env');
const { getDb, withTransaction, uuid, nowIso, withSystemRlsBypass } = require('../db/database');
const { authenticate, requireRole, logAudit, ok, fail } = require('../middleware/auth');
const { validateUploadFile } = require('../middleware/rateLimit');

const router = createAsyncRouter();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

async function getOwnedClinic(db, userId) {
  return db.prepare(`
    SELECT c.* FROM clinics c
    JOIN clinic_memberships cm ON cm.clinic_id = c.id
    JOIN roles r ON r.id = cm.role_id
    WHERE cm.user_id = ? AND r.name = 'CLINIC_OWNER'
    ORDER BY c.created_at DESC LIMIT 1
  `).get(userId);
}

router.post('/clinics', authenticate(), requireRole('CLINIC_OWNER', 'SUPER_ADMIN'), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const existing = await getOwnedClinic(db, req.user.id);
    if (existing) {
      const docs = await db.prepare('SELECT * FROM clinic_documents WHERE clinic_id = ?').all(existing.id);
      const corrections = await db.prepare('SELECT * FROM clinic_correction_requests WHERE clinic_id = ? ORDER BY created_at DESC').all(existing.id);
      return ok(res, { clinic: existing, documents: docs, corrections });
    }

    const { name, clinic_type, registration_number, gstin, email, phone, address, city, state, postal_code, established_year } = req.body || {};
    if (!name) return fail(res, 400, 'VALIDATION_ERROR', 'Clinic name is required');

    const result = await withTransaction(async (tx) => {
      const cid = uuid();
      const now = nowIso();
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${cid.slice(0, 6)}`;
      await tx.prepare(`
        INSERT INTO clinics (id, name, slug, clinic_type, gstin, registration_number, established_year, email, phone, address, city, state, postal_code, latitude, longitude, verification_status, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 12.9716, 77.5946, 'DRAFT', 0, ?, ?)
      `).run(cid, name, slug, clinic_type || 'POLYCLINIC', gstin || null, registration_number || null, established_year || 2026, email || req.user.email, phone || req.user.phone_number, address || '', city || 'Bengaluru', state || 'Karnataka', postal_code || '560001', now, now);

      const bid = uuid();
      await tx.prepare(`
        INSERT INTO clinic_branches (id, clinic_id, name, is_main_branch, phone, email, address, city, state, postal_code, latitude, longitude, created_at)
        VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 12.9716, 77.5946, ?)
      `).run(bid, cid, `${name} Main Branch`, phone || req.user.phone_number, email || req.user.email, address || 'Pending Address', city || 'Bengaluru', state || 'Karnataka', postal_code || '560001', now);

      await tx.prepare(`INSERT INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at) VALUES (?, ?, ?, 'role_clinic_owner', ?, 'ACTIVE', ?)`)
        .run(uuid(), cid, req.user.id, bid, now);
      await tx.prepare(`INSERT INTO clinic_subscriptions (id, clinic_id, plan_id, billing_interval, status, current_period_start, current_period_end, updated_at) VALUES (?, ?, 'plan_trial', 'MONTHLY', 'TRIALING', ?, ?, ?)`)
        .run(uuid(), cid, now, new Date(Date.now() + 14 * 86400000).toISOString(), now);
      await tx.prepare('INSERT INTO automation_settings (id, clinic_id, updated_at) VALUES (?, ?, ?)').run(uuid(), cid, now);

      return tx.prepare('SELECT * FROM clinics WHERE id = ?').get(cid);
    });

    await logAudit({ actor: req.user, clinicId: result.id, action: 'CLINIC_DRAFT_CREATED', resourceType: 'CLINIC', resourceId: result.id, ip: req.ip });
    return ok(res, { clinic: result, documents: [], corrections: [] }, undefined, 201);
  });
});

router.get('/clinics/me', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await getOwnedClinic(db, req.user.id);
    if (!clinic) return ok(res, { clinic: null, documents: [], corrections: [], history: [] });
    const documents = await db.prepare('SELECT * FROM clinic_documents WHERE clinic_id = ? ORDER BY created_at DESC').all(clinic.id);
    const corrections = await db.prepare('SELECT * FROM clinic_correction_requests WHERE clinic_id = ? ORDER BY created_at DESC').all(clinic.id);
    const history = await db.prepare('SELECT * FROM clinic_verification_history WHERE clinic_id = ? ORDER BY created_at DESC').all(clinic.id);
    return ok(res, { clinic, documents, corrections, history });
  });
});

router.patch('/clinics/me', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await getOwnedClinic(db, req.user.id);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Create a clinic draft first');

    const { name, clinic_type, legal_entity_name, gstin, registration_number, website, established_year, email, phone, address, city, state, postal_code, latitude, longitude } = req.body || {};
    const now = nowIso();
    await db.prepare(`
      UPDATE clinics SET
        name = COALESCE(?, name),
        clinic_type = COALESCE(?, clinic_type),
        legal_entity_name = COALESCE(?, legal_entity_name),
        gstin = COALESCE(?, gstin),
        registration_number = COALESCE(?, registration_number),
        website = COALESCE(?, website),
        established_year = COALESCE(?, established_year),
        email = COALESCE(?, email),
        phone = COALESCE(?, phone),
        address = COALESCE(?, address),
        city = COALESCE(?, city),
        state = COALESCE(?, state),
        postal_code = COALESCE(?, postal_code),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude),
        updated_at = ?
      WHERE id = ?
    `).run(name || null, clinic_type || null, legal_entity_name || null, gstin || null, registration_number || null, website || null, established_year || null, email || null, phone || null, address || null, city || null, state || null, postal_code || null, latitude || null, longitude || null, now, clinic.id);

    if (address || city || postal_code) {
      await db.prepare(`UPDATE clinic_branches SET address = COALESCE(?, address), city = COALESCE(?, city), state = COALESCE(?, state), postal_code = COALESCE(?, postal_code) WHERE clinic_id = ? AND is_main_branch = 1`)
        .run(address || null, city || null, state || null, postal_code || null, clinic.id);
    }
    return ok(res, await db.prepare('SELECT * FROM clinics WHERE id = ?').get(clinic.id));
  });
});

router.post('/clinics/me/documents', authenticate(), upload.single('file'), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await getOwnedClinic(db, req.user.id);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic draft not found');

    const docType = (req.body?.document_type || 'ESTABLISHMENT_LICENSE').toUpperCase();
    if (req.file) {
      const uv = validateUploadFile(req.file, 10 * 1024 * 1024);
      if (!uv.valid) return fail(res, 400, uv.code, uv.message);
    } else if (req.body?.file_name) {
      const ext = path.extname(String(req.body.file_name)).toLowerCase();
      if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) {
        return fail(res, 400, 'INVALID_FILE_TYPE', `Unsupported file extension ${ext || '(none)'}. Allowed: .pdf, .jpg, .jpeg, .png`);
      }
    }
    let fileName = req.file?.originalname || req.body?.file_name || 'compliance_license.pdf';
    fileName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const mime = req.file?.mimetype || 'application/pdf';
    const size = req.file?.size || 1024;

    const dir = path.join(env.STORAGE_DIR, 'documents', `clinic_${clinic.id}`);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const storedName = `${uuid()}_${fileName}`;
    const fullPath = path.join(dir, storedName);
    const defaultPdfStub = Buffer.from(`%PDF-1.4\n% Smart Clinic OS Verified Document Metadata: ${fileName}\n`, 'utf8');
    fs.writeFileSync(fullPath, req.file?.buffer || defaultPdfStub);

    const docId = uuid();
    await db.prepare(`
      INSERT INTO clinic_documents (id, clinic_id, document_type, file_name, storage_path, file_size, mime_type, uploaded_by_user_id, verification_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
    `).run(docId, clinic.id, docType, fileName, fullPath, size, mime, req.user.id, nowIso());

    return ok(res, await db.prepare('SELECT * FROM clinic_documents WHERE id = ?').get(docId), undefined, 201);
  });
});

router.delete('/clinics/me/documents/:docId', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await getOwnedClinic(db, req.user.id);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic draft not found');
    const doc = await db.prepare('SELECT * FROM clinic_documents WHERE id = ? AND clinic_id = ?').get(req.params.docId, clinic.id);
    if (!doc) return fail(res, 404, 'DOC_NOT_FOUND', 'Compliance document not found');
    if (doc.storage_path && fs.existsSync(doc.storage_path)) {
      fs.unlinkSync(doc.storage_path);
    }
    await db.prepare('DELETE FROM clinic_documents WHERE id = ? AND clinic_id = ?').run(doc.id, clinic.id);
    await logAudit({ actor: req.user, clinicId: clinic.id, action: 'CLINIC_DOCUMENT_DELETED', resourceType: 'CLINIC_DOCUMENT', resourceId: doc.id, ip: req.ip });
    return ok(res, { deleted: true, id: doc.id });
  });
});

router.post('/clinics/me/submit', authenticate(), async (req, res) => {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const clinic = await getOwnedClinic(db, req.user.id);
    if (!clinic) return fail(res, 404, 'CLINIC_NOT_FOUND', 'Clinic draft not found');
    if (clinic.verification_status === 'APPROVED') {
      return fail(res, 400, 'ALREADY_APPROVED', 'Approved clinic cannot be re-submitted');
    }
    if (!clinic.name || !clinic.city || !clinic.phone) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Clinic name, city, and contact phone are required before submission');
    }

    const docs = (await db.prepare('SELECT COUNT(*) as c FROM clinic_documents WHERE clinic_id = ?').get(clinic.id)).c;
    if (docs === 0) return fail(res, 400, 'DOCUMENT_REQUIRED', 'Upload at least one compliance document before submitting');

    const now = nowIso();
    await db.prepare("UPDATE clinics SET verification_status = 'SUBMITTED', updated_at = ? WHERE id = ?").run(now, clinic.id);
    await db.prepare("UPDATE clinic_correction_requests SET status = 'RESOLVED' WHERE clinic_id = ? AND status = 'OPEN'").run(clinic.id);
    await db.prepare(`INSERT INTO clinic_verification_history (id, clinic_id, admin_user_id, from_status, to_status, reason, created_at) VALUES (?, ?, ?, ?, 'SUBMITTED', 'Submitted by clinic owner', ?)`)
      .run(uuid(), clinic.id, req.user.id, clinic.verification_status, now);

    await logAudit({ actor: req.user, clinicId: clinic.id, action: 'CLINIC_ONBOARDING_SUBMITTED', resourceType: 'CLINIC', resourceId: clinic.id, ip: req.ip });
    return ok(res, await db.prepare('SELECT * FROM clinics WHERE id = ?').get(clinic.id));
  });
});

module.exports = router;
