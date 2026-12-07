'use client';

import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FlaskConical, Sparkles } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, Card, TextareaField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function DoctorAiAssistantPage() {
  const { notify } = useApp();
  const [dictation, setDictation] = useState('Patient reports persistent dry cough and evening fever for 3 days. Throat congested. BP 124/82.');
  const [soapResult, setSoapResult] = useState(null);
  const [labText, setLabText] = useState('Hemoglobin: 13.8 g/dL, Fasting Glucose: 118 mg/dL, HbA1c: 6.4%, TSH: 5.8 mIU/L, LDL: 142 mg/dL');
  const [labResult, setLabResult] = useState(null);

  return (
    <DoctorShell pageTitle="AI Clinical Assistant (Human-in-the-Loop)" breadcrumbs={[{ label: 'AI Assistant' }]}>
      <div className="stackLg">
        <Card compact style={{ background: 'var(--color-info-bg)', borderColor: 'var(--color-info)' }}>
          <div className="rowBetween">
            <strong>Assistive Clinical Safety Standard</strong>
            <StatusBadge status="ZERO AUTONOMOUS DIAGNOSIS OR RX" tone="info" />
          </div>
          <p style={{ fontSize: '0.86rem', marginTop: 4 }}>
            AI drafts are never persisted automatically to patient records. Every SOAP note and extracted biomarker value requires explicit physician review and approval.
          </p>
        </Card>

        <div className="grid2">
          <Card className="stackMd">
            <div className="rowWrap" style={{ gap: 8 }}>
              <Sparkles size={18} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Clinical Dictation → SOAP Draft</h2>
            </div>
            <TextareaField label="Dictated Consultation Summary" rows={4} value={dictation} onChange={(e) => setDictation(e.target.value)} />
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  const res = await api.post('/ai/soap/draft', { dictation_text: dictation });
                  setSoapResult(res);
                  notify('Generated DRAFT SOAP note', 'info');
                } catch (err) { notify(err.message, 'error'); }
              }}
            >
              Generate Draft SOAP
            </Button>

            {soapResult && (
              <div className="stackSm" style={{ padding: 14, borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--color-mint-tint)' }}>
                <div className="rowBetween">
                  <strong>Structured Draft</strong>
                  <StatusBadge status={soapResult.status} />
                </div>
                <div style={{ fontSize: '0.86rem' }}><strong>S:</strong> {soapResult.soap.subjective}</div>
                <div style={{ fontSize: '0.86rem' }}><strong>O:</strong> {soapResult.soap.objective}</div>
                <div style={{ fontSize: '0.86rem' }}><strong>A:</strong> {soapResult.soap.assessment}</div>
                <div style={{ fontSize: '0.86rem' }}><strong>P:</strong> {soapResult.soap.plan}</div>
                {soapResult.missing_vitals?.length > 0 && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--color-warning-text)', fontWeight: 700 }}>
                    <AlertTriangle size={14} /> Missing Vitals: {soapResult.missing_vitals.join(', ')}
                  </div>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    try {
                      await api.post('/ai/soap/approve', { draft_id: soapResult.id, approved: true });
                      setSoapResult((s) => ({ ...s, status: 'APPROVED' }));
                      notify('SOAP Draft approved by physician', 'success');
                    } catch (err) { notify(err.message, 'error'); }
                  }}
                >
                  <CheckCircle2 size={14} /> Physician Approve Draft
                </Button>
              </div>
            )}
          </Card>

          <Card className="stackMd">
            <div className="rowWrap" style={{ gap: 8 }}>
              <FlaskConical size={18} color="var(--color-primary-dark)" />
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Lab Report Biomarker Extraction</h2>
            </div>
            <TextareaField label="Paste OCR / Report Text" rows={4} value={labText} onChange={(e) => setLabText(e.target.value)} />
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const res = await api.post('/ai/lab-report/extract', { raw_text: labText });
                  setLabResult(res);
                  notify('Extracted lab parameters (Pending Verification)', 'info');
                } catch (err) { notify(err.message, 'error'); }
              }}
            >
              Extract & Flag Parameters
            </Button>

            {labResult && (
              <div className="stackSm">
                <div className="rowBetween">
                  <strong>Extracted Values</strong>
                  <StatusBadge status={labResult.status} />
                </div>
                {(labResult.metrics || []).map((m, i) => (
                  <div key={i} className="rowBetween" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--color-border)', fontSize: '0.84rem' }}>
                    <div>
                      <strong>{m.parameter}</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--color-text-secondary)' }}>Ref: {m.reference_range}</div>
                    </div>
                    <div className="rowWrap">
                      <strong className="tabularNums">{m.value} {m.unit}</strong>
                      <StatusBadge status={m.flag} />
                    </div>
                  </div>
                ))}
                {labResult.status !== 'VERIFIED' && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      try {
                        await api.post(`/ai/lab-report/${labResult.id}/verify`, {});
                        setLabResult((r) => ({ ...r, status: 'VERIFIED' }));
                        notify('Lab values verified by doctor', 'success');
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    Verify Against Original Report
                  </Button>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </DoctorShell>
  );
}
