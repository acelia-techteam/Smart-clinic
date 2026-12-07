'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { AlertTriangle, PauseCircle, PlayCircle, Radio, ShieldAlert } from 'lucide-react';
import { ReceptionistShell } from '@/components/portals/ReceptionistShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function ReceptionistLiveQueuePage() {
  const { activeClinicId, notify } = useApp();
  const [doctors, setDoctors] = useState([]);
  const [doctorId, setDoctorId] = useState('');
  const [queueData, setQueueData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [priorityModal, setPriorityModal] = useState(null);
  const [priorityReason, setPriorityReason] = useState('');
  const [delayModal, setDelayModal] = useState(false);
  const [delayForm, setDelayForm] = useState({ delay_minutes: 15, reason: 'Emergency procedure in cabin' });

  const loadQueue = useCallback(async (docId = doctorId) => {
    setLoading(true);
    try {
      const q = await api.get(`/clinic/queue/live${docId ? `?doctor_id=${docId}` : ''}`);
      setQueueData(q);
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    if (activeClinicId) {
      api.get('/clinic/dashboard/receptionist').then((dash) => {
        const docs = dash?.doctors || [];
        setDoctors(docs);
        const activeDoc = docs.find((d) => d.current_token || d.waiting_count > 0) || docs[0];
        if (activeDoc?.id && !doctorId) setDoctorId(activeDoc.id);
      }).catch(() => {});
    }
  }, [activeClinicId]);

  useEffect(() => {
    loadQueue(doctorId);
    const timer = setInterval(() => loadQueue(doctorId), 15000);
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = token ? io(api.socketBase, { transports: ['websocket', 'polling'], auth: { token } }) : null;
    if (socket) {
      socket.on('connect', () => {
        socket.emit('join:clinic', { clinicId: activeClinicId || 'cln_careplus', doctorId });
      });
      socket.on('queue:updated', () => loadQueue(doctorId));
    }
    return () => {
      clearInterval(timer);
      socket?.disconnect();
    };
  }, [activeClinicId, doctorId, loadQueue]);

  const callNext = async () => {
    try {
      const res = await api.post('/clinic/queue/call-next', { session_id: queueData?.session?.id, doctor_id: doctorId });
      notify(`Called Token ${res.token_number}`, 'success');
      loadQueue();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const togglePause = async () => {
    const sess = queueData?.session;
    if (!sess) return;
    if (sess.is_paused) {
      await api.post(`/clinic/queue/sessions/${sess.id}/resume`, {});
      notify('Queue resumed', 'success');
    } else {
      await api.post(`/clinic/queue/sessions/${sess.id}/pause`, { reason: 'Temporary OPD break' });
      notify('Queue paused — patient timers frozen', 'warning');
    }
    loadQueue();
  };

  const sess = queueData?.session;
  const entries = queueData?.entries || [];

  return (
    <ReceptionistShell
      pageTitle="Live Queue Desk"
      breadcrumbs={[{ label: 'Live Queue' }]}
      contextualActions={
        <div className="rowWrap">
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const res = await api.post('/clinic/queue/process-grace-period', {});
              notify(`Grace sweep finished (${res.marked_no_show} marked no-show)`, 'info');
              loadQueue();
            }}
          >
            Grace Sweep
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDelayModal(true)}><AlertTriangle size={15} /> Delay Alert</Button>
          <Button size="sm" variant={sess?.is_paused ? 'primary' : 'outline'} onClick={togglePause}>
            {sess?.is_paused ? <><PlayCircle size={15} /> Resume</> : <><PauseCircle size={15} /> Pause</>}
          </Button>
          <Button size="sm" variant="primary" onClick={callNext}><Radio size={15} /> Call Next</Button>
        </div>
      }
    >
      {loading && !queueData ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          <Card compact className="rowBetween">
            <div style={{ minWidth: 260 }}>
              <SelectField
                label="Active Doctor Queue"
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                options={doctors.map((d) => ({ value: d.id, label: `${d.full_name} (${d.waiting_count || 0} waiting)` }))}
              />
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
              Avg consultation speed: <strong>{queueData?.avg_consultation_minutes || 15} mins</strong> • Prediction confidence: <strong>{queueData?.confidence || 'MEDIUM'}</strong>
            </div>
          </Card>
          <div className="kpiGrid">
            <Card compact><div className="kpiLabel">Current Token</div><div className="kpiValue">{queueData?.active_token || 'None'}</div></Card>
            <Card compact><div className="kpiLabel">Next Token</div><div className="kpiValue">{queueData?.next_token || '—'}</div></Card>
            <Card compact><div className="kpiLabel">Waiting / Checked-In / Remote</div><div className="kpiValue">{queueData?.waiting_count} / {queueData?.checked_in_count} / {queueData?.remote_queue_count}</div></Card>
            <Card compact>
              <div className="kpiLabel">Doctor & Queue Status</div>
              <div className="rowWrap" style={{ marginTop: 6 }}>
                <StatusBadge status={sess?.is_paused ? 'QUEUE PAUSED' : 'ACTIVE'} tone={sess?.is_paused ? 'warning' : 'success'} />
                {sess?.doctor_delay_minutes > 0 && <StatusBadge status={`+${sess.doctor_delay_minutes}m DELAY`} tone="error" />}
              </div>
            </Card>
          </div>

          <DataTable
            rows={entries}
            searchPlaceholder="Filter by token or patient..."
            columns={[
              {
                key: 'token_number',
                header: 'Token',
                render: (r) => (
                  <div className="rowWrap">
                    <strong>{r.token_number}</strong>
                    {r.priority_flag === 1 && <StatusBadge status="PRIORITY" tone="error" />}
                  </div>
                ),
              },
              { key: 'patient_name', header: 'Patient', render: (r) => <div><strong>{r.patient_name}</strong><div style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>{r.patient_phone}</div></div> },
              { key: 'booking_type', header: 'Type' },
              { key: 'queue_status', header: 'Queue State', render: (r) => <StatusBadge status={r.queue_status} /> },
              { key: 'estimated_wait_range', header: 'Est. Wait' },
              {
                key: 'actions',
                header: 'Desk Actions',
                render: (r) => (
                  <div className="rowWrap">
                    {r.queue_status === 'WAITING' && (
                      <>
                        <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/hold`, {}); loadQueue(); }}>Hold</Button>
                        <Button size="sm" variant="secondary" onClick={() => setPriorityModal(r)}><ShieldAlert size={13} /> Priority</Button>
                      </>
                    )}
                    {r.queue_status === 'CALLED' && (
                      <>
                        <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/skip`, { reason: 'No response at desk' }); loadQueue(); }}>Skip</Button>
                        <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/no-show`, {}); loadQueue(); }}>No-Show</Button>
                      </>
                    )}
                    {r.queue_status === 'SKIPPED' && (
                      <>
                        <Button size="sm" variant="secondary" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/recall`, {}); loadQueue(); }}>Recall</Button>
                        <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/no-show`, {}); loadQueue(); }}>No-Show</Button>
                      </>
                    )}
                    {r.queue_status === 'ON_HOLD' && (
                      <Button size="sm" variant="primary" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/resume`, {}); loadQueue(); }}>Resume</Button>
                    )}
                    {!['COMPLETED', 'CANCELLED', 'IN_CONSULTATION'].includes(r.queue_status) && (
                      <Button size="sm" variant="ghost" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/cancel`, { reason: 'Cancelled at desk' }); loadQueue(); }}>Cancel</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      <ModalDialog
        open={Boolean(priorityModal)}
        onClose={() => setPriorityModal(null)}
        title={`Flag Priority Override (${priorityModal?.token_number || ''})`}
        footer={
          <>
            <Button variant="outline" onClick={() => setPriorityModal(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={async () => {
                try {
                  await api.post(`/clinic/queue/entries/${priorityModal.id}/priority`, { priority_flag: true, reason: priorityReason });
                  notify('Priority flagged and audited', 'success');
                  setPriorityModal(null);
                  setPriorityReason('');
                  loadQueue();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Confirm Priority
            </Button>
          </>
        }
      >
        <InputField
          label="Mandatory Clinical / Operational Reason"
          required
          value={priorityReason}
          onChange={(e) => setPriorityReason(e.target.value)}
          placeholder="e.g., Elderly dizzy patient / post-op acute discomfort"
        />
      </ModalDialog>

      <ModalDialog
        open={delayModal}
        onClose={() => setDelayModal(false)}
        title="Broadcast Doctor Delay Alert"
        footer={
          <>
            <Button variant="outline" onClick={() => setDelayModal(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                await api.post('/clinic/queue/delay-alert', { doctor_id: doctorId, ...delayForm });
                notify('Delay broadcast sent & patient departure alerts recalibrated', 'success');
                setDelayModal(false);
                loadQueue();
              }}
            >
              Broadcast Alert
            </Button>
          </>
        }
      >
        <div className="stackMd">
          <InputField label="Delay (Minutes)" type="number" value={delayForm.delay_minutes} onChange={(e) => setDelayForm({ ...delayForm, delay_minutes: Number(e.target.value) })} />
          <InputField label="Reason" value={delayForm.reason} onChange={(e) => setDelayForm({ ...delayForm, reason: e.target.value })} />
        </div>
      </ModalDialog>
    </ReceptionistShell>
  );
}
