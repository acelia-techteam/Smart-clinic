'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ProviderShell } from '@/components/portals/ProviderShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function ProviderRegisterOnboardingPage() {
  const router = useRouter();
  const { notify } = useApp();
  const [form, setForm] = useState({
    specialty: 'Registered Nurse (Wound Care & IV)',
    qualification: 'B.Sc Nursing',
    council_registration_number: '',
    experience_years: 5,
    city: 'Bengaluru',
    payout_upi_id: '',
    submit_for_review: true,
  });

  return (
    <ProviderShell pageTitle="Healthcare Provider Credentialing" breadcrumbs={[{ label: 'Onboarding' }]}>
      <Card style={{ maxWidth: 680 }}>
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.patch('/marketplace/provider/profile', form);
              notify('Provider profile submitted for Super Admin verification!', 'success');
              router.push('/provider');
            } catch (err) {
              notify(err.message || 'Submission failed', 'error');
            }
          }}
        >
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Complete Home Healthcare Profile</h2>
          <InputField label="Clinical Specialty" required value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />
          <div className="grid2">
            <InputField label="Qualification" required value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
            <InputField label="Council Registration No." required value={form.council_registration_number} onChange={(e) => setForm({ ...form, council_registration_number: e.target.value })} placeholder="KNC-2020-88412" />
          </div>
          <div className="grid2">
            <InputField label="Years Experience" type="number" value={form.experience_years} onChange={(e) => setForm({ ...form, experience_years: Number(e.target.value) })} />
            <InputField label="Settlement UPI ID" required value={form.payout_upi_id} onChange={(e) => setForm({ ...form, payout_upi_id: e.target.value })} placeholder="name@okhdfcbank" />
          </div>
          <Button type="submit" variant="primary" size="lg">Submit Credentials for Verification</Button>
        </form>
      </Card>
    </ProviderShell>
  );
}
