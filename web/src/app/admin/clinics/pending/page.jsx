'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function AdminPendingClinicsPage() {
  const [clinics, setClinics] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/clinics?status=SUBMITTED,UNDER_REVIEW,NEEDS_CORRECTION').then(setClinics).finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell pageTitle="Pending Clinic Approvals" breadcrumbs={[{ label: 'Clinics', href: '/admin/clinics' }, { label: 'Pending' }]}>
      <DataTable
        loading={loading}
        rows={clinics}
        emptyTitle="No clinics awaiting verification"
        emptyDescription="All submitted clinic onboarding dossiers have been reviewed."
        columns={[
          { key: 'name', header: 'Clinic', render: (r) => <strong>{r.name}</strong> },
          { key: 'city', header: 'City' },
          { key: 'registration_number', header: 'Registration No.' },
          { key: 'verification_status', header: 'Stage', render: (r) => <StatusBadge status={r.verification_status} /> },
          { key: 'actions', header: 'Review', render: (r) => <Link href={`/admin/clinics/${r.id}`}><Button size="sm" variant="primary">Open Verification</Button></Link> },
        ]}
      />
    </AdminShell>
  );
}
