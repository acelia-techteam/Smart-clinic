'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BadgeIndianRupee, Building2, Calendar, Clock, Radio, Stethoscope, Users } from 'lucide-react';
import { OwnerShell } from '@/components/portals/OwnerShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { ErrorState, ProgressBar, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { BarChartWidget } from '@/components/ui/charts';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function OwnerDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    setErr('');
    api.get('/clinic/dashboard/overview').then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  return (
    <OwnerShell
      pageTitle="Clinic Executive Overview"
      contextualActions={
        <div className="rowWrap">
          <Link href="/owner/branches"><Button size="sm" variant="outline">Manage Branches</Button></Link>
          <Link href="/owner/subscription"><Button size="sm" variant="primary">Plan & Billing</Button></Link>
        </div>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : err ? <ErrorState message={err} onRetry={load} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="Today's Appointments" value={data.kpis.today_appointments} meta={`${data.kpis.completed_today} completed`} icon={<Calendar size={18} />} />
            <KpiCard label="Live Queue Waiting" value={data.kpis.waiting_in_queue} meta={`Avg wait ~${data.kpis.avg_wait_minutes} mins`} icon={<Radio size={18} />} tone="warning" />
            <KpiCard label="OPD Collections (Total)" value={formatINR(data.analytics.patient_consultation_collections)} meta={`Net margin ${formatINR(data.analytics.net_clinic_operational_margin)}`} icon={<BadgeIndianRupee size={18} />} tone="success" />
            <KpiCard label="Active Doctors" value={data.kpis.active_doctors} meta={`${data.branches?.length || 1} branches`} icon={<Stethoscope size={18} />} tone="info" />
          </div>

          <div className="grid2">
            <BarChartWidget
              title="Doctor Caseload & Collections"
              data={data.analytics.doctor_caseload || []}
              labelKey="full_name"
              valueKey="collections"
              formatValue={(v) => formatINR(v)}
            />

            <Card className="stackMd">
              <div className="rowBetween">
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Subscription Capacity & Usage</h2>
                <StatusBadge status={data.subscription?.subscription?.plan_code || 'PRO'} tone="mint" />
              </div>
              {data.subscription?.usage && (
                <div className="stackSm">
                  {Object.entries(data.subscription.usage).map(([key, val]) => {
                    const pct = val.limit === -1 ? 15 : Math.min(100, Math.round((val.used / Math.max(1, val.limit)) * 100));
                    return (
                      <ProgressBar
                        key={key}
                        value={pct}
                        label={`${key.replace(/_/g, ' ')}: ${val.used} / ${val.limit === -1 ? 'Unlimited' : val.limit}`}
                      />
                    );
                  })}
                </div>
              )}
              <Link href="/owner/subscription"><Button size="sm" variant="secondary">Upgrade or Download GST Invoices</Button></Link>
            </Card>
          </div>

          <Card>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Active Clinic Branches</h2>
            <div className="grid3">
              {(data.branches || []).map((b) => (
                <Card key={b.id} compact>
                  <div className="rowBetween">
                    <strong>{b.name}</strong>
                    <StatusBadge status={b.operating_status} tone="success" />
                  </div>
                  <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 6 }}>{b.address}, {b.city} - {b.postal_code}</p>
                </Card>
              ))}
            </div>
          </Card>
        </div>
      )}
    </OwnerShell>
  );
}
