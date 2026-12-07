import React from 'react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Card } from '@/components/ui/primitives';

export default function RefundPolicyPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 860 }}>
        <Card className="stackMd">
          <h1 className="pageTitle">Refund and Cancellation Policy</h1>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>1. Clinic Appointments & Home Healthcare</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
            Patients may cancel scheduled clinic visits or home healthcare visits prior to provider dispatch for automatic refund processing back to the original payment method within 5–7 business days.
          </p>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>2. Clinic SaaS Subscriptions</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
            Clinic subscriptions include a 14-day trial and a 7-day renewal grace period. Cancelled subscriptions continue until period end; EHR data remains accessible in read-only mode indefinitely.
          </p>
        </Card>
      </div>
    </PublicLayout>
  );
}
