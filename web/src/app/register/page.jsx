'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, OtpInput, PasswordField, SelectField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { api } from '@/lib/api';

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { loginWithAuthPayload, notify } = useApp();

  const [step, setStep] = useState(1);
  const [form, setForm] = useState({
    full_name: '',
    phone_number: '',
    email: '',
    password: '',
    role: params.get('role')?.toUpperCase() || 'PATIENT',
    dpdp_consent: false,
  });
  const [otpCode, setOtpCode] = useState('');
  const [otpMeta, setOtpMeta] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const requestSignupOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    if (!form.full_name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (form.phone_number.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (!form.dpdp_consent) {
      setError('Please review and accept the DPDP Act 2023 privacy consent to continue.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/request-otp', {
        phone_number: form.phone_number,
        purpose: 'SIGNUP',
      });
      setOtpMeta(res || {});
      setStep(2);
      setCooldown(Number(res?.resend_cooldown_seconds || 30));
      notify(
        res?.sent
          ? `Verification OTP sent via ${res.provider || 'SMS'}`
          : (res?.sandbox_hint || '6-digit verification OTP generated'),
        'success'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const completeSignup = async (e) => {
    e.preventDefault();
    setError('');
    if (otpCode.trim().length < 6) {
      setError('Please enter the 6-digit verification OTP.');
      return;
    }
    setLoading(true);
    try {
      const data = await api.post('/auth/register', { ...form, otp_code: otpCode.trim() });
      const user = loginWithAuthPayload(data);
      notify(
        data?.email_verification_channel
          ? 'Account created! A welcome verification email was sent.'
          : 'Mobile verified & account created!',
        'success'
      );
      if (user.role === 'CLINIC_OWNER') router.push('/onboarding');
      else if (user.role === 'HOME_PROVIDER') router.push('/provider/register');
      else router.push(ROLE_HOME_ROUTES[user.role] || '/patient');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container" style={{ padding: '44px 16px', maxWidth: 560 }}>
      <Card>
        {step === 1 ? (
          <form onSubmit={requestSignupOtp} className="stackMd">
            <div className="rowBetween">
              <div>
                <h1 className="pageTitle">Create Your Smart Clinic OS Account</h1>
                <p className="pageSubtitle">Step 1 of 2 — Account details & DPDP consent.</p>
              </div>
              <StatusBadge status="STEP 1 / 2" tone="mint" />
            </div>

            {error && (
              <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--color-error-bg)', color: 'var(--color-error-text)', fontSize: '0.85rem', fontWeight: 600 }}>
                {error}
              </div>
            )}

            <SelectField
              id="reg_role"
              label="I am registering as"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              options={[
                { value: 'PATIENT', label: 'Patient / Family Caregiver' },
                { value: 'CLINIC_OWNER', label: 'Clinic Owner / Medical Director' },
                { value: 'HOME_PROVIDER', label: 'Home Healthcare Provider (Nurse / Physio / Doctor)' },
              ]}
            />

            <InputField
              id="reg_full_name"
              label="Full Name"
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="Dr. Ananya Rao / Rajesh Varma"
            />
            <div className="grid2">
              <InputField
                id="reg_phone"
                label="10-Digit Mobile Number"
                required
                value={form.phone_number}
                onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                placeholder="9876543210"
              />
              <InputField
                id="reg_email"
                label="Email Address"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.in"
              />
            </div>

            <PasswordField
              id="reg_password"
              label="Create Password (min 8 characters)"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              showStrength
              required
            />

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: '0.84rem', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.dpdp_consent}
                onChange={(e) => setForm({ ...form, dpdp_consent: e.target.checked })}
                style={{ marginTop: 3, width: 18, height: 18 }}
              />
              <span>
                I accept the <Link href="/legal/terms" style={{ color: 'var(--color-primary-dark)', fontWeight: 600 }}>Terms & Conditions</Link> and{' '}
                <Link href="/legal/privacy" style={{ color: 'var(--color-primary-dark)', fontWeight: 600 }}>DPDP Act 2023 Privacy Notice</Link>.
              </span>
            </label>

            <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>
              Send OTP & Verify Mobile
            </Button>

            <p style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
              Already registered? <Link href="/login" style={{ color: 'var(--color-primary-dark)', fontWeight: 700 }}>Sign in</Link>
            </p>
          </form>
        ) : (
          <form onSubmit={completeSignup} className="stackMd">
            <div className="rowBetween">
              <div>
                <h1 className="pageTitle">Verify Your Mobile Number</h1>
                <p className="pageSubtitle">Step 2 of 2 — Confirm the 6-digit OTP for {form.phone_number}.</p>
              </div>
              <StatusBadge status="STEP 2 / 2" tone="info" />
            </div>

            {error && (
              <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--color-error-bg)', color: 'var(--color-error-text)', fontSize: '0.85rem', fontWeight: 600 }}>
                {error}
              </div>
            )}

            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--color-soft-green)', fontSize: '0.82rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>
              {otpMeta?.sent
                ? `Verification OTP sent via ${otpMeta.provider || 'SMS Gateway'} (${otpMeta.delivery_channel})`
                : (otpMeta?.sandbox_hint || 'Demo mode active (no SMS gateway configured in server/.env)')}
            </div>

            <OtpInput value={otpCode} onChange={setOtpCode} />

            <div className="rowBetween" style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
              <button
                type="button"
                onClick={() => { setStep(1); setOtpCode(''); setError(''); }}
                style={{ background: 'none', border: 'none', color: 'var(--color-primary-dark)', fontWeight: 600, cursor: 'pointer' }}
              >
                ← Edit Details
              </button>
              <button
                type="button"
                disabled={cooldown > 0 || loading}
                onClick={() => requestSignupOtp()}
                style={{ background: 'none', border: 'none', color: cooldown > 0 ? 'var(--color-text-secondary)' : 'var(--color-primary-dark)', fontWeight: 600, cursor: cooldown > 0 ? 'default' : 'pointer' }}
              >
                {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
              </button>
            </div>

            <Button type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={otpCode.length < 6}>
              Verify OTP & Create Account
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <PublicLayout>
      <Suspense fallback={<div className="container" style={{ padding: 48 }}>Loading registration...</div>}>
        <RegisterForm />
      </Suspense>
    </PublicLayout>
  );
}
