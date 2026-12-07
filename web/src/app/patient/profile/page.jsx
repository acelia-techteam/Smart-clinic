'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function PatientProfilePage() {
  const { user, hydrateSession, notify } = useApp();
  const [name, setName] = useState(user?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [abha, setAbha] = useState('rajesh.varma@abdm');
  const [abhaResult, setAbhaResult] = useState(null);

  return (
    <PatientShell pageTitle="Patient Profile & ABHA Identity" breadcrumbs={[{ label: 'Profile' }]}>
      <div className="grid2">
        <Card>
          <form
            className="stackMd"
            onSubmit={async (e) => {
              e.preventDefault();
              await api.patch('/auth/me', { full_name: name, email });
              await hydrateSession();
              notify('Profile updated', 'success');
            }}
          >
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Personal Details</h2>
            <InputField label="Full Name" value={name} onChange={(e) => setName(e.target.value)} />
            <InputField label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <InputField label="Mobile Number" value={user?.phone_number} readOnly />
            <Button type="submit" variant="primary">Save Profile</Button>
          </form>
        </Card>

        <Card className="stackMd">
          <div className="rowBetween">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>ABDM / ABHA Linking</h2>
            <StatusBadge status="NHA M1 SANDBOX" tone="mint" />
          </div>
          <InputField label="ABHA Address" value={abha} onChange={(e) => setAbha(e.target.value)} placeholder="yourname@abdm" />
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                const res = await api.post('/abdm/verify-abha', { abha_address: abha });
                setAbhaResult(res);
                notify('ABHA address verified!', 'success');
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
          >
            <ShieldCheck size={16} /> Verify ABHA Address
          </Button>
          {abhaResult && (
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--color-success-bg)', color: 'var(--color-success-text)', fontSize: '0.86rem' }}>
              <CheckCircle2 size={15} /> Verified ABHA Number: <strong>{abhaResult.abha_number}</strong>
            </div>
          )}
          <Link href="/patient/settings"><Button variant="outline" size="sm">Language, Privacy & Consent Settings →</Button></Link>
        </Card>
      </div>
    </PatientShell>
  );
}
