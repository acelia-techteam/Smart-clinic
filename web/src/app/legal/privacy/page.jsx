import React from 'react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Card } from '@/components/ui/primitives';

export default function PrivacyPolicyPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 860 }}>
        <Card className="stackMd">
          <h1 className="pageTitle">Privacy Policy (DPDP Act 2023 Compliant)</h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.86rem' }}>Effective Date: December 2026 • Data Protection Officer: dpo@smartclinicos.in</p>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>1. Purpose Limitation & Explicit Consent</h2>
          <p style={{ fontSize: '0.92rem', color: 'var(--color-text-secondary)' }}>
            Personal and sensitive health data is collected solely for outpatient appointment scheduling, live queue traffic departure calculations, clinical documentation, and authorized home healthcare visits.
          </p>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>2. Minor & Guardian Consent</h2>
          <p style={{ fontSize: '0.92rem', color: 'var(--color-text-secondary)' }}>
            Dependent profiles for individuals under 18 require verified parental or legal guardian consent prior to record creation.
          </p>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>3. Location Minimization & Record Retention</h2>
          <p style={{ fontSize: '0.92rem', color: 'var(--color-text-secondary)' }}>
            Smart Traffic Departure queries never track background GPS continuously and expire cached 3-decimal route coordinates after 10 minutes. Statutory medical records are retained for 7 years per Indian Medical Council regulations.
          </p>
        </Card>
      </div>
    </PublicLayout>
  );
}
