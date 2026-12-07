'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, PasswordField, SelectField } from '@/components/ui/primitives';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { api } from '@/lib/api';

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { loginWithAuthPayload, notify } = useApp();

  const [form, setForm] = useState({
    full_name: '',
    phone_number: '',
    email: '',
    password: '',
    role: params.get('role')?.toUpperCase() || 'PATIENT',
    dpdp_consent: false,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.dpdp_consent) {
      setError('Please review and accept the DPDP Act 2023 privacy consent to continue.');
      return;
    }
    setLoading(true);
    try {
      const data = await api.post('/auth/register', form);
      const user = loginWithAuthPayload(data);
      notify('Account created successfully!', 'success');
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
        <form onSubmit={onSubmit} className="stackMd">
          <div>
            <h1 className="pageTitle">Create Your Smart Clinic OS Account</h1>
            <p className="pageSubtitle">Choose your role to start a patient health vault, clinic workspace, or home care provider profile.</p>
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

          <InputField label="Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Dr. Ananya Rao / Rajesh Varma" />
          <div className="grid2">
            <InputField label="10-Digit Mobile Number" required value={form.phone_number} onChange={(e) => setForm({ ...form, phone_number: e.target.value })} placeholder="9876543210" />
            <InputField label="Email Address" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.in" />
          </div>

          <PasswordField
            id="reg_password"
            label="Create Password"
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
            Create Account & Continue
          </Button>

          <p style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            Already registered? <Link href="/login" style={{ color: 'var(--color-primary-dark)', fontWeight: 700 }}>Sign in</Link>
          </p>
        </form>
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
