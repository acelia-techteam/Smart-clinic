'use client';

import React, { useEffect, useState } from 'react';
import { Download, FileUp, QrCode, Share2, ShieldOff } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { EmptyState, SkeletonLoader, StatusBadge, Tabs } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN } from '@/lib/i18n';

export default function PatientHealthVaultPage() {
  const { notify } = useApp();
  const [tab, setTab] = useState('prescriptions');
  const [rxs, setRxs] = useState([]);
  const [docs, setDocs] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(true);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [docForm, setDocForm] = useState({ title: '', document_type: 'LAB_REPORT', notes: '', file: null });
  const [shareOpen, setShareOpen] = useState(false);
  const [shareForm, setShareForm] = useState({ recipient_name: '', expires_in_hours: 24 });

  const load = async () => {
    if (!api.getStored(api.keys.ACCESS_TOKEN)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [rx, dc, tl, sh] = await Promise.all([
        api.get('/patient/prescriptions'),
        api.get('/patient/documents'),
        api.get('/patient/timeline'),
        api.get('/sharing/shares/my'),
      ]);
      setRxs(rx || []);
      setDocs(dc || []);
      setTimeline(tl || []);
      setShares(sh || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <PatientShell
      pageTitle="Medical Records & Health Vault"
      breadcrumbs={[{ label: 'Health Records' }]}
      contextualActions={
        <div className="rowWrap">
          <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}><FileUp size={15} /> Upload Lab Report</Button>
          <Button size="sm" variant="primary" onClick={() => setShareOpen(true)}><Share2 size={15} /> Share Records</Button>
        </div>
      }
    >
      <div className="stackLg">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabs={[
            { key: 'prescriptions', label: 'Prescriptions', count: rxs.length },
            { key: 'labs', label: 'Lab Reports & Scans', count: docs.length },
            { key: 'timeline', label: 'Chronological Timeline', count: timeline.length },
            { key: 'shares', label: 'Active Share Links', count: shares.filter((s) => !s.is_revoked).length },
          ]}
        />

        {loading ? <SkeletonLoader rows={4} /> : (() => {
          if (tab === 'prescriptions') {
            return rxs.length === 0 ? <EmptyState title="No published prescriptions yet" /> : (
              <div className="stackMd">
                {rxs.map((rx) => (
                  <Card key={rx.id} className="stackSm">
                    <div className="rowBetween">
                      <div>
                        <div className="rowWrap">
                          <strong>{rx.prescription_number}</strong>
                          <StatusBadge status={rx.status} />
                          <span style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>v{rx.version_number}</span>
                        </div>
                        <h2 style={{ fontSize: '1.08rem', fontWeight: 700, marginTop: 4 }}>{rx.diagnosis}</h2>
                        <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                          {rx.doctor_name} (MCRN: {rx.medical_registration_number}) • {rx.clinic_name} • {formatDateIN(rx.finalized_at)}
                        </div>
                      </div>
                      <Button size="sm" variant="primary" onClick={() => api.downloadBlob(`/patient/prescriptions/${rx.id}/pdf`, `${rx.prescription_number}.pdf`)}>
                        <Download size={14} /> Download PDF
                      </Button>
                    </div>

                    <div className="stackSm" style={{ padding: 12, borderRadius: 10, background: 'var(--color-mint-tint)' }}>
                      {(rx.medications || []).map((m) => (
                        <div key={m.id} className="rowBetween" style={{ fontSize: '0.86rem' }}>
                          <span><strong>{m.medicine_name}</strong> ({m.generic_name}) — {m.dosage}</span>
                          <span>{m.frequency} × {m.duration} ({m.food_instructions})</span>
                        </div>
                      ))}
                    </div>

                    <div className="rowBetween" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                      <span>SHA-256: <code>{rx.document_checksum?.slice(0, 24)}...</code></span>
                      <span className="rowWrap" style={{ gap: 4 }}><QrCode size={13} /> Verify Token: <code>{rx.verification_token}</code></span>
                    </div>
                  </Card>
                ))}
              </div>
            );
          }

          if (tab === 'labs') {
            return docs.length === 0 ? <EmptyState title="No lab reports uploaded" /> : (
              <div className="grid2">
                {docs.map((d) => (
                  <Card key={d.id} compact className="stackSm">
                    <div className="rowBetween">
                      <strong>{d.title}</strong>
                      <StatusBadge status={d.document_type} tone="mint" />
                    </div>
                    <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>{d.notes || 'Diagnostic attachment'}</p>
                    <div className="rowBetween" style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                      <span>{formatDateIN(d.created_at)}</span>
                      <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/patient/documents/${d.id}/download`, `${d.title}.pdf`)}>
                        <Download size={14} /> Download
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            );
          }

          if (tab === 'timeline') {
            return (
              <div className="stackSm">
                {timeline.map((t, i) => (
                  <Card key={i} compact className="rowBetween">
                    <div>
                      <div className="rowWrap">
                        <StatusBadge status={t.kind} tone="mint" />
                        <strong>{t.title}</strong>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>{t.subtitle} • {t.ref}</div>
                    </div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{formatDateIN(t.event_date)}</span>
                  </Card>
                ))}
              </div>
            );
          }

          return (
            <div className="stackSm">
              {shares.length === 0 ? <EmptyState title="No share links created" /> : shares.map((s) => (
                <Card key={s.id} compact className="rowBetween">
                  <div>
                    <strong>Shared with: {s.recipient_name}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                      Views: {s.view_count} • Expires: {formatDateIN(s.expires_at)} • Token: <code>{s.share_token}</code>
                    </div>
                  </div>
                  <div className="rowWrap">
                    <StatusBadge status={s.is_revoked ? 'REVOKED' : 'ACTIVE'} tone={s.is_revoked ? 'error' : 'success'} />
                    {!s.is_revoked && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          await api.del(`/sharing/share/${s.id}`);
                          notify('Share link revoked immediately', 'warning');
                          load();
                        }}
                      >
                        <ShieldOff size={14} /> Revoke
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          );
        })()}
      </div>

      <ModalDialog open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Medical Document (15 MB Max)">
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData();
            fd.append('title', docForm.title);
            fd.append('document_type', docForm.document_type);
            fd.append('notes', docForm.notes);
            if (docForm.file) fd.append('file', docForm.file);
            await api.upload('/patient/documents', fd);
            notify('Document uploaded to encrypted Health Vault', 'success');
            setUploadOpen(false);
            setDocForm({ title: '', document_type: 'LAB_REPORT', notes: '', file: null });
            load();
          }}
        >
          <InputField label="Document Title" required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} placeholder="HbA1c & Lipid Profile Report" />
          <SelectField
            label="Category"
            value={docForm.document_type}
            onChange={(e) => setDocForm({ ...docForm, document_type: e.target.value })}
            options={[
              { value: 'LAB_REPORT', label: 'Laboratory Report' },
              { value: 'RADIOLOGY_SCAN', label: 'Radiology / Imaging Scan' },
              { value: 'DISCHARGE_SUMMARY', label: 'Discharge Summary' },
            ]}
          />
          <InputField label="Notes" value={docForm.notes} onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })} />
          <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setDocForm({ ...docForm, file: e.target.files?.[0] || null })} />
          <Button type="submit" variant="primary">Upload to Vault</Button>
        </form>
      </ModalDialog>

      <ModalDialog open={shareOpen} onClose={() => setShareOpen(false)} title="Create Time-Bound Record Share Link">
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await api.post('/sharing/share', { ...shareForm, categories: ['PRESCRIPTION', 'LAB_REPORT'] });
            notify(`Share token created: ${res.share_token}`, 'success');
            setShareOpen(false);
            setShareForm({ recipient_name: '', expires_in_hours: 24 });
            setTab('shares');
            load();
          }}
        >
          <InputField label="Specialist / Hospital Name" required value={shareForm.recipient_name} onChange={(e) => setShareForm({ ...shareForm, recipient_name: e.target.value })} placeholder="Dr. Arjun Mehta (Cardiology)" />
          <InputField label="Expiry Window (Hours, 1–168)" type="number" value={shareForm.expires_in_hours} onChange={(e) => setShareForm({ ...shareForm, expires_in_hours: Number(e.target.value) })} />
          <Button type="submit" variant="primary">Generate Cryptographic Share Link</Button>
        </form>
      </ModalDialog>
    </PatientShell>
  );
}
