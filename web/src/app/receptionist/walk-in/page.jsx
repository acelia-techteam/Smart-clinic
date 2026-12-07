'use client';

import React, { useEffect, useState } from 'react';
import { Printer, UserPlus } from 'lucide-react';
import { ReceptionistShell } from '@/components/portals/ReceptionistShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ReceptionistWalkInPage() {
  const { activeClinicId, notify } = useApp();
  const [doctors, setDoctors] = useState([]);
  const [form, setForm] = useState({
    phone_number: '',
    full_name: '',
    gender: 'Male',
    age: '',
    doctor_id: '',
    chief_complaint: '',
    collect_payment: true,
    payment_method: 'UPI',
    payment_reference: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [issued, setIssued] = useState(null);

  useEffect(() => {
    if (!activeClinicId) return;
    api.get(`/clinics/${activeClinicId}/doctors`).then((rows) => {
      setDoctors(rows || []);
      if (rows?.[0]?.id) setForm((f) => ({ ...f, doctor_id: rows[0].id }));
    });
  }, [activeClinicId]);

  // Auto-lookup patient by phone if 10 digits entered
  const lookupPhone = async (val) => {
    setForm((f) => ({ ...f, phone_number: val }));
    const digits = val.replace(/\D/g, '');
    if (digits.length === 10) {
      try {
        const matches = await api.get(`/clinic/patients?query=${digits}`);
        if (matches?.[0]) {
          setForm((f) => ({
            ...f,
            phone_number: val,
            full_name: matches[0].full_name,
            gender: matches[0].gender || 'Male',
            age: matches[0].age || '',
          }));
          notify(`Matched existing patient: ${matches[0].full_name} (${matches[0].schid})`, 'info');
        }
      } catch {
        // ignore
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/clinic/queue/walk-in', {
        ...form,
        age: form.age ? Number(form.age) : null,
      });
      setIssued(res);
      notify(`Issued Token ${res.queue_entry.token_number}`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedDoc = doctors.find((d) => d.id === form.doctor_id);

  return (
    <ReceptionistShell pageTitle="Rapid Walk-In Registration (< 20s)" breadcrumbs={[{ label: 'Walk-In' }]}>
      <div className="gridAsym">
        <Card>
          <form onSubmit={handleSubmit} className="stackMd">
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Patient Intake & Token Generation</h2>
            <div className="grid2">
              <InputField
                label="Mobile Number (Auto-Lookup)"
                required
                value={form.phone_number}
                onChange={(e) => lookupPhone(e.target.value)}
                placeholder="10-digit mobile"
              />
              <InputField
                label="Patient Full Name"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </div>

            <div className="grid3">
              <SelectField
                label="Gender"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                options={[
                  { value: 'Male', label: 'Male' },
                  { value: 'Female', label: 'Female' },
                  { value: 'Other', label: 'Other' },
                ]}
              />
              <InputField label="Age" type="number" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} />
              <SelectField
                label="Consulting Doctor"
                required
                value={form.doctor_id}
                onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}
                options={doctors.map((d) => ({ value: d.id, label: `${d.full_name} (${formatINR(d.consultation_fee)})` }))}
              />
            </div>

            <InputField
              label="Visit Reason (Non-Diagnostic)"
              value={form.chief_complaint}
              onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })}
              placeholder="Fever check, BP follow-up, general consultation"
            />

            <div className="grid2">
              <SelectField
                label="Payment Mode"
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                options={[
                  { value: 'UPI', label: 'UPI QR' },
                  { value: 'CASH', label: 'Cash' },
                  { value: 'CARD', label: 'Card POS' },
                ]}
              />
              <InputField
                label="UPI UTR / Reference (Optional)"
                value={form.payment_reference}
                onChange={(e) => setForm({ ...form, payment_reference: e.target.value })}
              />
            </div>

            <Button type="submit" variant="primary" size="lg" loading={submitting}>
              <UserPlus size={18} /> Register, Collect {formatINR(selectedDoc?.consultation_fee || 600)} & Issue Token
            </Button>
          </form>
        </Card>

        <Card>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 12 }}>Thermal Token & Receipt Slip</h2>
          {!issued ? (
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>
              Complete the walk-in form to generate an atomic queue token and printable 80mm thermal slip.
            </p>
          ) : (
            <div className="stackMd" style={{ padding: 18, borderRadius: 12, border: '2px dashed var(--color-primary)', textAlign: 'center' }}>
              <StatusBadge status="CHECKED IN" tone="success" />
              <div className="tabularNums" style={{ fontSize: '2.75rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>
                {issued.queue_entry.token_number}
              </div>
              <div style={{ fontWeight: 700 }}>{issued.patient.full_name} ({issued.patient.schid})</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                Booking: {issued.appointment.booking_ref}
                {issued.receipt && <> • Receipt: {issued.receipt.receipt_number} ({formatINR(issued.receipt.amount)})</>}
              </div>
              <Button variant="secondary" onClick={() => window.print()} className="noPrint">
                <Printer size={16} /> Print Thermal Slip
              </Button>
            </div>
          )}
        </Card>
      </div>
    </ReceptionistShell>
  );
}
