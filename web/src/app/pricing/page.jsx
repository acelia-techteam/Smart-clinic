'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function PricingPage() {
  const [plans, setPlans] = useState([]);
  const [annual, setAnnual] = useState(false);

  useEffect(() => {
    api.get('/clinic/subscriptions/plans').then(setPlans).catch(() => {});
  }, []);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px' }}>
        <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto 36px' }}>
          <StatusBadge status="TRANSPARENT SAAS BILLING • +18% GST" tone="mint" />
          <h1 style={{ fontSize: '2rem', fontWeight: 800, marginTop: 12 }}>Clinic Plans Built to Scale With Your Practice</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: 8 }}>
            No hidden per-doctor surprises. Clinical records always remain accessible in read-only mode even if a renewal lapses.
          </p>
          <div className="rowWrap" style={{ justifyContent: 'center', marginTop: 18 }}>
            <Button variant={!annual ? 'primary' : 'outline'} size="sm" pill onClick={() => setAnnual(false)}>Monthly Billing</Button>
            <Button variant={annual ? 'primary' : 'outline'} size="sm" pill onClick={() => setAnnual(true)}>Annual Billing (Save ~17%)</Button>
          </div>
        </div>

        <div className="kpiGrid">
          {plans.map((pl) => {
            const feats = (() => { try { return JSON.parse(pl.features_json || '{}'); } catch { return {}; } })();
            const base = annual ? pl.annual_price_inr : pl.monthly_price_inr;
            const gst = Math.round(base * 0.18 * 100) / 100;
            return (
              <Card key={pl.id} style={{ borderColor: pl.code === 'PRO' ? 'var(--color-primary)' : undefined, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
                <div>
                  <div className="rowBetween">
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>{pl.code}</span>
                    {pl.code === 'PRO' && <StatusBadge status="MOST POPULAR" tone="mint" />}
                  </div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: 6 }}>{pl.name}</h2>
                  <div className="tabularNums" style={{ fontSize: '1.9rem', fontWeight: 800, marginTop: 12 }}>
                    {formatINR(base)}
                    <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--color-text-secondary)' }}>/{annual ? 'yr' : 'mo'}</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)', marginBottom: 16 }}>
                    + 18% GST ({formatINR(gst)}) • Total {formatINR(base + gst)}
                  </div>

                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.85rem' }}>
                    <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> {pl.max_branches} Branches</li>
                    <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> {pl.max_doctors} Verified Doctors</li>
                    <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> {pl.max_staff} Staff Seats</li>
                    <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> {pl.max_monthly_appointments === -1 ? 'Unlimited' : pl.max_monthly_appointments} Appointments / mo</li>
                    <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> {pl.storage_limit_gb} GB Encrypted Vault</li>
                    {feats.TRAFFIC_INTELLIGENCE && <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> Smart Traffic Departure</li>}
                    {feats.ADVANCED_ANALYTICS && <li className="rowWrap" style={{ gap: 8 }}><CheckCircle2 size={15} color="var(--color-success)" /> AI & Revenue Forecasting</li>}
                  </ul>
                </div>

                <Link href="/register?role=CLINIC_OWNER">
                  <Button variant={pl.code === 'PRO' ? 'primary' : 'outline'} fullWidth>Get Started</Button>
                </Link>
              </Card>
            );
          })}
        </div>
      </div>
    </PublicLayout>
  );
}
