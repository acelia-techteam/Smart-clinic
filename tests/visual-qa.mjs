import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE_URL = process.env.WEB_URL || 'http://127.0.0.1:3050';
const SCREENSHOT_DIR = path.resolve('./screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 375, height: 812 },
  { name: 'mobile320', width: 320, height: 640 },
];

async function checkLayoutAndA11y(page, label, viewportName) {
  const metrics = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
    const hasMain = Boolean(document.querySelector('main'));
    const hasH1 = Boolean(document.querySelector('h1'));
    const h1Text = document.querySelector('h1')?.textContent?.trim() || '';
    const imgsWithoutAlt = Array.from(document.querySelectorAll('img')).filter((i) => !i.hasAttribute('alt')).length;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      docOverflow,
      hasMain,
      hasH1,
      h1Text,
      imgsWithoutAlt,
    };
  });
  return { label, viewport: viewportName, ...metrics };
}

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

async function run() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const errors = [];
  const results = [];

  try {
    // 1. Public Website Responsive & Theme Audit across 1440, 768, 375, 320
    const pubContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pubPage = await pubContext.newPage();
    pubPage.on('pageerror', (e) => errors.push(`PageError (${pubPage.url()}): ${e.message}`));
    pubPage.on('response', (res) => {
      if (res.status() >= 500) errors.push(`HTTP ${res.status()} on ${res.url()}`);
    });

    const publicRoutes = [
      { route: '/', name: 'home' },
      { route: '/doctors', name: 'doctors' },
      { route: '/doctors/doc_sunita', name: 'doctor_profile' },
      { route: '/pricing', name: 'pricing' },
      { route: '/marketplace', name: 'marketplace' },
      { route: '/login', name: 'login' },
      { route: '/kiosk/cln_careplus', name: 'kiosk_lobby' },
    ];

    for (const item of publicRoutes) {
      for (const vp of VIEWPORTS) {
        await pubPage.setViewportSize({ width: vp.width, height: vp.height });
        await pubPage.goto(`${BASE_URL}${item.route}`, { waitUntil: 'networkidle' });
        await pubPage.waitForTimeout(300);
        const check = await checkLayoutAndA11y(pubPage, item.name, vp.name);
        results.push(check);
        if (['desktop', 'tablet', 'mobile'].includes(vp.name)) {
          await pubPage.screenshot({ path: path.join(SCREENSHOT_DIR, `${item.name}_${vp.name}.png`), fullPage: false });
        }
      }
    }

    // Verify Dark Mode toggle on Homepage
    await pubPage.setViewportSize({ width: 1440, height: 900 });
    await pubPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await pubPage.click('button[aria-label*="dark mode" i]');
    await pubPage.waitForTimeout(250);
    const themeAttr = await pubPage.getAttribute('html', 'data-theme');
    if (themeAttr !== 'dark') errors.push(`Expected dark theme attribute, got ${themeAttr}`);
    await pubPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'home_dark_desktop.png'), fullPage: false });
    await pubContext.close();

    // 2. Role E2E Journeys + Screenshots
    const roles = [
      {
        email: 'patient@smartclinicos.in',
        pages: [
          { path: '/patient', name: 'patient_home' },
          { path: '/patient/book/doc_sunita', name: 'patient_book_doctor' },
          { path: '/patient/queue', name: 'patient_smart_queue' },
          { path: '/patient/records', name: 'patient_records' },
          { path: '/patient/assistant', name: 'patient_ai' },
        ],
      },
      {
        email: 'doctor@smartclinicos.in',
        pages: [
          { path: '/doctor', name: 'doctor_dash' },
          { path: '/doctor/queue', name: 'doctor_queue' },
          { path: '/doctor/consultations/apt_2', name: 'doctor_consultation' },
        ],
      },
      {
        email: 'receptionist@smartclinicos.in',
        pages: [
          { path: '/receptionist', name: 'receptionist_dash' },
          { path: '/receptionist/queue', name: 'receptionist_queue' },
          { path: '/receptionist/waiting-room', name: 'waiting_room_tv' },
        ],
      },
      {
        email: 'owner@smartclinicos.in',
        pages: [
          { path: '/owner', name: 'owner_dash' },
          { path: '/owner/ops/inventory', name: 'owner_inventory' },
          { path: '/owner/subscription', name: 'owner_subscription' },
        ],
      },
      {
        email: 'branchadmin@smartclinicos.in',
        pages: [
          { path: '/branch-admin', name: 'branch_admin_dash' },
        ],
      },
      {
        email: 'finance@smartclinicos.in',
        pages: [
          { path: '/finance', name: 'finance_admin_dash' },
        ],
      },
      {
        email: 'support@smartclinicos.in',
        pages: [
          { path: '/support-admin', name: 'support_admin_dash' },
        ],
      },
      {
        email: 'admin@smartclinicos.in',
        pages: [
          { path: '/admin', name: 'admin_dash' },
          { path: '/admin/clinics/pending', name: 'admin_pending' },
          { path: '/admin/revenue', name: 'admin_revenue' },
        ],
      },
      {
        email: 'provider@smartclinicos.in',
        pages: [
          { path: '/provider', name: 'provider_dash' },
          { path: '/provider/bookings/hvb_1', name: 'provider_visit' },
        ],
      },
    ];

    for (const r of roles) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`PageError (${r.email}): ${e.message}`));
      page.on('response', (res) => {
        if (res.status() >= 500) errors.push(`HTTP ${res.status()} on ${res.url()}`);
      });

      await loginRole(page, r.email);

      for (const p of r.pages) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE_URL}${p.path}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(350);
        results.push(await checkLayoutAndA11y(page, p.name, 'desktop'));
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${p.name}_desktop.png`), fullPage: false });

        // Also verify 375px mobile layout for every role screen
        await page.setViewportSize({ width: 375, height: 812 });
        await page.waitForTimeout(200);
        results.push(await checkLayoutAndA11y(page, p.name, 'mobile'));
        if (['patient_smart_queue', 'doctor_consultation', 'receptionist_queue'].includes(p.name)) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${p.name}_mobile.png`), fullPage: false });
        }
      }

      // Interactive E2E check on Patient AI 112/108 Triage
      if (r.email === 'patient@smartclinicos.in') {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE_URL}/patient/assistant`, { waitUntil: 'networkidle' });
        await page.click('button:has-text("I have severe chest pain")');
        await page.waitForSelector('text=112', { timeout: 5000 });
      }

      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  const overflows = results.filter((r) => r.docOverflow);
  const missingMain = results.filter((r) => !r.hasMain);
  const report = {
    total_checks: results.length,
    horizontal_overflows: overflows,
    missing_main_landmarks: missingMain,
    runtime_or_500_errors: errors,
    screenshots_count: fs.readdirSync(SCREENSHOT_DIR).length,
  };

  console.log(JSON.stringify(report, null, 2));
  if (errors.length > 0 || overflows.length > 0 || missingMain.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
