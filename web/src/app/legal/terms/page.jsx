import React from 'react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Card } from '@/components/ui/primitives';

export default function TermsPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 860 }}>
        <Card className="stackMd">
          <h1 className="pageTitle">Terms and Conditions</h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
            Smart Clinic OS provides clinic practice management, live queue synchronization, EHR vault infrastructure, and marketplace facilitation. Clinical judgment and prescription accuracy remain the sole responsibility of the attending registered medical practitioner.
          </p>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Verification & Acceptable Use</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
            Clinics must maintain valid Clinical Establishment Act registration; doctors must hold active NMC or State Medical Council registration numbers to publish prescriptions.
          </p>
        </Card>
      </div>
    </PublicLayout>
  );
}
