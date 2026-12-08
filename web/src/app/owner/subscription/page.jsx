'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { OwnerShell } from '@/components/portals/OwnerShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { DataTable, ProgressBar, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { payWithRazorpay } from '@/lib/razorpay';
import { formatDateIN, formatINR } from '@/lib/i18n';

export default function OwnerSubscriptionPage() {
  const { notify } = useApp();
  const [sub, setSub] = useState(null);
  const [plans, setPlans] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [billing, setBilling] = useState({ legal_business_name: '', gstin: '', pan: '', place_of_supply: '29', billing_address: '' });
  const [annual, setAnnual] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [cur, pl, inv, bp] = await Promise.all([
        api.get('/clinic/subscriptions/current'),
        api.get('/clinic/subscriptions/plans'),
        api.get('/clinic/subscriptions/invoices'),
        api.get('/clinic/subscriptions/billing-profile'),
      ]);
      setSub(cur);
      setPlans(pl || []);
      setInvoices(inv || []);
      if (bp?.legal_business_name) setBilling(bp);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const applyCoupon = async () => {
    try {
      const targetPlan = plans.find((p) => p.code === 'PRO') || plans[1] || plans[0];
      const res = await api.post('/clinic/subscriptions/apply-coupon', {
        code: couponCode,
        plan_id: targetPlan?.id,
        billing_interval: annual ? 'ANNUAL' : 'MONTHLY',
      });
      setAppliedCoupon(res);
      notify(`Coupon ${res.code} applied: ${res.discount_pct}% discount!`, 'success');
    } catch (err) {
      setAppliedCoupon(null);
      notify(err.message, 'error');
    }
  };

  const upgradePlan = async (plan) => {
    setUpgrading(plan.id);
    try {
      const order = await api.post('/clinic/subscriptions/create-order', {
        plan_id: plan.id,
        billing_interval: annual ? 'ANNUAL' : 'MONTHLY',
        coupon_code: appliedCoupon?.code || couponCode || undefined,
      });
      const payment = order.gateway === 'SIMULATED'
        ? {
            razorpay_order_id: order.razorpay_order_id,
            razorpay_payment_id: `pay_${Date.now()}`,
            razorpay_signature: `demo_sig_${order.razorpay_order_id}`,
          }
        : await payWithRazorpay(order, `${plan.name} subscription`);
      if (!payment) {
        notify('Payment was not completed.', 'info');
        return;
      }
      await api.post('/clinic/subscriptions/verify-payment', payment);
      notify(`Subscribed to ${plan.name} with GST Invoice issued!`, 'success');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setUpgrading('');
    }
  };

  return (
    <OwnerShell pageTitle="Subscription, Upgrade & GST Invoices" breadcrumbs={[{ label: 'Subscription' }]}>
      {loading ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          <div className="grid2">
            <Card className="stackSm">
              <div className="rowBetween">
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Current Subscription</h2>
                <StatusBadge status={sub?.subscription?.status || 'ACTIVE'} />
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>
                {sub?.subscription?.plan_name} ({sub?.subscription?.billing_interval})
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                Renews on: {formatDateIN(sub?.subscription?.current_period_end)}
              </div>
              <div className="stackSm" style={{ marginTop: 8 }}>
                {Object.entries(sub?.usage || {}).map(([k, v]) => (
                  <ProgressBar key={k} value={v.limit === -1 ? 15 : Math.min(100, Math.round((v.used / v.limit) * 100))} label={`${k}: ${v.used}/${v.limit === -1 ? '∞' : v.limit}`} />
                ))}
              </div>
              {sub?.subscription?.cancel_at_period_end ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--color-warning)', fontWeight: 600, marginTop: 8 }}>
                  Cancellation scheduled at end of billing cycle.
                </div>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await api.post('/clinic/subscriptions/cancel', {
                          immediate: false,
                          reason: 'Clinic owner requested end-of-period cancellation',
                        });
                        notify('Subscription cancellation scheduled at period end.', 'warning');
                        await load();
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    Cancel at Period End
                  </Button>
                </div>
              )}
            </Card>

            <Card>
              <form
                className="stackSm"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.put('/clinic/subscriptions/billing-profile', billing);
                    notify('GST Billing profile updated', 'success');
                  } catch (err) { notify(err.message, 'error'); }
                }}
              >
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>GSTIN & Tax Invoice Profile</h2>
                <InputField label="Legal Business Name" required value={billing.legal_business_name} onChange={(e) => setBilling({ ...billing, legal_business_name: e.target.value })} />
                <div className="grid2">
                  <InputField label="GSTIN" value={billing.gstin} onChange={(e) => setBilling({ ...billing, gstin: e.target.value })} />
                  <SelectField
                    label="Place of Supply"
                    value={billing.place_of_supply}
                    onChange={(e) => setBilling({ ...billing, place_of_supply: e.target.value })}
                    options={[
                      { value: '29', label: 'Karnataka (29 — CGST 9% + SGST 9%)' },
                      { value: '27', label: 'Maharashtra (27 — IGST 18%)' },
                      { value: '07', label: 'Delhi (07 — IGST 18%)' },
                    ]}
                  />
                </div>
                <InputField label="Billing Address" required value={billing.billing_address} onChange={(e) => setBilling({ ...billing, billing_address: e.target.value })} />
                <Button type="submit" variant="secondary" size="sm">Save GST Profile</Button>
              </form>
            </Card>
          </div>

          <Card className="stackMd">
            <div className="rowBetween">
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Switch or Upgrade Plan</h2>
              <div className="rowWrap">
                <Button size="sm" variant={!annual ? 'primary' : 'outline'} onClick={() => setAnnual(false)}>Monthly</Button>
                <Button size="sm" variant={annual ? 'primary' : 'outline'} onClick={() => setAnnual(true)}>Annual</Button>
              </div>
            </div>
            <div className="rowWrap" style={{ alignItems: 'flex-end', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <InputField label="Promo / Coupon Code (Try: CLINICLAUNCH20)" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="CLINICLAUNCH20" />
              </div>
              <Button size="sm" variant="secondary" onClick={applyCoupon}>Apply Coupon</Button>
              {appliedCoupon && (
                <StatusBadge status={`${appliedCoupon.code}: -${appliedCoupon.discount_pct}% (-${formatINR(appliedCoupon.discount_inr)})`} tone="success" />
              )}
            </div>
            <div className="kpiGrid">
              {plans.filter((p) => p.code !== 'TRIAL').map((pl) => {
                const base = annual ? pl.annual_price_inr : pl.monthly_price_inr;
                const isCurrent = sub?.subscription?.plan_id === pl.id;
                return (
                  <Card key={pl.id} compact className="stackSm">
                    <StatusBadge status={pl.code} tone="mint" />
                    <strong>{pl.name}</strong>
                    <div className="tabularNums" style={{ fontSize: '1.35rem', fontWeight: 800 }}>
                      {formatINR(base)} <small style={{ fontSize: '0.75rem', fontWeight: 500 }}>+ 18% GST</small>
                    </div>
                    <Button
                      size="sm"
                      variant={isCurrent ? 'outline' : 'primary'}
                      loading={upgrading === pl.id}
                      disabled={isCurrent}
                      onClick={() => upgradePlan(pl)}
                    >
                      {isCurrent ? 'Current Plan' : 'Upgrade & Pay'}
                    </Button>
                  </Card>
                );
              })}
            </div>
          </Card>

          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 12 }}>GST Tax Invoices</h2>
            <DataTable
              rows={invoices}
              columns={[
                { key: 'invoice_number', header: 'Invoice No.', render: (r) => <strong>{r.invoice_number}</strong> },
                { key: 'plan_name', header: 'Plan' },
                { key: 'base_amount', header: 'Base', render: (r) => formatINR(r.base_amount) },
                { key: 'tax', header: 'GST (18%)', render: (r) => r.igst_amount > 0 ? `IGST ${formatINR(r.igst_amount)}` : `CGST+SGST ${formatINR(r.cgst_amount + r.sgst_amount)}` },
                { key: 'total_amount', header: 'Total', render: (r) => <strong>{formatINR(r.total_amount)}</strong> },
                { key: 'issued_at', header: 'Date', render: (r) => formatDateIN(r.issued_at) },
                {
                  key: 'download',
                  header: 'PDF',
                  render: (r) => (
                    <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/clinic/subscriptions/invoices/${r.id}/download`, `${r.invoice_number}.pdf`)}>
                      <Download size={14} /> PDF
                    </Button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}
    </OwnerShell>
  );
}
