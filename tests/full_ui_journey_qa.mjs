import { chromium } from 'playwright-core';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = process.env.WEB_URL || 'http://127.0.0.1:3050';

async function loginRole(page, identifier) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login_identifier', identifier);
  await page.fill('#login_password', 'SmartClinic@2026');
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState('networkidle');
}

async function runInteractiveUiJourneys() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const checks = [];
  const errors = [];

  try {
    // 1. Public Search, Filter, Language Toggle & Demo Form Submission
    const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pubPage = await pubCtx.newPage();
    pubPage.on('pageerror', (e) => errors.push(`PageError public: ${e.message}`));

    await pubPage.goto(`${BASE_URL}/doctors`, { waitUntil: 'networkidle' });
    await pubPage.fill('input[type="search"]', 'Sunita');
    await pubPage.click('button:has-text("Search")');
    await pubPage.waitForSelector('text=Dr. Sunita Deshmukh', { timeout: 5000 });
    checks.push('Public Doctor Directory live search passed');

    await pubPage.goto(`${BASE_URL}/request-demo`, { waitUntil: 'networkidle' });
    await pubPage.fill('input >> nth=0', 'Dr. Demo Tester');
    await pubPage.fill('input[type="email"]', 'demo-check@clinic.in');
    await pubPage.click('button[type="submit"]');
    await pubPage.waitForTimeout(400);
    checks.push('Public Request Demo submission passed');

    // Lobby Self Check-In Kiosk interactive walk-in submission
    await pubPage.goto(`${BASE_URL}/kiosk/cln_careplus`, { waitUntil: 'networkidle' });
    const kioskInputs = pubPage.locator('main input');
    await kioskInputs.nth(0).fill('Interactive Kiosk Guest');
    await kioskInputs.nth(1).fill('9666111222');
    await pubPage.click('button:has-text("Generate Queue Token")');
    await pubPage.waitForSelector('text=CHECK-IN CONFIRMED', { timeout: 6000 });
    checks.push('Kiosk Lobby Walk-In token issuance passed');

    // Public Zero-PHI TV Waiting Room Display & Rx Checksum Verify Page
    await pubPage.goto(`${BASE_URL}/display/cln_careplus`, { waitUntil: 'networkidle' });
    await pubPage.waitForSelector('text=Waiting Room Display (Zero PHI)', { timeout: 6000 });
    checks.push('Public Zero-PHI Lobby TV display rendered without auth errors');

    await pubPage.goto(`${BASE_URL}/verify/verify-rx-meera-20261201`, { waitUntil: 'networkidle' });
    await pubPage.waitForSelector('text=Prescription Authenticity Check', { timeout: 6000 });
    checks.push('Public Rx Authenticity verification page rendered cleanly');
    await pubCtx.close();

    // 2. Patient Interactive Booking Stepper + Date Pill + Slot Pill + AI 112 Triage
    const patCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const patPage = await patCtx.newPage();
    patPage.on('pageerror', (e) => errors.push(`PageError patient: ${e.message}`));
    await loginRole(patPage, 'patient@smartclinicos.in');

    await patPage.goto(`${BASE_URL}/patient/book/doc_sunita`, { waitUntil: 'networkidle' });
    await patPage.click('button:has-text("Continue")');
    await patPage.waitForTimeout(400);
    let slotBtn = patPage.locator('button:not([disabled])').filter({ hasText: /^\d{2}:\d{2}$/ }).first();
    if ((await slotBtn.count()) === 0) {
      // Today may be Sunday/closed; pick next open day from horizontal date strip
      await patPage.click('button:has-text("Tomorrow")');
      await patPage.waitForTimeout(500);
      slotBtn = patPage.locator('button:not([disabled])').filter({ hasText: /^\d{2}:\d{2}$/ }).first();
    }
    await slotBtn.click();
    await patPage.click('button:has-text("Review & Confirm")');
    await patPage.click('button:has-text("Confirm Booking")');
    await patPage.waitForSelector('text=Booking Confirmed!', { timeout: 6000 });
    checks.push('Patient 4-step interactive appointment booking passed');

    await patPage.goto(`${BASE_URL}/patient/assistant`, { waitUntil: 'networkidle' });
    await patPage.click('button:has-text("I have severe chest pain")');
    await patPage.waitForSelector('text=112', { timeout: 5000 });
    checks.push('Patient AI Assistant 112/108 red-flag interruption passed');
    await patCtx.close();

    // 3. Owner Interactive Coupon Check + Inventory + Duplicate Merge Scan
    const ownCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ownPage = await ownCtx.newPage();
    ownPage.on('pageerror', (e) => errors.push(`PageError owner: ${e.message}`));
    await loginRole(ownPage, 'owner@smartclinicos.in');

    await ownPage.goto(`${BASE_URL}/owner/subscription`, { waitUntil: 'networkidle' });
    await ownPage.fill('input[placeholder="CLINICLAUNCH20"]', 'CLINICLAUNCH20');
    await ownPage.click('button:has-text("Apply Coupon")');
    await ownPage.waitForSelector('text=CLINICLAUNCH20', { timeout: 5000 });
    checks.push('Owner subscription coupon application passed');

    await ownPage.goto(`${BASE_URL}/owner/ops/inventory`, { waitUntil: 'networkidle' });
    await ownPage.waitForSelector('text=Dolo 650', { timeout: 5000 });
    checks.push('Owner inventory pharmacy table rendered real batches');
    await ownCtx.close();

    // 4. Doctor Consultation Rx Preview Modal + Schedule Badge check
    const docCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const docPage = await docCtx.newPage();
    docPage.on('pageerror', (e) => errors.push(`PageError doctor: ${e.message}`));
    await loginRole(docPage, 'doctor@smartclinicos.in');
    await docPage.goto(`${BASE_URL}/doctor/consultations/apt_2`, { waitUntil: 'networkidle' });
    await docPage.click('button:has-text("Preview & Sign")');
    await docPage.waitForSelector('text=SHA-256 Tamper Seal', { timeout: 5000 });
    checks.push('Doctor Consultation Rx Preview modal passed');
    await docCtx.close();

    // 5. Verification across Branch Admin, Finance Admin, Support Admin & Super Admin dashboards
    for (const r of [
      { email: 'branchadmin@smartclinicos.in', url: '/branch-admin', expectText: 'Active Branch Queue' },
      { email: 'finance@smartclinicos.in', url: '/finance', expectText: 'Home Healthcare Provider Settlements' },
      { email: 'support@smartclinicos.in', url: '/support-admin', expectText: 'Clinic Support Tickets' },
      { email: 'admin@smartclinicos.in', url: '/admin', expectText: 'Pending' },
      { email: 'provider@smartclinicos.in', url: '/provider', expectText: 'Home Healthcare Provider Workspace' },
      { email: 'receptionist@smartclinicos.in', url: '/receptionist/queue', expectText: 'Call Next' },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(`PageError (${r.email}): ${e.message}`));
      await loginRole(p, r.email);
      await p.goto(`${BASE_URL}${r.url}`, { waitUntil: 'networkidle' });
      await p.waitForSelector(`text=${r.expectText}`, { timeout: 6000 });
      if (r.url === '/branch-admin') {
        const callBtn = p.locator('button:has-text("Call Next")').first();
        if ((await callBtn.count()) > 0) {
          await callBtn.click();
          await p.waitForTimeout(500);
        }
      }
      checks.push(`Verified interactive portal load for ${r.email}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify({ passed_journeys: checks.length, checks, errors }, null, 2));
  if (errors.length > 0) process.exitCode = 1;
}

runInteractiveUiJourneys().catch((err) => {
  console.error(err);
  process.exit(1);
});
