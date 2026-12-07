'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, BadgeIndianRupee, Building2, CheckSquare, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { DataTable, ErrorState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { BarChartWidget } from '@/components/ui/charts';
import { api } from '@/lib/api';
import { formatDateIN, formatINR } from '@/lib/i18n';

export default function AdminOverviewPage() {
  const [overview, setOverview] = useState(null);
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = async () => {
    setLoading(true);
    setErr('');
    try {
      const [ov, tr] = await Promise.all([
        api.get('/admin/dashboard/overview'),
        api.get('/admin/dashboard/clinic-trends'),
      ]);
      setOverview(ov);
      setTrends(tr);
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <AdminShell
      pageTitle="Platform Governance Overview"
      contextualActions={
        <Link href="/admin/clinics/pending">
          <Button variant="primary" size="sm">Review Pending Clinics</Button>
        </Link>
      }
    >
      {loading ? (
        <SkeletonLoader rows={5} />
      ) : err ? (
        <ErrorState message={err} onRetry={load} />
      ) : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="Monthly Recurring Revenue" value={formatINR(overview.mrr_inr)} meta={`ARR ${formatINR(overview.arr_inr)}`} icon={<BadgeIndianRupee size={18} />} />
            <KpiCard label="Active Clinics" value={`${overview.approved_clinics} / ${overview.total_clinics}`} meta={`${overview.pending_clinic_approvals} pending approval`} icon={<Building2 size={18} />} tone="info" />
            <KpiCard label="Verified Doctors" value={overview.active_doctors} meta={`${overview.pending_doctors} awaiting MCRN check`} icon={<Stethoscope size={18} />} tone="success" />
            <KpiCard label="System Health" value={`${overview.system_uptime_pct}%`} meta={`${overview.open_support_tickets} open tickets`} icon={<Activity size={18} />} />
          </div>

          <div className="grid2">
            <BarChartWidget
              title="6-Month Platform Revenue Trend"
              subtitle="Monthly SaaS recurring revenue (INR)"
              data={trends?.monthly_series || []}
              labelKey="month"
              valueKey="revenue"
              formatValue={(v) => formatINR(v)}
            />
            <Card>
              <div className="rowBetween" style={{ marginBottom: 14 }}>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Verification Queues</h2>
                <StatusBadge status="ACTION ITEMS" tone="warning" />
              </div>
              <div className="stackSm">
                <Link href="/admin/clinics/pending" className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <span>Pending Clinic Approvals</span>
                  <StatusBadge status={`${overview.pending_clinic_approvals} QUEUED`} tone="warning" />
                </Link>
                <Link href="/admin/doctors" className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <span>Pending Doctor MCRN Checks</span>
                  <StatusBadge status={`${overview.pending_doctors} QUEUED`} tone="warning" />
                </Link>
                <Link href="/admin/providers" className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <span>Pending Home Care Providers</span>
                  <StatusBadge status={`${overview.pending_providers} QUEUED`} tone="warning" />
                </Link>
                <Link href="/admin/ops/support" className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <span>Open Support Escalations</span>
                  <StatusBadge status={`${overview.open_support_tickets} OPEN`} tone="info" />
                </Link>
              </div>
            </Card>
          </div>

          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 12 }}>Recent Administrative & Security Activity</h2>
            <DataTable
              rows={overview.recent_activity || []}
              pageSize={6}
              searchPlaceholder="Filter audit actions..."
              columns={[
                { key: 'action', header: 'Action', render: (r) => <StatusBadge status={r.action} /> },
                { key: 'actor_name', header: 'Actor', render: (r) => <span>{r.actor_name} <small style={{ color: 'var(--color-text-secondary)' }}>({r.actor_role})</small></span> },
                { key: 'resource_type', header: 'Resource' },
                { key: 'created_at', header: 'Timestamp', render: (r) => formatDateIN(r.created_at) },
              ]}
            />
          </div>
        </div>
      )}
    </AdminShell>
  );
}
