'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  HeartHandshake,
  Navigation,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Video,
} from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, ClinicianAvatar } from '@/components/ui/primitives';
import { Accordion, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

const FEATURES = [
  {
    icon: <CalendarClock size={22} color="var(--color-primary-dark)" />,
    title: 'Hybrid OPD Queue Engine',
    desc: 'Unifies pre-booked slots, remote live-queue joins, and 20-second walk-in tokens on one atomic ledger.',
    href: '/solutions/smart-queue',
  },
  {
    icon: <Navigation size={22} color="var(--color-primary-dark)" />,
    title: 'Traffic Departure Intelligence',
    desc: 'Syncs live consultation velocity with Google Routes & urban traffic fallback so patients wait at home.',
    href: '/solutions/traffic-intelligence',
  },
  {
    icon: <FileCheck2 size={22} color="var(--color-primary-dark)" />,
    title: '60-Second Digital Prescriptions',
    desc: 'Indian pharmacopeia search, custom treatment kits, SHA-256 tamper-evident PDF, and QR verification.',
    href: '/solutions/prescriptions',
  },
  {
    icon: <ShieldCheck size={22} color="var(--color-primary-dark)" />,
    title: 'DPDP-Compliant EHR Vault',
    desc: 'Role-isolated clinical notes, 15 MB diagnostic archive, time-bound patient sharing, and ABDM FHIR export.',
    href: '/solutions/ehr',
  },
  {
    icon: <HeartHandshake size={22} color="var(--color-primary-dark)" />,
    title: 'Verified Home Healthcare',
    desc: 'Book council-verified nurses, physiotherapists, and phlebotomists with transparent pricing and escrow.',
    href: '/solutions/home-healthcare',
  },
  {
    icon: <Video size={22} color="var(--color-primary-dark)" />,
    title: 'Teleconsultation & AI Safety',
    desc: 'WebRTC video waiting rooms plus draft-only AI SOAP notes requiring explicit physician approval.',
    href: '/solutions/teleconsultation',
  },
];

const HOME_FAQS = [
  {
    question: 'How does Smart Departure Intelligence reduce waiting room crowding?',
    answer: 'Smart Clinic OS continuously calculates each doctor’s rolling consultation duration and combines it with road travel time plus a 15-minute arrival buffer. Patients are notified when to leave home rather than sitting idle in crowded lobbies.',
  },
  {
    question: 'Can receptionists register walk-in patients without seeing confidential medical records?',
    answer: 'Yes. Role-based access control restricts receptionists to demographics, queue tokens, and billing receipts. Allergies, diagnoses, and clinical notes are accessible strictly to authorized clinicians.',
  },
  {
    question: 'Are AI-generated SOAP notes or lab extractions ever saved automatically?',
    answer: 'Never. All AI clinical drafts are marked DRAFT and require explicit physician review and approval. The Patient Assistant also enforces hard 112/108 emergency triage interruption for red-flag symptoms.',
  },
  {
    question: 'How does pricing and GST invoicing work for clinics?',
    answer: 'Starter, Professional, and Enterprise plans support monthly or annual billing with automated GST tax invoices (CGST+SGST for Karnataka or IGST interstate) and strict read-only EHR protection even during grace periods.',
  },
];

export default function HomePage() {
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    api.get('/public/summary').then(setSummary).catch(() => {});
  }, []);

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section style={{ padding: '56px 0 44px', background: 'linear-gradient(180deg, var(--color-mint-tint) 0%, var(--color-bg) 100%)', borderBottom: '1px solid var(--color-border)' }}>
        <div className="container">
          <div className="gridAsym" style={{ alignItems: 'center', gap: 36 }}>
            <div className="stackMd">
              <div className="rowWrap">
                <StatusBadge status="HEALTHCARE OPERATING SYSTEM • INDIA" tone="mint" />
              </div>
              <h1 style={{ fontSize: 'clamp(1.85rem, 3.4vw, 2.75rem)', fontWeight: 800, lineHeight: 1.15 }}>
                Predictable Clinic Queues. Effortless Consultations.
              </h1>
              <p style={{ fontSize: '1.05rem', color: 'var(--color-text-secondary)', maxWidth: 560, lineHeight: 1.6 }}>
                Smart Clinic OS unifies hybrid OPD queues, traffic-aware patient departure alerts, 60-second digital prescriptions, multi-branch billing, and verified home healthcare in one DPDP-ready platform.
              </p>
              <div className="rowWrap" style={{ marginTop: 6 }}>
                <Link href="/register">
                  <Button variant="primary" size="lg" pill>
                    Start Clinic or Patient Account <ArrowRight size={18} />
                  </Button>
                </Link>
                <Link href="/doctors">
                  <Button variant="secondary" size="lg" pill>
                    <Stethoscope size={18} /> Find Doctors & Live Queues
                  </Button>
                </Link>
                <Link href="/request-demo">
                  <Button variant="outline" size="lg" pill>Request Demo</Button>
                </Link>
              </div>
              <div className="rowWrap" style={{ gap: 20, marginTop: 10, fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                <span><strong style={{ color: 'var(--color-text-primary)' }}>{summary?.verified_clinics ?? 2}</strong> Verified Clinics Active</span>
                <span><strong style={{ color: 'var(--color-text-primary)' }}>{summary?.verified_doctors ?? 3}</strong> NMC-Verified Doctors</span>
                <span><strong style={{ color: 'var(--color-text-primary)' }}>{summary?.home_care_services ?? 7}</strong> Home Care Protocols</span>
              </div>
            </div>

            {/* Live Product Preview Card */}
            <Card style={{ boxShadow: 'var(--shadow-lg)', borderColor: 'var(--color-teal-border)' }}>
              <div className="rowBetween" style={{ marginBottom: 14 }}>
                <div className="rowWrap" style={{ gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
                  <ClinicianAvatar src="/images/doctors/doc-sunita.jpg" name="Dr. Sunita Deshmukh" size={48} />
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-primary-dark)', textTransform: 'uppercase' }}>
                      Live Queue & Traffic Intelligence Preview
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', marginTop: 2 }}>CarePlus Indiranagar • Dr. Sunita Deshmukh</div>
                  </div>
                </div>
                <StatusBadge status="PREPARE TO LEAVE" tone="warning" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, padding: 14, borderRadius: 12, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>Your Token</div>
                  <div className="tabularNums" style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>A004</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>In Cabin</div>
                  <div className="tabularNums" style={{ fontSize: '1.5rem', fontWeight: 800 }}>A002</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>Est. Wait</div>
                  <div className="tabularNums" style={{ fontSize: '1.5rem', fontWeight: 800 }}>18–26m</div>
                </div>
              </div>

              <div className="stackSm" style={{ marginTop: 14, fontSize: '0.86rem' }}>
                <div className="rowBetween">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Road Transit + 15m Reception Buffer</span>
                  <strong>13 mins + 15 mins</strong>
                </div>
                <div className="rowBetween">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Prescription Integrity</span>
                  <strong>SHA-256 + QR Verified</strong>
                </div>
                <div className="rowBetween">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Role Isolation</span>
                  <strong>Receptionist Zero-PHI Guard</strong>
                </div>
              </div>

              <div className="rowWrap" style={{ marginTop: 16 }}>
                <Link href="/login" style={{ flex: 1 }}>
                  <Button variant="primary" fullWidth>Explore Live Role Portals</Button>
                </Link>
                <Link href="/marketplace" style={{ flex: 1 }}>
                  <Button variant="outline" fullWidth>Home Care Marketplace</Button>
                </Link>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section style={{ padding: '56px 0' }}>
        <div className="container">
          <div style={{ maxWidth: 640, marginBottom: 28 }}>
            <h2 style={{ fontSize: '1.65rem', fontWeight: 700 }}>Built for Every Outpatient Role</h2>
            <p style={{ color: 'var(--color-text-secondary)', marginTop: 6 }}>
              Focused workspaces for Clinic Owners, Doctors, Receptionists, Patients, Home Care Providers, and Super Admins.
            </p>
          </div>

          <div className="grid3">
            {FEATURES.map((f) => (
              <Link key={f.href} href={f.href}>
                <Card interactive style={{ height: '100%' }}>
                  <div style={{ width: 42, height: 42, borderRadius: 10, background: 'var(--color-mint-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                    {f.icon}
                  </div>
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 6 }}>{f.title}</h3>
                  <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>{f.desc}</p>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Workflow Demonstration */}
      <section style={{ padding: '48px 0', background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)', borderBottom: '1px solid var(--color-border)' }}>
        <div className="container">
          <div className="rowBetween" style={{ marginBottom: 24 }}>
            <div>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 700 }}>How One Unified Queue Eliminates Waiting Room Chaos</h2>
              <p style={{ color: 'var(--color-text-secondary)', marginTop: 4 }}>Real-time synchronization across Patient, Receptionist, Doctor, and Waiting-Room TV.</p>
            </div>
            <Link href="/product"><Button variant="outline" size="sm">Full Product Overview</Button></Link>
          </div>

          <div className="kpiGrid">
            {[
              { step: '01', title: 'Book or Walk In', body: 'Patients join remotely via OTP or receptionists issue atomic tokens (A001) in under 20 seconds.' },
              { step: '02', title: 'Traffic-Calibrated Alert', body: 'Departure time adjusts automatically to doctor consultation speed and urban road congestion.' },
              { step: '03', title: '60-Second Rx Studio', body: 'Doctors review allergy alerts, save autosaved SOAP notes, and publish SHA-256 signed PDFs.' },
              { step: '04', title: 'GST Billing & Vault', body: 'Reception collects UPI/Cash receipts while patients store lifetime prescriptions & lab reports.' },
            ].map((item) => (
              <Card key={item.step} compact>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>STEP {item.step}</div>
                <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: '6px 0' }}>{item.title}</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{item.body}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Snapshot */}
      {summary?.plans?.length > 0 && (
        <section style={{ padding: '56px 0' }}>
          <div className="container">
            <div className="rowBetween" style={{ marginBottom: 24 }}>
              <div>
                <h2 style={{ fontSize: '1.5rem', fontWeight: 700 }}>Transparent Clinic SaaS Pricing</h2>
                <p style={{ color: 'var(--color-text-secondary)', marginTop: 4 }}>14-day free trial. Plus 18% GST with automatic CGST/SGST or IGST tax invoices.</p>
              </div>
              <Link href="/pricing"><Button variant="secondary" size="sm">Compare All Plans</Button></Link>
            </div>
            <div className="kpiGrid">
              {summary.plans.map((pl) => (
                <Card key={pl.id}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>{pl.code}</div>
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 4 }}>{pl.name}</h3>
                  <div className="tabularNums" style={{ fontSize: '1.65rem', fontWeight: 800, margin: '10px 0 4px' }}>
                    {formatINR(pl.monthly_price_inr)}<span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--color-text-secondary)' }}>/mo</span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginBottom: 14 }}>
                    Up to {pl.max_branches} branches • {pl.max_doctors} doctors • {pl.max_monthly_appointments === -1 ? 'Unlimited' : pl.max_monthly_appointments} visits/mo
                  </div>
                  <Link href="/register"><Button variant={pl.code === 'PRO' ? 'primary' : 'outline'} fullWidth size="sm">Choose {pl.name}</Button></Link>
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ Section */}
      <section style={{ padding: '40px 0 16px' }}>
        <div className="container" style={{ maxWidth: 880 }}>
          <div className="rowBetween" style={{ marginBottom: 20 }}>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 700 }}>Frequently Asked Questions</h2>
            <Link href="/faq" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-primary-dark)' }}>View all FAQs →</Link>
          </div>
          <Accordion items={HOME_FAQS} />
        </div>
      </section>
    </PublicLayout>
  );
}
