'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Building2, Clock, Radio, RefreshCw, Stethoscope, Users } from 'lucide-react';
import { io } from 'socket.io-client';
import { PortalShell } from '@/components/shell/PortalShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

const BRANCH_NAV_GROUPS = [
  {
    title: 'Branch Operations',
    items: [
      { label: 'Branch Overview', href: '/branch-admin', exact: true, icon: <Building2 size={17} /> },
      { label: 'Live Queue', href: '#queue', icon: <Radio size={17} /> },
      { label: 'Branch Doctors', href: '#doctors', icon: <Stethoscope size={17} /> },
      { label: 'Branch Staff', href: '#staff', icon: <Users size={17} /> },
    ],
  },
];

export default function BranchAdminDashboardPage() {
  const { notify, activeClinicId } = useApp();
  const [overview, setOverview] = useState(null);
  const [queueData, setQueueData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [ov, q] = await Promise.all([
        api.get('/branch/overview'),
        api.get('/clinic/queue/live'),
      ]);
      setOverview(ov);
      setQueueData(q);
    } catch (err) {
      setLoadError(err.message);
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = token
      ? io(api.socketBase, { transports: ['websocket', 'polling'], auth: { token } })
      : null;
    if (socket) {
      socket.on('connect', () => {
        socket.emit('join:clinic', { clinicId: activeClinicId || 'cln_careplus' });
      });
      socket.on('queue:updated', load);
    }
    return () => {
      clearInterval(timer);
      socket?.disconnect();
    };
  }, [load, activeClinicId]);

  const callNext = async (entryId) => {
    try {
      await api.post(`/clinic/queue/entries/${entryId}/call-next`, {});
      notify('Patient called to consultation room', 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <PortalShell
      portalName="Branch Admin"
      allowedRoles={['BRANCH_ADMIN', 'CLINIC_OWNER', 'SUPER_ADMIN']}
      navGroups={BRANCH_NAV_GROUPS}
      pageTitle={overview?.branch?.name ? `${overview.branch.name} — Branch Operations` : 'Branch Admin Operations'}
      breadcrumbs={[{ label: 'Branch Operations' }]}
      contextualActions={
        <Button size="sm" variant="outline" onClick={load}><RefreshCw size={14} /> Refresh</Button>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          {loadError && (
            <Card style={{ borderColor: 'var(--color-error)', background: '#FEF2F2' }}>
              <strong style={{ color: 'var(--color-error)' }}>{loadError}</strong>
            </Card>
          )}
          <div className="kpiGrid">
            <KpiCard label="Waiting in Branch Queue" value={(queueData?.entries || []).filter((e) => e.queue_status === 'WAITING').length} icon={<Users size={18} />} />
            <KpiCard label="Today Appointments" value={overview?.today_appointments?.length || 0} icon={<Clock size={18} />} />
            <KpiCard label="Assigned Doctors" value={overview?.doctors?.length || 0} icon={<Stethoscope size={18} />} />
            <KpiCard label="Inventory Alerts" value={overview?.inventory_alerts || 0} meta={overview?.branch?.city} icon={<Building2 size={18} />} />
          </div>

          <section id="queue" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Active Branch Queue</h2>
            <DataTable
              rows={queueData?.entries || []}
              columns={[
                { key: 'token_number', header: 'Token', render: (r) => <strong>{r.token_number}</strong> },
                { key: 'patient_name', header: 'Patient' },
                { key: 'booking_type', header: 'Type' },
                { key: 'queue_status', header: 'Status', render: (r) => <StatusBadge status={r.queue_status} /> },
                { key: 'estimated_wait_range', header: 'Est. Wait' },
                {
                  key: 'action',
                  header: 'Action',
                  render: (r) => r.queue_status === 'WAITING' ? (
                    <Button size="sm" variant="primary" onClick={() => callNext(r.id)}>Call Next</Button>
                  ) : <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.journey_stage}</span>,
                },
              ]}
            />
          </section>

          <section id="appointments" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Today&apos;s Branch Appointments</h2>
            <DataTable
              rows={overview?.today_appointments || []}
              columns={[
                { key: 'booking_ref', header: 'Ref', render: (r) => <strong>{r.booking_ref}</strong> },
                { key: 'patient_name', header: 'Patient' },
                { key: 'doctor_name', header: 'Doctor' },
                { key: 'appointment_time', header: 'Time', render: (r) => r.appointment_time || 'Walk-in / Live' },
                { key: 'token_number', header: 'Token', render: (r) => r.token_number || '--' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
          </section>

          <section id="doctors" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Doctors Assigned to Branch</h2>
            <div className="grid2">
              {(overview?.doctors || []).map((d) => (
                <Card key={d.id} compact className="stackSm">
                  <div className="rowBetween">
                    <strong>{d.full_name}</strong>
                    <StatusBadge status={d.verification_status} tone="mint" />
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    {d.specialty} • {d.qualification} • {d.experience_years} yrs exp
                  </div>
                </Card>
              ))}
            </div>
          </section>

          <section id="staff" className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Branch Staff Roster</h2>
            <div className="grid2">
              {(overview?.staff || []).map((s) => (
                <Card key={s.id} compact className="rowBetween">
                  <div>
                    <strong>{s.full_name}</strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{s.phone_number}</div>
                  </div>
                  <StatusBadge status={s.role_name} tone="mint" />
                </Card>
              ))}
            </div>
          </section>
        </div>
      )}
    </PortalShell>
  );
}
