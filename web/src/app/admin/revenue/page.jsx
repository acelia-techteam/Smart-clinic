'use client';

import React, { useEffect, useState } from 'react';
import { BadgeIndianRupee, Download } from 'lucide-react';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { SkeletonLoader } from '@/components/ui/dataDisplay';
import { BarChartWidget } from '@/components/ui/charts';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function AdminRevenuePage() {
  const [rev, setRev] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/revenue/analytics').then(setRev).finally(() => setLoading(false));
  }, []);

  const planBars = rev
    ? Object.entries(rev.plan_distribution || {}).map(([code, count]) => ({ label: code, value: count }))
    : [];

  return (
    <AdminShell
      pageTitle="Platform Revenue Analytics"
      breadcrumbs={[{ label: 'Revenue' }]}
      contextualActions={
        <Button size="sm" variant="outline" onClick={() => api.downloadBlob('/admin/revenue/export', 'smartclinicos-revenue.csv')}>
          <Download size={15} /> Export CSV
        </Button>
      }
    >
      {loading ? <SkeletonLoader rows={4} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="MRR" value={formatINR(rev.mrr_inr)} icon={<BadgeIndianRupee size={18} />} />
            <KpiCard label="ARR" value={formatINR(rev.arr_inr)} icon={<BadgeIndianRupee size={18} />} tone="info" />
            <KpiCard label="Marketplace GMV" value={formatINR(rev.marketplace_gmv_inr)} meta={`15% Comm: ${formatINR(rev.marketplace_commission_inr)}`} tone="success" />
            <KpiCard label="Churn / Trial Conv." value={`${rev.churn_rate_pct}% / ${rev.trial_to_paid_conversion_pct}%`} meta={`${rev.active_paying_clinics} paying clinics`} />
          </div>
          <div className="grid2">
            <BarChartWidget title="Active Subscriptions by Plan Tier" data={planBars} labelKey="label" valueKey="value" />
            <Card>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Financial Summary</h2>
              <div className="stackSm" style={{ fontSize: '0.9rem' }}>
                <div className="rowBetween"><span>Total SaaS Collected</span><strong className="tabularNums">{formatINR(rev.total_saas_revenue_inr)}</strong></div>
                <div className="rowBetween"><span>Total Subscriptions</span><strong>{rev.total_subscriptions}</strong></div>
                <div className="rowBetween"><span>Marketplace Platform Commission</span><strong className="tabularNums">{formatINR(rev.marketplace_commission_inr)}</strong></div>
              </div>
            </Card>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
