'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Video } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { EmptyState, SkeletonLoader, StatusBadge, Tabs } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function PatientAppointmentsPage() {
  const { user, notify } = useApp();
  const [filter, setFilter] = useState('UPCOMING');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [resched, setResched] = useState(null);
  const [reschedForm, setReschedForm] = useState({ appointment_date: '', appointment_time: '11:30' });

  const load = (f = filter) => {
    if (!api.getStored(api.keys.ACCESS_TOKEN)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api.get(`/patient/appointments?filter=${f}`)
      .then((d) => setRows(d || []))
      .catch((err) => notify(err.message, 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(filter); }, [filter, user]);

  return (
    <PatientShell pageTitle="My Appointments" breadcrumbs={[{ label: 'Appointments' }]}>
      <div className="stackLg">
        <Tabs
          activeKey={filter}
          onChange={setFilter}
          tabs={[
            { key: 'UPCOMING', label: 'Upcoming' },
            { key: 'COMPLETED', label: 'Completed' },
            { key: 'CANCELLED', label: 'Cancelled' },
          ]}
        />

        {loading ? <SkeletonLoader rows={4} /> : rows.length === 0 ? (
          <EmptyState
            title={`No ${filter.toLowerCase()} appointments`}
            description="Book a fixed clinic slot, join a live queue, or schedule a video teleconsultation."
            action={<Link href="/doctors"><Button variant="primary" pill>Browse Doctors</Button></Link>}
          />
        ) : (
          <div className="stackMd">
            {rows.map((a) => (
              <Card key={a.id} className="rowBetween">
                <div className="stackSm">
                  <div className="rowWrap">
                    <strong>{a.booking_ref}</strong>
                    <StatusBadge status={a.status} />
                    {a.token_number && <StatusBadge status={`Token ${a.token_number}`} tone="mint" />}
                  </div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{a.doctor_name} ({a.specialty})</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    <Calendar size={14} /> {a.appointment_date} {a.appointment_time || 'Live Queue'} • {a.clinic_name} ({a.branch_name})
                  </div>
                </div>

                <div className="rowWrap">
                  {a.teleconsult_room_code && a.status !== 'CANCELLED' && (
                    <Link href={`/patient/teleconsultation/${a.teleconsult_room_code}`}>
                      <Button size="sm" variant="primary"><Video size={14} /> Join Video</Button>
                    </Link>
                  )}
                  {a.token_number && !['COMPLETED', 'CANCELLED'].includes(a.status) && (
                    <Link href="/patient/queue"><Button size="sm" variant="secondary">Track Queue</Button></Link>
                  )}
                  {['CONFIRMED', 'BOOKED'].includes(a.status) && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { setResched(a); setReschedForm({ appointment_date: a.appointment_date, appointment_time: a.appointment_time || '11:30' }); }}>
                        Reschedule
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await api.post(`/patient/appointments/${a.id}/cancel`, { reason: 'Patient cancelled via web app' });
                            notify('Appointment cancelled', 'info');
                          } catch (e) {
                            notify(e.message, 'error');
                          }
                          load();
                        }}
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <ModalDialog
        open={Boolean(resched)}
        onClose={() => setResched(null)}
        title={`Reschedule ${resched?.booking_ref || ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setResched(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await api.post(`/patient/appointments/${resched.id}/reschedule`, reschedForm);
                  notify('Appointment rescheduled', 'success');
                  setResched(null);
                  load();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Confirm New Slot
            </Button>
          </>
        }
      >
        <div className="stackMd">
          <InputField label="New Date" type="date" value={reschedForm.appointment_date} onChange={(e) => setReschedForm({ ...reschedForm, appointment_date: e.target.value })} />
          <InputField label="New Time" type="time" value={reschedForm.appointment_time} onChange={(e) => setReschedForm({ ...reschedForm, appointment_time: e.target.value })} />
        </div>
      </ModalDialog>
    </PatientShell>
  );
}
