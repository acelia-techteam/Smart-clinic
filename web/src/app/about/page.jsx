import React from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';

export default function AboutPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 920 }}>
        <div className="stackLg">
          <div>
            <h1 style={{ fontSize: '2rem', fontWeight: 800 }}>About Smart Clinic OS</h1>
            <p style={{ color: 'var(--color-text-secondary)', marginTop: 10, fontSize: '1.05rem', lineHeight: 1.65 }}>
              India’s outpatient healthcare ecosystem handles over 70% of primary and secondary consultations, yet clinics and patients still battle unpredictable waiting rooms, paper prescriptions, and fragmented health records.
            </p>
          </div>
          <div className="grid2">
            <Card>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 8 }}>Our Clinical Philosophy</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                Technology should calm patients and reduce clinician click fatigue—never obstruct bedside care or bypass physician judgment.
              </p>
            </Card>
            <Card>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 8 }}>Built for Indian Compliance</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                Engineered around DPDP Act 2023 consent boundaries, NMC Telemedicine Guidelines, GST invoicing, and ABDM M1–M3 interoperability.
              </p>
            </Card>
          </div>
          <div className="rowWrap">
            <Link href="/product"><Button variant="primary" pill>Explore Product Overview</Button></Link>
            <Link href="/security"><Button variant="outline" pill>Security & Trust Center</Button></Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
