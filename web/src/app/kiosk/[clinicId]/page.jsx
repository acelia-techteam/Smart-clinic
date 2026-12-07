'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, QrCode, RefreshCw, Stethoscope, Ticket, UserPlus } from 'lucide-react';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function LobbyKioskPage() {
  const params = useParams();
  const clinicId = params.clinicId;
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('walkin');
  const [form, setForm] = useState({
    booking_ref: '',
    full_name: '',
    phone_number: '',
    doctor_id: '',
    chief_complaint: '',
  });
  const [issuedTicket, setIssuedTicket] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/kiosk/${clinicId}`);
      setData(res);
      setForm((f) => ({ ...f, doctor_id: f.doctor_id || res.doctors?.[0]?.id || '' }));
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [clinicId, notify]);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const submitKiosk = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = mode === 'booked'
        ? { booking_ref: form.booking_ref, phone_number: form.phone_number }
        : {
            full_name: form.full_name,
            phone_number: form.phone_number,
            doctor_id: form.doctor_id,
            chief_complaint: form.chief_complaint,
          };
      const res = await api.post(`/kiosk/${clinicId}/checkin`, payload);
      setIssuedTicket(res);
      notify(`Token ${res.token_number} generated!`, 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="container" style={{ padding: 48 }}>Loading Lobby Self Check-In Kiosk...</div>;
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-bg)', padding: '24px 16px' }}>
      <main className="container stackLg" style={{ maxWidth: 1080 }}>
        <header className="rowBetween" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 16, padding: '16px 24px' }}>
          <div className="rowWrap" style={{ gap: 12 }}>
            <span style={{ width: 42, height: 42, borderRadius: 12, background: 'var(--color-primary)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
              <QrCode size={22} />
            </span>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 800 }}>{data?.clinic?.name || 'Clinic Lobby Kiosk'}</h1>
              <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                Self-Service Patient Check-In & Live Waiting Room Board • {data?.clinic?.city}
              </div>
            </div>
          </div>
          <div className="rowWrap">
            <Button size="sm" variant="outline" onClick={load}><RefreshCw size={14} /> Refresh Board</Button>
            <Link href="/"><Button size="sm" variant="ghost">Exit Kiosk</Button></Link>
          </div>
        </header>

        {issuedTicket ? (
          <Card className="stackMd" style={{ textAlign: 'center', padding: 40, borderColor: 'var(--color-primary)' }}>
            <CheckCircle2 size={44} color="var(--color-success)" style={{ margin: '0 auto' }} />
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>CHECK-IN CONFIRMED</div>
            <div className="tabularNums" style={{ fontSize: '4rem', fontWeight: 800, color: 'var(--color-primary)', lineHeight: 1 }}>
              {issuedTicket.token_number}
            </div>
            <div style={{ fontSize: '1rem', color: 'var(--color-text-secondary)' }}>
              Please have a seat in the lobby waiting area. Your estimated wait is ~{issuedTicket.estimated_wait_minutes || 15} mins.
            </div>
            <div>
              <Button variant="primary" size="lg" onClick={() => { setIssuedTicket(null); setForm({ ...form, booking_ref: '', full_name: '', phone_number: '', chief_complaint: '' }); }}>
                Done — Next Patient
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid2" style={{ alignItems: 'start' }}>
            <Card className="stackMd">
              <div className="rowWrap">
                <Button variant={mode === 'walkin' ? 'primary' : 'outline'} size="sm" onClick={() => setMode('walkin')}>
                  <UserPlus size={15} /> Walk-In Registration
                </Button>
                <Button variant={mode === 'booked' ? 'primary' : 'outline'} size="sm" onClick={() => setMode('booked')}>
                  <Ticket size={15} /> Check In with Booking Ref
                </Button>
              </div>

              <form onSubmit={submitKiosk} className="stackMd">
                {mode === 'booked' ? (
                  <>
                    <InputField
                      label="Booking Reference Code"
                      placeholder="e.g. APT-2026-1002"
                      value={form.booking_ref}
                      onChange={(e) => setForm({ ...form, booking_ref: e.target.value })}
                    />
                    <InputField
                      label="Registered Mobile Number (optional if Ref entered)"
                      placeholder="9876543210"
                      value={form.phone_number}
                      onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                    />
                  </>
                ) : (
                  <>
                    <InputField label="Patient Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                    <InputField label="10-Digit Mobile Number" required value={form.phone_number} onChange={(e) => setForm({ ...form, phone_number: e.target.value })} />
                    <SelectField
                      label="Select Doctor"
                      value={form.doctor_id}
                      onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}
                      options={(data?.doctors || []).map((d) => ({ value: d.id, label: `${d.full_name} (${d.specialty})` }))}
                    />
                    <InputField label="Reason for Visit" placeholder="e.g. Fever, Follow-up" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} />
                  </>
                )}
                <Button type="submit" variant="primary" size="lg" loading={submitting} fullWidth>
                  Generate Queue Token
                </Button>
              </form>
            </Card>

            <Card className="stackMd">
              <div className="rowBetween">
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Live Doctor Waiting Board</h2>
                <StatusBadge status="AUTO-REFRESH 15S" tone="mint" />
              </div>
              <div className="stackSm">
                {(data?.live_queue || []).length === 0 ? (
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>No patients currently waiting in today&apos;s session.</p>
                ) : (data.live_queue || []).map((q, idx) => (
                  <div key={idx} className="rowBetween" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-border)' }}>
                    <div className="rowWrap" style={{ gap: 10 }}>
                      <strong className="tabularNums" style={{ fontSize: '1.1rem', color: 'var(--color-primary-dark)' }}>{q.token_number}</strong>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{q.patient_name_masked}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}><Stethoscope size={11} style={{ display: 'inline' }} /> {q.doctor_name}</div>
                      </div>
                    </div>
                    <StatusBadge status={q.queue_status} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
