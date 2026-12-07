'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button, Card, InputField, PasswordField, TextareaField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN, formatINR } from '@/lib/i18n';

const SECTION_TITLES = {
  users: 'User Management',
  roles: 'Roles & Permissions Matrix',
  subscriptions: 'Clinic Subscriptions',
  plans: 'Subscription Plan Configuration',
  payments: 'SaaS Payment Ledger',
  commissions: 'Marketplace Commissions',
  settlements: 'Provider T+1 Settlements',
  refunds: 'Refund Management',
  support: 'Platform Support Tickets',
  notifications: 'Notification Broadcast & Logs',
  integrations: 'Integration Hub & Kill-Switches',
  'audit-logs': 'Immutable Audit Logs',
  security: 'Security Monitoring',
  'system-health': 'System Health & Telemetry',
  'feature-flags': 'Feature Flags',
  settings: 'Platform Settings',
  profile: 'Administrator Profile & Security',
};

export default function AdminOpsSectionPage() {
  const params = useParams();
  const section = params.section;
  const { user, notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [broadcast, setBroadcast] = useState({ title: '', body: '', role: '' });
  const [pwd, setPwd] = useState({ current_password: '', new_password: '' });
  const [editingRole, setEditingRole] = useState(null);
  const [selectedPermIds, setSelectedPermIds] = useState([]);

  const load = async () => {
    setLoading(true);
    try {
      const endpointMap = {
        users: '/admin/users',
        roles: '/admin/roles',
        subscriptions: '/admin/subscriptions',
        plans: '/clinic/subscriptions/plans',
        payments: '/admin/payments',
        commissions: '/marketplace/admin/overview',
        settlements: '/admin/settlements',
        refunds: '/admin/refunds',
        support: '/admin/support-tickets',
        notifications: '/admin/notifications',
        integrations: '/admin/integrations',
        'audit-logs': '/admin/audit-logs',
        security: '/admin/security/events',
        'system-health': '/health',
        'feature-flags': '/admin/feature-flags',
        settings: '/admin/settings',
        profile: '/auth/me',
      };
      const ep = endpointMap[section] || '/admin/audit-logs';
      const res = await api.get(ep);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [section]);

  const title = SECTION_TITLES[section] || 'Platform Operations';

  const renderSection = () => {
    if (loading) return <SkeletonLoader rows={4} />;

    switch (section) {
      case 'users':
        return (
          <DataTable
            rows={data || []}
            searchPlaceholder="Search users by name, email, or phone..."
            columns={[
              { key: 'full_name', header: 'Name', render: (r) => <strong>{r.full_name}</strong> },
              { key: 'email', header: 'Email' },
              { key: 'phone_number', header: 'Phone' },
              { key: 'role', header: 'Role', render: (r) => <StatusBadge status={r.role} tone="mint" /> },
              { key: 'is_suspended', header: 'Status', render: (r) => <StatusBadge status={r.is_suspended ? 'SUSPENDED' : 'ACTIVE'} /> },
              {
                key: 'actions',
                header: 'Action',
                render: (r) => (
                  <Button
                    size="sm"
                    variant={r.is_suspended ? 'primary' : 'outline'}
                    onClick={async () => {
                      await api.patch(`/admin/users/${r.id}`, { is_suspended: !r.is_suspended });
                      notify('User status updated', 'success');
                      load();
                    }}
                  >
                    {r.is_suspended ? 'Activate' : 'Suspend'}
                  </Button>
                ),
              },
            ]}
          />
        );

      case 'roles':
        return (
          <div className="grid2">
            {(data?.roles || []).map((role) => {
              const rolePermIds = (data.role_permissions || [])
                .filter((rp) => rp.role_id === role.id)
                .map((rp) => rp.permission_id);
              return (
                <Card key={role.id} compact className="stackSm">
                  <div className="rowBetween">
                    <strong>{role.name}</strong>
                    <StatusBadge status={`${rolePermIds.length} PERMISSIONS`} tone="mint" />
                  </div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>{role.description}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingRole(role);
                      setSelectedPermIds(rolePermIds);
                    }}
                  >
                    Edit Permissions
                  </Button>
                </Card>
              );
            })}
          </div>
        );

      case 'subscriptions':
        return (
          <DataTable
            rows={data || []}
            columns={[
              { key: 'clinic_name', header: 'Clinic', render: (r) => <strong>{r.clinic_name}</strong> },
              { key: 'plan_name', header: 'Plan' },
              { key: 'billing_interval', header: 'Cycle' },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'current_period_end', header: 'Period End', render: (r) => formatDateIN(r.current_period_end) },
            ]}
          />
        );

      case 'plans':
        return (
          <div className="kpiGrid">
            {(data || []).map((pl) => (
              <Card key={pl.id} className="stackSm">
                <StatusBadge status={pl.code} tone="mint" />
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{pl.name}</h2>
                <div className="tabularNums" style={{ fontSize: '1.4rem', fontWeight: 800 }}>{formatINR(pl.monthly_price_inr)}/mo</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                  Annual: {formatINR(pl.annual_price_inr)} • Branches: {pl.max_branches} • Doctors: {pl.max_doctors}
                </div>
                {pl.code !== 'TRIAL' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const nextMonthly = window.prompt(`Update monthly price (INR) for ${pl.name}:`, String(pl.monthly_price_inr));
                      if (nextMonthly === null) return;
                      const num = Number(nextMonthly);
                      if (Number.isNaN(num) || num < 0) { notify('Enter a valid non-negative INR price', 'error'); return; }
                      await api.put(`/admin/plans/${pl.id}`, { monthly_price_inr: num });
                      notify(`${pl.name} monthly pricing updated`, 'success');
                      load();
                    }}
                  >
                    Edit Monthly Price
                  </Button>
                )}
              </Card>
            ))}
          </div>
        );

      case 'payments':
        return (
          <DataTable
            rows={data || []}
            columns={[
              { key: 'clinic_name', header: 'Clinic' },
              { key: 'plan_name', header: 'Plan' },
              { key: 'total_amount_inr', header: 'Total (incl GST)', render: (r) => formatINR(r.total_amount_inr) },
              { key: 'razorpay_order_id', header: 'Order ID' },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        );

      case 'commissions':
        return (
          <div className="kpiGrid">
            <Card><div className="kpiLabel">Marketplace GMV</div><div className="kpiValue">{formatINR(data?.gmv_inr)}</div></Card>
            <Card><div className="kpiLabel">15% Platform Commission</div><div className="kpiValue">{formatINR(data?.commission_inr)}</div></Card>
            <Card><div className="kpiLabel">Total Home Visits</div><div className="kpiValue">{data?.total_bookings}</div></Card>
            <Card><div className="kpiLabel">Approved Providers</div><div className="kpiValue">{data?.active_providers}</div></Card>
          </div>
        );

      case 'settlements':
        return (
          <DataTable
            rows={data || []}
            columns={[
              { key: 'booking_ref', header: 'Visit Ref' },
              { key: 'provider_name', header: 'Provider' },
              { key: 'provider_payout', header: 'Net Payout', render: (r) => formatINR(r.provider_payout) },
              { key: 'platform_commission', header: '15% Fee', render: (r) => formatINR(r.platform_commission) },
              { key: 'status', header: 'Visit', render: (r) => <StatusBadge status={r.status || 'REQUESTED'} /> },
              { key: 'settlement_status', header: 'Settlement', render: (r) => <StatusBadge status={r.settlement_status} /> },
              {
                key: 'actions',
                header: 'Action',
                render: (r) => r.settlement_status === 'SETTLED' ? (
                  <span>Disbursed</span>
                ) : r.status === 'COMPLETED' ? (
                  <Button size="sm" variant="primary" onClick={async () => { await api.post(`/admin/settlements/${r.id}/disburse`, {}); notify('Payout disbursed', 'success'); load(); }}>
                    Disburse T+1
                  </Button>
                ) : (
                  <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>Awaiting Completion</span>
                ),
              },
            ]}
          />
        );

      case 'refunds':
        return (
          <DataTable
            rows={data?.home_care_refunds || []}
            emptyTitle="No pending refunds"
            columns={[
              { key: 'booking_ref', header: 'Ref' },
              { key: 'patient_name', header: 'Patient' },
              { key: 'amount', header: 'Amount', render: (r) => formatINR(r.amount) },
              { key: 'refund_status', header: 'Status', render: (r) => <StatusBadge status={r.refund_status} /> },
              {
                key: 'actions',
                header: 'Action',
                render: (r) => r.refund_status !== 'REFUNDED' && (
                  <Button size="sm" variant="primary" onClick={async () => { await api.post(`/admin/refunds/${r.id}/process`, {}); notify('Refund processed', 'success'); load(); }}>
                    Mark Refunded
                  </Button>
                ),
              },
            ]}
          />
        );

      case 'support':
        return (
          <DataTable
            rows={data || []}
            columns={[
              { key: 'ticket_ref', header: 'Ticket' },
              { key: 'subject', header: 'Subject' },
              { key: 'role', header: 'Role' },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              {
                key: 'actions',
                header: 'Resolve',
                render: (r) => r.status !== 'CLOSED' && (
                  <Button size="sm" variant="secondary" onClick={async () => { await api.patch(`/admin/support-tickets/${r.id}`, { status: 'CLOSED', admin_reply: 'Resolved by Platform Ops' }); notify('Ticket closed', 'success'); load(); }}>
                    Close Ticket
                  </Button>
                ),
              },
            ]}
          />
        );

      case 'notifications':
        return (
          <div className="stackLg">
            <Card>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Send Platform Notification Broadcast</h2>
              <form
                className="stackMd"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await api.post('/admin/notifications/broadcast', broadcast);
                  notify(`Broadcast sent to ${res.sent_count} users`, 'success');
                  setBroadcast({ title: '', body: '', role: '' });
                  load();
                }}
              >
                <div className="grid2">
                  <InputField label="Notification Title" required value={broadcast.title} onChange={(e) => setBroadcast({ ...broadcast, title: e.target.value })} />
                  <InputField label="Target Role (Optional)" value={broadcast.role} onChange={(e) => setBroadcast({ ...broadcast, role: e.target.value })} placeholder="CLINIC_OWNER / PATIENT / empty for all" />
                </div>
                <TextareaField label="Message Body" required value={broadcast.body} onChange={(e) => setBroadcast({ ...broadcast, body: e.target.value })} />
                <Button type="submit" variant="primary">Send Broadcast</Button>
              </form>
            </Card>
          </div>
        );

      case 'integrations':
        return (
          <div className="grid2">
            {(data || []).map((integ) => (
              <Card key={integ.id} compact className="stackSm">
                <div className="rowBetween">
                  <strong>{integ.name}</strong>
                  <StatusBadge status={integ.is_active ? 'ACTIVE' : 'DISABLED'} tone={integ.is_active ? 'success' : 'error'} />
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                  Category: {integ.category} • Secret: <code>{integ.masked_key}</code>
                </div>
                <div className="rowWrap">
                  <Button size="sm" variant={integ.is_active ? 'danger' : 'primary'} onClick={async () => { await api.post(`/admin/integrations/${integ.id}/toggle`, {}); notify('Integration toggled', 'success'); load(); }}>
                    {integ.is_active ? 'Kill-Switch Disable' : 'Enable'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={async () => { await api.post(`/admin/integrations/${integ.id}/sync`, {}); notify('Ping healthy', 'success'); load(); }}>
                    Live Ping
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        );

      case 'feature-flags':
        return (
          <div className="stackSm">
            {(data || []).map((f) => (
              <Card key={f.key} compact>
                <div className="rowBetween">
                  <div>
                    <strong>{f.name}</strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{f.description}</div>
                  </div>
                  <Button
                    size="sm"
                    variant={f.is_enabled ? 'primary' : 'outline'}
                    onClick={async () => {
                      await api.patch(`/admin/feature-flags/${f.key}`, { is_enabled: !f.is_enabled });
                      notify(`${f.key} updated`, 'success');
                      load();
                    }}
                  >
                    {f.is_enabled ? 'Enabled (100%)' : 'Disabled'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        );

      case 'audit-logs':
        return (
          <DataTable
            rows={data || []}
            searchPlaceholder="Search audit logs..."
            columns={[
              { key: 'action', header: 'Action', render: (r) => <StatusBadge status={r.action} /> },
              { key: 'actor_name', header: 'Actor' },
              { key: 'resource_type', header: 'Resource' },
              { key: 'ip_address', header: 'IP' },
              { key: 'created_at', header: 'Timestamp', render: (r) => formatDateIN(r.created_at) },
            ]}
          />
        );

      case 'security':
        return (
          <div className="stackMd">
            <div className="kpiGrid">
              <Card><div className="kpiLabel">Revoked JWTs</div><div className="kpiValue">{data?.revoked_tokens_count}</div></Card>
              <Card><div className="kpiLabel">Suspended Users</div><div className="kpiValue">{data?.suspended_accounts_count}</div></Card>
              <Card><div className="kpiLabel">Transport Security</div><div className="kpiValue" style={{ fontSize: '1.1rem' }}>{data?.tls_policy}</div></Card>
              <Card><div className="kpiLabel">Storage Encryption</div><div className="kpiValue" style={{ fontSize: '1.1rem' }}>{data?.encryption_at_rest}</div></Card>
            </div>
            <DataTable
              rows={data?.security_events || []}
              columns={[
                { key: 'action', header: 'Security Event', render: (r) => <StatusBadge status={r.action} /> },
                { key: 'actor_name', header: 'Actor' },
                { key: 'ip_address', header: 'IP' },
                { key: 'created_at', header: 'Date', render: (r) => formatDateIN(r.created_at) },
              ]}
            />
          </div>
        );

      case 'system-health':
        return (
          <div className="kpiGrid">
            <Card><div className="kpiLabel">API Status</div><div className="kpiValue">{data?.status}</div></Card>
            <Card><div className="kpiLabel">Database</div><div className="kpiValue" style={{ fontSize: '1.1rem' }}>{data?.database}</div></Card>
            <Card><div className="kpiLabel">Active Clinics</div><div className="kpiValue">{data?.clinics_count}</div></Card>
            <Card><div className="kpiLabel">Process Uptime</div><div className="kpiValue">{data?.uptime_seconds}s</div></Card>
          </div>
        );

      case 'settings':
        return (
          <Card>
            <form
              className="stackMd"
              onSubmit={async (e) => {
                e.preventDefault();
                await api.put('/admin/settings', data);
                notify('Platform settings saved', 'success');
              }}
            >
              <div className="grid2">
                <InputField label="Platform Name" value={data?.platform_name} onChange={(e) => setData({ ...data, platform_name: e.target.value })} />
                <InputField label="Support Email" value={data?.support_email} onChange={(e) => setData({ ...data, support_email: e.target.value })} />
                <InputField label="GST Rate (%)" type="number" value={data?.default_gst_pct} onChange={(e) => setData({ ...data, default_gst_pct: Number(e.target.value) })} />
                <InputField label="Marketplace Commission (%)" type="number" value={data?.marketplace_commission_pct} onChange={(e) => setData({ ...data, marketplace_commission_pct: Number(e.target.value) })} />
              </div>
              <Button type="submit" variant="primary">Save Platform Settings</Button>
            </form>
          </Card>
        );

      case 'profile':
        return (
          <div className="grid2">
            <Card className="stackSm">
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Administrator Identity</h2>
              <div><strong>Name:</strong> {user?.full_name}</div>
              <div><strong>Email:</strong> {user?.email}</div>
              <div><strong>Role:</strong> {user?.role}</div>
            </Card>
            <Card>
              <form
                className="stackMd"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await api.post('/auth/change-password', pwd);
                  notify('Password updated', 'success');
                  setPwd({ current_password: '', new_password: '' });
                }}
              >
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Account Security</h2>
                <PasswordField label="Current Password" value={pwd.current_password} onChange={(e) => setPwd({ ...pwd, current_password: e.target.value })} required />
                <PasswordField label="New Password" value={pwd.new_password} onChange={(e) => setPwd({ ...pwd, new_password: e.target.value })} showStrength required />
                <Button type="submit" variant="primary">Update Password</Button>
              </form>
            </Card>
          </div>
        );

      default:
        return <Card>Select an operations module from the sidebar.</Card>;
    }
  };

  return (
    <AdminShell pageTitle={title} breadcrumbs={[{ label: title }]}>
      {renderSection()}
      <ModalDialog
        open={Boolean(editingRole)}
        onClose={() => setEditingRole(null)}
        title={editingRole ? `Edit Permissions — ${editingRole.name}` : 'Edit Role Permissions'}
        footer={
          editingRole && (
            <>
              <Button variant="outline" onClick={() => setEditingRole(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await api.put(`/admin/roles/${editingRole.id}/permissions`, { permission_ids: selectedPermIds });
                    notify('Role permissions updated', 'success');
                    setEditingRole(null);
                    load();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Save Permissions
              </Button>
            </>
          )
        }
      >
        <div className="stackSm" style={{ maxHeight: 360, overflowY: 'auto' }}>
          {(data?.permissions || []).map((perm) => {
            const checked = selectedPermIds.includes(perm.id);
            return (
              <label key={perm.id} className="rowWrap" style={{ gap: 8, fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    if (e.target.checked) setSelectedPermIds((p) => [...p, perm.id]);
                    else setSelectedPermIds((p) => p.filter((x) => x !== perm.id));
                  }}
                />
                <span><strong>{perm.code}</strong> — {perm.description}</span>
              </label>
            );
          })}
        </div>
      </ModalDialog>
    </AdminShell>
  );
}
