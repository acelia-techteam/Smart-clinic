'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, Phone, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { api } from '@/lib/api';
import { Button, Card, InputField, OtpInput, PasswordField } from '@/components/ui/primitives';
import { StatusBadge, Tabs } from '@/components/ui/dataDisplay';

const SHOW_DEMO_SHORTCUTS = process.env.NEXT_PUBLIC_DEMO_MODE === 'true' || process.env.NODE_ENV !== 'production';

const DEMO_ACCOUNTS = [
  { role: 'PATIENT', label: 'Patient (Rajesh)', identifier: 'patient@smartclinicos.in' },
  { role: 'DOCTOR', label: 'Doctor (Dr. Sunita)', identifier: 'doctor@smartclinicos.in' },
  { role: 'RECEPTIONIST', label: 'Receptionist (Priya)', identifier: 'receptionist@smartclinicos.in' },
  { role: 'CLINIC_OWNER', label: 'Clinic Owner (Dr. Vikram)', identifier: 'owner@smartclinicos.in' },
  { role: 'BRANCH_ADMIN', label: 'Branch Admin (Neha)', identifier: 'branchadmin@smartclinicos.in' },
  { role: 'HOME_PROVIDER', label: 'Home Nurse (Sr. Mary)', identifier: 'provider@smartclinicos.in' },
  { role: 'FINANCE_ADMIN', label: 'Finance Admin (Rohan)', identifier: 'finance@smartclinicos.in' },
  { role: 'SUPPORT_ADMIN', label: 'Support Admin (Meera)', identifier: 'support@smartclinicos.in' },
  { role: 'SUPER_ADMIN', label: 'Super Admin (Arvind)', identifier: 'admin@smartclinicos.in' },
];

function LoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { loginWithAuthPayload, notify } = useApp();

  const [mode, setMode] = useState(params.get('mode') === 'mobile' ? 'otp' : 'password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otpFullName, setOtpFullName] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMeta, setOtpMeta] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const navigatePostLogin = (user) => {
    const nextUrl = params.get('next');
    if (nextUrl && nextUrl.startsWith('/')) router.push(nextUrl);
    else router.push(ROLE_HOME_ROUTES[user.role] || '/patient');
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.post('/auth/login-password', { identifier, password });
      if (data.mfa_required && data.mfa_challenge_token) {
        setMfaChallengeToken(data.mfa_challenge_token);
        notify(data.sandbox_hint ? `MFA verification required. ${data.sandbox_hint}` : 'Enter the MFA code sent to your mobile or email', 'info');
        return;
      }
      const user = loginWithAuthPayload(data);
      notify(`Welcome back, ${user.full_name}`, 'success');
      navigatePostLogin(user);
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.post('/auth/mfa/verify', { mfa_challenge_token: mfaChallengeToken, mfa_code: mfaCode });
      const user = loginWithAuthPayload(data);
      notify(`MFA verified. Welcome, ${user.full_name}`, 'success');
      navigatePostLogin(user);
    } catch (err) {
      setError(err.message || 'Invalid MFA verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/request-otp', { phone_number: phone, purpose: 'LOGIN' });
      setOtpSent(true);
      setOtpMeta(res || {});
      setCooldown(Number(res?.resend_cooldown_seconds || 30));
      notify(
        res?.sent
          ? `6-digit OTP sent via ${res.provider || 'SMS'}`
          : (res?.sandbox_hint || '6-digit OTP session ready'),
        'success'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.post('/auth/verify-otp', {
        phone_number: phone,
        otp_code: otpCode,
        ...(otpFullName.trim() ? { full_name: otpFullName.trim() } : {}),
      });
      const user = loginWithAuthPayload(data);
      notify(`Signed in as ${user.full_name}`, 'success');
      navigatePostLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (acct) => {
    setError('');
    setLoading(true);
    try {
      const data = await api.post('/auth/login-password', { identifier: acct.identifier, password: 'SmartClinic@2026' });
      if (data.mfa_required && data.mfa_challenge_token) {
        setMfaChallengeToken(data.mfa_challenge_token);
        notify('MFA verification required (Sandbox code: 654321)', 'info');
        return;
      }
      const user = loginWithAuthPayload(data);
      notify(`Signed in as ${user.full_name} (${user.role})`, 'success');
      navigatePostLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
      {/* Left Brand Showcase (Hidden on narrow mobile via inline media or compact clean panel) */}
      <div
        style={{
          background: 'linear-gradient(155deg, #006B4E 0%, #00875F 62%, #00A876 100%)',
          color: '#FFFFFF',
          padding: '40px 32px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 32,
        }}
      >
        <div>
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: '1.15rem' }}>
            <span style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>SC</span>
            <span>Smart Clinic OS</span>
          </Link>
          <div style={{ marginTop: 48, maxWidth: 440 }}>
            <span style={{ display: 'inline-block', padding: '5px 12px', borderRadius: 99, background: 'rgba(255,255,255,0.16)', fontSize: '0.76rem', fontWeight: 700, marginBottom: 14 }}>
              MINT & TEAL CLINICAL OPERATING SYSTEM
            </span>
            <h1 style={{ fontSize: '2rem', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.2 }}>
              One Unified Access Gateway for Every Care Role.
            </h1>
            <p style={{ marginTop: 14, color: 'rgba(255,255,255,0.88)', lineHeight: 1.6 }}>
              Sign in via Password or Mobile OTP to manage outpatient live queues, digital prescriptions, home care visits, or multi-branch clinic operations.
            </p>
          </div>
        </div>

        <div style={{ padding: 18, borderRadius: 14, background: 'rgba(15, 23, 42, 0.24)', border: '1px solid rgba(255,255,255,0.18)', fontSize: '0.84rem' }}>
          <div className="rowWrap" style={{ gap: 8, fontWeight: 700, marginBottom: 6 }}>
            <ShieldCheck size={16} /> DPDP Act 2023 & RBAC Enforcement
          </div>
          <p style={{ opacity: 0.9 }}>
            Every session uses signed JWT access tokens with server-side revocation and strict clinic-tenant isolation.
          </p>
        </div>
      </div>

      {/* Right Auth Form Column */}
      <main id="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 20px', background: 'var(--color-bg)' }}>
        <div style={{ width: '100%', maxWidth: 460 }} className="stackMd">
          <Card>
            <div className="stackMd">
              <div>
                <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>Sign in to Smart Clinic OS</h2>
                <p style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                  Use your email/mobile password or verify with a 6-digit mobile OTP.
                </p>
              </div>

              <Tabs
                activeKey={mode}
                onChange={(k) => { setMode(k); setError(''); }}
                tabs={[
                  { key: 'password', label: 'Email / Mobile Password', icon: <Lock size={15} /> },
                  { key: 'otp', label: 'Mobile OTP', icon: <Smartphone size={15} /> },
                ]}
              />

              {error && (
                <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--color-error-bg)', color: 'var(--color-error-text)', fontSize: '0.85rem', fontWeight: 600 }}>
                  {error}
                </div>
              )}

              {mfaChallengeToken ? (
                <form onSubmit={handleMfaSubmit} className="stackMd">
                  <div className="rowBetween" style={{ fontSize: '0.84rem' }}>
                    <span>Two-Factor Authentication Required</span>
                    <button
                      type="button"
                      onClick={() => { setMfaChallengeToken(''); setMfaCode(''); }}
                      style={{ background: 'none', border: 'none', color: 'var(--color-primary-dark)', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Back
                    </button>
                  </div>
                  <OtpInput value={mfaCode} onChange={setMfaCode} />
                  <p style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                    Enter 6-digit authenticator / MFA code (Sandbox test code: <strong>654321</strong>).
                  </p>
                  <Button type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={mfaCode.length < 6}>
                    Verify MFA & Sign In
                  </Button>
                </form>
              ) : mode === 'password' ? (
                <form onSubmit={handlePasswordSubmit} className="stackMd">
                  <InputField
                    id="login_identifier"
                    label="Email or Mobile Number"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="doctor@smartclinicos.in or 9876543210"
                    required
                  />
                  <PasswordField
                    id="login_password"
                    label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <div className="rowBetween" style={{ fontSize: '0.82rem' }}>
                    <Link href="/auth/forgot-password" style={{ color: 'var(--color-primary-dark)', fontWeight: 600 }}>Forgot password?</Link>
                    <Link href="/auth/role-select" style={{ color: 'var(--color-text-secondary)' }}>Select role</Link>
                  </div>
                  <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>Sign In</Button>
                </form>
              ) : !otpSent ? (
                <form onSubmit={handleRequestOtp} className="stackMd">
                  <InputField
                    id="otp_phone"
                    label="10-Digit Mobile Number"
                    prefixIcon={<Phone size={16} />}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    required
                    hint="Enter your registered Indian mobile number to receive a 6-digit verification code."
                  />
                  <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>Send 6-Digit OTP</Button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="stackMd">
                  <div className="rowBetween" style={{ fontSize: '0.84rem' }}>
                    <span>Code requested for <strong>{phone}</strong></span>
                    <button type="button" onClick={() => { setOtpSent(false); setOtpCode(''); setOtpMeta(null); }} style={{ background: 'none', border: 'none', color: 'var(--color-primary-dark)', fontWeight: 600, cursor: 'pointer' }}>
                      Change
                    </button>
                  </div>
                  <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--color-soft-green)', fontSize: '0.8rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>
                    {otpMeta?.sent
                      ? `SMS dispatched via ${otpMeta.provider || 'SMS Gateway'} (${otpMeta.delivery_channel})`
                      : (otpMeta?.sandbox_hint || 'Demo mode active (no SMS gateway configured in server/.env)')}
                  </div>
                  <OtpInput value={otpCode} onChange={setOtpCode} />
                  <InputField
                    id="otp_full_name"
                    label="Full Name (optional for new accounts)"
                    value={otpFullName}
                    onChange={(e) => setOtpFullName(e.target.value)}
                    placeholder="e.g. Rajesh Varma"
                  />
                  <div className="rowBetween" style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                    <span>OTP expires in 120s</span>
                    <button
                      type="button"
                      disabled={cooldown > 0}
                      onClick={() => handleRequestOtp()}
                      style={{ background: 'none', border: 'none', color: cooldown > 0 ? 'var(--color-text-secondary)' : 'var(--color-primary-dark)', fontWeight: 600, cursor: cooldown > 0 ? 'default' : 'pointer' }}
                    >
                      {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
                    </button>
                  </div>
                  <Button type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={otpCode.length < 6}>
                    Verify & Sign In
                  </Button>
                </form>
              )}

              <div style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                New to Smart Clinic OS?{' '}
                <Link href="/register" style={{ color: 'var(--color-primary-dark)', fontWeight: 700 }}>Create an account</Link>
              </div>
            </div>
          </Card>

          {/* Local Seeded Verification Shortcuts — ONLY visible in isolated demo/development builds */}
          {SHOW_DEMO_SHORTCUTS && (
            <Card compact>
              <div className="rowBetween" style={{ marginBottom: 10 }}>
                <span className="rowWrap" style={{ gap: 6, fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                  <Sparkles size={14} /> Seeded Role Quick Sign-In
                </span>
                <StatusBadge status="REAL BACKEND JWT" tone="mint" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {DEMO_ACCOUNTS.map((acct) => (
                  <Button
                    key={acct.role}
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={() => quickLogin(acct)}
                    style={{ justifyContent: 'flex-start', fontSize: '0.75rem' }}
                  >
                    {acct.label}
                  </Button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="container" style={{ padding: 48 }}>Loading login...</div>}>
      <LoginContent />
    </Suspense>
  );
}
