const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDb, uuid, nowIso, todayDateStr, withSystemRlsBypass, withTransaction, isPostgresEngine } = require('./database');

function hashPassword(pwd) {
  return bcrypt.hashSync(pwd, 10);
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

async function ensureEnterpriseRolesAndGapSeeds(db, now, defaultPwdHash) {
  // Ensure all 9 required roles exist even on previously seeded DBs
  const extraRoles = [
    ['role_branch_admin', 'BRANCH_ADMIN', 'Branch administrator scoped strictly to assigned clinic branch'],
    ['role_finance_admin', 'FINANCE_ADMIN', 'Finance administrator managing GST invoices, settlements, refunds & SaaS revenue'],
    ['role_support_admin', 'SUPPORT_ADMIN', 'Customer support administrator managing support tickets & account assistance'],
  ];
  const insRole = db.prepare('INSERT OR IGNORE INTO roles (id, name, description, is_system_role, created_at) VALUES (?, ?, ?, 1, ?)');
  for (const [id, name, desc] of extraRoles) await insRole.run(id, name, desc, now);

  const extraPerms = [
    ['finance.view', 'View platform invoices, settlements, and refunds', 'finance'],
    ['finance.manage', 'Disburse settlements and process refunds', 'finance'],
    ['support.view', 'View platform support tickets and onboarding status', 'support'],
    ['support.manage', 'Reply to and resolve support tickets', 'support'],
    ['inventory.view', 'View clinic pharmacy inventory', 'clinic'],
    ['inventory.manage', 'Manage clinic pharmacy medicine batches', 'clinic'],
  ];
  const insPerm = db.prepare('INSERT OR IGNORE INTO permissions (id, code, description, category) VALUES (?, ?, ?, ?)');
  const insRp = db.prepare('INSERT OR IGNORE INTO role_permissions (id, role_id, permission_id) VALUES (?, ?, ?)');
  for (const [code, desc, cat] of extraPerms) {
    const pid = 'perm_' + code.replace(/\./g, '_');
    await insPerm.run(pid, code, desc, cat);
  }
  const mappings = {
    role_branch_admin: [
      'perm_clinic_view', 'perm_branch_view', 'perm_staff_view', 'perm_patient_view', 'perm_patient_create',
      'perm_appointment_view', 'perm_appointment_create', 'perm_appointment_update', 'perm_queue_manage',
      'perm_billing_view', 'perm_billing_manage', 'perm_inventory_view', 'perm_inventory_manage',
    ],
    role_finance_admin: ['perm_finance_view', 'perm_finance_manage', 'perm_platform_subscriptions_view'],
    role_support_admin: ['perm_support_view', 'perm_support_manage', 'perm_platform_clinics_view'],
    role_clinic_owner: ['perm_inventory_view', 'perm_inventory_manage'],
    role_super_admin: ['perm_finance_view', 'perm_finance_manage', 'perm_support_view', 'perm_support_manage', 'perm_inventory_view'],
    role_doctor: ['perm_schedule_manage'],
  };
  for (const [rid, pids] of Object.entries(mappings)) {
    for (const pid of pids) await insRp.run(uuid(), rid, pid);
  }

  const extraUsers = [
    { id: 'usr_branch_1', phone: '+919000000006', email: 'branchadmin@smartclinicos.in', name: 'Raghavendra Rao', role: 'BRANCH_ADMIN' },
    { id: 'usr_fin_1', phone: '+919000000007', email: 'finance@smartclinicos.in', name: 'Nandini Iyer', role: 'FINANCE_ADMIN' },
    { id: 'usr_sup_1', phone: '+919000000008', email: 'support@smartclinicos.in', name: 'Karthikeya Menon', role: 'SUPPORT_ADMIN' },
  ];
  const insU = db.prepare(`
    INSERT OR IGNORE INTO users (id, phone_number, email, password_hash, full_name, role, dpdp_consent_accepted, dpdp_consent_at, email_verified, is_active, is_verified, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, 1, 1, ?, ?)
  `);
  for (const u of extraUsers) await insU.run(u.id, u.phone, u.email, defaultPwdHash, u.name, u.role, now, now, now);

  await db.prepare("INSERT OR IGNORE INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at) VALUES (?, 'cln_careplus', 'usr_branch_1', 'role_branch_admin', 'br_careplus_kor', 'ACTIVE', ?)")
    .run(uuid(), now);

  // Coupons & Pharmacy Inventory Batches
  await db.prepare("INSERT OR IGNORE INTO coupons (code, description, discount_pct, max_uses, used_count, is_active, expires_at) VALUES ('CLINICLAUNCH20', '20% Launch Partner Discount', 20, 500, 0, 1, '2028-12-31T23:59:59.000Z')").run();
  await db.prepare("INSERT OR IGNORE INTO coupons (code, description, discount_pct, max_uses, used_count, is_active, expires_at) VALUES ('ANNUALSAVE10', '10% Extra Annual Discount', 10, 500, 0, 1, '2028-12-31T23:59:59.000Z')").run();

  const batches = [
    ['inv_1', 'cln_careplus', 'Dolo 650', 'Paracetamol', 'DL-2026-88', '2027-08-31', 420, 50, 32.5, 'OTC'],
    ['inv_2', 'cln_careplus', 'Augmentin 625 Duo', 'Amoxycillin + Clavulanic Acid', 'AG-2026-14', '2026-12-28', 48, 30, 210.0, 'SCHEDULE_H'],
    ['inv_3', 'cln_careplus', 'Azithral 500', 'Azithromycin', 'AZ-2026-09', '2027-05-15', 140, 25, 118.0, 'SCHEDULE_H'],
    ['inv_4', 'cln_careplus', 'Alprax 0.5', 'Alprazolam', 'AL-2026-02', '2027-03-30', 18, 10, 85.0, 'SCHEDULE_X'],
  ];
  const insInv = db.prepare(`
    INSERT OR IGNORE INTO pharmacy_inventory (id, clinic_id, medicine_name, generic_name, batch_no, expiry_date, stock_qty, reorder_level, unit_price, schedule_class, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [id, cid, m, g, b, exp, qty, reo, price, sch] of batches) await insInv.run(id, cid, m, g, b, exp, qty, reo, price, sch, now);
}

async function seedDatabase() {
  return withSystemRlsBypass(() => withTransaction(async (db) => {
  if (isPostgresEngine()) {
    await db.prepare('SELECT pg_advisory_xact_lock(77112244)').get();
  }
  const now = nowIso();
  const defaultPwdHash = hashPassword('SmartClinic@2026');
  const existingAdmin = await db.prepare("SELECT id FROM users WHERE email = 'admin@smartclinicos.in'").get();
  if (existingAdmin) {
    await ensureEnterpriseRolesAndGapSeeds(db, now, defaultPwdHash);
    return { seeded: false, message: 'Database already seeded (verified 9 roles & gap seeds).' };
  }

  const today = todayDateStr();

  // 1. Seed Roles & Permissions
  const roles = [
    { id: 'role_super_admin', name: 'SUPER_ADMIN', desc: 'Platform operator with verification, revenue, and audit governance' },
    { id: 'role_clinic_owner', name: 'CLINIC_OWNER', desc: 'Multi-branch clinic proprietor and billing administrator' },
    { id: 'role_doctor', name: 'DOCTOR', desc: 'Verified medical practitioner managing OPD queue, EHR, and prescriptions' },
    { id: 'role_receptionist', name: 'RECEPTIONIST', desc: 'Front-desk operator handling walk-ins, check-ins, and POS payments' },
    { id: 'role_patient', name: 'PATIENT', desc: 'Patient managing bookings, live queue, family vault, and home care' },
    { id: 'role_home_provider', name: 'HOME_PROVIDER', desc: 'Verified nurse, physiotherapist, or physician performing home visits' },
  ];

  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (id, name, description, is_system_role, created_at) VALUES (?, ?, ?, 1, ?)');
  for (const r of roles) await insertRole.run(r.id, r.name, r.desc, now);

  const permissionDefs = [
    ['platform.dashboard.view', 'View Super Admin KPIs', 'platform'],
    ['platform.clinics.view', 'View platform clinics', 'platform'],
    ['platform.clinics.verify', 'Approve or request corrections on clinics', 'platform'],
    ['platform.clinics.reject', 'Reject clinic onboarding', 'platform'],
    ['platform.clinics.suspend', 'Suspend active clinics', 'platform'],
    ['platform.clinics.activate', 'Reactivate suspended clinics', 'platform'],
    ['platform.doctors.view', 'View platform doctors', 'platform'],
    ['platform.doctors.verify', 'Verify doctor credentials', 'platform'],
    ['platform.subscriptions.view', 'Manage SaaS subscriptions & revenue', 'platform'],
    ['platform.audit.view', 'Inspect immutable audit logs', 'platform'],
    ['platform.settings.manage', 'Manage integrations, flags & settings', 'platform'],
    ['clinic.view', 'View clinic overview and profile', 'clinic'],
    ['clinic.update', 'Update clinic settings and branding', 'clinic'],
    ['branch.view', 'View clinic branches', 'clinic'],
    ['branch.manage', 'Create and edit clinic branches', 'clinic'],
    ['schedule.manage', 'Configure branch and doctor schedules', 'clinic'],
    ['doctor.onboard', 'Onboard clinic doctors', 'clinic'],
    ['staff.view', 'View clinic staff roster', 'clinic'],
    ['staff.manage', 'Manage clinic staff & permissions', 'clinic'],
    ['patient.view', 'Search and view clinic patients', 'patient'],
    ['patient.create', 'Register new clinic patients', 'patient'],
    ['patient.update', 'Update patient demographics', 'patient'],
    ['appointment.view', 'View appointments and schedules', 'opd'],
    ['appointment.create', 'Create slots and walk-in visits', 'opd'],
    ['appointment.update', 'Check-in, reschedule, cancel appointments', 'opd'],
    ['queue.manage', 'Operate live OPD queue', 'opd'],
    ['consultation.view', 'View clinical notes and medical history', 'ehr'],
    ['consultation.create', 'Author consultation notes and diagnoses', 'ehr'],
    ['prescription.create', 'Draft prescriptions', 'ehr'],
    ['prescription.publish', 'Finalize and sign prescriptions', 'ehr'],
    ['billing.view', 'View payment ledger and receipts', 'billing'],
    ['billing.manage', 'Collect payments and issue refunds', 'billing'],
    ['subscription.manage', 'Manage clinic SaaS subscription', 'billing'],
  ];

  const insertPerm = db.prepare('INSERT OR IGNORE INTO permissions (id, code, description, category) VALUES (?, ?, ?, ?)');
  const permIdsByCode = {};
  for (const [code, desc, cat] of permissionDefs) {
    const pid = 'perm_' + code.replace(/\./g, '_');
    permIdsByCode[code] = pid;
    await insertPerm.run(pid, code, desc, cat);
  }

  const rolePermMap = {
    role_super_admin: permissionDefs.map((p) => p[0]).filter((c) => c.startsWith('platform.') || c === 'clinic.view' || c === 'branch.view' || c === 'staff.view'),
    role_clinic_owner: [
      'clinic.view', 'clinic.update', 'branch.view', 'branch.manage', 'schedule.manage', 'doctor.onboard',
      'staff.view', 'staff.manage', 'patient.view', 'patient.create', 'patient.update',
      'appointment.view', 'appointment.create', 'appointment.update', 'queue.manage',
      'consultation.view', 'billing.view', 'billing.manage', 'subscription.manage',
    ],
    role_doctor: [
      'clinic.view', 'branch.view', 'schedule.manage', 'patient.view', 'appointment.view', 'appointment.update',
      'queue.manage', 'consultation.view', 'consultation.create', 'prescription.create', 'prescription.publish', 'billing.view',
    ],
    role_receptionist: [
      'clinic.view', 'branch.view', 'patient.view', 'patient.create', 'patient.update',
      'appointment.view', 'appointment.create', 'appointment.update', 'queue.manage',
      'billing.view', 'billing.manage',
    ],
    role_patient: ['clinic.view', 'branch.view'],
    role_home_provider: ['clinic.view'],
  };

  const insertRolePerm = db.prepare('INSERT OR IGNORE INTO role_permissions (id, role_id, permission_id) VALUES (?, ?, ?)');
  for (const [roleId, codes] of Object.entries(rolePermMap)) {
    for (const code of codes) {
      if (permIdsByCode[code]) {
        await insertRolePerm.run(uuid(), roleId, permIdsByCode[code]);
      }
    }
  }

  // 2. Seed Users
  const users = [
    { id: 'usr_admin_1', phone: '+919000000001', email: 'admin@smartclinicos.in', name: 'Arvind Swaminathan', role: 'SUPER_ADMIN' },
    { id: 'usr_owner_1', phone: '+919000000002', email: 'owner@smartclinicos.in', name: 'Dr. Vikramaditya Kulkarni', role: 'CLINIC_OWNER' },
    { id: 'usr_doc_1', phone: '+919000000003', email: 'doctor@smartclinicos.in', name: 'Dr. Sunita Deshmukh', role: 'DOCTOR' },
    { id: 'usr_doc_2', phone: '+919000000011', email: 'arjun.mehta@smartclinicos.in', name: 'Dr. Arjun Mehta', role: 'DOCTOR' },
    { id: 'usr_doc_3', phone: '+919000000012', email: 'kavita.rao@smartclinicos.in', name: 'Dr. Kavita Rao', role: 'DOCTOR' },
    { id: 'usr_doc_4', phone: '+919000000013', email: 'rohan.joshi@smartclinicos.in', name: 'Dr. Rohan Joshi', role: 'DOCTOR' },
    { id: 'usr_rec_1', phone: '+919000000004', email: 'receptionist@smartclinicos.in', name: 'Priya Nair', role: 'RECEPTIONIST' },
    { id: 'usr_pat_1', phone: '+919876543210', email: 'patient@smartclinicos.in', name: 'Rajesh Varma', role: 'PATIENT' },
    { id: 'usr_pat_2', phone: '+919876543211', email: 'meera.iyer@example.in', name: 'Meera Iyer', role: 'PATIENT' },
    { id: 'usr_pat_3', phone: '+919876543212', email: 'siddharth.n@example.in', name: 'Siddharth Nair', role: 'PATIENT' },
    { id: 'usr_pat_4', phone: '+919876543213', email: 'anita.menon@example.in', name: 'Anita Menon', role: 'PATIENT' },
    { id: 'usr_pat_5', phone: '+919876543214', email: 'karthik.r@example.in', name: 'Karthik Reddy', role: 'PATIENT' },
    { id: 'usr_prv_1', phone: '+919000000005', email: 'provider@smartclinicos.in', name: 'Sister Mary Varghese', role: 'HOME_PROVIDER' },
    { id: 'usr_prv_2', phone: '+919000000021', email: 'rajesh.sharma.hc@smartclinicos.in', name: 'Dr. Rajesh Sharma', role: 'HOME_PROVIDER' },
    { id: 'usr_prv_3', phone: '+919000000022', email: 'arun.bpt@smartclinicos.in', name: 'Dr. Arun Kumar BPT', role: 'HOME_PROVIDER' },
    { id: 'usr_prv_4', phone: '+919000000023', email: 'suresh.nair@smartclinicos.in', name: 'Suresh Nair', role: 'HOME_PROVIDER' },
    { id: 'usr_prv_5', phone: '+919000000024', email: 'deepa.nurse@smartclinicos.in', name: 'Deepa Krishnan', role: 'HOME_PROVIDER' },
    { id: 'usr_owner_2', phone: '+919000000031', email: 'pulse.owner@smartclinicos.in', name: 'Dr. Nikhil Shetty', role: 'CLINIC_OWNER' },
    { id: 'usr_owner_3', phone: '+919000000032', email: 'pending.clinic@smartclinicos.in', name: 'Dr. Neha Kapoor', role: 'CLINIC_OWNER' },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (id, phone_number, email, password_hash, full_name, role, dpdp_consent_accepted, dpdp_consent_at, email_verified, is_active, is_verified, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, 1, 1, ?, ?)
  `);
  for (const u of users) {
    await insertUser.run(u.id, u.phone, u.email, defaultPwdHash, u.name, u.role, now, now, now);
  }

  // 3. Seed Clinics & Branches
  const clinics = [
    {
      id: 'cln_careplus', name: 'CarePlus Multi-Specialty Clinic', slug: 'careplus-indiranagar',
      type: 'POLYCLINIC', legal: 'CarePlus Healthcare LLP', gstin: '29AABCC8821M1Z2',
      reg: 'KA-BLR-CEA-2021-4410', year: 2021, email: 'care@careplusclinic.in', phone: '+918041122330',
      addr: '412, 100 Feet Road, Indiranagar', city: 'Bengaluru', state: 'Karnataka', pin: '560038',
      lat: 12.9784, lng: 77.6408, status: 'APPROVED', active: 1,
    },
    {
      id: 'cln_pulse', name: 'Pulse Heart & Ortho Center', slug: 'pulse-hsr',
      type: 'SPECIALIST', legal: 'Pulse Medical Ventures Pvt Ltd', gstin: '29AAACP1122K1Z5',
      reg: 'KA-BLR-CEA-2023-7821', year: 2023, email: 'hello@pulseortho.in', phone: '+918042299110',
      addr: '27th Main Road, Sector 1, HSR Layout', city: 'Bengaluru', state: 'Karnataka', pin: '560102',
      lat: 12.9121, lng: 77.6446, status: 'APPROVED', active: 1,
    },
    {
      id: 'cln_arogya_pending', name: 'Arogya Family Health Center', slug: 'arogya-koramangala',
      type: 'GENERAL', legal: 'Arogya Primary Care', gstin: '29AABCA5519L1Z9',
      reg: 'KA-BLR-CEA-2025-9902', year: 2025, email: 'admin@arogyacare.in', phone: '+918049988112',
      addr: '80 Feet Road, 4th Block, Koramangala', city: 'Bengaluru', state: 'Karnataka', pin: '560034',
      lat: 12.9352, lng: 77.6245, status: 'SUBMITTED', active: 0,
    },
  ];

  const insertClinic = db.prepare(`
    INSERT INTO clinics (id, name, slug, clinic_type, legal_entity_name, gstin, registration_number, established_year, email, phone, address, city, state, postal_code, latitude, longitude, verification_status, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of clinics) {
    await insertClinic.run(c.id, c.name, c.slug, c.type, c.legal, c.gstin, c.reg, c.year, c.email, c.phone, c.addr, c.city, c.state, c.pin, c.lat, c.lng, c.status, c.active, now, now);
  }

  // Branches
  const branches = [
    { id: 'br_careplus_ind', clinic: 'cln_careplus', name: 'Indiranagar Main Branch', main: 1, phone: '+918041122330', email: 'indiranagar@careplusclinic.in', addr: '412, 100 Feet Road, Indiranagar', city: 'Bengaluru', state: 'Karnataka', pin: '560038', lat: 12.9784, lng: 77.6408 },
    { id: 'br_careplus_kor', clinic: 'cln_careplus', name: 'Koramangala 4th Block Branch', main: 0, phone: '+918041122339', email: 'koramangala@careplusclinic.in', addr: '88, 17th Main, Koramangala', city: 'Bengaluru', state: 'Karnataka', pin: '560034', lat: 12.9345, lng: 77.6266 },
    { id: 'br_pulse_hsr', clinic: 'cln_pulse', name: 'HSR Sector 1 Main', main: 1, phone: '+918042299110', email: 'hsr@pulseortho.in', addr: '27th Main Road, Sector 1, HSR Layout', city: 'Bengaluru', state: 'Karnataka', pin: '560102', lat: 12.9121, lng: 77.6446 },
    { id: 'br_arogya_main', clinic: 'cln_arogya_pending', name: 'Koramangala Center', main: 1, phone: '+918049988112', email: 'admin@arogyacare.in', addr: '80 Feet Road, Koramangala', city: 'Bengaluru', state: 'Karnataka', pin: '560034', lat: 12.9352, lng: 77.6245 },
  ];
  const insertBranch = db.prepare(`
    INSERT INTO clinic_branches (id, clinic_id, name, is_main_branch, phone, email, address, city, state, postal_code, latitude, longitude, operating_status, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', 1, ?)
  `);
  const insertBranchSched = db.prepare(`
    INSERT INTO clinic_branch_schedules (id, branch_id, day_of_week, opening_time, closing_time, break_start_time, break_end_time, is_closed)
    VALUES (?, ?, ?, ?, ?, '13:30', '14:30', ?)
  `);
  for (const b of branches) {
    await insertBranch.run(b.id, b.clinic, b.name, b.main, b.phone, b.email, b.addr, b.city, b.state, b.pin, b.lat, b.lng, now);
    for (let d = 0; d < 7; d++) {
      await insertBranchSched.run(uuid(), b.id, d, '08:30', '20:30', d === 6 ? 1 : 0);
    }
  }

  // Clinic Documents
  await db.prepare(`INSERT INTO clinic_documents (id, clinic_id, document_type, file_name, storage_path, file_size, mime_type, uploaded_by_user_id, verification_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('cdoc_1', 'cln_careplus', 'ESTABLISHMENT_LICENSE', 'cea_license_careplus.pdf', 'documents/cln_careplus/cea_license.pdf', 428190, 'application/pdf', 'usr_owner_1', 'VERIFIED', now);
  await db.prepare(`INSERT INTO clinic_documents (id, clinic_id, document_type, file_name, storage_path, file_size, mime_type, uploaded_by_user_id, verification_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('cdoc_2', 'cln_arogya_pending', 'ESTABLISHMENT_LICENSE', 'arogya_cea_application.pdf', 'documents/cln_arogya_pending/cea.pdf', 319000, 'application/pdf', 'usr_owner_3', 'PENDING', now);

  // Memberships
  const memberships = [
    ['cln_careplus', 'usr_owner_1', 'role_clinic_owner', 'br_careplus_ind'],
    ['cln_careplus', 'usr_doc_1', 'role_doctor', 'br_careplus_ind'],
    ['cln_careplus', 'usr_doc_2', 'role_doctor', 'br_careplus_ind'],
    ['cln_careplus', 'usr_doc_3', 'role_doctor', 'br_careplus_kor'],
    ['cln_careplus', 'usr_rec_1', 'role_receptionist', 'br_careplus_ind'],
    ['cln_pulse', 'usr_owner_2', 'role_clinic_owner', 'br_pulse_hsr'],
    ['cln_pulse', 'usr_doc_4', 'role_doctor', 'br_pulse_hsr'],
    ['cln_arogya_pending', 'usr_owner_3', 'role_clinic_owner', 'br_arogya_main'],
  ];
  const insertMember = db.prepare('INSERT INTO clinic_memberships (id, clinic_id, user_id, role_id, branch_id, status, created_at) VALUES (?, ?, ?, ?, ?, \'ACTIVE\', ?)');
  for (const [cid, uid, rid, bid] of memberships) await insertMember.run(uuid(), cid, uid, rid, bid, now);

  // 4. Seed Doctors & Schedules
  const doctors = [
    {
      id: 'doc_sunita', user: 'usr_doc_1', clinic: 'cln_careplus', branch: 'br_careplus_ind',
      name: 'Dr. Sunita Deshmukh', qual: 'MBBS, MD (General Medicine)', spec: 'General Physician',
      mcrn: 'KMC-2014-31904', council: 'Karnataka Medical Council', exp: 12, fee: 600, teleFee: 500, dur: 12,
      bio: 'Senior general physician specializing in metabolic disorders, preventive care, and acute outpatient diagnostics.',
      status: 'APPROVED', rating: 4.9, rCount: 142,
    },
    {
      id: 'doc_arjun', user: 'usr_doc_2', clinic: 'cln_careplus', branch: 'br_careplus_ind',
      name: 'Dr. Arjun Mehta', qual: 'MBBS, MD, DM (Cardiology)', spec: 'Cardiology',
      mcrn: 'KMC-2011-22419', council: 'Karnataka Medical Council', exp: 15, fee: 1100, teleFee: 900, dur: 15,
      bio: 'Consultant interventional cardiologist focusing on hypertension, lipid disorders, and preventive cardiology.',
      status: 'APPROVED', rating: 4.9, rCount: 98,
    },
    {
      id: 'doc_kavita', user: 'usr_doc_3', clinic: 'cln_careplus', branch: 'br_careplus_kor',
      name: 'Dr. Kavita Rao', qual: 'MBBS, DCH, DNB (Pediatrics)', spec: 'Pediatrics',
      mcrn: 'KMC-2016-51082', council: 'Karnataka Medical Council', exp: 9, fee: 700, teleFee: 600, dur: 15,
      bio: 'Pediatrician & adolescent health specialist with gentle child-friendly immunization and growth consultations.',
      status: 'APPROVED', rating: 4.8, rCount: 116,
    },
    {
      id: 'doc_rohan', user: 'usr_doc_4', clinic: 'cln_pulse', branch: 'br_pulse_hsr',
      name: 'Dr. Rohan Joshi', qual: 'MBBS, MS (Orthopedics)', spec: 'Orthopedics',
      mcrn: 'KMC-2015-40129', council: 'Karnataka Medical Council', exp: 10, fee: 850, teleFee: 700, dur: 15,
      bio: 'Sports injury, joint preservation, and post-operative orthopedic rehabilitation specialist.',
      status: 'PENDING', rating: 4.7, rCount: 64,
    },
  ];
  const insertDoc = db.prepare(`
    INSERT INTO doctor_profiles (id, user_id, clinic_id, primary_branch_id, full_name, qualification, specialty, medical_registration_number, registration_council, experience_years, consultation_fee, teleconsult_fee, consultation_duration_minutes, bio, rating_avg, rating_count, verification_status, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  const insertDocSched = db.prepare(`
    INSERT INTO doctor_schedules (id, doctor_profile_id, branch_id, day_of_week, start_time, end_time, break_start_time, break_end_time, is_available)
    VALUES (?, ?, ?, ?, ?, ?, '13:30', '14:30', ?)
  `);
  const insertPolicy = db.prepare(`
    INSERT INTO queue_policies (id, clinic_id, branch_id, doctor_id, allow_live_queue, allow_walk_ins, max_daily_capacity, avg_consultation_minutes, grace_period_minutes)
    VALUES (?, ?, ?, ?, 1, 1, 60, ?, 15)
  `);

  for (const d of doctors) {
    await insertDoc.run(d.id, d.user, d.clinic, d.branch, d.name, d.qual, d.spec, d.mcrn, d.council, d.exp, d.fee, d.teleFee, d.dur, d.bio, d.rating, d.rCount, d.status, now);
    await insertPolicy.run(uuid(), d.clinic, d.branch, d.id, d.dur);
    for (let day = 0; day < 7; day++) {
      await insertDocSched.run(uuid(), d.id, d.branch, day, '09:00', '19:00', day === 6 ? 0 : 1);
    }
  }

  await db.prepare(`INSERT INTO doctor_credentials (id, doctor_profile_id, credential_type, file_name, storage_path, file_size, mime_type, verification_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('dcred_1', 'doc_sunita', 'COUNCIL_REGISTRATION', 'kmc_sunita_deshmukh.pdf', 'documents/doctors/kmc_sunita.pdf', 240120, 'application/pdf', 'VERIFIED', now);
  await db.prepare(`INSERT INTO doctor_credentials (id, doctor_profile_id, credential_type, file_name, storage_path, file_size, mime_type, verification_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('dcred_2', 'doc_rohan', 'COUNCIL_REGISTRATION', 'kmc_rohan_joshi.pdf', 'documents/doctors/kmc_rohan.pdf', 298400, 'application/pdf', 'PENDING', now);

  // 5. Seed Patients & Dependents
  const patients = [
    { id: 'pat_rajesh', user: 'usr_pat_1', clinic: 'cln_careplus', schid: 'SCH-2026-100001', abha: 'rajesh.varma@abdm', name: 'Rajesh Varma', phone: '+919876543210', email: 'patient@smartclinicos.in', gender: 'Male', dob: '1988-04-12', age: 38, bg: 'O+', addr: '14th Cross, Domlur Layout, Bengaluru', city: 'Bengaluru', chronic: 'Mild Hypertension', allergies: 'Penicillin (Rash)' },
    { id: 'pat_meera', user: 'usr_pat_2', clinic: 'cln_careplus', schid: 'SCH-2026-100002', abha: 'meera.iyer@abdm', name: 'Meera Iyer', phone: '+919876543211', email: 'meera.iyer@example.in', gender: 'Female', dob: '1993-08-24', age: 33, bg: 'B+', addr: 'HAL 2nd Stage, Indiranagar', city: 'Bengaluru', chronic: 'Hypothyroidism', allergies: 'Sulfa drugs' },
    { id: 'pat_siddharth', user: 'usr_pat_3', clinic: 'cln_careplus', schid: 'SCH-2026-100003', abha: null, name: 'Siddharth Nair', phone: '+919876543212', email: 'siddharth.n@example.in', gender: 'Male', dob: '1979-11-03', age: 47, bg: 'A+', addr: '12th Main, Indiranagar', city: 'Bengaluru', chronic: 'Type 2 Diabetes', allergies: 'None known' },
    { id: 'pat_anita', user: 'usr_pat_4', clinic: 'cln_careplus', schid: 'SCH-2026-100004', abha: null, name: 'Anita Menon', phone: '+919876543213', email: 'anita.menon@example.in', gender: 'Female', dob: '1965-02-19', age: 61, bg: 'AB+', addr: 'CMH Road, Indiranagar', city: 'Bengaluru', chronic: 'Asthma, Osteoarthritis', allergies: 'NSAIDs (Aspirin)' },
    { id: 'pat_karthik', user: 'usr_pat_5', clinic: 'cln_careplus', schid: 'SCH-2026-100005', abha: null, name: 'Karthik Reddy', phone: '+919876543214', email: 'karthik.r@example.in', gender: 'Male', dob: '1996-07-08', age: 30, bg: 'O-', addr: 'Ulsoor Lake Road', city: 'Bengaluru', chronic: '', allergies: 'None known' },
  ];
  const insertPatient = db.prepare(`
    INSERT INTO patients (id, user_id, clinic_id, schid, abha_id, full_name, phone_number, email, gender, date_of_birth, age, blood_group, address, city, chronic_conditions, allergies, registered_by_user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'usr_rec_1', ?)
  `);
  for (const p of patients) {
    await insertPatient.run(p.id, p.user, p.clinic, p.schid, p.abha, p.name, p.phone, p.email, p.gender, p.dob, p.age, p.bg, p.addr, p.city, p.chronic, p.allergies, now);
  }

  await db.prepare(`INSERT INTO patient_dependents (id, patient_user_id, full_name, relationship, gender, date_of_birth, blood_group, allergies, is_minor, guardian_consent_signed, guardian_name, guardian_consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('dep_1', 'usr_pat_1', 'Ananya Varma', 'CHILD', 'Female', '2018-09-14', 'O+', 'Dust mites', 1, 1, 'Rajesh Varma', now, now);
  await db.prepare(`INSERT INTO patient_dependents (id, patient_user_id, full_name, relationship, gender, date_of_birth, blood_group, allergies, is_minor, guardian_consent_signed, guardian_name, guardian_consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('dep_2', 'usr_pat_1', 'Ramesh Varma', 'PARENT', 'Male', '1957-01-22', 'A+', 'None known', 0, 0, null, null, now);

  // 6. Seed Today's Queue Session, Appointments, Queue Entries & Payments
  const sessId = 'qsess_careplus_sunita_today';
  await db.prepare(`INSERT INTO queue_sessions (id, clinic_id, branch_id, doctor_id, session_date, is_paused, doctor_delay_minutes, status, created_at) VALUES (?, 'cln_careplus', 'br_careplus_ind', 'doc_sunita', ?, 0, 0, 'ACTIVE', ?)`)
    .run(sessId, today, now);
  await db.prepare(`INSERT INTO queue_token_counters (id, clinic_id, branch_id, doctor_id, counter_date, prefix, current_counter, updated_at) VALUES (?, 'cln_careplus', 'br_careplus_ind', 'doc_sunita', ?, 'A', 5, ?)`)
    .run(uuid(), today, now);

  const apptItems = [
    { id: 'apt_1', ref: 'APT-2026-0001', pat: 'pat_meera', time: '09:30', type: 'FIXED_SLOT', src: 'ONLINE', tele: 0, st: 'COMPLETED', qSt: 'COMPLETED', stage: 'CONSULTATION_COMPLETED', tok: 'A001', seq: 1, complaint: 'Routine thyroid follow-up & fatigue', wait: 0 },
    { id: 'apt_2', ref: 'APT-2026-0002', pat: 'pat_siddharth', time: '09:45', type: 'FIXED_SLOT', src: 'ONLINE', tele: 0, st: 'IN_CONSULTATION', qSt: 'IN_CONSULTATION', stage: 'CONSULTATION_IN_PROGRESS', tok: 'A002', seq: 2, complaint: 'Elevated fasting glucose & mild dizziness', wait: 0 },
    { id: 'apt_3', ref: 'APT-2026-0003', pat: 'pat_anita', time: null, type: 'WALK_IN', src: 'WALK_IN', tele: 0, st: 'CHECKED_IN', qSt: 'CALLED', stage: 'NEXT_IN_QUEUE', tok: 'A003', seq: 3, complaint: 'Seasonal wheezing & knee stiffness', wait: 4 },
    { id: 'apt_4', ref: 'APT-2026-0004', pat: 'pat_rajesh', time: '10:30', type: 'LIVE_QUEUE', src: 'ONLINE', tele: 0, st: 'BOOKED', qSt: 'WAITING', stage: 'PREPARE_TO_LEAVE', tok: 'A004', seq: 4, complaint: 'Persistent dry cough & evening fever (3 days)', wait: 22 },
    { id: 'apt_5', ref: 'APT-2026-0005', pat: 'pat_karthik', time: null, type: 'WALK_IN', src: 'WALK_IN', tele: 0, st: 'CHECKED_IN', qSt: 'WAITING', stage: 'CHECKED_IN', tok: 'A005', seq: 5, complaint: 'Acute migraine & photophobia', wait: 34 },
    { id: 'apt_6', ref: 'APT-2026-0006', pat: 'pat_rajesh', time: '16:00', type: 'FIXED_SLOT', src: 'ONLINE', tele: 1, st: 'CONFIRMED', qSt: null, stage: null, tok: null, seq: null, complaint: 'Evening teleconsultation follow-up review', wait: null },
  ];

  const insertAppt = db.prepare(`
    INSERT INTO appointments (id, booking_ref, clinic_id, branch_id, doctor_id, patient_id, appointment_date, appointment_time, booking_type, appointment_source, is_teleconsultation, status, consultation_fee, chief_complaint, checked_in_at, completed_at, created_by_user_id, created_at)
    VALUES (?, ?, 'cln_careplus', 'br_careplus_ind', 'doc_sunita', ?, ?, ?, ?, ?, ?, ?, 600, ?, ?, ?, 'usr_rec_1', ?)
  `);
  const insertQueueEntry = db.prepare(`
    INSERT INTO queue_entries (id, session_id, clinic_id, branch_id, doctor_id, appointment_id, patient_id, token_number, token_sequence, booking_type, queue_status, journey_stage, estimated_wait_minutes, issued_at, called_at, consultation_started_at, completed_at)
    VALUES (?, ?, 'cln_careplus', 'br_careplus_ind', 'doc_sunita', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPay = db.prepare(`
    INSERT INTO payment_records (id, clinic_id, patient_id, appointment_id, receipt_number, amount, payment_method, payment_status, payment_reference, notes, recorded_by_user_id, created_at)
    VALUES (?, 'cln_careplus', ?, ?, ?, 600, ?, 'COMPLETED', ?, 'OPD Consultation Fee', 'usr_rec_1', ?)
  `);

  const tenMinsAgo = new Date(Date.now() - 10 * 60000).toISOString();
  const sixMinsAgo = new Date(Date.now() - 6 * 60000).toISOString();

  for (const a of apptItems) {
    const checkedIn = ['COMPLETED', 'IN_CONSULTATION', 'CHECKED_IN'].includes(a.st) ? tenMinsAgo : null;
    const completed = a.st === 'COMPLETED' ? tenMinsAgo : null;
    await insertAppt.run(a.id, a.ref, a.pat, today, a.time, a.type, a.src, a.tele, a.st, a.complaint, checkedIn, completed, now);
    if (a.tok) {
      const qeId = 'qe_' + a.id;
      await insertQueueEntry.run(
        qeId, sessId, a.id, a.pat, a.tok, a.seq, a.type, a.qSt, a.stage, a.wait,
        tenMinsAgo,
        ['CALLED', 'IN_CONSULTATION', 'COMPLETED'].includes(a.qSt) ? sixMinsAgo : null,
        a.qSt === 'IN_CONSULTATION' || a.qSt === 'COMPLETED' ? sixMinsAgo : null,
        a.qSt === 'COMPLETED' ? now : null
      );
      await db.prepare('INSERT INTO queue_state_history (id, queue_entry_id, actor_user_id, from_status, to_status, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), qeId, 'usr_rec_1', 'WAITING', a.qSt, 'Seeded initial OPD state', now);
    }
  }

  await insertPay.run('pay_1', 'pat_meera', 'apt_1', 'RCP-202612-0001', 'UPI', 'UTR6341902218', now);
  await insertPay.run('pay_2', 'pat_siddharth', 'apt_2', 'RCP-202612-0002', 'CASH', null, now);
  await insertPay.run('pay_3', 'pat_anita', 'apt_3', 'RCP-202612-0003', 'CARD', 'AUTH-991042', now);

  // Consultation note for apt_1 & apt_2
  await db.prepare(`INSERT INTO consultation_notes (id, appointment_id, clinic_id, doctor_id, patient_id, vitals_json, symptoms, clinical_notes, diagnosis_summary, icd10_code, follow_up_date, follow_up_notes, is_draft, updated_at) VALUES (?, 'apt_1', 'cln_careplus', 'doc_sunita', 'pat_meera', ?, ?, ?, ?, ?, ?, ?, 0, ?)`)
    .run(uuid(), JSON.stringify({ bp: '118/76', pulse: 74, temp: '98.4°F', spo2: '99%', weight: '61 kg' }), 'Mild morning fatigue, cold intolerance', 'TSH mildly elevated at 5.6 mIU/L. Adjusted Levothyroxine dosage.', 'Subclinical Hypothyroidism', 'E03.9', '2027-01-15', 'Repeat TSH & Free T4 fasting before next visit.', now);

  // Published Prescription for Rajesh (prior visit) & Meera (today)
  const rxHash1 = sha256('RX-202612-0001|pat_meera|doc_sunita|E03.9');
  const rxVerToken1 = 'verify-rx-meera-20261201';
  await db.prepare(`INSERT INTO prescriptions (id, clinic_id, appointment_id, patient_id, doctor_id, prescription_number, status, current_version_id, created_at, updated_at) VALUES ('rx_1', 'cln_careplus', 'apt_1', 'pat_meera', 'doc_sunita', 'RX-202612-0001', 'PUBLISHED', 'rxv_1', ?, ?)`)
    .run(now, now);
  await db.prepare(`INSERT INTO prescription_versions (id, prescription_id, version_number, diagnosis, diagnosis_type, chief_complaints, clinical_history, examination_findings, treatment_plan, advice_and_precautions, follow_up_instructions, follow_up_date, document_checksum, verification_token, is_latest, finalized_at, created_at) VALUES ('rxv_1', 'rx_1', 1, 'Subclinical Hypothyroidism (E03.9)', 'CONFIRMED', 'Mild fatigue over 3 weeks', 'Known hypothyroidism on maintenance therapy', 'BP 118/76 mmHg, Pulse 74 bpm, No thyromegaly', 'Continue thyroid hormone replacement; monitor TSH in 6 weeks', 'Take tablet empty stomach 45 mins prior to breakfast', 'Repeat TSH fasting profile', '2027-01-15', ?, ?, 1, ?, ?)`)
    .run(rxHash1, rxVerToken1, now, now);
  await db.prepare(`INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, 'rxv_1', 'Thyronorm 50 mcg', 'Levothyroxine Sodium', '50 mcg', 'ORAL', '1-0-0 (OD)', '45 days', 'BEFORE_FOOD', 'Take early morning with plain water only')`)
    .run(uuid());

  const rxHash2 = sha256('RX-202611-0084|pat_rajesh|doc_sunita|J06.9');
  const rxVerToken2 = 'verify-rx-rajesh-20261120';
  await db.prepare(`INSERT INTO prescriptions (id, clinic_id, appointment_id, patient_id, doctor_id, prescription_number, status, current_version_id, created_at, updated_at) VALUES ('rx_2', 'cln_careplus', null, 'pat_rajesh', 'doc_sunita', 'RX-202611-0084', 'PUBLISHED', 'rxv_2', ?, ?)`)
    .run('2026-11-20T10:30:00.000Z', '2026-11-20T10:30:00.000Z');
  await db.prepare(`INSERT INTO prescription_versions (id, prescription_id, version_number, diagnosis, diagnosis_type, chief_complaints, clinical_history, examination_findings, treatment_plan, advice_and_precautions, follow_up_instructions, follow_up_date, document_checksum, verification_token, is_latest, finalized_at, created_at) VALUES ('rxv_2', 'rx_2', 1, 'Essential Hypertension + Viral URI', 'CONFIRMED', 'BP review & mild throat irritation', 'Mild hypertension controlled on monotherapy', 'BP 128/82 mmHg, SpO2 98%, Throat mildly congested', 'Continue antihypertensive; symptomatic hydration', 'Avoid excessive salt; warm saline gargles twice daily', 'Review if fever persists beyond 72 hours', '2026-12-20', ?, ?, 1, '2026-11-20T10:30:00.000Z', '2026-11-20T10:30:00.000Z')`)
    .run(rxHash2, rxVerToken2);
  await db.prepare(`INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, 'rxv_2', 'Telma 40', 'Telmisartan', '40 mg', 'ORAL', '1-0-0 (OD)', '30 days', 'AFTER_FOOD', 'Monitor home BP weekly')`)
    .run(uuid());
  await db.prepare(`INSERT INTO prescription_medications (id, version_id, medicine_name, generic_name, dosage, route, frequency, duration, food_instructions, additional_instructions) VALUES (?, 'rxv_2', 'Dolo 650', 'Paracetamol', '650 mg', 'ORAL', 'SOS (Max 3/day)', '3 days', 'AFTER_FOOD', 'Only if fever > 100°F')`)
    .run(uuid());

  // Medical Documents
  await db.prepare(`INSERT INTO medical_documents (id, clinic_id, patient_id, appointment_id, title, document_type, file_storage_path, file_size_bytes, mime_type, document_checksum, notes, uploaded_by_user_id, created_at) VALUES (?, 'cln_careplus', 'pat_rajesh', null, 'Complete Blood Count & Lipid Profile', 'LAB_REPORT', 'documents/pat_rajesh/cbc_lipid_nov2026.pdf', 184320, 'application/pdf', ?, 'LDL mildly borderline (132 mg/dL); Hb 14.2 g/dL normal.', 'usr_pat_1', ?)`)
    .run('mdoc_1', sha256('cbc_lipid_nov2026'), '2026-11-18T08:15:00.000Z');

  // Departure recommendation for Rajesh's live queue token
  const expectedTurn = new Date(Date.now() + 22 * 60000).toISOString();
  const leaveAt = new Date(Date.now() + 3 * 60000).toISOString();
  await db.prepare(`INSERT INTO departure_recommendations (id, appointment_id, patient_id, origin_lat, origin_lng, origin_address, arrival_buffer_minutes, traffic_duration_seconds, traffic_condition, traffic_source, expected_turn_at, recommended_departure_at, status_code, confidence, updated_at) VALUES (?, 'apt_4', 'pat_rajesh', 12.9610, 77.6387, 'Domlur 2nd Stage, Bengaluru', 15, 780, 'MODERATE', 'FALLBACK_ESTIMATE', ?, ?, 'PREPARE_TO_LEAVE', 'MEDIUM', ?)`)
    .run(uuid(), expectedTurn, leaveAt, now);

  // Automation settings
  await db.prepare(`INSERT INTO automation_settings (id, clinic_id, updated_at) VALUES (?, 'cln_careplus', ?)`)
    .run(uuid(), now);
  await db.prepare(`INSERT INTO automation_settings (id, clinic_id, updated_at) VALUES (?, 'cln_pulse', ?)`)
    .run(uuid(), now);

  // 7. Seed Phase 8 Subscription Plans, Subscriptions, Billing Profiles & Invoices
  const plans = [
    {
      id: 'plan_trial', code: 'TRIAL', name: '14-Day Free Trial', monthly: 0, annual: 0,
      branches: 1, doctors: 1, staff: 2, appts: 100, storage: 1,
      features: { DIGITAL_PRESCRIPTIONS: true, HEALTH_RECORDS: true, AUTOMATED_REMINDERS: true, TRAFFIC_INTELLIGENCE: false, ADVANCED_ANALYTICS: false, DEDICATED_SUPPORT: false },
    },
    {
      id: 'plan_basic', code: 'BASIC', name: 'Starter Clinic', monthly: 1999, annual: 19990,
      branches: 1, doctors: 2, staff: 3, appts: 300, storage: 5,
      features: { DIGITAL_PRESCRIPTIONS: true, HEALTH_RECORDS: true, AUTOMATED_REMINDERS: true, TRAFFIC_INTELLIGENCE: false, ADVANCED_ANALYTICS: false, DEDICATED_SUPPORT: false },
    },
    {
      id: 'plan_pro', code: 'PRO', name: 'Professional Clinic', monthly: 4999, annual: 49990,
      branches: 3, doctors: 6, staff: 10, appts: 1500, storage: 25,
      features: { DIGITAL_PRESCRIPTIONS: true, HEALTH_RECORDS: true, AUTOMATED_REMINDERS: true, TRAFFIC_INTELLIGENCE: true, ADVANCED_ANALYTICS: true, DEDICATED_SUPPORT: false },
    },
    {
      id: 'plan_enterprise', code: 'ENTERPRISE', name: 'Enterprise Chain', monthly: 12999, annual: 129990,
      branches: 10, doctors: 25, staff: 50, appts: -1, storage: 100,
      features: { DIGITAL_PRESCRIPTIONS: true, HEALTH_RECORDS: true, AUTOMATED_REMINDERS: true, TRAFFIC_INTELLIGENCE: true, ADVANCED_ANALYTICS: true, DEDICATED_SUPPORT: true },
    },
  ];
  const insertPlan = db.prepare(`
    INSERT INTO subscription_plans (id, code, name, monthly_price_inr, annual_price_inr, max_branches, max_doctors, max_staff, max_monthly_appointments, storage_limit_gb, features_json, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const pl of plans) await insertPlan.run(pl.id, pl.code, pl.name, pl.monthly, pl.annual, pl.branches, pl.doctors, pl.staff, pl.appts, pl.storage, JSON.stringify(pl.features));

  const nextMonth = new Date(Date.now() + 28 * 86400000).toISOString();
  await db.prepare(`INSERT INTO clinic_subscriptions (id, clinic_id, plan_id, billing_interval, status, current_period_start, current_period_end, updated_at) VALUES (?, 'cln_careplus', 'plan_pro', 'MONTHLY', 'ACTIVE', ?, ?, ?)`)
    .run('sub_careplus', now, nextMonth, now);
  await db.prepare(`INSERT INTO clinic_subscriptions (id, clinic_id, plan_id, billing_interval, status, current_period_start, current_period_end, updated_at) VALUES (?, 'cln_pulse', 'plan_basic', 'ANNUAL', 'ACTIVE', ?, ?, ?)`)
    .run('sub_pulse', now, nextMonth, now);

  await db.prepare(`INSERT INTO billing_profiles (id, clinic_id, legal_business_name, gstin, pan, place_of_supply, billing_address, updated_at) VALUES (?, 'cln_careplus', 'CarePlus Healthcare LLP', '29AABCC8821M1Z2', 'AABCC8821M', '29', '412, 100 Feet Road, Indiranagar, Bengaluru 560038', ?)`)
    .run(uuid(), now);
  await db.prepare(`INSERT INTO billing_profiles (id, clinic_id, legal_business_name, gstin, pan, place_of_supply, billing_address, updated_at) VALUES (?, 'cln_pulse', 'Pulse Medical Ventures Pvt Ltd', '29AAACP1122K1Z5', 'AAACP1122K', '29', '27th Main Road, HSR Layout, Bengaluru 560102', ?)`)
    .run(uuid(), now);

  await db.prepare(`INSERT INTO subscription_payments (id, clinic_id, plan_id, billing_interval, razorpay_order_id, razorpay_payment_id, base_amount_inr, gst_amount_inr, total_amount_inr, status, created_at) VALUES ('spay_1', 'cln_careplus', 'plan_pro', 'MONTHLY', 'order_seed_pro_001', 'pay_seed_pro_001', 4999, 899.82, 5898.82, 'SUCCESS', ?)`)
    .run(now);
  await db.prepare(`INSERT INTO subscription_invoices (id, clinic_id, payment_id, invoice_number, base_amount, cgst_amount, sgst_amount, igst_amount, total_amount, place_of_supply, issued_at) VALUES ('sinv_1', 'cln_careplus', 'spay_1', 'INV-202612-0001', 4999, 449.91, 449.91, 0, 5898.82, '29', ?)`)
    .run(now);

  // Expenses for CarePlus
  await db.prepare(`INSERT INTO clinic_expenses (id, clinic_id, branch_id, category, title, amount, expense_date, notes, recorded_by_user_id, created_at) VALUES (?, 'cln_careplus', 'br_careplus_ind', 'MEDICAL_SUPPLIES', 'Sterile consumables & thermal token rolls', 4250, ?, 'Monthly OPD restock', 'usr_owner_1', ?)`)
    .run(uuid(), today, now);

  // 8. Seed Phase 9 Home Healthcare Marketplace
  const categories = [
    ['cat_doc', 'DOCTOR_VISIT', 'Doctor Home Visit', 'Licensed physicians and geriatric specialists at your doorstep', 'Stethoscope'],
    ['cat_nurse', 'NURSING', 'Home Nursing Care', 'Sterile wound dressing, IV infusions, and vitals monitoring', 'HeartPulse'],
    ['cat_physio', 'PHYSIOTHERAPY', 'Physiotherapy & Rehab', 'Post-operative mobility, neuro, and orthopedic physiotherapy', 'Activity'],
    ['cat_elder', 'ELDERLY_CARE', 'Elderly Attendant Care', 'Trained bedside caregivers for assisted daily living', 'Users'],
    ['cat_sample', 'SAMPLE_COLLECTION', 'Home Sample Collection', 'Certified phlebotomists for fasting blood and urine draws', 'TestTube'],
    ['cat_postop', 'POST_OPERATIVE', 'Post-Operative Recovery', 'Structured post-discharge surgical recovery protocols', 'ShieldCheck'],
  ];
  const insertCat = db.prepare('INSERT INTO healthcare_service_categories (id, code, name, description, icon_name) VALUES (?, ?, ?, ?, ?)');
  for (const [id, code, name, desc, icon] of categories) await insertCat.run(id, code, name, desc, icon);

  const services = [
    ['svc_1', 'DOCTOR_VISIT', 'DOC_GEN_CONSULT', 'General Physician Home Consultation', 'Comprehensive physical exam, vitals check, and digital prescription at home.', 1200, 45, ['Vitals Check', 'Physical Examination', 'Digital Prescription']],
    ['svc_2', 'DOCTOR_VISIT', 'DOC_GERIATRIC_VISIT', 'Geriatric Specialist Doctor Visit', 'Senior-care specialist consultation with medication reconciliation.', 1800, 60, ['Comprehensive Geriatric Review', 'Fall Risk Screening', 'Medication Audit']],
    ['svc_3', 'NURSING', 'NURSE_WOUND_DRESSING', 'Sterile Wound Dressing & Suture Care', 'Aseptic surgical wound cleaning, dressing change, and healing assessment.', 650, 45, ['Sterile Field Prep', 'Wound Inspection', 'Dressing Application']],
    ['svc_4', 'NURSING', 'NURSE_IV_INJECTION', 'Injection & IV Infusion Administration', 'Physician-prescribed IM/IV medication delivery with monitoring.', 550, 30, ['Prescription Verification', 'Cannulation / Administration', '15m Observation']],
    ['svc_5', 'PHYSIOTHERAPY', 'PHYSIO_ORTHO_REHAB', 'Post-Op Orthopedic Rehabilitation', 'Targeted joint mobilization, gait training, and strength exercises.', 900, 50, ['ROM Assessment', 'Guided Exercises', 'Home Exercise Plan']],
    ['svc_6', 'ELDERLY_CARE', 'CARE_DAILY_4HR', 'Attendant Care & Daily Living Support (4 Hrs)', 'Trained caregiver assistance for mobility, hygiene, and vitals log.', 1200, 240, ['Mobility Assistance', 'Vitals Logging', 'Meal & Med Reminder']],
    ['svc_7', 'SAMPLE_COLLECTION', 'LAB_SAMPLE_BLOOD', 'Home Phlebotomy & Blood Sample Draw', 'Cold-chain blood sample collection delivered to NABL partner labs.', 350, 25, ['Patient ID Match', 'Sterile Venipuncture', 'Barcode Cold-Chain Seal']],
  ];
  const insertSvc = db.prepare('INSERT INTO healthcare_services (id, category_code, code, name, description, base_price, duration_minutes, sac_code, checklist_json) VALUES (?, ?, ?, ?, ?, ?, ?, \'999312\', ?)');
  for (const [id, cat, code, name, desc, price, dur, chk] of services) await insertSvc.run(id, cat, code, name, desc, price, dur, JSON.stringify(chk));

  const providers = [
    { id: 'prv_mary', user: 'usr_prv_1', name: 'Sister Mary Varghese', spec: 'Registered Nurse (ICU & Wound Care)', reg: 'KNC-2015-88392', qual: 'B.Sc Nursing, Critical Care Certified', exp: 9, upi: 'mary.varghese@okhdfcbank', status: 'APPROVED', rating: 4.9, rCount: 84, svcs: ['NURSE_WOUND_DRESSING', 'NURSE_IV_INJECTION', 'CARE_DAILY_4HR'] },
    { id: 'prv_rajesh_doc', user: 'usr_prv_2', name: 'Dr. Rajesh Sharma', spec: 'General & Geriatric Physician', reg: 'KMC-2012-44912', qual: 'MBBS, MD (Family Medicine)', exp: 14, upi: 'dr.rajesh@okicici', status: 'APPROVED', rating: 4.9, rCount: 52, svcs: ['DOC_GEN_CONSULT', 'DOC_GERIATRIC_VISIT'] },
    { id: 'prv_arun', user: 'usr_prv_3', name: 'Dr. Arun Kumar BPT', spec: 'Orthopedic Physiotherapist', reg: 'IAP-2016-19402', qual: 'MPT (Orthopedics & Sports)', exp: 8, upi: 'arun.physio@okaxis', status: 'APPROVED', rating: 4.8, rCount: 61, svcs: ['PHYSIO_ORTHO_REHAB'] },
    { id: 'prv_suresh', user: 'usr_prv_4', name: 'Suresh Nair', spec: 'Senior Phlebotomist', reg: 'DMLT-KA-2018-091', qual: 'DMLT, NABL Phlebotomy Certified', exp: 7, upi: 'suresh.lab@okicici', status: 'APPROVED', rating: 4.7, rCount: 110, svcs: ['LAB_SAMPLE_BLOOD'] },
    { id: 'prv_deepa', user: 'usr_prv_5', name: 'Deepa Krishnan', spec: 'Post-Op Nursing Specialist', reg: 'KNC-2020-99142', qual: 'GNM, Post-Op Care', exp: 5, upi: 'deepa.care@okaxis', status: 'UNDER_REVIEW', rating: 4.8, rCount: 0, svcs: ['NURSE_WOUND_DRESSING', 'CARE_DAILY_4HR'] },
  ];
  const insertPrv = db.prepare(`
    INSERT INTO healthcare_provider_profiles (id, user_id, full_name, specialty, council_registration_number, qualification, experience_years, payout_upi_id, verification_status, rating_avg, rating_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPrvSvc = db.prepare('INSERT INTO provider_services (id, provider_id, service_code, custom_price, is_active) VALUES (?, ?, ?, null, 1)');
  const insertPrvAvail = db.prepare('INSERT INTO provider_availability (id, provider_id, day_of_week, start_time, end_time, is_available) VALUES (?, ?, ?, \'09:00\', \'18:00\', ?)');
  for (const p of providers) {
    await insertPrv.run(p.id, p.user, p.name, p.spec, p.reg, p.qual, p.exp, p.upi, p.status, p.rating, p.rCount, now);
    for (const sc of p.svcs) await insertPrvSvc.run(uuid(), p.id, sc);
    for (let d = 0; d < 7; d++) await insertPrvAvail.run(uuid(), p.id, d, d === 6 ? 0 : 1);
  }

  // Seed Home Visit Bookings (one active, one completed)
  await db.prepare(`
    INSERT INTO home_visit_bookings (id, booking_ref, patient_user_id, patient_name, patient_phone, service_code, provider_id, assignment_mode, scheduled_date, scheduled_time, postal_code, city, street_address, distance_km, service_fee, travel_charge, gst_amount, total_payable, platform_commission, provider_payout, arrival_otp, status, settlement_status, created_at, updated_at)
    VALUES ('hvb_1', 'HV-202612-0001', 'usr_pat_1', 'Rajesh Varma', '+919876543210', 'NURSE_WOUND_DRESSING', 'prv_mary', 'PATIENT_SELECTED', ?, '15:30', '560038', 'Bengaluru', 'Flat 304, Pearl Residency, 14th Cross, Domlur', 4.6, 650, 50, 126, 826, 97.50, 602.50, '4829', 'ACCEPTED', 'ESCROW_HELD', ?, ?)
  `).run(today, now, now);

  await db.prepare(`
    INSERT INTO home_visit_bookings (id, booking_ref, patient_user_id, patient_name, patient_phone, service_code, provider_id, assignment_mode, scheduled_date, scheduled_time, postal_code, city, street_address, distance_km, service_fee, travel_charge, gst_amount, total_payable, platform_commission, provider_payout, arrival_otp, status, settlement_status, created_at, updated_at)
    VALUES ('hvb_2', 'HV-202611-0092', 'usr_pat_1', 'Rajesh Varma', '+919876543210', 'LAB_SAMPLE_BLOOD', 'prv_suresh', 'PLATFORM_ASSISTED', '2026-11-18', '07:30', '560038', 'Bengaluru', 'Flat 304, Pearl Residency, 14th Cross, Domlur', 3.2, 350, 50, 72, 472, 52.50, 347.50, '7193', 'COMPLETED', 'SETTLED', '2026-11-18T07:00:00.000Z', '2026-11-18T08:10:00.000Z')
  `).run();

  await db.prepare(`INSERT INTO home_visit_bookings (id, booking_ref, patient_user_id, patient_name, patient_phone, service_code, provider_id, assignment_mode, scheduled_date, scheduled_time, postal_code, city, street_address, distance_km, service_fee, travel_charge, gst_amount, total_payable, platform_commission, provider_payout, arrival_otp, status, settlement_status, created_at, updated_at) VALUES ('hvb_3', 'HV-202612-0002', 'usr_pat_2', 'Meera Iyer', '+919876543211', 'NURSE_IV_INJECTION', 'prv_mary', 'PATIENT_SELECTED', ?, '17:00', '560038', 'Bengaluru', '24, HAL 2nd Stage, Indiranagar', 2.1, 550, 50, 108, 708, 82.50, 517.50, '9012', 'REQUESTED', 'ESCROW_HELD', ?, ?)`)
    .run(today, now, now);

  // 9. Seed Phase 10 Teleconsultation, Labs, Pharmacy, ABDM, Integrations, Flags, Support, Blog
  await db.prepare(`INSERT INTO teleconsultation_rooms (id, room_code, clinic_id, appointment_id, doctor_id, patient_id, doctor_token, patient_token, status, ice_servers_json, created_at) VALUES ('tele_1', 'TELE-8421-9901', 'cln_careplus', 'apt_6', 'doc_sunita', 'pat_rajesh', 'doc_tok_seed_8421', 'pat_tok_seed_9901', 'WAITING_ROOM', ?, ?)`)
    .run(JSON.stringify([{ urls: 'stun:stun.l.google.com:19302' }]), now);

  await db.prepare(`INSERT INTO diagnostic_laboratories (id, code, name, catalog_json) VALUES ('lab_metro', 'METROPOLIS', 'Metropolis Healthcare', ?)`)
    .run(JSON.stringify([
      { code: 'CBC01', name: 'Complete Blood Count (CBC)', price: 350, fasting: false, tat_hours: 6 },
      { code: 'THY02', name: 'Thyroid Profile Total (T3, T4, TSH)', price: 650, fasting: true, tat_hours: 12 },
      { code: 'HBA1C', name: 'HbA1c (Glycosylated Hemoglobin)', price: 550, fasting: false, tat_hours: 8 },
    ]));
  await db.prepare(`INSERT INTO diagnostic_laboratories (id, code, name, catalog_json) VALUES ('lab_lal', 'LALPATH', 'Dr. Lal PathLabs', ?)`)
    .run(JSON.stringify([
      { code: 'LIP01', name: 'Lipid Profile Complete', price: 750, fasting: true, tat_hours: 12 },
      { code: 'LFT01', name: 'Liver Function Test (LFT)', price: 850, fasting: true, tat_hours: 12 },
    ]));
  await db.prepare(`INSERT INTO diagnostic_lab_orders (id, clinic_id, patient_id, doctor_id, appointment_id, lab_code, barcode, tests_json, status, created_at, updated_at) VALUES ('lorder_1', 'cln_careplus', 'pat_meera', 'doc_sunita', 'apt_1', 'METROPOLIS', 'LAB-BC-20261206-0001', ?, 'ORDER_PLACED', ?, ?)`)
    .run(JSON.stringify([{ code: 'THY02', name: 'Thyroid Profile Total', price: 650 }]), now, now);

  await db.prepare(`INSERT INTO pharmacy_partners (id, code, name, delivery_eta_mins) VALUES ('ph_apollo', 'APOLLO', 'Apollo Pharmacy', 35)`).run();
  await db.prepare(`INSERT INTO pharmacy_partners (id, code, name, delivery_eta_mins) VALUES ('ph_medplus', 'MEDPLUS', 'MedPlus Pharmacy', 45)`).run();

  await db.prepare(`INSERT INTO abdm_integrations (id, clinic_id, facility_id, hip_id, status, updated_at) VALUES (?, 'cln_careplus', 'IN2910004412', 'HIP-CAREPLUS-01', 'SANDBOX_CONNECTED', ?)`)
    .run(uuid(), now);

  const integrations = [
    ['int_rzp', 'RAZORPAY', 'Razorpay Payments & Route', 'BILLING', 'rzp_live_••••••••8412', 1, 'HEALTHY'],
    ['int_gmaps', 'GOOGLE_MAPS', 'Google Maps Routes v2', 'TRAFFIC', 'AIzaSy••••••••••209B', 1, 'HEALTHY'],
    ['int_abdm', 'ABDM_NHA', 'NHA ABDM Sandbox M1–M3', 'INTEROP', 'abdm_sbx_••••••9941', 1, 'HEALTHY'],
    ['int_wa', 'WHATSAPP', 'WhatsApp Business Cloud API', 'MESSAGING', 'wa_tok_••••••••1180', 1, 'HEALTHY'],
    ['int_metro', 'METROPOLIS', 'Metropolis Diagnostic Webhook', 'LAB', 'whsec_••••••••3321', 1, 'HEALTHY'],
    ['int_apollo', 'APOLLO_PHARMACY', 'Apollo Pharmacy Fulfillment', 'PHARMACY', 'apl_key_••••••7740', 1, 'HEALTHY'],
  ];
  const insertInt = db.prepare('INSERT INTO platform_integrations (id, code, name, category, masked_key, is_active, last_sync_at, health_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [id, code, name, cat, key, active, health] of integrations) await insertInt.run(id, code, name, cat, key, active, now, health);

  const flags = [
    ['traffic_departure_engine', 'Smart Traffic Departure Engine', 'Enables live Google Routes + Haversine fallback departure calculation', 1, 100],
    ['ai_soap_draft_assistant', 'AI Clinical SOAP Assistant (Draft-Only)', 'Allows doctors to generate draft SOAP notes requiring explicit physician approval', 1, 100],
    ['home_healthcare_marketplace', 'Home Healthcare Marketplace', 'Enables verified nursing, physio, and phlebotomy home visits', 1, 100],
    ['abdm_fhir_export', 'ABDM FHIR R4 Export', 'Enables M2 Health Information Provider FHIR bundle export', 1, 100],
    ['teleconsultation_webrtc', 'WebRTC Teleconsultation Rooms', 'Enables integrated video consultations with waiting room queue', 1, 100],
  ];
  const insertFlag = db.prepare('INSERT INTO feature_flags (key, name, description, is_enabled, rollout_pct, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [k, n, d, en, pct] of flags) await insertFlag.run(k, n, d, en, pct, now);

  await db.prepare(`INSERT INTO platform_settings (key, value_json, updated_at) VALUES ('general', ?, ?)`)
    .run(JSON.stringify({ platform_name: 'Smart Clinic OS', support_email: 'support@smartclinicos.in', default_gst_pct: 18, marketplace_commission_pct: 15, default_arrival_buffer_mins: 15, maintenance_mode: false }), now);

  await db.prepare(`INSERT INTO support_tickets (id, ticket_ref, user_id, clinic_id, role, subject, category, priority, status, description, created_at, updated_at) VALUES ('tkt_1', 'TKT-2026-0041', 'usr_owner_1', 'cln_careplus', 'CLINIC_OWNER', 'Thermal printer USB ESC/POS profile configuration', 'HARDWARE', 'MEDIUM', 'OPEN', 'Need confirmation on 80mm thermal slip baud rate for reception desk 2.', ?, ?)`)
    .run(now, now);

  // Notifications
  await db.prepare(`INSERT INTO notifications (id, user_id, clinic_id, title, body, category, action_url, created_at) VALUES (?, 'usr_pat_1', 'cln_careplus', 'Prepare to leave for Token A004', 'Dr. Sunita Deshmukh is currently consulting A002. Estimated turn in 22 mins.', 'QUEUE', '/patient/queue', ?)`)
    .run(uuid(), now);
  await db.prepare(`INSERT INTO notifications (id, user_id, clinic_id, title, body, category, action_url, created_at) VALUES (?, 'usr_admin_1', null, 'New Clinic Verification Submitted', 'Arogya Family Health Center submitted CEA license for review.', 'VERIFICATION', '/admin/clinics/pending', ?)`)
    .run(uuid(), now);

  // Blog posts
  const blogs = [
    {
      slug: 'eliminating-opd-waiting-room-congestion-with-traffic-intelligence',
      title: 'Eliminating OPD Waiting Room Congestion with Traffic-Aware Queue Intelligence',
      category: 'Operations',
      excerpt: 'How synchronizing live consultation velocity with urban road transit cuts waiting room crowding by shifting wait time safely back home.',
      content: 'Outpatient clinics across Indian metros face a structural bottleneck: static appointment slots break down the moment an emergency walk-in arrives or a complex case runs 12 minutes long.\n\nSmart Clinic OS pairs an atomic Redis/SQL token counter with rolling consultation duration averages and real-time route travel estimates. Instead of forcing every 10:30 AM patient to sit in a crowded lobby at 10:15 AM, the patient receives a calibrated departure window with a 15-minute reception buffer.',
      author: 'Smart Clinic OS Clinical Ops Team',
      read: 5,
    },
    {
      slug: 'dpdp-act-2023-and-abdm-readiness-for-indian-polyclinics',
      title: 'DPDP Act 2023 & ABDM Readiness: A Practical Checklist for Polyclinics',
      category: 'Compliance',
      excerpt: 'Purpose limitation, minor guardian consent, receptionist PHI boundaries, and tamper-evident digital prescriptions explained.',
      content: 'Digital health transformation fails when compliance is treated as an afterthought. Under India’s Digital Personal Data Protection (DPDP) Act 2023, clinics must separate demographic front-desk intake from clinical consultation records.\n\nSmart Clinic OS enforces role-based field isolation so receptionists manage tokens and UPI receipts without exposing diagnoses, while patients retain instant revocation control over shared medical records.',
      author: 'Healthcare Compliance Group',
      read: 6,
    },
    {
      slug: '60-second-prescription-authoring-without-emr-fatigue',
      title: 'Designing a 60-Second Digital Prescription Studio Without EMR Fatigue',
      category: 'Product Design',
      excerpt: 'Why Indian physicians reject 15-click Western EMRs and how structured drug kits, keyboard flow, and SHA-256 verification solve it.',
      content: 'A busy pediatrician or general physician sees 40 to 70 patients per day. Clinical software must respect that cognitive load.\n\nBy keeping allergies and vitals pinned beside an autosaving clinical note pane and offering structured brand/generic drug search with pre-saved treatment kits, doctors can author and cryptographically seal tamper-evident PDF prescriptions in under a minute.',
      author: 'Product & UX Engineering',
      read: 4,
    },
  ];
  const insertBlog = db.prepare('INSERT INTO blog_posts (slug, title, category, excerpt, content_markdown, author_name, read_time_mins, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const b of blogs) await insertBlog.run(b.slug, b.title, b.category, b.excerpt, b.content, b.author, b.read, now);

  // Initial Audit Logs
  await db.prepare(`INSERT INTO audit_logs (id, actor_user_id, actor_name, actor_role, clinic_id, action, resource_type, resource_id, ip_address, details_json, created_at) VALUES (?, 'usr_admin_1', 'Arvind Swaminathan', 'SUPER_ADMIN', 'cln_careplus', 'CLINIC_VERIFIED', 'CLINIC', 'cln_careplus', '127.0.0.1', '{"to_status":"APPROVED"}', ?)`)
    .run(uuid(), now);
  await db.prepare(`INSERT INTO audit_logs (id, actor_user_id, actor_name, actor_role, clinic_id, action, resource_type, resource_id, ip_address, details_json, created_at) VALUES (?, 'usr_doc_1', 'Dr. Sunita Deshmukh', 'DOCTOR', 'cln_careplus', 'PRESCRIPTION_PUBLISHED', 'PRESCRIPTION', 'rx_1', '127.0.0.1', '{"rx_number":"RX-202612-0001"}', ?)`)
    .run(uuid(), now);

  await ensureEnterpriseRolesAndGapSeeds(db, now, defaultPwdHash);

  return { seeded: true, message: 'Smart Clinic OS database seeded cleanly.' };
  }));
}

module.exports = { seedDatabase };
