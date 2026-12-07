'use client';

import React, { useEffect, useState } from 'react';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button, TextareaField } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function AdminDoctorsPage() {
  const { notify } = useApp();
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [reason, setReason] = useState('');

  const load = () => {
    setLoading(true);
    api.get('/admin/doctors').then(setDoctors).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const openModal = async (doc) => {
    setSelected(doc);
    setDetail(null);
    setReason('');
    try {
      const res = await api.get(`/admin/doctors/${doc.id}`);
      setDetail(res);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const act = async (docId, action) => {
    try {
      await api.post(`/admin/doctors/${docId}/${action}`, { reason, notes: reason });
      notify(`Doctor status updated (${action})`, 'success');
      setSelected(null);
      setDetail(null);
      setReason('');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <AdminShell pageTitle="Doctor Directory & MCRN Verification" breadcrumbs={[{ label: 'Doctors' }]}>
      <DataTable
        loading={loading}
        rows={doctors}
        searchPlaceholder="Search doctors, MCRN, or clinic..."
        columns={[
          { key: 'full_name', header: 'Doctor', render: (r) => <div><strong>{r.full_name}</strong><div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.qualification}</div></div> },
          { key: 'specialty', header: 'Specialty' },
          { key: 'medical_registration_number', header: 'MCRN', render: (r) => <span>{r.medical_registration_number}<div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>{r.registration_council}</div></span> },
          { key: 'clinic_name', header: 'Clinic' },
          { key: 'verification_status', header: 'Status', render: (r) => <StatusBadge status={r.verification_status} /> },
          {
            key: 'actions',
            header: 'Actions',
            render: (r) => (
              <Button size="sm" variant={r.verification_status === 'PENDING' ? 'primary' : 'outline'} onClick={() => openModal(r)}>
                {r.verification_status === 'PENDING' ? 'Verify MCRN' : 'View'}
              </Button>
            ),
          },
        ]}
      />

      <ModalDialog
        open={Boolean(selected)}
        onClose={() => { setSelected(null); setDetail(null); }}
        title={selected ? `Verify ${selected.full_name}` : 'Doctor Verification'}
        footer={
          selected && (
            <>
              <Button variant="outline" onClick={() => { setSelected(null); setDetail(null); }}>Close</Button>
              {selected.verification_status === 'PENDING' && (
                <Button variant="secondary" onClick={() => act(selected.id, 'review')}>Mark Review</Button>
              )}
              {selected.verification_status === 'APPROVED' ? (
                <Button variant="danger" onClick={() => act(selected.id, 'suspend')}>Suspend</Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => act(selected.id, 'request-correction')}>Correction</Button>
                  <Button variant="danger" onClick={() => act(selected.id, 'reject')}>Reject</Button>
                  <Button variant="primary" onClick={() => act(selected.id, 'approve')}>Approve MCRN</Button>
                </>
              )}
            </>
          )
        }
      >
        {selected && (
          <div className="stackMd">
            <div style={{ fontSize: '0.9rem' }}>
              <div><strong>Registration:</strong> {selected.medical_registration_number}</div>
              <div><strong>Council:</strong> {selected.registration_council}</div>
              <div><strong>Clinic:</strong> {selected.clinic_name}</div>
            </div>
            <div>
              <strong>Uploaded Credentials ({detail?.credentials?.length ?? 0}):</strong>
              {(detail?.credentials || []).map((c) => (
                <div key={c.id} className="rowBetween" style={{ fontSize: '0.82rem', padding: '4px 0' }}>
                  <span>{c.document_type}: {c.file_name}</span>
                  <StatusBadge status={c.verification_status} />
                </div>
              ))}
            </div>
            {detail?.history?.length > 0 && (
              <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                <strong>Latest Audit:</strong> {detail.history[0].from_status} → {detail.history[0].to_status} ({detail.history[0].reason})
              </div>
            )}
            <TextareaField label="Verification Notes / Correction / Rejection Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
      </ModalDialog>
    </AdminShell>
  );
}
