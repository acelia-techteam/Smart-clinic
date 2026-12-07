'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { io } from 'socket.io-client';
import { AlertTriangle, PauseCircle, PlayCircle, Radio, Stethoscope } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, InputField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function DoctorQueuePage() {
  const { activeClinicId, notify } = useApp();
  const [queueData, setQueueData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [delayModal, setDelayModal] = useState(false);
  const [delayForm, setDelayForm] = useState({ delay_minutes: 15, reason: 'Emergency procedure in cabin' });

  const load = useCallback(() => {
    setLoading(true);
    api.get('/clinic/queue/live').then(setQueueData).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = token ? io(api.socketBase, { transports: ['websocket', 'polling'], auth: { token } }) : null;
    if (socket) {
      socket.on('connect', () => {
        socket.emit('join:clinic', { clinicId: activeClinicId || 'cln_careplus', doctorId: queueData?.doctor?.id });
      });
      socket.on('queue:updated', load);
    }
    return () => {
      clearInterval(timer);
      socket?.disconnect();
    };
  }, [activeClinicId, load]);

  const sess = queueData?.session;

  return (
    <DoctorShell
      pageTitle="Doctor Patient Queue"
      breadcrumbs={[{ label: 'Queue' }]}
      contextualActions={
        <div className="rowWrap">
          <Button size="sm" variant="outline" onClick={() => setDelayModal(true)}>
            <AlertTriangle size={15} /> Delay Alert
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              if (!sess) return;
              if (sess.is_paused) await api.post(`/clinic/queue/sessions/${sess.id}/resume`, {});
              else await api.post(`/clinic/queue/sessions/${sess.id}/pause`, { reason: 'Doctor break' });
              load();
            }}
          >
            {sess?.is_paused ? <><PlayCircle size={15} /> Resume OPD</> : <><PauseCircle size={15} /> Pause OPD</>}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={async () => {
              try {
                const res = await api.post('/clinic/queue/call-next', { session_id: sess?.id, doctor_id: sess?.doctor_id });
                notify(`Called Token ${res.token_number}`, 'success');
                load();
              } catch (e) {
                notify(e.message, 'error');
              }
            }}
          >
            <Radio size={15} /> Call Next
          </Button>
        </div>
      }
    >
      {loading && !queueData ? <SkeletonLoader rows={5} /> : (
        <DataTable
          rows={queueData?.entries || []}
          searchPlaceholder="Search token or patient..."
          columns={[
            { key: 'token_number', header: 'Token', render: (r) => <strong>{r.token_number}</strong> },
            {
              key: 'patient_name',
              header: 'Patient & Clinical Flags',
              render: (r) => (
                <div>
                  <strong>{r.patient_name}</strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.chief_complaint}</div>
                  {r.allergies && <span style={{ fontSize: '0.74rem', color: 'var(--color-error)', fontWeight: 700 }}>Allergy: {r.allergies}</span>}
                </div>
              ),
            },
            { key: 'queue_status', header: 'Status', render: (r) => <StatusBadge status={r.queue_status} /> },
            { key: 'estimated_wait_range', header: 'ETA' },
            {
              key: 'actions',
              header: 'Clinical Actions',
              render: (r) => (
                <div className="rowWrap">
                  <Link href={`/doctor/consultations/${r.appointment_id}`}>
                    <Button size="sm" variant="primary"><Stethoscope size={14} /> Consult</Button>
                  </Link>
                  {r.queue_status === 'CALLED' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/start`, {}); load(); }}>Start</Button>
                      <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/skip`, { reason: 'No response' }); load(); }}>Skip</Button>
                    </>
                  )}
                  {r.queue_status === 'IN_CONSULTATION' && (
                    <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/complete`, {}); notify('Consultation completed', 'success'); load(); }}>Complete</Button>
                  )}
                  {r.queue_status === 'SKIPPED' && (
                    <Button size="sm" variant="outline" onClick={async () => { await api.post(`/clinic/queue/entries/${r.id}/recall`, {}); load(); }}>Recall</Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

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
                try {
                  await api.post('/clinic/queue/delay-alert', { doctor_id: queueData?.doctor?.id || sess?.doctor_id, ...delayForm });
                  notify('Delay broadcast sent to waiting patients', 'success');
                  setDelayModal(false);
                  load();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Send Delay Alert
            </Button>
          </>
        }
      >
        <div className="stackMd">
          <InputField label="Delay (Minutes)" type="number" value={delayForm.delay_minutes} onChange={(e) => setDelayForm({ ...delayForm, delay_minutes: Number(e.target.value) })} />
          <InputField label="Reason" value={delayForm.reason} onChange={(e) => setDelayForm({ ...delayForm, reason: e.target.value })} />
        </div>
      </ModalDialog>
    </DoctorShell>
  );
}
