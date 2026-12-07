'use client';

import React, { useEffect, useState } from 'react';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function AdminProvidersPage() {
  const { notify } = useApp();
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api.get('/marketplace/admin/providers').then(setProviders).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const verify = async (id, status) => {
    try {
      await api.post(`/marketplace/admin/providers/${id}/verify`, { status, reason: `Admin set status ${status}` });
      notify(`Provider marked ${status}`, 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <AdminShell pageTitle="Home Healthcare Provider Verification" breadcrumbs={[{ label: 'Providers' }]}>
      <DataTable
        loading={loading}
        rows={providers}
        searchPlaceholder="Search nurses, physios, or council registration..."
        columns={[
          { key: 'full_name', header: 'Provider', render: (r) => <div><strong>{r.full_name}</strong><div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.qualification}</div></div> },
          { key: 'specialty', header: 'Specialty' },
          { key: 'council_registration_number', header: 'Council Reg' },
          { key: 'verification_status', header: 'Status', render: (r) => <StatusBadge status={r.verification_status} /> },
          {
            key: 'actions',
            header: 'Verify',
            render: (r) => (
              <div className="rowWrap">
                {r.verification_status !== 'APPROVED' && (
                  <Button size="sm" variant="primary" onClick={() => verify(r.id, 'APPROVED')}>Approve</Button>
                )}
                {r.verification_status === 'APPROVED' && (
                  <Button size="sm" variant="outline" onClick={() => verify(r.id, 'SUSPENDED')}>Suspend</Button>
                )}
                {r.verification_status !== 'REJECTED' && r.verification_status !== 'APPROVED' && (
                  <Button size="sm" variant="danger" onClick={() => verify(r.id, 'REJECTED')}>Reject</Button>
                )}
              </div>
            ),
          },
        ]}
      />
    </AdminShell>
  );
}
