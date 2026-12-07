'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { HelpCircle, Inbox, MessageSquare, RefreshCw, ShieldCheck } from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';
import { Button, Card, KpiCard, SelectField, TextareaField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN } from '@/lib/i18n';

const SUPPORT_NAV = [
  {
    title: 'Support Desk',
    items: [
      { label: 'Tickets & SLA', href: '/support-admin', exact: true, icon: <HelpCircle size={17} /> },
      { label: 'Demo & Onboarding Help', href: '#inquiries', icon: <Inbox size={17} /> },
    ],
  },
];

export default function SupportAdminDashboardPage() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyForm, setReplyForm] = useState({ status: 'RESOLVED', admin_reply: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.get('/support-admin/tickets'));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const updateTicket = async (id, payload) => {
    try {
      await api.patch(`/support-admin/tickets/${id}`, payload);
      notify(`Ticket status updated to ${payload.status}`, 'success');
      setReplyTarget(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <PortalShell
      portalName="Support Admin"
      allowedRoles={['SUPPORT_ADMIN', 'SUPER_ADMIN']}
      navGroups={SUPPORT_NAV}
      isAdminTheme
      pageTitle="Customer Support & Onboarding Helpdesk"
      breadcrumbs={[{ label: 'Support Desk' }]}
      contextualActions={
        <Button size="sm" variant="outline" onClick={load}><RefreshCw size={14} /> Refresh</Button>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="Total Clinic Tickets" value={data?.tickets?.length || 0} icon={<MessageSquare size={18} />} />
            <KpiCard label="Open Tickets" value={(data?.tickets || []).filter((t) => t.status === 'OPEN').length} icon={<HelpCircle size={18} />} />
            <KpiCard label="Demo & Contact Inquiries" value={data?.inquiries?.length || 0} icon={<Inbox size={18} />} />
            <KpiCard label="PHI Access Policy" value="Restricted" meta="Zero-PHI Troubleshooting Mode" icon={<ShieldCheck size={18} />} />
          </div>

          <Card className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Clinic Support Tickets</h2>
            <DataTable
              rows={data?.tickets || []}
              columns={[
                { key: 'ticket_ref', header: 'Ticket', render: (r) => <strong>{r.ticket_ref}</strong> },
                { key: 'user_name', header: 'Requester', render: (r) => r.user_name || r.user_email || 'Clinic User' },
                { key: 'subject', header: 'Subject' },
                { key: 'priority', header: 'Priority', render: (r) => <StatusBadge status={r.priority || 'MEDIUM'} /> },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: 'action',
                  header: 'Action',
                  render: (r) => r.status !== 'RESOLVED' && r.status !== 'CLOSED' ? (
                    <div className="rowWrap">
                      {r.status === 'OPEN' && <Button size="sm" variant="outline" onClick={() => updateTicket(r.id, { status: 'IN_PROGRESS' })}>Assign Me</Button>}
                      <Button size="sm" variant="primary" onClick={() => { setReplyTarget(r); setReplyForm({ status: 'RESOLVED', admin_reply: r.admin_reply || '' }); }}>
                        Reply & Resolve
                      </Button>
                    </div>
                  ) : formatDateIN(r.updated_at || r.created_at),
                },
              ]}
            />
          </Card>

          <section id="inquiries" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Recent Public Demo & Contact Leads</h2>
            <DataTable
              rows={data?.inquiries || []}
              columns={[
                { key: 'inquiry_type', header: 'Type', render: (r) => <StatusBadge status={r.inquiry_type} tone="mint" /> },
                { key: 'full_name', header: 'Contact Name' },
                { key: 'clinic_name', header: 'Clinic' },
                { key: 'email', header: 'Email' },
                { key: 'created_at', header: 'Received', render: (r) => formatDateIN(r.created_at) },
              ]}
            />
          </section>

          <ModalDialog
            open={Boolean(replyTarget)}
            onClose={() => setReplyTarget(null)}
            title={replyTarget ? `Respond to ${replyTarget.ticket_ref}` : 'Respond'}
          >
            {replyTarget && (
              <form
                className="stackMd"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateTicket(replyTarget.id, replyForm);
                }}
              >
                <div style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
                  <strong>{replyTarget.subject}:</strong> {replyTarget.description}
                </div>
                <SelectField
                  label="Target Status"
                  value={replyForm.status}
                  onChange={(e) => setReplyForm({ ...replyForm, status: e.target.value })}
                  options={[
                    { value: 'IN_PROGRESS', label: 'In Progress' },
                    { value: 'WAITING_USER', label: 'Waiting on User' },
                    { value: 'RESOLVED', label: 'Resolved' },
                    { value: 'CLOSED', label: 'Closed' },
                  ]}
                />
                <TextareaField label="Support Response" required rows={3} value={replyForm.admin_reply} onChange={(e) => setReplyForm({ ...replyForm, admin_reply: e.target.value })} placeholder="Verified configuration / provided resolution..." />
                <Button type="submit" variant="primary">Save Response</Button>
              </form>
            )}
          </ModalDialog>
        </div>
      )}
    </PortalShell>
  );
}
