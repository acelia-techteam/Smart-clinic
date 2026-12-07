'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, FileUp, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { ProgressBar, SkeletonLoader, StatusBadge, StepperForm } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

const STEPS = ['Clinic Profile', 'Address & Location', 'Compliance Docs', 'Review & Submit', 'Verification Status'];

export default function ClinicOnboardingPage() {
  const { user, notify } = useApp();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clinic, setClinic] = useState(null);
  const [docs, setDocs] = useState([]);
  const [corrections, setCorrections] = useState([]);

  const [form, setForm] = useState({
    name: '',
    clinic_type: 'POLYCLINIC',
    registration_number: '',
    gstin: '',
    email: '',
    phone: '',
    address: '',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560038',
  });
  const [docType, setDocType] = useState('ESTABLISHMENT_LICENSE');
  const [selectedFile, setSelectedFile] = useState(null);

  const loadDossier = async () => {
    setLoading(true);
    try {
      const data = await api.get('/onboarding/clinics/me');
      if (data.clinic) {
        setClinic(data.clinic);
        setDocs(data.documents || []);
        setCorrections(data.corrections || []);
        setForm({
          name: data.clinic.name || '',
          clinic_type: data.clinic.clinic_type || 'POLYCLINIC',
          registration_number: data.clinic.registration_number || '',
          gstin: data.clinic.gstin || '',
          email: data.clinic.email || '',
          phone: data.clinic.phone || '',
          address: data.clinic.address || '',
          city: data.clinic.city || 'Bengaluru',
          state: data.clinic.state || 'Karnataka',
          postal_code: data.clinic.postal_code || '560038',
        });
        if (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'].includes(data.clinic.verification_status)) setStep(4);
      }
    } catch {
      // unauthenticated or not yet started
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) loadDossier();
    else setLoading(false);
  }, [user]);

  const handleSaveStep1 = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (!clinic) {
        const res = await api.post('/onboarding/clinics', form);
        setClinic(res.clinic);
      } else {
        const updated = await api.patch('/onboarding/clinics/me', form);
        setClinic(updated);
      }
      notify('Clinic profile saved', 'success');
      setStep(1);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.patch('/onboarding/clinics/me', form);
      setClinic(updated);
      notify('Branch address saved', 'success');
      setStep(2);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      notify('Please select a PDF, JPG, or PNG file before uploading.', 'error');
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('document_type', docType);
      fd.append('file', selectedFile);
      const uploaded = await api.upload('/onboarding/clinics/me/documents', fd);
      setDocs((prev) => [uploaded, ...prev]);
      setSelectedFile(null);
      notify('Compliance document uploaded securely', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDoc = async (docId) => {
    try {
      await api.del(`/onboarding/clinics/me/documents/${docId}`);
      setDocs((prev) => prev.filter((d) => d.id !== docId));
      notify('Document removed', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleSubmitForReview = async () => {
    setSaving(true);
    try {
      const res = await api.post('/onboarding/clinics/me/submit', {});
      setClinic(res);
      notify('Clinic dossier submitted for Super Admin verification!', 'success');
      setStep(4);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px', maxWidth: 920 }}>
        <div className="stackLg">
          <div className="rowBetween">
            <div>
              <h1 className="pageTitle">Clinic Onboarding Wizard</h1>
              <p className="pageSubtitle">Resumable 5-step setup for Clinical Establishment verification and multi-branch activation.</p>
            </div>
            {clinic && <StatusBadge status={clinic.verification_status} />}
          </div>

          {!user ? (
            <Card className="stackMd" style={{ textAlign: 'center' }}>
              <h2>Sign in as Clinic Owner to Resume or Start Onboarding</h2>
              <div className="rowWrap" style={{ justifyContent: 'center' }}>
                <Link href="/login?next=/onboarding"><Button variant="primary" pill>Sign In</Button></Link>
                <Link href="/register?role=CLINIC_OWNER"><Button variant="outline" pill>Register Clinic Owner</Button></Link>
              </div>
            </Card>
          ) : loading ? (
            <SkeletonLoader rows={4} />
          ) : (
            <>
              <ProgressBar value={Math.round(((step + 1) / STEPS.length) * 100)} label="Onboarding Progress" />
              <StepperForm steps={STEPS} currentStep={step} />

              {corrections.length > 0 && clinic?.verification_status === 'NEEDS_CORRECTION' && (
                <Card style={{ borderColor: 'var(--color-warning)', background: 'var(--color-warning-bg)' }}>
                  <strong>Action Required by Super Admin:</strong>
                  <p style={{ marginTop: 4, fontSize: '0.9rem' }}>{corrections[0].comments}</p>
                </Card>
              )}

              {clinic && (clinic.verification_status === 'REJECTED' || clinic.verification_status === 'SUSPENDED') && (
                <Card style={{ borderColor: 'var(--color-error)', background: '#FEF2F2' }}>
                  <strong>Clinic Status: {clinic.verification_status}</strong>
                  <p style={{ marginTop: 4, fontSize: '0.9rem', color: 'var(--color-error)' }}>
                    {clinic.rejection_reason || clinic.suspension_reason || 'Contact support for remediation steps.'}
                  </p>
                </Card>
              )}

              {step === 0 && (
                <Card>
                  <form onSubmit={handleSaveStep1} className="stackMd">
                    <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Step 1: Basic Clinic Profile</h2>
                    <div className="grid2">
                      <InputField label="Clinic Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="CarePlus Multi-Specialty Clinic" />
                      <SelectField
                        label="Facility Type"
                        value={form.clinic_type}
                        onChange={(e) => setForm({ ...form, clinic_type: e.target.value })}
                        options={[
                          { value: 'POLYCLINIC', label: 'Polyclinic' },
                          { value: 'GENERAL', label: 'General Practice' },
                          { value: 'SPECIALIST', label: 'Specialist Center' },
                          { value: 'PEDIATRIC', label: 'Pediatric Clinic' },
                          { value: 'DENTAL', label: 'Dental Studio' },
                        ]}
                      />
                    </div>
                    <div className="grid2">
                      <InputField label="CEA / Medical Registration No." value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} placeholder="KA-BLR-CEA-2026-102" />
                      <InputField label="GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} placeholder="29AABCC8821M1Z2" />
                    </div>
                    <div className="grid2">
                      <InputField label="Official Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                      <InputField label="Reception Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    </div>
                    <Button type="submit" variant="primary" loading={saving}>Save & Continue</Button>
                  </form>
                </Card>
              )}

              {step === 1 && (
                <Card>
                  <form onSubmit={handleSaveAddress} className="stackMd">
                    <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Step 2: Main Branch Physical Address</h2>
                    <InputField label="Street Address" required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                    <div className="grid3">
                      <InputField label="City" required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                      <InputField label="State" required value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
                      <InputField label="6-Digit PIN Code" required value={form.postal_code} onChange={(e) => setForm({ ...form, postal_code: e.target.value })} />
                    </div>
                    <div className="rowWrap">
                      <Button variant="outline" onClick={() => setStep(0)}>Back</Button>
                      <Button type="submit" variant="primary" loading={saving}>Save & Continue</Button>
                    </div>
                  </form>
                </Card>
              )}

              {step === 2 && (
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Step 3: Compliance Documents (10 MB Max PDF/JPG/PNG)</h2>
                  <form onSubmit={handleUploadDoc} className="rowWrap" style={{ alignItems: 'flex-end' }}>
                    <div style={{ minWidth: 220, flex: 1 }}>
                      <SelectField
                        label="Document Type"
                        value={docType}
                        onChange={(e) => setDocType(e.target.value)}
                        options={[
                          { value: 'ESTABLISHMENT_LICENSE', label: 'Clinical Establishment License' },
                          { value: 'REGISTRATION_CERTIFICATE', label: 'Registration Certificate' },
                          { value: 'TAX_ID', label: 'GST / PAN Document' },
                        ]}
                      />
                    </div>
                    <div style={{ flex: 1 }}>
                      <label className="srOnly" htmlFor="clinic_doc_file">Select file</label>
                      <input id="clinic_doc_file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} />
                    </div>
                    <Button type="submit" variant="secondary" loading={saving}><FileUp size={16} /> Upload</Button>
                  </form>

                  <div className="stackSm">
                    {docs.map((d) => (
                      <div key={d.id} className="rowBetween" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-border)' }}>
                        <span>{d.document_type} — <strong>{d.file_name}</strong></span>
                        <div className="rowWrap" style={{ gap: 8 }}>
                          <StatusBadge status={d.verification_status} />
                          <Button size="sm" variant="outline" onClick={() => handleDeleteDoc(d.id)}>Remove</Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rowWrap">
                    <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
                    <Button variant="primary" onClick={() => setStep(3)} disabled={docs.length === 0}>Review & Submit</Button>
                  </div>
                </Card>
              )}

              {step === 3 && (
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>Step 4: Final Review & Submission</h2>
                  <div className="stackSm" style={{ fontSize: '0.92rem' }}>
                    <div><strong>Clinic:</strong> {form.name} ({form.clinic_type})</div>
                    <div><strong>Registration:</strong> {form.registration_number || 'Pending'} • <strong>GSTIN:</strong> {form.gstin || 'N/A'}</div>
                    <div><strong>Address:</strong> {form.address}, {form.city}, {form.state} - {form.postal_code}</div>
                    <div><strong>Uploaded Documents:</strong> {docs.length}</div>
                  </div>
                  <div className="rowWrap">
                    <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
                    <Button variant="primary" loading={saving} onClick={handleSubmitForReview}>
                      <ShieldCheck size={16} /> Submit Dossier for Verification
                    </Button>
                  </div>
                </Card>
              )}

              {step === 4 && (
                <Card className="stackMd" style={{ textAlign: 'center', padding: 32 }}>
                  <CheckCircle2 size={44} color="var(--color-success)" style={{ margin: '0 auto' }} />
                  <h2 style={{ fontSize: '1.35rem', fontWeight: 800 }}>Dossier Status: {clinic?.verification_status}</h2>
                  <p style={{ color: 'var(--color-text-secondary)', maxWidth: 520, margin: '0 auto' }}>
                    Once approved by a Super Admin, your clinic tenant activates immediately across the Doctor, Receptionist, and Patient discovery portals.
                  </p>
                  <div className="rowWrap" style={{ justifyContent: 'center' }}>
                    <Link href="/owner"><Button variant="primary" pill>Open Clinic Owner Portal</Button></Link>
                    <Button variant="outline" pill onClick={() => setStep(0)}>Edit Details</Button>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </PublicLayout>
  );
}
