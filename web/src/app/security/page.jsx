import React from 'react';
import Link from 'next/link';
import { FileCheck2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';

export default function SecurityCenterPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 980 }}>
        <div className="stackLg">
          <div>
            <StatusBadge status="SECURITY & TRUST CENTER" tone="success" />
            <h1 style={{ fontSize: '2rem', fontWeight: 800, marginTop: 10 }}>Clinical Data Sovereignty & Defense-in-Depth</h1>
            <p style={{ color: 'var(--color-text-secondary)', marginTop: 8 }}>
              Smart Clinic OS isolates every clinic tenant, protects patient privacy under India’s DPDP Act 2023, and seals every finalized prescription with SHA-256 cryptography.
            </p>
          </div>
          <div className="grid2">
            <Card className="stackSm">
              <Lock size={22} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Encryption & Multi-Tenant Isolation</h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                TLS 1.3 in transit, AES-256 at rest, strict `X-Clinic-ID` tenant scoping, and JWT JTI blacklisting on logout.
              </p>
            </Card>
            <Card className="stackSm">
              <FileCheck2 size={22} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Tamper-Evident Digital Prescriptions</h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                Every published prescription embeds a SHA-256 checksum and a zero-PHI public verification token.
              </p>
            </Card>
            <Card className="stackSm">
              <ShieldCheck size={22} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Strict Receptionist & Provider Privacy</h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                Reception staff cannot view clinical diagnoses or allergies; home care providers cannot view street addresses until booking acceptance.
              </p>
            </Card>
            <Card className="stackSm">
              <ShieldAlert size={22} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>AI Clinical Safety Guardrails</h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                AI SOAP notes remain DRAFT until explicitly approved by a licensed physician; patient triage interrupts immediately with 112/108 helplines for red-flag emergencies.
              </p>
            </Card>
          </div>
          <div className="rowWrap">
            <Link href="/legal/privacy"><Button variant="outline">DPDP Privacy Policy</Button></Link>
            <Link href="/contact"><Button variant="primary">Report Security Concern</Button></Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
