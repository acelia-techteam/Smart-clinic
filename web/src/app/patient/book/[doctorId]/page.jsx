'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, CreditCard, Radio, Video } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, ClinicianAvatar, InputField, SelectField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge, StepperForm } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl, getLocalDateIso, getUpcomingDateOptions } from '@/lib/clinicians';

const BOOK_STEPS = ['Visit Type', 'Date & Slot', 'Confirm & Pay', 'Confirmed'];

export default function PatientBookDoctorPage() {
  const params = useParams();
  const { notify } = useApp();
  const doctorId = params.doctorId;

  const [doctor, setDoctor] = useState(null);
  const [dependents, setDependents] = useState([]);
  const [slots, setSlots] = useState([]);
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [bookingType, setBookingType] = useState('FIXED_SLOT'); // FIXED_SLOT | LIVE_QUEUE | TELECONSULT
  const [date, setDate] = useState(() => getLocalDateIso());
  const [selectedSlot, setSelectedSlot] = useState('');
  const [dependentId, setDependentId] = useState('');
  const [complaint, setComplaint] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    Promise.all([
      api.get(`/discovery/doctors/${doctorId}`),
      api.get('/patient/dependents').catch(() => []),
    ])
      .then(([doc, deps]) => {
        setDoctor(doc);
        setDependents(deps || []);
      })
      .finally(() => setLoading(false));
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId || !date) return;
    api.get(`/discovery/slots?doctor_id=${doctorId}&date=${date}`).then((rows) => {
      setSlots(rows || []);
      const requestedSlot = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('slot') : null;
      const requestedValid = requestedSlot && (rows || []).find((s) => s.time === requestedSlot && s.is_available);
      const firstAvail = (rows || []).find((s) => s.is_available);
      setSelectedSlot(requestedValid ? requestedValid.time : (firstAvail ? firstAvail.time : ''));
    });
  }, [doctorId, date]);

  const confirmBooking = async () => {
    setSubmitting(true);
    try {
      if (bookingType === 'LIVE_QUEUE') {
        const res = await api.post('/patient/join-live', {
          clinic_id: doctor.clinic_id,
          branch_id: doctor.branch_id,
          doctor_id: doctor.id,
          dependent_id: dependentId || null,
          chief_complaint: complaint,
        });
        setResult(res);
      } else {
        const appt = await api.post('/patient/book-slot', {
          clinic_id: doctor.clinic_id,
          branch_id: doctor.branch_id,
          doctor_id: doctor.id,
          appointment_date: date,
          appointment_time: selectedSlot,
          dependent_id: dependentId || null,
          is_teleconsultation: bookingType === 'TELECONSULT',
          chief_complaint: complaint,
        });
        if (bookingType === 'TELECONSULT') {
          await api.post('/teleconsultation/rooms', { appointment_id: appt.id }).catch(() => {});
        }
        setResult({ appointment: appt });
      }
      notify('Booking confirmed!', 'success');
      setStep(3);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const fee = bookingType === 'TELECONSULT' ? doctor?.teleconsult_fee : doctor?.consultation_fee;

  return (
    <PatientShell pageTitle={doctor ? `Book with ${doctor.full_name}` : 'Book Appointment'} breadcrumbs={[{ label: 'Book' }]}>
      {loading ? <SkeletonLoader rows={4} /> : !doctor ? <Card>Doctor not found.</Card> : (
        <div className="stackLg" style={{ maxWidth: 860 }}>
          <Card compact className="rowBetween">
            <div className="rowWrap" style={{ gap: 14, alignItems: 'center', flexWrap: 'nowrap' }}>
              <ClinicianAvatar src={getClinicianAvatarUrl(doctor)} name={doctor.full_name} size={60} />
              <div>
                <div style={{ fontWeight: 800, fontSize: '1.08rem' }}>{doctor.full_name}</div>
                <div style={{ fontSize: '0.84rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>
                  {doctor.specialty} • {doctor.clinic_name}
                </div>
              </div>
            </div>
            <StatusBadge status="NMC VERIFIED" tone="success" />
          </Card>
          <StepperForm steps={BOOK_STEPS} currentStep={step} />

          {step === 0 && (
            <Card className="stackMd">
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Choose Appointment Mode</h2>
              <div className="grid3">
                {[
                  { key: 'FIXED_SLOT', title: 'Fixed Clinic Slot', desc: `Choose an exact time slot • ${formatINR(doctor.consultation_fee)}` },
                  { key: 'LIVE_QUEUE', title: 'Join Live Virtual Queue', desc: `Get atomic token & traffic departure alert • ~${doctor.estimated_wait_mins}m wait` },
                  { key: 'TELECONSULT', title: 'Video Teleconsultation', desc: `Encrypted WebRTC room • ${formatINR(doctor.teleconsult_fee)}` },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setBookingType(opt.key)}
                    style={{
                      textAlign: 'left',
                      padding: 16,
                      borderRadius: 12,
                      border: `2px solid ${bookingType === opt.key ? 'var(--color-primary)' : 'var(--color-border)'}`,
                      background: bookingType === opt.key ? 'var(--color-mint-tint)' : 'var(--color-surface)',
                      color: 'var(--color-text-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    <strong style={{ display: 'block', marginBottom: 4 }}>{opt.title}</strong>
                    <span style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{opt.desc}</span>
                  </button>
                ))}
              </div>
              <Button variant="primary" onClick={() => setStep(bookingType === 'LIVE_QUEUE' ? 2 : 1)}>Continue</Button>
            </Card>
          )}

          {step === 1 && (
            <Card className="stackMd">
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Select Date & Available Slot</h2>
              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {getUpcomingDateOptions(7).map((opt) => {
                  const active = date === opt.iso;
                  return (
                    <button
                      key={opt.iso}
                      type="button"
                      onClick={() => setDate(opt.iso)}
                      style={{
                        minWidth: 92,
                        padding: '10px 14px',
                        borderRadius: 16,
                        border: `1.5px solid ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
                        background: active ? 'var(--color-primary)' : 'var(--color-surface)',
                        color: active ? '#FFFFFF' : 'var(--color-text-primary)',
                        textAlign: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', opacity: active ? 0.9 : 0.7 }}>{opt.dayLabel}</div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{opt.dateLabel}</div>
                    </button>
                  );
                })}
              </div>
              <div style={{ maxWidth: 240 }}>
                <InputField label="Or Pick Custom Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              {slots.length === 0 ? (
                <div style={{ padding: 16, borderRadius: 12, background: 'var(--color-surface-subtle)', border: '1px solid var(--color-border)', fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  No scheduled slots on this date (doctor off-duty or weekly holiday). Please choose another day above.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8 }}>
                  {slots.map((s) => (
                    <button
                      key={s.time}
                      type="button"
                      disabled={!s.is_available}
                      onClick={() => setSelectedSlot(s.time)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: 9999,
                        border: `1.5px solid ${selectedSlot === s.time ? 'var(--color-primary)' : 'var(--color-border)'}`,
                        background: selectedSlot === s.time ? 'var(--color-primary)' : s.is_available ? 'var(--color-surface)' : 'var(--color-surface-subtle)',
                        color: selectedSlot === s.time ? '#FFFFFF' : s.is_available ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                        fontWeight: 600,
                        cursor: s.is_available ? 'pointer' : 'not-allowed',
                      }}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
              )}
              <div className="rowWrap">
                <Button variant="outline" onClick={() => setStep(0)}>Back</Button>
                <Button variant="primary" disabled={!selectedSlot} onClick={() => setStep(2)}>Review & Confirm</Button>
              </div>
            </Card>
          )}

          {step === 2 && (
            <Card className="stackMd">
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Confirm Patient & Transparent Fee Summary</h2>
              <SelectField
                label="Booking For"
                value={dependentId}
                onChange={(e) => setDependentId(e.target.value)}
                options={[
                  { value: '', label: 'Myself (Primary Patient)' },
                  ...dependents.map((d) => ({ value: d.id, label: `${d.full_name} (${d.relationship})` })),
                ]}
              />
              <InputField label="Chief Complaint / Reason for Visit" value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder="Fever, routine BP check, throat pain..." />
              <div style={{ padding: 14, borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }} className="stackSm">
                <div className="rowBetween"><span>Consultation Fee</span><strong>{formatINR(fee)}</strong></div>
                <div className="rowBetween"><span>Platform Convenience Fee</span><strong>₹0 (Waived)</strong></div>
                <div className="rowBetween" style={{ borderTop: '1px solid var(--color-teal-border)', paddingTop: 8 }}>
                  <strong>Total Payable (at clinic or UPI)</strong>
                  <strong style={{ fontSize: '1.15rem' }}>{formatINR(fee)}</strong>
                </div>
              </div>
              <div className="rowWrap">
                <Button variant="outline" onClick={() => setStep(bookingType === 'LIVE_QUEUE' ? 0 : 1)}>Back</Button>
                <Button variant="primary" loading={submitting} onClick={confirmBooking}>
                  <CreditCard size={16} /> Confirm {bookingType === 'LIVE_QUEUE' ? 'Live Queue Token' : 'Booking'}
                </Button>
              </div>
            </Card>
          )}

          {step === 3 && result && (
            <Card className="stackMd" style={{ textAlign: 'center', padding: 32 }}>
              <CheckCircle2 size={46} color="var(--color-success)" style={{ margin: '0 auto' }} />
              <h2 style={{ fontSize: '1.45rem', fontWeight: 800 }}>Booking Confirmed!</h2>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Reference: <strong>{result.appointment?.booking_ref}</strong>
                {result.queue_entry && <> • Live Token: <strong>{result.queue_entry.token_number}</strong></>}
              </p>
              <div className="rowWrap" style={{ justifyContent: 'center' }}>
                {result.queue_entry ? (
                  <Link href="/patient/queue"><Button variant="primary" pill><Radio size={15} /> Track Smart Departure</Button></Link>
                ) : (
                  <Link href="/patient/appointments"><Button variant="primary" pill>View My Appointments</Button></Link>
                )}
              </div>
            </Card>
          )}
        </div>
      )}
    </PatientShell>
  );
}
