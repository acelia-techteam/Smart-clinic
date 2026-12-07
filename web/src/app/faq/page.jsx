'use client';

import React, { useState } from 'react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { SearchBar } from '@/components/ui/primitives';
import { Accordion } from '@/components/ui/dataDisplay';

const FAQ_DATA = [
  { question: 'How do patients sign in without remembering passwords?', answer: 'Patients log in using their 10-digit Indian mobile number and a 6-digit OTP with 120-second expiry and automatic family dependent selection (up to 8 profiles).' },
  { question: 'What happens if Google Maps API traffic data is unavailable?', answer: 'Smart Clinic OS automatically engages its deterministic Haversine × 1.35 tortuosity and Indian peak/off-peak speed fallback model, clearly labeled as Fallback Estimate on the patient screen.' },
  { question: 'Can a clinic reception desk print physical tokens?', answer: 'Yes. Walk-in registration issues atomic sequential tokens (A001, A002...) and renders an 80mm thermal slip print dialog plus live Waiting-Room TV display updates.' },
  { question: 'How are digital prescriptions protected against tampering?', answer: 'Every finalized prescription generates a SHA-256 cryptographic digest and non-PHI verification token checked via /api/v1/discovery/verify-rx/<token>.' },
  { question: 'How does Home Healthcare address privacy work?', answer: 'Patient street addresses remain masked as "[Address Protected]" until a verified provider formally accepts the booking.' },
  { question: 'What happens to patient records if a clinic subscription expires?', answer: 'Clinical EHR data is never locked behind a paywall. Expired or past-due clinics retain read-only EHR access for statutory compliance.' },
];

export default function FaqPage() {
  const [q, setQ] = useState('');
  const filtered = q.trim()
    ? FAQ_DATA.filter((f) => f.question.toLowerCase().includes(q.toLowerCase()) || f.answer.toLowerCase().includes(q.toLowerCase()))
    : FAQ_DATA;

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 880 }}>
        <div className="stackLg">
          <div>
            <h1 className="pageTitle">Frequently Asked Questions</h1>
            <p className="pageSubtitle">Answers across Smart Queue, Traffic Intelligence, EHR Compliance, Billing, and Home Care.</p>
          </div>
          <SearchBar value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions..." />
          <Accordion items={filtered} />
        </div>
      </div>
    </PublicLayout>
  );
}
