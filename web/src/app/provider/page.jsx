'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeIndianRupee, CheckCircle2, ClipboardList, ShieldCheck, Wallet } from 'lucide-react';
import { ProviderShell } from '@/components/portals/ProviderShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { ErrorState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ProviderDashboardPage() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    api.get('/marketplace/provider/dashboard').then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const bookings = data?.bookings || [];
  const incoming = bookings.filter((b) => ['REQUESTED', 'PENDING_ASSIGNMENT'].includes(b.status));
  const active = bookings.filter((b) => ['ACCEPTED', 'CONFIRMED', 'PROVIDER_EN_ROUTE', 'ARRIVED', 'SERVICE_IN_PROGRESS'].includes(b.status));

  return (
    <ProviderShell pageTitle="Home Healthcare Provider Workspace">
      {loading ? <SkeletonLoader rows={5} /> : err ? <ErrorState message={err} onRetry={load} /> : (
        <div className="stackLg">
          <Card compact className="rowBetween">
            <div>
              <strong>{data.provider.full_name}</strong> ({data.provider.specialty})
              <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Council Reg: {data.provider.council_registration_number}</div>
            </div>
            <StatusBadge status={data.provider.verification_status} />
          </Card>

          <div className="kpiGrid">
            <KpiCard label="Incoming Requests" value={incoming.length} icon={<ClipboardList size={18} />} tone="warning" />
            <KpiCard label="Active Accepted Visits" value={active.length} icon={<CheckCircle2 size={18} />} tone="info" />
            <KpiCard label="Completed Payouts (85% + Travel)" value={formatINR(data.earnings.completed_payout_inr)} icon={<Wallet size={18} />} tone="success" />
            <KpiCard label="Escrow Pending" value={formatINR(data.earnings.pending_escrow_inr)} meta={`15% Platform Fee: ${formatINR(data.earnings.platform_commission_inr)}`} icon={<BadgeIndianRupee size={18} />} />
          </div>

          <div className="grid2">
            <Card className="stackSm">
              <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Incoming Requests (Address Masked Until Accepted)</h2>
              {incoming.length === 0 ? <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.86rem' }}>No pending booking requests.</p> : incoming.map((b) => (
                <div key={b.id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }} className="stackSm">
                  <div className="rowBetween">
                    <strong>{b.booking_ref} — {b.service_name}</strong>
                    <StatusBadge status={b.status} />
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    {b.scheduled_date} {b.scheduled_time} • {b.street_address}
                  </div>
                  <div className="rowBetween">
                    <strong>Your Payout: {formatINR(b.provider_payout)}</strong>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        await api.post(`/marketplace/provider/bookings/${b.id}/status`, { status: 'ACCEPTED' });
                        notify('Booking accepted — full address unlocked!', 'success');
                        load();
                      }}
                    >
                      Accept Booking
                    </Button>
                  </div>
                </div>
              ))}
            </Card>

            <Card className="stackSm">
              <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Active & Upcoming Home Visits</h2>
              {active.length === 0 ? <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.86rem' }}>No active visits.</p> : active.map((b) => (
                <div key={b.id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }} className="stackSm">
                  <div className="rowBetween">
                    <strong>{b.booking_ref} — {b.patient_name}</strong>
                    <StatusBadge status={b.status} />
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    {b.service_name} • {b.street_address}
                  </div>
                  <Link href={`/provider/bookings/${b.id}`}>
                    <Button size="sm" variant="secondary">Open Visit Execution Flow →</Button>
                  </Link>
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}
    </ProviderShell>
  );
}
