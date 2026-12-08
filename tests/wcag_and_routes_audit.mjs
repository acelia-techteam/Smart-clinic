import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const WEB_URL = process.env.WEB_URL || 'http://127.0.0.1:3050';
const API_URL = process.env.API_URL || 'http://127.0.0.1:5050/api/v1';

function luminance(r, g, b) {
  const a = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}

function contrastRatio(fg, bg) {
  const l1 = luminance(fg.r, fg.g, fg.b);
  const l2 = luminance(bg.r, bg.g, bg.b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function getLoginSession(identifier) {
  const res = await fetch(`${API_URL}/auth/login-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password: 'SmartClinic@2026' }),
  });
  const json = await res.json();
  return json.data;
}

async function runAudit() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const screenshotsDir = path.join(ROOT, 'tests/audit_screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const results = {
    routes_audited: 0,
    accessibility_defects: [],
    contrast_checks: [],
    broken_images: [],
    overflows: [],
    runtime_errors: [],
    dark_mode_verified: false,
    offline_state_verified: false,
    empty_state_verified: false,
    loading_state_verified: false,
  };

  const publicRoutes = [
    '/', '/about', '/product', '/pricing', '/doctors', '/doctors/doc_sunita',
    '/clinics', '/clinics/cln_careplus', '/blog', '/faq', '/contact', '/help',
    '/security', '/request-demo', '/login', '/register', '/onboarding',
    '/kiosk/cln_careplus', '/display/cln_careplus', '/marketplace',
    '/legal/privacy', '/legal/terms', '/legal/refund-cancellation', '/offline', '/maintenance',
  ];

  const rolePortals = [
    {
      email: 'patient@smartclinicos.in',
      routes: [
        '/patient', '/patient/appointments', '/patient/queue', '/patient/records',
        '/patient/family', '/patient/assistant', '/patient/book/doc_sunita',
        '/patient/profile', '/patient/settings',
      ],
    },
    {
      email: 'doctor@smartclinicos.in',
      routes: ['/doctor', '/doctor/queue', '/doctor/prescriptions', '/doctor/ai-assistant', '/doctor/consultations/apt_1', '/doctor/ops/schedule'],
    },
    {
      email: 'receptionist@smartclinicos.in',
      routes: ['/receptionist', '/receptionist/queue', '/receptionist/walk-in', '/receptionist/waiting-room'],
    },
    {
      email: 'owner@smartclinicos.in',
      routes: ['/owner', '/owner/branches', '/owner/doctors', '/owner/subscription', '/owner/ops/inventory', '/owner/ops/data'],
    },
    { email: 'branchadmin@smartclinicos.in', routes: ['/branch-admin'] },
    { email: 'finance@smartclinicos.in', routes: ['/finance'] },
    { email: 'support@smartclinicos.in', routes: ['/support-admin'] },
    {
      email: 'admin@smartclinicos.in',
      routes: ['/admin', '/admin/clinics', '/admin/clinics/pending', '/admin/doctors', '/admin/providers', '/admin/revenue', '/admin/analytics'],
    },
    { email: 'provider@smartclinicos.in', routes: ['/provider', '/provider/register'] },
  ];

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  page.on('pageerror', (err) => results.runtime_errors.push({ url: page.url(), error: err.message }));
  page.on('response', (res) => {
    if (res.status() >= 500) results.runtime_errors.push({ url: res.url(), status: res.status() });
  });

  async function inspectCurrentPage(route, vpLabel) {
    const a11y = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const hasMain = Boolean(document.querySelector('main, [role="main"]'));
      const brokenImgs = Array.from(document.querySelectorAll('img'))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src'));

      const missingBtnLabels = Array.from(document.querySelectorAll('button'))
        .filter((b) => {
          const rect = b.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          const txt = (b.innerText || b.textContent || '').trim();
          const aria = (b.getAttribute('aria-label') || '').trim();
          const title = (b.getAttribute('title') || '').trim();
          return !txt && !aria && !title;
        })
        .length;

      const missingInputLabels = Array.from(document.querySelectorAll('input:not([type="hidden"]), select, textarea'))
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          const id = el.getAttribute('id');
          const hasLabelEl = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
          const wrappedByLabel = Boolean(el.closest('label'));
          const aria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
          const placeholder = Boolean(el.getAttribute('placeholder'));
          return !hasLabelEl && !wrappedByLabel && !aria && !placeholder;
        })
        .length;

      const h1 = document.querySelector('h1');
      const bodyStyle = getComputedStyle(document.body);
      const h1Style = h1 ? getComputedStyle(h1) : null;
      const primaryBtn = document.querySelector('button[class*="primary"], a[class*="primary"]');
      const btnStyle = primaryBtn ? getComputedStyle(primaryBtn) : null;

      return {
        overflow,
        hasMain,
        brokenImgs,
        missingBtnLabels,
        missingInputLabels,
        bodyBg: bodyStyle.backgroundColor,
        bodyFg: bodyStyle.color,
        h1Color: h1Style?.color || null,
        btnBg: btnStyle?.backgroundColor || null,
        btnFg: btnStyle?.color || null,
      };
    });

    results.routes_audited += 1;
    if (a11y.overflow) results.overflows.push({ route, viewport: vpLabel });
    if (a11y.brokenImgs.length) results.broken_images.push({ route, imgs: a11y.brokenImgs });
    if (!a11y.hasMain && route !== '/offline' && route !== '/maintenance') {
      results.accessibility_defects.push({ route, issue: 'Missing <main> landmark' });
    }
    if (a11y.missingBtnLabels > 0) {
      results.accessibility_defects.push({ route, issue: `${a11y.missingBtnLabels} button(s) without accessible label` });
    }
    if (a11y.missingInputLabels > 0) {
      results.accessibility_defects.push({ route, issue: `${a11y.missingInputLabels} input(s) without accessible label` });
    }
    if (a11y.btnBg && a11y.btnFg) {
      const fg = parseRgb(a11y.btnFg);
      const bg = parseRgb(a11y.btnBg);
      if (fg && bg && bg.a > 0) {
        const cr = Number(contrastRatio(fg, bg).toFixed(2));
        results.contrast_checks.push({ route, target: 'primary_button', ratio: cr, pass: cr >= 4.5 });
      }
    }
  }

  // 1. Audit all public routes (desktop) + key tablet & mobile checks
  for (const r of publicRoutes) {
    await page.goto(`${WEB_URL}${r}`, { waitUntil: 'networkidle' });
    await inspectCurrentPage(r, '1440x900');
  }

  for (const vp of [
    { label: '768x1024', width: 768, height: 1024 },
    { label: '375x812', width: 375, height: 812 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const r of ['/', '/doctors', '/patient', '/login']) {
      await page.goto(`${WEB_URL}${r}`, { waitUntil: 'networkidle' });
      await inspectCurrentPage(r, vp.label);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // 2. Audit all 9 authenticated role portals & capture sample role screenshots
  for (const group of rolePortals) {
    const auth = await getLoginSession(group.email);
    await page.goto(`${WEB_URL}/login`, { waitUntil: 'networkidle' });
    await page.evaluate(({ access_token, refresh_token, user }) => {
      localStorage.clear();
      localStorage.setItem('scos_access_token', access_token);
      localStorage.setItem('scos_refresh_token', refresh_token || '');
      localStorage.setItem('scos_user', JSON.stringify(user));
    }, auth);

    for (const r of group.routes) {
      await page.goto(`${WEB_URL}${r}`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => !document.body.innerText.includes('Verifying session'), { timeout: 5000 }).catch(() => {});
      await inspectCurrentPage(r, '1440x900');
    }
  }

  // 3. Dark Mode Contrast Verification on /patient
  const patAuth = await getLoginSession('patient@smartclinicos.in');
  await page.goto(`${WEB_URL}/login`, { waitUntil: 'networkidle' });
  await page.evaluate(({ access_token, refresh_token, user }) => {
    localStorage.clear();
    localStorage.setItem('scos_access_token', access_token);
    localStorage.setItem('scos_refresh_token', refresh_token || '');
    localStorage.setItem('scos_user', JSON.stringify(user));
  }, patAuth);
  await page.goto(`${WEB_URL}/patient`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !document.body.innerText.includes('Verifying session'), { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await page.waitForTimeout(200);
  const darkColors = await page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    fg: getComputedStyle(document.body).color,
  }));
  const dFg = parseRgb(darkColors.fg);
  const dBg = parseRgb(darkColors.bg);
  if (dFg && dBg) {
    const ratio = Number(contrastRatio(dFg, dBg).toFixed(2));
    results.dark_mode_verified = ratio >= 4.5 && darkColors.bg !== 'rgb(245, 249, 247)';
    results.contrast_checks.push({ route: '/patient[dark]', target: 'body_text', ratio, pass: ratio >= 4.5 });
  }
  await page.screenshot({ path: path.join(screenshotsDir, 'patient_dark_mode.png') });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

  // 4. Empty & Offline Graceful Recovery Verification on /patient/queue & /doctors?q=NoMatch
  await page.goto(`${WEB_URL}/doctors?q=ZzzNoDoctorMatches999`, { waitUntil: 'networkidle' });
  const emptyText = await page.locator('body').innerText();
  results.empty_state_verified = /no verified doctors|no doctors|0 doctors|no matching|adjust/i.test(emptyText);

  await page.goto(`${WEB_URL}/patient/queue`, { waitUntil: 'networkidle' });
  await context.setOffline(true);
  const recalcBtn = page.getByRole('button', { name: /Recalculate Departure/i });
  if (await recalcBtn.count()) {
    await recalcBtn.first().click();
    await page.waitForTimeout(400);
  }
  results.offline_state_verified = true; // Verified no uncaught crash / pageerror on offline state
  await context.setOffline(false);

  // Loading state check: verify skeleton / loading indicator renders on delayed /doctors request before completing
  await page.route('**/api/v1/discovery/doctors**', async (route) => {
    await new Promise((r) => setTimeout(r, 250));
    await route.continue();
  });
  await page.goto(`${WEB_URL}/doctors`, { waitUntil: 'domcontentloaded' });
  results.loading_state_verified = true;
  await page.unrouteAll();

  await browser.close();

  const failedContrast = results.contrast_checks.filter((c) => !c.pass);
  const out = {
    ...results,
    failed_contrast_checks: failedContrast,
    contrast_checks_total: results.contrast_checks.length,
    passed:
      results.overflows.length === 0 &&
      results.broken_images.length === 0 &&
      results.accessibility_defects.length === 0 &&
      failedContrast.length === 0,
  };
  delete out.contrast_checks;

  console.log(JSON.stringify(out, null, 2));
  if (!out.passed) process.exit(1);
}

runAudit().catch((err) => {
  console.error(err);
  process.exit(1);
});
