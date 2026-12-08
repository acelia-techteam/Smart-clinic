'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { ReceptionistShell } from '@/components/portals/ReceptionistShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN, formatINR } from '@/lib/i18n';

export default function ReceptionistOpsSectionPage() {
  const params = useParams();
  const sec = params.section;
  const { activeClinicId, user, notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [receiptModal, setReceiptModal] = useState(null);
  const [reschedModal, setReschedModal] = useState(null);
  const [reschedForm, setReschedForm] = useState({ appointment_date: '', appointment_time: '11:00' });
  const [patientModal, setPatientModal] = useState(null);
  const [newPatient, setNewPatient] = useState({ full_name: '', phone_number: '', gender: 'Female', age: '', emergency_contact_phone: '' });
  const [payForm, setPayForm] = useState({ patient_id: '', appointment_id: '', amount: 600, payment_method: 'UPI', payment_reference: '' });

  const load = async () => {
    setLoading(true);
    try {
      if (sec === 'appointments') setData(await api.get('/clinic/appointments'));
      else if (sec === 'patients') setData(await api.get('/clinic/patients'));
      else if (sec === 'doctors' && activeClinicId) setData(await api.get(`/clinics/${activeClinicId}/doctors`));
      else if (sec === 'receipts' || sec === 'payments') {
        const [pays, pts] = await Promise.all([api.get('/clinic/payments'), api.get('/clinic/patients')]);
        setData({ payments: pays, patients: pts });
        const qp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const qpPat = qp?.get('patient_id') || '';
        const qpAppt = qp?.get('appointment_id') || '';
        const qpAmt = qp?.get('amount');
        setPayForm((f) => ({
          ...f,
          patient_id: qpPat || f.patient_id || pts?.[0]?.id || '',
          appointment_id: qpAppt || f.appointment_id || '',
          amount: qpAmt ? Number(qpAmt) : f.amount,
        }));
      } else if (sec === 'book' && activeClinicId) {
        const [pts, docs] = await Promise.all([api.get('/clinic/patients'), api.get(`/clinics/${activeClinicId}/doctors`)]);
        setData({ patients: pts, doctors: docs });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [sec, activeClinicId]);

  const titles = {
    appointments: "Today's & Upcoming Appointments",
    patients: 'Patient Search & Registration (Demographics Only)',
    book: 'Book Fixed-Slot Appointment',
    doctors: 'Doctor Availability & Timings',
    payments: 'Collect Consultation Payment',
    receipts: 'Receipt History',
    settings: 'Receptionist Desk Preferences',
  };

  return (
    <ReceptionistShell pageTitle={titles[sec] || 'Reception Operations'} breadcrumbs={[{ label: titles[sec] || sec }]}>
      {loading ? <SkeletonLoader rows={4} /> : (() => {
        switch (sec) {
          case 'appointments':
            return (
              <DataTable
                rows={data || []}
                columns={[
                  { key: 'booking_ref', header: 'Booking Ref' },
                  { key: 'patient_name', header: 'Patient' },
                  { key: 'doctor_name', header: 'Doctor' },
                  { key: 'appointment_date', header: 'Date' },
                  { key: 'appointment_time', header: 'Time', render: (r) => r.appointment_time || 'Walk-in' },
                  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (r) => (
                      <div className="rowWrap">
                        {r.status === 'CONFIRMED' && (
                          <Button size="sm" variant="secondary" onClick={async () => { try { await api.post(`/clinic/appointments/${r.id}/check-in`, {}); notify('Checked in', 'success'); } catch (e) { notify(e.message, 'error'); } load(); }}>
                            Check In
                          </Button>
                        )}
                        {['CONFIRMED', 'BOOKED'].includes(r.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReschedModal(r);
                              setReschedForm({ appointment_date: r.appointment_date, appointment_time: r.appointment_time || '11:00' });
                            }}
                          >
                            Reschedule
                          </Button>
                        )}
                        {!['COMPLETED', 'CANCELLED', 'NO_SHOW', 'IN_CONSULTATION'].includes(r.status) && (
                          <Button size="sm" variant="outline" onClick={async () => { try { await api.post(`/clinic/appointments/${r.id}/cancel`, { reason: 'Cancelled by patient request' }); notify('Cancelled', 'info'); } catch (e) { notify(e.message, 'error'); } load(); }}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            );
          case 'patients':
            return (
              <div className="stackLg">
                <Card>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Register New Patient</h2>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api.post('/clinic/patients', { ...newPatient, age: newPatient.age ? Number(newPatient.age) : null });
                        notify('Patient registered', 'success');
                        setNewPatient({ full_name: '', phone_number: '', gender: 'Female', age: '', emergency_contact_phone: '' });
                        load();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <InputField label="Full Name" required value={newPatient.full_name} onChange={(e) => setNewPatient({ ...newPatient, full_name: e.target.value })} />
                    <InputField label="Mobile" required value={newPatient.phone_number} onChange={(e) => setNewPatient({ ...newPatient, phone_number: e.target.value })} />
                    <SelectField
                      label="Gender"
                      value={newPatient.gender}
                      onChange={(e) => setNewPatient({ ...newPatient, gender: e.target.value })}
                      options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }, { value: 'Other', label: 'Other' }]}
                    />
                    <InputField label="Age" type="number" value={newPatient.age} onChange={(e) => setNewPatient({ ...newPatient, age: e.target.value })} />
                    <InputField label="Emergency Contact" value={newPatient.emergency_contact_phone} onChange={(e) => setNewPatient({ ...newPatient, emergency_contact_phone: e.target.value })} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Register</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'schid', header: 'SCHID' },
                    { key: 'full_name', header: 'Patient' },
                    { key: 'phone_number', header: 'Mobile' },
                    { key: 'gender', header: 'Gender / Age', render: (r) => `${r.gender || '-'} / ${r.age || '-'}` },
                    { key: 'privacy', header: 'PHI Guard', render: () => <StatusBadge status="CLINICAL NOTES RESTRICTED" tone="neutral" /> },
                    {
                      key: 'details',
                      header: 'Action',
                      render: (r) => (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const detail = await api.get(`/clinic/patients/${r.id}`);
                            setPatientModal({ ...detail.patient, visits: detail.visits || [] });
                          }}
                        >
                          Demographics
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            );
          case 'payments':
          case 'receipts':
            return (
              <div className="stackLg">
                {sec === 'payments' && (
                  <Card>
                    <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Collect OPD Consultation Fee</h2>
                    <form
                      className="rowWrap"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          const rec = await api.post('/clinic/payments', payForm);
                          notify(`Receipt ${rec.receipt_number} generated`, 'success');
                          load();
                        } catch (err) {
                          notify(err.message, 'error');
                        }
                      }}
                    >
                      <SelectField
                        label="Patient"
                        value={payForm.patient_id}
                        onChange={(e) => setPayForm({ ...payForm, patient_id: e.target.value })}
                        options={(data?.patients || []).map((p) => ({ value: p.id, label: `${p.full_name} (${p.schid})` }))}
                      />
                      <InputField label="Amount (INR)" type="number" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })} />
                      <SelectField
                        label="Method"
                        value={payForm.payment_method}
                        onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}
                        options={[{ value: 'UPI', label: 'UPI' }, { value: 'CASH', label: 'Cash' }, { value: 'CARD', label: 'Card' }]}
                      />
                      <InputField label="UTR / Reference" value={payForm.payment_reference} onChange={(e) => setPayForm({ ...payForm, payment_reference: e.target.value })} />
                      <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Generate Receipt</Button>
                    </form>
                  </Card>
                )}
                <DataTable
                  rows={data?.payments || []}
                  columns={[
                    { key: 'receipt_number', header: 'Receipt No.', render: (r) => <strong>{r.receipt_number}</strong> },
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'payment_method', header: 'Mode' },
                    { key: 'amount', header: 'Amount', render: (r) => formatINR(r.amount) },
                    { key: 'created_at', header: 'Date', render: (r) => formatDateIN(r.created_at) },
                    {
                      key: 'print',
                      header: 'Receipt',
                      render: (r) => (
                        <Button size="sm" variant="outline" onClick={async () => setReceiptModal(await api.get(`/clinic/payments/${r.id}/receipt`))}>
                          <Printer size={14} /> View
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            );
          case 'doctors':
            return (
              <div className="grid2">
                {(data || []).map((d) => (
                  <Card key={d.id} compact className="stackSm">
                    <div className="rowBetween">
                      <strong>{d.full_name}</strong>
                      <StatusBadge status={d.is_available_now ? 'AVAILABLE' : 'AWAY'} tone={d.is_available_now ? 'success' : 'warning'} />
                    </div>
                    <span style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>{d.specialty} • {d.branch_name} • Fee {formatINR(d.consultation_fee)}</span>
                  </Card>
                ))}
              </div>
            );
          case 'book':
            return (
              <Card>
                <BookSlotDesk patients={data?.patients || []} doctors={data?.doctors || []} onDone={load} />
              </Card>
            );
          default:
            return (
              <Card className="stackSm">
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Reception Desk Preferences</h2>
                <div><strong>Operator:</strong> {user?.full_name}</div>
                <div><strong>Keyboard Shortcuts:</strong> <code>Alt+W</code> Rapid Walk-In • <code>Ctrl+K</code> Quick Search</div>
                <div><strong>Thermal Slip Width:</strong> 80mm ESC/POS Print Layout Active</div>
              </Card>
            );
        }
      })()}

      <ModalDialog open={Boolean(receiptModal)} onClose={() => setReceiptModal(null)} title={`Digital Receipt — ${receiptModal?.receipt_number || ''}`}>
        {receiptModal && (
          <div className="stackSm">
            <div><strong>{receiptModal.clinic_name}</strong></div>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{receiptModal.clinic_address}</div>
            <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', width: '100%' }} />
            <div>Patient: <strong>{receiptModal.patient_name}</strong> ({receiptModal.schid})</div>
            <div>Doctor: {receiptModal.doctor_name || 'OPD Consultation'}</div>
            <div>Amount Paid: <strong>{formatINR(receiptModal.amount)}</strong> via {receiptModal.payment_method}</div>
            <div className="rowWrap noPrint">
              <Button variant="primary" onClick={() => window.print()}><Printer size={15} /> Print Slip</Button>
              <Button variant="outline" onClick={() => api.downloadBlob(`/clinic/payments/${receiptModal.id}/receipt/pdf`, `${receiptModal.receipt_number}.pdf`)}>
                Download PDF
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog open={Boolean(reschedModal)} onClose={() => setReschedModal(null)} title={`Reschedule ${reschedModal?.booking_ref || ''}`}>
        {reschedModal && (
          <form
            className="stackMd"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.patch(`/clinic/appointments/${reschedModal.id}`, reschedForm);
                notify('Appointment rescheduled', 'success');
                setReschedModal(null);
                load();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
          >
            <InputField label="New Date" type="date" required value={reschedForm.appointment_date} onChange={(e) => setReschedForm({ ...reschedForm, appointment_date: e.target.value })} />
            <InputField label="New Time" type="time" required value={reschedForm.appointment_time} onChange={(e) => setReschedForm({ ...reschedForm, appointment_time: e.target.value })} />
            <Button type="submit" variant="primary">Confirm Reschedule</Button>
          </form>
        )}
      </ModalDialog>

      <ModalDialog open={Boolean(patientModal)} onClose={() => setPatientModal(null)} title={patientModal ? `Patient Demographics — ${patientModal.full_name}` : 'Patient'}>
        {patientModal && (
          <form
            className="stackMd"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.patch(`/clinic/patients/${patientModal.id}`, {
                  full_name: patientModal.full_name,
                  city: patientModal.city,
                  address: patientModal.address,
                  emergency_contact_phone: patientModal.emergency_contact_phone,
                });
                notify('Patient demographics updated', 'success');
                setPatientModal(null);
                load();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
          >
            <StatusBadge status="PHI PROTECTED (NO CLINICAL NOTES)" tone="mint" />
            <InputField label="Full Name" required value={patientModal.full_name || ''} onChange={(e) => setPatientModal({ ...patientModal, full_name: e.target.value })} />
            <InputField label="City" value={patientModal.city || ''} onChange={(e) => setPatientModal({ ...patientModal, city: e.target.value })} />
            <InputField label="Address" value={patientModal.address || ''} onChange={(e) => setPatientModal({ ...patientModal, address: e.target.value })} />
            <InputField label="Emergency Contact" value={patientModal.emergency_contact_phone || ''} onChange={(e) => setPatientModal({ ...patientModal, emergency_contact_phone: e.target.value })} />
            <Button type="submit" variant="primary">Save Demographics</Button>
          </form>
        )}
      </ModalDialog>
    </ReceptionistShell>
  );
}

