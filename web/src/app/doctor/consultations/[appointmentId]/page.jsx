'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Download, Plus, Save, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, Card, InputField, SelectField, TextareaField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function DoctorConsultationWorkspacePage() {
  const params = useParams();
  const router = useRouter();
  const { notify } = useApp();
  const appointmentId = params.appointmentId;

  const [data, setData] = useState(null);
  const [medCatalog, setMedCatalog] = useState({ medications: [], kits: [] });
  const [medQuery, setMedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState('Saved');
  const [previewOpen, setPreviewOpen] = useState(false);

  const [vitals, setVitals] = useState({ bp: '120/80', pulse: '76', temp: '98.6°F', spo2: '99%' });
  const [notes, setNotes] = useState({ symptoms: '', clinical_notes: '', diagnosis_summary: '', icd10_code: '', follow_up_date: '', follow_up_notes: '' });
  const [rxDiagType, setRxDiagType] = useState('PROVISIONAL');
  const [rxAdvice, setRxAdvice] = useState('');
  const [meds, setMeds] = useState([]);
  const [inPersonVerified, setInPersonVerified] = useState(false);
  const [currentRx, setCurrentRx] = useState(null);
  const [h1ConfirmOpen, setH1ConfirmOpen] = useState(false);

  const [dictation, setDictation] = useState('');
  const [aiDraft, setAiDraft] = useState(null);
  const [labModalOpen, setLabModalOpen] = useState(false);
  const [labForm, setLabForm] = useState({ lab_code: 'LALPATH', test_name: 'Complete Blood Count (CBC) & CRP' });
  const autosaveTimer = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const [detail, catalog] = await Promise.all([
        api.get(`/clinic/appointments/${appointmentId}`),
        api.get('/clinic/ehr/medications/search'),
      ]);
      setData(detail);
      setMedCatalog(catalog);
      if (detail.notes) {
        try { setVitals(JSON.parse(detail.notes.vitals_json || '{}')); } catch {}
        setNotes({
          symptoms: detail.notes.symptoms || detail.appointment.chief_complaint || '',
          clinical_notes: detail.notes.clinical_notes || '',
          diagnosis_summary: detail.notes.diagnosis_summary || '',
          icd10_code: detail.notes.icd10_code || '',
          follow_up_date: detail.notes.follow_up_date || '',
          follow_up_notes: detail.notes.follow_up_notes || '',
        });
      } else {
        setNotes((n) => ({ ...n, symptoms: detail.appointment.chief_complaint || '' }));
      }
      if (detail.prescription) {
        setCurrentRx(detail.prescription);
        setRxAdvice(detail.prescription.advice_and_precautions || '');
        if (detail.prescription.diagnosis_type) setRxDiagType(detail.prescription.diagnosis_type);
        if (Array.isArray(detail.prescription.medications)) setMeds(detail.prescription.medications);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [appointmentId]);

  const saveClinicalNotes = async (nextVitals = vitals, nextNotes = notes) => {
    setSaveState('Saving...');
    try {
      await api.put(`/clinic/appointments/${appointmentId}/notes`, {
        vitals: nextVitals,
        ...nextNotes,
        is_draft: true,
      });
      setSaveState('Autosaved');
    } catch {
      setSaveState('Save error');
    }
  };

  const scheduleAutosave = (nextVitals, nextNotes) => {
    setSaveState('Unsaved changes...');
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => saveClinicalNotes(nextVitals, nextNotes), 900);
  };

  const addMed = (m) => {
    setMeds((prev) => [
      ...prev,
      {
        medicine_name: m.name,
        generic_name: m.generic,
        dosage: m.dosage,
        route: m.route,
        frequency: m.frequency,
        duration: m.duration,
        food_instructions: m.food,
        schedule: m.schedule || 'OTC',
        additional_instructions: '',
      },
    ]);
  };

  const applyKit = (kit) => {
    setNotes((n) => ({ ...n, diagnosis_summary: kit.diagnosis }));
    setRxAdvice(kit.advice);
    setMeds(kit.medications.map((m) => ({
      medicine_name: m.name,
      generic_name: m.generic,
      dosage: m.dosage,
      route: m.route,
      frequency: m.frequency,
      duration: m.duration,
      food_instructions: m.food,
      schedule: m.schedule || 'OTC',
      additional_instructions: '',
    })));
    notify(`Applied ${kit.name}`, 'info');
  };

  const saveDraftRx = async () => {
    if (!notes.diagnosis_summary) {
      notify('Enter a clinical diagnosis before saving prescription draft', 'error');
      return null;
    }
    const payload = {
      appointment_id: appointmentId,
      patient_id: data.appointment.patient_id,
      doctor_id: data.appointment.doctor_id,
      diagnosis: notes.diagnosis_summary,
      diagnosis_type: rxDiagType,
      chief_complaints: notes.symptoms,
      examination_findings: `BP ${vitals.bp || '-'}, Pulse ${vitals.pulse || '-'}, Temp ${vitals.temp || '-'}, SpO2 ${vitals.spo2 || '-'}`,
      advice_and_precautions: rxAdvice,
      follow_up_date: notes.follow_up_date || null,
      follow_up_instructions: notes.follow_up_notes,
      in_person_verified: inPersonVerified,
      medications: meds,
    };

    try {
      const saved = currentRx?.status === 'DRAFT'
        ? await api.patch(`/clinic/ehr/prescriptions/${currentRx.id}`, payload)
        : await api.post('/clinic/ehr/prescriptions', payload);
      setCurrentRx(saved);
      notify(`Saved Rx Draft (${saved.prescription_number})`, 'success');
      return saved;
    } catch (err) {
      notify(err.message || 'Could not save prescription draft', 'error');
      return null;
    }
  };

  const executePublishRx = async () => {
    try {
      const rx = await saveDraftRx();
      if (!rx) return;
      const published = await api.post(`/clinic/ehr/prescriptions/${rx.id}/finalize`, { publish: true });
      setCurrentRx(published);
      notify(`Prescription ${published.prescription_number} signed & published!`, 'success');
      setPreviewOpen(false);
      setH1ConfirmOpen(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const controlledMeds = meds.filter((m) => m.schedule === 'SCHEDULE_H' || m.schedule === 'SCHEDULE_H1' || m.schedule === 'SCHEDULE_X');

  const publishRx = async () => {
    if (controlledMeds.length > 0 && !h1ConfirmOpen) {
      setH1ConfirmOpen(true);
      return;
    }
    await executePublishRx();
  };

  const filteredMeds = medQuery.trim()
    ? medCatalog.medications.filter((m) => m.name.toLowerCase().includes(medQuery.toLowerCase()) || m.generic.toLowerCase().includes(medQuery.toLowerCase()))
    : medCatalog.medications;

  const appt = data?.appointment;

  return (
    <DoctorShell
      pageTitle={appt ? `Consultation: ${appt.patient_name}` : 'Consultation Workspace'}
      breadcrumbs={[{ label: 'Queue', href: '/doctor/queue' }, { label: 'Consultation' }]}
      contextualActions={
        <div className="rowWrap">
          <StatusBadge status={saveState} tone={saveState === 'Autosaved' || saveState === 'Saved' ? 'success' : 'warning'} />
          <Button size="sm" variant="outline" onClick={() => setLabModalOpen(true)}>Order Lab</Button>
          <Button size="sm" variant="outline" onClick={() => saveClinicalNotes()}><Save size={14} /> Save Now</Button>
          {appt?.queue_entry_id && appt?.queue_status !== 'COMPLETED' && (
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                try {
                  await saveClinicalNotes();
                  await api.post(`/clinic/queue/entries/${appt.queue_entry_id}/complete`, {});
                  notify('Consultation completed!', 'success');
                  router.push('/doctor/queue');
                } catch (err) {
                  notify(err.message || 'Failed to complete visit', 'error');
                }
              }}
            >
              <CheckCircle2 size={14} /> Complete Visit
            </Button>
          )}
        </div>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : !appt ? <Card>Appointment not found.</Card> : (
        <div className="stackLg">
          {/* Allergy & Clinical Safety Header */}
          {(() => {
            const hasRealAllergy = appt.allergies && !/^none(\s+known)?$/i.test(appt.allergies.trim());
            return (
              <Card compact style={{ borderColor: hasRealAllergy ? 'var(--color-error)' : 'var(--color-teal-border)', background: hasRealAllergy ? 'var(--color-error-bg)' : 'var(--color-mint-tint)' }}>
                <div className="rowBetween">
                  <div>
                    <strong>{appt.patient_name}</strong> ({appt.age || '-'}y / {appt.gender || '-'}) • SCHID: <code>{appt.schid}</code> • Token: <strong>{appt.token_number || appt.booking_ref}</strong>
                    <div style={{ fontSize: '0.84rem', marginTop: 4 }}>
                      <strong>Chronic:</strong> {appt.chronic_conditions || 'None'} • <strong>Blood Group:</strong> {appt.blood_group || 'N/A'}
                    </div>
                  </div>
                  <div className="rowWrap" style={{ color: hasRealAllergy ? 'var(--color-error-text)' : 'var(--color-primary-dark)', fontWeight: 700, fontSize: '0.88rem' }}>
                    <ShieldAlert size={18} /> {hasRealAllergy ? `ALLERGY ALERT: ${appt.allergies}` : 'Allergies: None known'}
                  </div>
                </div>
              </Card>
            );
          })()}

          <div className="gridAsym">
            {/* Left/Center Clinical Notes & Vitals */}
            <div className="stackMd">
              <Card className="stackMd">
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Vital Signs & Clinical Observations</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
                  <InputField label="BP (mmHg)" value={vitals.bp} onChange={(e) => { const v = { ...vitals, bp: e.target.value }; setVitals(v); scheduleAutosave(v, notes); }} />
                  <InputField label="Pulse (bpm)" value={vitals.pulse} onChange={(e) => { const v = { ...vitals, pulse: e.target.value }; setVitals(v); scheduleAutosave(v, notes); }} />
                  <InputField label="Temp" value={vitals.temp} onChange={(e) => { const v = { ...vitals, temp: e.target.value }; setVitals(v); scheduleAutosave(v, notes); }} />
                  <InputField label="SpO2" value={vitals.spo2} onChange={(e) => { const v = { ...vitals, spo2: e.target.value }; setVitals(v); scheduleAutosave(v, notes); }} />
                </div>

                <TextareaField label="Chief Complaints & Symptoms" rows={2} value={notes.symptoms} onChange={(e) => { const n = { ...notes, symptoms: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} />
                <TextareaField label="Clinical Observations & Physical Exam" rows={3} value={notes.clinical_notes} onChange={(e) => { const n = { ...notes, clinical_notes: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} />

                <div className="grid2">
                  <InputField label="Diagnosis (Required for Rx)" value={notes.diagnosis_summary} onChange={(e) => { const n = { ...notes, diagnosis_summary: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} placeholder="Acute Viral URI" />
                  <InputField label="ICD-10 Code" value={notes.icd10_code} onChange={(e) => { const n = { ...notes, icd10_code: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} placeholder="J06.9" />
                </div>

                <div className="grid2">
                  <InputField label="Follow-Up Date" type="date" value={notes.follow_up_date} onChange={(e) => { const n = { ...notes, follow_up_date: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} />
                  <InputField label="Follow-Up Instructions" value={notes.follow_up_notes} onChange={(e) => { const n = { ...notes, follow_up_notes: e.target.value }; setNotes(n); scheduleAutosave(vitals, n); }} />
                </div>
              </Card>

              {/* Inline AI SOAP Draft Assistant */}
              <Card className="stackSm" style={{ borderColor: 'var(--color-info)' }}>
                <div className="rowBetween">
                  <div className="rowWrap" style={{ gap: 6 }}>
                    <Sparkles size={17} color="var(--color-info)" />
                    <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>AI Clinical Dictation & SOAP Draft</h3>
                  </div>
                  <StatusBadge status="DRAFT ONLY • DOCTOR APPROVAL REQUIRED" tone="info" />
                </div>
                <TextareaField
                  label="Clinical Dictation"
                  rows={2}
                  value={dictation}
                  onChange={(e) => setDictation(e.target.value)}
                  placeholder="Dictate brief clinical summary, e.g., Fever 101F with dry cough for 3 days, SpO2 98%, chest clear..."
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const res = await api.post('/ai/soap/draft', { appointment_id: appointmentId, patient_id: appt.patient_id, dictation_text: dictation });
                    setAiDraft(res);
                  }}
                >
                  Generate Draft SOAP Note
                </Button>
                {aiDraft && (
                  <div style={{ padding: 12, borderRadius: 10, background: 'var(--color-info-bg)', fontSize: '0.84rem' }} className="stackSm">
                    <div><strong>S:</strong> {aiDraft.soap.subjective}</div>
                    <div><strong>O:</strong> {aiDraft.soap.objective}</div>
                    {aiDraft.missing_vitals?.length > 0 && (
                      <div style={{ color: 'var(--color-warning-text)', fontWeight: 700 }}>
                        <AlertTriangle size={14} /> Missing Vitals: {aiDraft.missing_vitals.join(', ')}
                      </div>
                    )}
                    <div className="rowWrap">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          await api.post('/ai/soap/approve', { draft_id: aiDraft.id, approved: true });
                          setNotes((n) => ({ ...n, clinical_notes: `${aiDraft.soap.subjective}\n${aiDraft.soap.objective}` }));
                          setAiDraft(null);
                          notify('Doctor approved AI SOAP draft into notes', 'success');
                        }}
                      >
                        Approve & Insert Into Notes
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setAiDraft(null)}>Discard</Button>
                    </div>
                  </div>
                )}
              </Card>
            </div>

            {/* Right: 60-Second Prescription Studio */}
            <Card className="stackMd">
              <div className="rowBetween">
                <div>
                  <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>60-Second Prescription Studio</h2>
                  <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                    {currentRx ? `${currentRx.prescription_number} (${currentRx.status})` : 'New Draft Prescription'}
                  </span>
                </div>
                <StatusBadge status={currentRx?.status || 'DRAFT'} />
              </div>

              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-text-secondary)', marginBottom: 6 }}>1-Click Clinical Kits</div>
                <div className="rowWrap">
                  {medCatalog.kits.map((k) => (
                    <Button key={k.id} size="sm" variant="secondary" onClick={() => applyKit(k)}>{k.name}</Button>
                  ))}
                </div>
              </div>

              <InputField label="Search Indian Pharmacopeia" value={medQuery} onChange={(e) => setMedQuery(e.target.value)} placeholder="Type Dolo, Augmentin, Telma..." />
              <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {filteredMeds.slice(0, 6).map((m) => (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => addMed(m)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-surface)',
                      color: 'var(--color-text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span><strong>{m.name}</strong> ({m.generic}) {m.schedule && m.schedule !== 'OTC' ? <StatusBadge status={m.schedule} tone={m.schedule === 'SCHEDULE_X' ? 'error' : 'info'} /> : null}</span>
                    <Plus size={15} color="var(--color-primary-dark)" />
                  </button>
                ))}
              </div>

              <div className="stackSm">
                <strong style={{ fontSize: '0.86rem' }}>Selected Medications ({meds.length})</strong>
                {meds.map((m, idx) => (
                  <div key={idx} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)', fontSize: '0.82rem' }} className="stackSm">
                    <div className="rowBetween">
                      <strong>{m.medicine_name} — {m.dosage}</strong>
                      <button type="button" onClick={() => setMeds((p) => p.filter((_, i) => i !== idx))} aria-label="Remove medication" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="grid2">
                      <InputField label="Frequency" value={m.frequency} onChange={(e) => setMeds((p) => p.map((x, i) => i === idx ? { ...x, frequency: e.target.value } : x))} />
                      <InputField label="Duration" value={m.duration} onChange={(e) => setMeds((p) => p.map((x, i) => i === idx ? { ...x, duration: e.target.value } : x))} />
                    </div>
                  </div>
                ))}
              </div>

              <SelectField label="Diagnosis Certainty" value={rxDiagType} onChange={(e) => setRxDiagType(e.target.value)} options={[{ value: 'PROVISIONAL', label: 'Provisional' }, { value: 'CONFIRMED', label: 'Confirmed' }]} />
              <TextareaField label="Advice & Precautions" rows={2} value={rxAdvice} onChange={(e) => setRxAdvice(e.target.value)} />
              <label className="rowWrap" style={{ fontSize: '0.82rem', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={inPersonVerified} onChange={(e) => setInPersonVerified(e.target.checked)} />
                <span>In-person physical consultation verified (required for Schedule H1/X controlled substances)</span>
              </label>

              <div className="rowWrap">
                <Button variant="outline" size="sm" onClick={saveDraftRx}>Save Draft</Button>
                <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(true)}>Preview & Sign</Button>
                <Button variant="primary" size="sm" onClick={publishRx}>Publish Signed Rx</Button>
                {currentRx?.status === 'PUBLISHED' && (
                  <Button variant="outline" size="sm" onClick={() => api.downloadBlob(`/clinic/ehr/prescriptions/${currentRx.id}/pdf`, `${currentRx.prescription_number}.pdf`)}>
                    <Download size={14} /> PDF
                  </Button>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      <ModalDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Prescription Preview (SHA-256 Tamper Seal)"
        footer={
          <>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>Back to Edit</Button>
            <Button variant="primary" onClick={publishRx}>Approve & Publish Signed PDF</Button>
          </>
        }
      >
        <div className="stackSm" style={{ fontSize: '0.9rem' }}>
          <div><strong>Patient:</strong> {appt?.patient_name} ({appt?.schid})</div>
          <div><strong>Diagnosis ({rxDiagType}):</strong> {notes.diagnosis_summary}</div>
          <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', width: '100%' }} />
          {meds.map((m, i) => (
            <div key={i}>{i + 1}. <strong>{m.medicine_name}</strong> — {m.frequency} × {m.duration} ({m.food_instructions})</div>
          ))}
          {rxAdvice && <div style={{ marginTop: 6 }}><strong>Advice:</strong> {rxAdvice}</div>}
        </div>
      </ModalDialog>

      <ModalDialog
        open={h1ConfirmOpen}
        onClose={() => setH1ConfirmOpen(false)}
        title="Schedule H / H1 Controlled Substance Confirmation (DEC-007)"
        footer={
          <>
            <Button variant="outline" onClick={() => setH1ConfirmOpen(false)}>Review Duration</Button>
            <Button variant="primary" onClick={executePublishRx}>Confirm Stewardship & Publish</Button>
          </>
        }
      >
        <div className="stackSm" style={{ fontSize: '0.88rem' }}>
          <p>
            This prescription includes restricted <strong>Schedule H / H1 / X</strong> formulations requiring explicit duration confirmation and antibiotic stewardship compliance under Indian CDSCO rules:
          </p>
          {controlledMeds.map((m, idx) => (
            <div key={idx} style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--color-mint-tint)' }}>
              <strong>{m.medicine_name}</strong> ({m.schedule}) — {m.frequency} × {m.duration}
            </div>
          ))}
        </div>
      </ModalDialog>

      <ModalDialog
        open={labModalOpen}
        onClose={() => setLabModalOpen(false)}
        title="Order Diagnostic Lab Panel"
      >
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const ord = await api.post('/lab-integration/orders', {
                patient_id: appt.patient_id,
                appointment_id: appointmentId,
                lab_code: labForm.lab_code,
                tests: [{ name: labForm.test_name }],
              });
              notify(`Lab Order created: ${ord.barcode}`, 'success');
              setLabModalOpen(false);
            } catch (err) {
              notify(err.message, 'error');
            }
          }}
        >
          <SelectField
            label="Diagnostic Partner"
            value={labForm.lab_code}
            onChange={(e) => setLabForm({ ...labForm, lab_code: e.target.value })}
            options={[
              { value: 'LALPATH', label: 'Dr Lal PathLabs' },
              { value: 'METROPOLIS', label: 'Metropolis Healthcare' },
            ]}
          />
          <InputField label="Test / Panel Name" required value={labForm.test_name} onChange={(e) => setLabForm({ ...labForm, test_name: e.target.value })} />
          <Button type="submit" variant="primary">Dispatch Barcode Order</Button>
        </form>
      </ModalDialog>
    </DoctorShell>
  );
}
