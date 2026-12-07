'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, FileText, Radio, Stethoscope, Video } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { ErrorState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function DoctorDashboardPage() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    api.get('/clinic/dashboard/doctor').then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const entries = data?.queue?.entries || [];
  const inCabin = entries.find((e) => e.queue_status === 'IN_CONSULTATION');
  const nextCalled = entries.find((e) => e.queue_status === 'CALLED');

  return (
    <DoctorShell
      pageTitle="Clinical OPD Dashboard"
      contextualActions={
        <div className="rowWrap">
          <Link href="/doctor/queue"><Button size="sm" variant="outline">Manage Queue</Button></Link>
          <Link href="/doctor/ai-assistant"><Button size="sm" variant="secondary">AI SOAP Assistant</Button></Link>
        </div>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : err ? <ErrorState message={err} onRetry={load} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="Waiting Patients" value={data.kpis.waiting_count} icon={<Radio size={18} />} tone="warning" />
            <KpiCard label="Completed Today" value={data.kpis.completed_today} icon={<CheckCircle2 size={18} />} tone="success" />
            <KpiCard label="Avg Consult Speed" value={`${data.kpis.avg_consultation_minutes}m`} icon={<Clock size={18} />} />
            <KpiCard label="Draft Prescriptions" value={data.kpis.pending_rx_drafts} icon={<FileText size={18} />} tone="info" />
          </div>

          <div className="grid2">
            <Card style={{ borderColor: 'var(--color-primary)', background: 'var(--color-mint-tint)' }} className="stackMd">
              <div className="rowBetween">
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-primary-dark)', textTransform: 'uppercase' }}>Active Consultation</span>
                <StatusBadge status={inCabin ? 'IN CABIN' : nextCalled ? 'CALLED NEXT' : 'READY'} />
              </div>
              {inCabin || nextCalled ? (
                <>
                  <div className="rowBetween">
                    <div>
                      <div className="tabularNums" style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>
                        {(inCabin || nextCalled).token_number}
                      </div>
                      <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>{(inCabin || nextCalled).patient_name}</h2>
                      <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{(inCabin || nextCalled).chief_complaint}</p>
                    </div>
                  </div>
                  {(inCabin || nextCalled).allergies && (
                    <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--color-error-bg)', color: 'var(--color-error-text)', fontSize: '0.82rem', fontWeight: 700 }}>
                      Allergy Alert: {(inCabin || nextCalled).allergies}
                    </div>
                  )}
                  <div className="rowWrap">
                    <Link href={`/doctor/consultations/${(inCabin || nextCalled).appointment_id}`}>
                      <Button variant="primary"><Stethoscope size={16} /> Open Consultation Cockpit</Button>
                    </Link>
                    {!inCabin && nextCalled && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          await api.post(`/clinic/queue/entries/${nextCalled.id}/start`, {});
                          notify(`Started consultation for ${nextCalled.token_number}`, 'success');
                          load();
                        }}
                      >
                        Admit to Cabin
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <div className="stackSm">
                  <p style={{ color: 'var(--color-text-secondary)' }}>No patient currently inside cabin.</p>
                  <Button
                    variant="primary"
                    onClick={async () => {
                      try {
                        const res = await api.post('/clinic/queue/call-next', { session_id: data.queue.session.id, doctor_id: data.doctor.id });
                        notify(`Called Token ${res.token_number}`, 'success');
                        load();
                      } catch (e) {
                        notify(e.message, 'error');
                      }
                    }}
                  >
                    Call Next Patient
                  </Button>
                </div>
              )}
            </Card>

            <Card className="stackSm">
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Teleconsultation Waiting Room</h2>
              {(data.teleconsultation_rooms || []).length === 0 ? (
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>No pending teleconsultation sessions.</p>
              ) : (
                data.teleconsultation_rooms.map((r) => (
                  <div key={r.id} className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                    <div>
                      <strong>{r.patient_name}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>Room: {r.room_code}</div>
                    </div>
                    <Link href={`/doctor/teleconsultation/${r.room_code}`}>
                      <Button size="sm" variant="primary"><Video size={14} /> Join Video</Button>
                    </Link>
                  </div>
                ))
              )}
            </Card>
          </div>
        </div>
      )}
    </DoctorShell>
  );
}
