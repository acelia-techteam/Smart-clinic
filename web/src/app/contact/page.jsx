'use client';

import React, { useState } from 'react';
import { CheckCircle2, Mail, MapPin, Phone } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, TextareaField } from '@/components/ui/primitives';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function ContactPage() {
  const { notify } = useApp();
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', message: '' });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/public/contact', form);
      setDone(true);
      notify('Message sent successfully', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 960 }}>
        <div className="gridAsym">
          <div className="stackMd">
            <h1 className="pageTitle">Contact Smart Clinic OS</h1>
            <p className="pageSubtitle">Reach our clinical onboarding, technical support, or Data Protection Officer (DPO) desk.</p>
            <Card compact className="stackSm">
              <div className="rowWrap"><Mail size={16} color="var(--color-primary-dark)" /> <span>support@smartclinicos.in</span></div>
              <div className="rowWrap"><Phone size={16} color="var(--color-primary-dark)" /> <span>+91 80 4568 2200 (Mon–Sat, 8 AM–8 PM IST)</span></div>
              <div className="rowWrap"><MapPin size={16} color="var(--color-primary-dark)" /> <span>Indiranagar, Bengaluru, Karnataka 560038</span></div>
            </Card>
          </div>

          <Card>
            {done ? (
              <div className="stackSm" style={{ textAlign: 'center', padding: 24 }}>
                <CheckCircle2 size={38} color="var(--color-success)" style={{ margin: '0 auto' }} />
                <h2>Inquiry Received</h2>
                <p style={{ color: 'var(--color-text-secondary)' }}>We have logged your message and will respond within 1 business day.</p>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="stackMd">
                <InputField label="Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                <InputField label="Email Address" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <InputField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                <TextareaField label="Message" required rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
                <Button type="submit" variant="primary" loading={loading}>Send Message</Button>
              </form>
            )}
          </Card>
        </div>
      </div>
    </PublicLayout>
  );
}
