'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { PhoneCall, Send, ShieldAlert, Sparkles } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

const SUGGESTED = [
  'When should I leave for my live queue token?',
  'What should I do for mild fever and sore throat?',
  'How do I share my lab report safely with a specialist?',
  'I have severe chest pain radiating to left arm',
];

export default function PatientAiAssistantPage() {
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);

  const sendQuery = async (text = query) => {
    const q = text.trim();
    if (!q) return;
    setSending(true);
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setQuery('');
    try {
      const res = await api.post('/ai/assistant/query', { query: q });
      setMessages((prev) => [...prev, { role: 'assistant', data: res }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <PatientShell pageTitle="AI Healthcare Assistant & Safety Triage" breadcrumbs={[{ label: 'AI Assistant' }]}>
      <div className="stackLg" style={{ maxWidth: 860 }}>
        <Card compact style={{ background: 'var(--color-info-bg)', borderColor: 'var(--color-info)' }}>
          <div className="rowBetween">
            <span className="rowWrap" style={{ gap: 8, fontWeight: 700 }}><Sparkles size={16} /> Informational Guidance Only</span>
            <StatusBadge status="NOT MEDICAL ADVICE" tone="info" />
          </div>
          <p style={{ fontSize: '0.84rem', marginTop: 4 }}>
            This assistant cannot diagnose diseases or prescribe medicines. Red-flag emergency symptoms immediately trigger <strong>112 / 108</strong> triage helplines.
          </p>
        </Card>

        <div className="rowWrap">
          {SUGGESTED.map((s) => (
            <Button key={s} size="sm" variant="outline" onClick={() => sendQuery(s)}>{s}</Button>
          ))}
        </div>

        <Card className="stackMd" style={{ minHeight: 300 }}>
          {messages.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>
              Ask a question about your queue departure, prescriptions, or symptoms above.
            </p>
          ) : (
            <div className="stackMd">
              {messages.map((m, idx) => (
                <div key={idx} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: m.role === 'user' ? '75%' : '100%' }}>
                  {m.role === 'user' ? (
                    <div style={{ padding: '10px 14px', borderRadius: 12, background: 'var(--color-primary-dark)', color: '#FFFFFF', fontSize: '0.9rem' }}>
                      {m.text}
                    </div>
                  ) : m.data.is_emergency ? (
                    <div role="alert" style={{ padding: 18, borderRadius: 12, background: 'var(--color-error-bg)', border: '2px solid var(--color-error)', color: 'var(--color-error-text)' }} className="stackSm">
                      <div className="rowWrap" style={{ fontWeight: 800, fontSize: '1rem' }}>
                        <ShieldAlert size={20} /> {m.data.warning_banner}
                      </div>
                      <p style={{ fontSize: '0.92rem' }}>{m.data.response}</p>
                      <div className="rowWrap">
                        {(m.data.helplines || []).map((h) => (
                          <a key={h.number} href={`tel:${h.number}`}>
                            <Button variant="danger" size="sm"><PhoneCall size={14} /> Call {h.number} ({h.label})</Button>
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: 14, borderRadius: 12, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }} className="stackSm">
                      <p style={{ fontSize: '0.92rem' }}>{m.data.response}</p>
                      <div className="rowWrap">
                        {(m.data.suggested_actions || []).map((act) => (
                          <Link key={act.href} href={act.href}><Button size="sm" variant="secondary">{act.label}</Button></Link>
                        ))}
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--color-text-secondary)' }}>{m.data.disclaimer}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <form
            className="rowWrap"
            style={{ marginTop: 'auto', paddingTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery();
            }}
          >
            <div style={{ flex: 1 }}>
              <InputField aria-label="Ask AI health assistant" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type your question..." />
            </div>
            <Button type="submit" variant="primary" loading={sending}><Send size={15} /> Send</Button>
          </form>
        </Card>
      </div>
    </PatientShell>
  );
}
