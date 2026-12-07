'use client';

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, InputField, TextareaField } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN } from '@/lib/i18n';

export default function DoctorPrescriptionsPage() {
  const { notify } = useApp();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionModal, setActionModal] = useState(null); // { type: 'correction'|'void', rx }
  const [reason, setReason] = useState('');
  const [newDiag, setNewDiag] = useState('');

  const load = () => {
    setLoading(true);
    api.get('/clinic/ehr/prescriptions').then(setRows).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const submitAction = async () => {
    try {
      if (actionModal.type === 'correction') {
        await api.post(`/clinic/ehr/prescriptions/${actionModal.rx.id}/correction`, {
          correction_reason: reason,
          diagnosis: newDiag || actionModal.rx.diagnosis,
        });
        notify('Corrected Rx version published (v+1)', 'success');
      } else {
        await api.post(`/clinic/ehr/prescriptions/${actionModal.rx.id}/void`, { void_reason: reason });
        notify('Prescription voided & QR invalidated', 'warning');
      }
      setActionModal(null);
      setReason('');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <DoctorShell pageTitle="Prescription History & Immutable Versions" breadcrumbs={[{ label: 'Prescriptions' }]}>
      <DataTable
        loading={loading}
        rows={rows}
        searchPlaceholder="Search Rx number, patient, or diagnosis..."
        columns={[
          { key: 'prescription_number', header: 'Rx No.', render: (r) => <div><strong>{r.prescription_number}</strong><div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>v{r.version_number}</div></div> },
          { key: 'patient_name', header: 'Patient', render: (r) => <div><strong>{r.patient_name}</strong><div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>{r.schid}</div></div> },
          { key: 'diagnosis', header: 'Diagnosis' },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'finalized_at', header: 'Issued', render: (r) => formatDateIN(r.finalized_at || r.updated_at) },
          {
            key: 'actions',
            header: 'Actions',
            render: (r) => (
              <div className="rowWrap">
                <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/clinic/ehr/prescriptions/${r.id}/pdf`, `${r.prescription_number}.pdf`)}>
                  <Download size={14} /> PDF
                </Button>
                {r.status === 'PUBLISHED' && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => { setNewDiag(r.diagnosis); setActionModal({ type: 'correction', rx: r }); }}>
                      Correct (v+1)
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setActionModal({ type: 'void', rx: r })}>
                      Void
                    </Button>
                  </>
                )}
              </div>
            ),
          },
        ]}
      />

      <ModalDialog
        open={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={actionModal?.type === 'correction' ? `Issue Corrected Version (${actionModal.rx.prescription_number})` : `Void Prescription (${actionModal?.rx?.prescription_number || ''})`}
        footer={
          <>
            <Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button>
            <Button variant={actionModal?.type === 'void' ? 'danger' : 'primary'} onClick={submitAction}>Confirm</Button>
          </>
        }
      >
        <div className="stackMd">
          {actionModal?.type === 'correction' && (
            <InputField label="Updated Diagnosis" value={newDiag} onChange={(e) => setNewDiag(e.target.value)} />
          )}
          <TextareaField
            label={actionModal?.type === 'correction' ? 'Mandatory Correction Reason' : 'Mandatory Void Reason'}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain clinical reason for audit log..."
          />
        </div>
      </ModalDialog>
    </DoctorShell>
  );
}
