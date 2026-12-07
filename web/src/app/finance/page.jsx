'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { BadgeIndianRupee, CheckCircle2, FileSpreadsheet, Landmark, RefreshCw, RotateCcw } from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN, formatINR } from '@/lib/i18n';

const FINANCE_NAV = [
  {
    title: 'Financial Operations',
    items: [
      { label: 'Settlement & Revenue', href: '/finance', exact: true, icon: <Landmark size={17} /> },
      { label: 'Provider Payouts', href: '#payouts', icon: <BadgeIndianRupee size={17} /> },
      { label: 'Refund Queue', href: '#refunds', icon: <RotateCcw size={17} /> },
      { label: 'SaaS GST Invoices', href: '#invoices', icon: <FileSpreadsheet size={17} /> },
    ],
  },
];

export default function FinanceAdminDashboardPage() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.get('/finance/overview'));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const disburse = async (bookingId) => {
    try {
      await api.post(`/finance/settlements/${bookingId}/disburse`, {});
      notify('Provider payout marked as DISBURSED (85% Service Fee + 100% Travel)', 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const processRefund = async (refundId) => {
    try {
      await api.post(`/finance/refunds/${refundId}/process`, {});
      notify('Refund marked PROCESSED', 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <PortalShell
      portalName="Finance Admin"
      allowedRoles={['FINANCE_ADMIN', 'SUPER_ADMIN']}
      navGroups={FINANCE_NAV}
      isAdminTheme
      pageTitle="Finance Admin — GST, Settlements & Refunds"
      breadcrumbs={[{ label: 'Finance Console' }]}
      contextualActions={
        <Button size="sm" variant="outline" onClick={load}><RefreshCw size={14} /> Refresh</Button>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="SaaS Subscription Total" value={formatINR(data?.analytics?.total_saas_revenue_inr || 0)} icon={<FileSpreadsheet size={18} />} />
            <KpiCard label="Platform Marketplace Commission (15%)" value={formatINR(data?.analytics?.marketplace_commission_inr || 0)} icon={<BadgeIndianRupee size={18} />} />
            <KpiCard label="Pending Payouts" value={(data?.settlements || []).filter((s) => s.settlement_status !== 'SETTLED').length} icon={<Landmark size={18} />} />
            <KpiCard label="Refund Records" value={(data?.refunds || []).filter((r) => r.refund_status !== 'REFUNDED').length} icon={<RotateCcw size={18} />} />
          </div>

          <section id="payouts" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Home Healthcare Provider Settlements</h2>
            <DataTable
              rows={data?.settlements || []}
              columns={[
                { key: 'booking_ref', header: 'Booking Ref', render: (r) => <strong>{r.booking_ref}</strong> },
                { key: 'provider_name', header: 'Provider' },
                { key: 'service_fee', header: 'Service Fee', render: (r) => formatINR(r.service_fee) },
                { key: 'travel_charge', header: 'Travel (100%)', render: (r) => formatINR(r.travel_charge) },
                { key: 'platform_commission', header: 'Platform (15%)', render: (r) => formatINR(r.platform_commission) },
                { key: 'provider_payout', header: 'Net Payout', render: (r) => <strong>{formatINR(r.provider_payout)}</strong> },
                { key: 'status', header: 'Visit Status', render: (r) => <StatusBadge status={r.status || 'REQUESTED'} /> },
                { key: 'settlement_status', header: 'Settlement', render: (r) => <StatusBadge status={r.settlement_status || 'PENDING'} /> },
                {
                  key: 'action',
                  header: 'Action',
                  render: (r) => r.settlement_status === 'SETTLED' ? (
                    <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>Settled</span>
                  ) : r.status === 'COMPLETED' ? (
                    <Button size="sm" variant="primary" onClick={() => disburse(r.id)}>
                      <CheckCircle2 size={14} /> Disburse Payout
                    </Button>
                  ) : (
                    <span style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>Awaiting Completion</span>
                  ),
                },
              ]}
            />
          </section>

          <section id="refunds" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Refund Processing Queue</h2>
            <DataTable
              rows={data?.refunds || []}
              columns={[
                { key: 'booking_ref', header: 'Booking Ref' },
                { key: 'amount', header: 'Amount', render: (r) => formatINR(r.amount) },
                { key: 'cancellation_reason', header: 'Reason' },
                { key: 'refund_status', header: 'Status', render: (r) => <StatusBadge status={r.refund_status || 'PENDING'} /> },
                {
                  key: 'action',
                  header: 'Action',
                  render: (r) => r.refund_status !== 'REFUNDED' ? (
                    <Button size="sm" variant="secondary" onClick={() => processRefund(r.id)}>Approve Refund</Button>
                  ) : 'Refunded',
                },
              ]}
            />
          </section>

          <section id="invoices" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Recent SaaS GST Tax Invoices</h2>
            <DataTable
              rows={data?.invoices || []}
              columns={[
                { key: 'invoice_number', header: 'Invoice No.', render: (r) => <strong>{r.invoice_number}</strong> },
                { key: 'clinic_name', header: 'Clinic' },
                { key: 'plan_name', header: 'Plan' },
                { key: 'base_amount', header: 'Base', render: (r) => formatINR(r.base_amount) },
                { key: 'total_amount', header: 'Total (incl. 18% GST)', render: (r) => <strong>{formatINR(r.total_amount)}</strong> },
                { key: 'issued_at', header: 'Date', render: (r) => formatDateIN(r.issued_at) },
              ]}
            />
          </section>
        </div>
      )}
    </PortalShell>
  );
}
