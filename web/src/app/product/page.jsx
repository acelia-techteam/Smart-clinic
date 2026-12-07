import React from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';

const MODULES = [
  { title: 'Clinic Management Software', href: '/solutions/clinic-management', desc: 'Branches, staff RBAC, doctor schedules, POS receipts, and revenue analytics.' },
  { title: 'Smart Queue Management', href: '/solutions/smart-queue', desc: 'Fixed slots + remote virtual queue + walk-ins with atomic token sequencing.' },
  { title: 'Traffic Intelligence', href: '/solutions/traffic-intelligence', desc: 'Dynamic departure recommendations factoring live OPD velocity and road transit.' },
  { title: 'Electronic Health Records', href: '/solutions/ehr', desc: 'Allergies, vitals, diagnostic documents, revocable share links, and ABDM FHIR.' },
  { title: 'Digital Prescriptions', href: '/solutions/prescriptions', desc: '60-second Rx studio with SHA-256 verification and A4 vector PDF export.' },
  { title: 'Home Healthcare Services', href: '/solutions/home-healthcare', desc: 'Verified nurses, physios, and phlebotomists with escrow and address protection.' },
  { title: 'Teleconsultation', href: '/solutions/teleconsultation', desc: 'WebRTC video waiting rooms with pre-call device checks and inline Rx publishing.' },
  { title: 'AI Healthcare Features', href: '/solutions/ai-healthcare', desc: 'Draft-only SOAP notes, lab biomarker extraction, and 112/108 red-flag triage.' },
];

export default function ProductOverviewPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px' }}>
        <div style={{ maxWidth: 720, marginBottom: 32 }}>
          <h1 style={{ fontSize: '2rem', fontWeight: 800 }}>Complete Product Overview</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: 8 }}>
            Eight integrated clinical and operational modules engineered as a single unified platform.
          </p>
        </div>
        <div className="grid3">
          {MODULES.map((m) => (
            <Link key={m.href} href={m.href}>
              <Card interactive style={{ height: '100%' }}>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700, marginBottom: 8 }}>{m.title}</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>{m.desc}</p>
              </Card>
            </Link>
          ))}
        </div>
        <div className="rowWrap" style={{ marginTop: 32 }}>
          <Link href="/request-demo"><Button variant="primary" pill>Request Live Walkthrough</Button></Link>
          <Link href="/pricing"><Button variant="outline" pill>View SaaS Plans</Button></Link>
        </div>
      </div>
    </PublicLayout>
  );
}
