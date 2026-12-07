import React from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';

const SOLUTIONS = {
  'clinic-management': {
    badge: 'MULTI-BRANCH OPERATIONS',
    title: 'Clinic Management Software',
    summary: 'Operate solo practices, polyclinics, and multi-branch chains with role-scoped dashboards, doctor schedules, POS receipts, and SaaS subscription controls.',
    highlights: ['Multi-branch context switching', 'Receptionist demographic isolation (Zero PHI)', 'Append-only POS receipts (UPI / Cash / Card)', 'Automated GST invoices & financial margin reports'],
  },
  'smart-queue': {
    badge: 'HYBRID QUEUE ENGINE',
    title: 'Smart Queue Management',
    summary: 'Eliminate lobby congestion by uniting fixed-slot appointments, remote live-queue joins, and 20-second walk-in registration on one sequential token engine.',
    highlights: ['Atomic collision-free token counters (A001..)', 'Emergency priority override with mandatory clinical reason', 'Live Waiting-Room TV display with zero PII', 'Real-time Socket.IO queue updates without page reloads'],
  },
  'traffic-intelligence': {
    badge: 'SIGNATURE PHASE 7 ENGINE',
    title: 'Traffic Departure Intelligence',
    summary: 'Synchronize dynamic OPD queue velocity with real-time road transit and an early arrival buffer so patients leave home right on time.',
    highlights: ['Google Routes API v2 + Haversine fallback model', '10-minute 3-decimal geohash caching for cost control', '14 explicit journey states from Waiting at Home to Completed', 'Automatic delay recalibration if doctor runs behind schedule'],
  },
  ehr: {
    badge: 'LONGITUDINAL HEALTH VAULT',
    title: 'Electronic Health Records (EHR)',
    summary: 'DPDP Act 2023 compliant clinical vault separating encounters, patient medical profiles, 15 MB lab diagnostics, and revocable sharing links.',
    highlights: ['Allergy and chronic alert pinning in doctor workspace', 'Time-bound cryptographic share links with instant revocation', 'ABDM M1/M2/M3 HL7 FHIR R4 Bundle export', '7-year statutory clinical retention safeguards'],
  },
  prescriptions: {
    badge: '60-SECOND RX STUDIO',
    title: 'Tamper-Evident Digital Prescriptions',
    summary: 'Author Indian brand and generic prescriptions in under 60 seconds using clinical kits, immutable versioning, SHA-256 checksums, and QR verification.',
    highlights: ['Draft vs Finalized/Published separation', 'Mandatory reason for Corrected (v2+) and Voided Rx', 'Non-PHI public QR authenticity endpoint', 'A4 vector PDF download & patient app dispatch'],
  },
  'home-healthcare': {
    badge: 'VERIFIED MARKETPLACE',
    title: 'Home Healthcare Services',
    summary: 'Connect patients with council-verified nurses, physiotherapists, geriatric physicians, and phlebotomists with upfront pricing and escrow settlement.',
    highlights: ['6 clinical care categories & 7 standardized protocols', '30-minute travel & sterilization buffer scheduling', 'Patient street address masked until booking acceptance', '4-digit arrival OTP & T+1 Razorpay Route settlements'],
  },
  teleconsultation: {
    badge: 'WEBRTC VIDEO CONSULTATIONS',
    title: 'Teleconsultation Rooms',
    summary: 'Conduct secure remote outpatient visits with pre-call camera/mic checks, virtual waiting rooms, inline Rx authoring, and low-bandwidth resilience.',
    highlights: ['Short-lived HMAC-SHA256 room tokens (TELE-XXXX-XXXX)', 'Waiting room admission control by attending physician', 'Inline consultation notes & digital prescription publishing', 'NMC Telemedicine Practice Guidelines alignment'],
  },
  'ai-healthcare': {
    badge: 'HUMAN-IN-THE-LOOP SAFETY',
    title: 'AI Healthcare Features',
    summary: 'Assistive clinical dictation-to-SOAP drafts, lab biomarker normalization, and a rule-based 112/108 red-flag patient triage safety filter.',
    highlights: ['AI SOAP drafts strictly require physician approval', 'Automated missing-vitals detection (BP, SpO2, Temp, HR)', 'Zero autonomous diagnosis or autonomous prescribing', 'Instant 112/108 emergency banner on cardiac/stroke red flags'],
  },
};

export default async function SolutionDetailPage({ params }) {
  const resolved = await params;
  const sol = SOLUTIONS[resolved.slug] || SOLUTIONS['smart-queue'];
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 960 }}>
        <div className="stackMd">
          <StatusBadge status={sol.badge} tone="mint" />
          <h1 style={{ fontSize: '2.1rem', fontWeight: 800 }}>{sol.title}</h1>
          <p style={{ fontSize: '1.08rem', color: 'var(--color-text-secondary)', lineHeight: 1.65 }}>{sol.summary}</p>
          <Card>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 14 }}>Key Capabilities</h2>
            <div className="grid2">
              {sol.highlights.map((h) => (
                <div key={h} style={{ padding: 12, borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)', fontWeight: 600, fontSize: '0.9rem' }}>
                  ✓ {h}
                </div>
              ))}
            </div>
          </Card>
          <div className="rowWrap">
            <Link href="/login"><Button variant="primary" pill>Try Live Workspace</Button></Link>
            <Link href="/request-demo"><Button variant="outline" pill>Request Clinic Demo</Button></Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
