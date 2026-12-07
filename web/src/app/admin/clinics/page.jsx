'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/portals/AdminShell';
import { Button } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function AdminClinicsDirectoryPage() {
  const [clinics, setClinics] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/clinics').then(setClinics).finally(() => setLoading(false));
  }, []);

  return (
    <AdminShell
      pageTitle="Clinic Directory"
      breadcrumbs={[{ label: 'Clinics' }]}
      contextualActions={<Link href="/admin/clinics/pending"><Button size="sm" variant="secondary">Pending Queue</Button></Link>}
    >
      <DataTable
        loading={loading}
        rows={clinics}
        searchPlaceholder="Search clinics by name, city, or CEA registration..."
        columns={[
          { key: 'name', header: 'Clinic Name', render: (r) => <div><strong>{r.name}</strong><div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.city}, {r.state}</div></div> },
          { key: 'clinic_type', header: 'Type' },
          { key: 'registration_number', header: 'CEA Reg No.' },
          { key: 'plan_code', header: 'Plan', render: (r) => <StatusBadge status={r.plan_code || 'TRIAL'} tone="mint" /> },
          { key: 'verification_status', header: 'Status', render: (r) => <StatusBadge status={r.verification_status} /> },
          { key: 'actions', header: 'Actions', render: (r) => <Link href={`/admin/clinics/${r.id}`}><Button size="sm" variant="outline">Inspect & Verify</Button></Link> },
        ]}
      />
    </AdminShell>
  );
}
