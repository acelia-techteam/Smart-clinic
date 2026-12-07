'use client';

import React, { useEffect, useState } from 'react';
import { AdminShell } from '@/components/portals/AdminShell';
import { Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { BarChartWidget } from '@/components/ui/charts';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function AdminAnalyticsPage() {
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/dashboard/clinic-trends').then(setTrends).finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell pageTitle="Platform Analytics" breadcrumbs={[{ label: 'Analytics' }]}>
      {loading ? <SkeletonLoader rows={4} /> : (
        <div className="stackLg">
          <div className="grid2">
            <BarChartWidget
              title="Monthly Outpatient Appointments"
              data={trends?.monthly_series || []}
              labelKey="month"
              valueKey="appointments"
            />
            <BarChartWidget
              title="Monthly SaaS Revenue (INR)"
              data={trends?.monthly_series || []}
              labelKey="month"
              valueKey="revenue"
              formatValue={(v) => formatINR(v)}
            />
          </div>
          <div className="grid2">
            <Card>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Clinic Verification Distribution</h2>
              <div className="stackSm">
                {(trends?.status_breakdown || []).map((s) => (
                  <div key={s.status} className="rowBetween">
                    <StatusBadge status={s.status} />
                    <strong className="tabularNums">{s.count} clinics</strong>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Facility Types</h2>
              <div className="stackSm">
                {(trends?.type_breakdown || []).map((t) => (
                  <div key={t.type} className="rowBetween">
                    <span>{t.type}</span>
                    <strong className="tabularNums">{t.count}</strong>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
