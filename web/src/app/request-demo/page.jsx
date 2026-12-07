'use client';

import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, TextareaField } from '@/components/ui/primitives';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function RequestDemoPage() {
  const { notify } = useApp();
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', clinic_name: '', city: 'Bengaluru', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/public/demo-requests', form);
      setSubmitted(true);
      notify('Demo request received!', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 680 }}>
        <Card>
          {submitted ? (
            <div className="stackMd" style={{ textAlign: 'center', padding: 24 }}>
              <CheckCircle2 size={44} color="var(--color-success)" style={{ margin: '0 auto' }} />
              <h1 className="pageTitle">Demo Request Confirmed</h1>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Thank you, {form.full_name}. Our clinic implementation specialist will reach out to {form.email} with a live walkthrough tailored to {form.clinic_name || 'your clinic'}.
              </p>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="stackMd">
              <h1 className="pageTitle">Request a Live Clinic Demo</h1>
              <p className="pageSubtitle">See hybrid queue tokens, traffic departure alerts, and 60-second Rx authoring in action.</p>
              <div className="grid2">
                <InputField label="Your Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                <InputField label="Work Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="grid2">
                <InputField label="Mobile Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 98XXXXXXXX" />
                <InputField label="Clinic / Polyclinic Name" value={form.clinic_name} onChange={(e) => setForm({ ...form, clinic_name: e.target.value })} />
              </div>
              <InputField label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              <TextareaField label="OPD Volume & Goals" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Number of doctors, branches, or workflows you want to digitize..." />
              <Button type="submit" variant="primary" size="lg" loading={submitting}>Schedule Demo</Button>
            </form>
          )}
        </Card>
      </div>
    </PublicLayout>
  );
}