function BookSlotDesk({ patients, doctors, onDone }) {
  const { notify } = useApp();
  const [form, setForm] = useState({
    patient_id: patients[0]?.id || '',
    doctor_id: doctors[0]?.id || '',
    appointment_date: new Date().toISOString().slice(0, 10),
    appointment_time: '11:00',
    chief_complaint: '',
  });
  return (
    <form
      className="stackMd"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.post('/clinic/appointments', form);
          notify('Appointment booked!', 'success');
          onDone();
        } catch (err) {
          notify(err.message, 'error');
        }
      }}
    >
      <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Schedule Fixed-Slot Appointment</h2>
      <div className="grid2">
        <SelectField label="Patient" value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })} options={patients.map((p) => ({ value: p.id, label: `${p.full_name} (${p.schid})` }))} />
        <SelectField label="Doctor" value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })} options={doctors.map((d) => ({ value: d.id, label: d.full_name }))} />
      </div>
      <div className="grid2">
        <InputField label="Date" type="date" value={form.appointment_date} onChange={(e) => setForm({ ...form, appointment_date: e.target.value })} />
        <InputField label="Time Slot" type="time" value={form.appointment_time} onChange={(e) => setForm({ ...form, appointment_time: e.target.value })} />
      </div>
      <InputField label="Visit Note" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} />
      <Button type="submit" variant="primary">Confirm Booking</Button>
    </form>
  );
}
