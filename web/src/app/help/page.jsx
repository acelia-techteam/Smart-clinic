import React from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';

const GUIDES = [
  { title: 'Clinic Onboarding & Verification Guide', body: 'Complete the 5-step clinic registration wizard, upload CEA license & GSTIN, and track Super Admin review.', href: '/onboarding' },
  { title: 'Receptionist Walk-In & Queue Shortcuts', body: 'Register walk-ins in <20s, print thermal tokens, collect Cash/UPI receipts, and manage the Waiting-Room TV.', href: '/receptionist' },
  { title: 'Doctor Consultation & 60s Rx Studio', body: 'Review allergy banners, save autosaved SOAP notes, apply Indian drug kits, and publish SHA-256 PDFs.', href: '/doctor' },
  { title: 'Patient Smart Queue & Health Vault', body: 'Track live departure recommendations, manage up to 8 family dependents, and share or revoke records.', href: '/patient' },
];

export default function HelpCenterPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 960 }}>
        <div className="stackLg">
          <div>
            <h1 className="pageTitle">Smart Clinic OS Help Center</h1>
            <p className="pageSubtitle">Role-by-role operational guides and direct technical escalation.</p>
          </div>
          <div className="grid2">
            {GUIDES.map((g) => (
              <Card key={g.title} className="stackSm">
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{g.title}</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>{g.body}</p>
                <Link href={g.href}><Button variant="secondary" size="sm">Open Workspace</Button></Link>
              </Card>
            ))}
          </div>
          <Card>
            <div className="rowBetween">
              <div>
                <strong>Need direct assistance from our support engineers?</strong>
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>Open a support ticket or reach our Bengaluru operations desk.</p>
              </div>
              <Link href="/contact"><Button variant="primary">Contact Support</Button></Link>
            </div>
          </Card>
        </div>
      </div>
    </PublicLayout>
  );
}
