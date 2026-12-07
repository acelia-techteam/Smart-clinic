'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button, Card, TextareaField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN } from '@/lib/i18n';

export default function AdminClinicVerifyPage() {
  const params = useParams();
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionModal, setActionModal] = useState(null); // { action, label, needsReason, danger }
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get(`/admin/clinics/${params.id}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [params.id]);

  const executeAction = async () => {
    if (!actionModal) return;
    setSubmitting(true);
    try {
      await api.post(`/admin/clinics/${params.id}/${actionModal.action}`, { reason });
      notify(`Clinic status updated (${actionModal.label})`, 'success');
      setActionModal(null);
      setReason('');
      await load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const clinic = data?.clinic;

  return (
    <AdminShell
      pageTitle={clinic ? clinic.name : 'Clinic Verification'}
      breadcrumbs={[{ label: 'Clinics', href: '/admin/clinics' }, { label: 'Dossier' }]}
    >
      {loading ? <SkeletonLoader rows={5} /> : !clinic ? <Card>Clinic not found.</Card> : (
        <div className="stackLg">
          <Card>
            <div className="rowBetween" style={{ alignItems: 'flex-start' }}>
              <div className="stackSm">
                <div className="rowWrap">
                  <StatusBadge status={clinic.verification_status} />
                  <StatusBadge status={clinic.clinic_type} tone="mint" />
                </div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 4 }}>{clinic.name}</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  CEA Reg: <strong>{clinic.registration_number || 'N/A'}</strong> • GSTIN: <strong>{clinic.gstin || 'N/A'}</strong>
                </p>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  {clinic.address}, {clinic.city}, {clinic.state} - {clinic.postal_code} • {clinic.phone}
                </p>
              </div>

              <div className="rowWrap">
                {clinic.verification_status === 'SUBMITTED' && (
                  <Button size="sm" variant="secondary" onClick={() => setActionModal({ action: 'review', label: 'Move to Under Review', needsReason: false })}>Start Review</Button>
                )}
                {['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CORRECTION'].includes(clinic.verification_status) && (
                  <>
                    <Button size="sm" variant="primary" onClick={() => setActionModal({ action: 'approve', label: 'Approve & Activate Clinic', needsReason: false })}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => setActionModal({ action: 'request-correction', label: 'Request Correction', needsReason: true })}>Request Correction</Button>
                    <Button size="sm" variant="danger" onClick={() => setActionModal({ action: 'reject', label: 'Reject Application', needsReason: true, danger: true })}>Reject</Button>
                  </>
                )}
                {clinic.verification_status === 'APPROVED' && (
                  <Button size="sm" variant="danger" onClick={() => setActionModal({ action: 'suspend', label: 'Suspend Clinic', needsReason: true, danger: true })}>Suspend</Button>
                )}
                {clinic.verification_status === 'SUSPENDED' && (
                  <Button size="sm" variant="primary" onClick={() => setActionModal({ action: 'reactivate', label: 'Reactivate Clinic', needsReason: false })}>Reactivate</Button>
                )}
              </div>
            </div>
          </Card>

          <div className="grid2">
            <Card>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Compliance Documents ({data.documents?.length || 0})</h3>
              <div className="stackSm">
                {(data.documents || []).map((doc) => (
                  <div key={doc.id} className="rowBetween" style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                    <div>
                      <strong>{doc.document_type}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{doc.file_name}</div>
                    </div>
                    <div className="rowWrap">
                      <StatusBadge status={doc.verification_status} />
                      <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/admin/clinics/${clinic.id}/documents/${doc.id}/download`, doc.file_name)}>
                        Download
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Verification & Audit History</h3>
              <div className="stackSm">
                {(data.history || []).map((h) => (
                  <div key={h.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)', fontSize: '0.84rem' }}>
                    <div className="rowBetween">
                      <span>{h.from_status || 'NEW'} → <strong>{h.to_status}</strong></span>
                      <span style={{ color: 'var(--color-text-secondary)' }}>{formatDateIN(h.created_at)}</span>
                    </div>
                    {h.reason && <div style={{ color: 'var(--color-text-secondary)', marginTop: 4 }}>{h.reason}</div>}
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <ModalDialog
            open={Boolean(actionModal)}
            onClose={() => setActionModal(null)}
            title={actionModal?.label || 'Confirm Action'}
            footer={
              <>
                <Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button>
                <Button variant={actionModal?.danger ? 'danger' : 'primary'} loading={submitting} onClick={executeAction}>
                  Confirm
                </Button>
              </>
            }
          >
            <div className="stackMd">
              <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                This action is logged to the immutable platform audit trail.
              </p>
              <TextareaField
                label={actionModal?.needsReason ? 'Mandatory Audit Reason' : 'Optional Admin Notes'}
                required={actionModal?.needsReason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Provide clear verification notes..."
              />
            </div>
          </ModalDialog>
        </div>
      )}
    </AdminShell>
  );
}
