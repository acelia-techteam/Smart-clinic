'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { MapPin, Phone } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ClinicProfilePublicPage() {
  const params = useParams();
  const [clinic, setClinic] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/discovery/clinics/${params.id}`).then(setClinic).finally(() => setLoading(false));
  }, [params.id]);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px', maxWidth: 1020 }}>
        {loading ? <SkeletonLoader rows={4} /> : !clinic ? <Card>Clinic not found.</Card> : (
          <div className="stackLg">
            <Card>
              <div className="rowWrap" style={{ marginBottom: 8 }}>
                <StatusBadge status={clinic.clinic_type} tone="mint" />
                <StatusBadge status="VERIFIED CLINIC" tone="success" />
              </div>
              <h1 style={{ fontSize: '1.8rem', fontWeight: 800 }}>{clinic.name}</h1>
              <div className="rowWrap" style={{ marginTop: 8, color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>
                <span className="rowWrap" style={{ gap: 5 }}><MapPin size={15} /> {clinic.address}, {clinic.city}, {clinic.state}</span>
                <span className="rowWrap" style={{ gap: 5 }}><Phone size={15} /> {clinic.phone}</span>
              </div>
            </Card>

            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 14 }}>Branches ({clinic.branches?.length || 0})</h2>
              <div className="grid2">
                {(clinic.branches || []).map((b) => (
                  <Card key={b.id} compact>
                    <div className="rowBetween">
                      <strong>{b.name}</strong>
                      <StatusBadge status={b.operating_status} tone="success" />
                    </div>
                    <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>{b.address}, {b.city} - {b.postal_code}</p>
                  </Card>
                ))}
              </div>
            </div>

            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 14 }}>Doctors at {clinic.name}</h2>
              <div className="grid3">
                {(clinic.doctors || []).map((d) => (
                  <Card key={d.id} compact className="stackSm">
                    <strong style={{ fontSize: '1rem' }}>{d.full_name}</strong>
                    <span style={{ fontSize: '0.84rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>{d.specialty}</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{d.qualification}</span>
                    <div className="rowBetween" style={{ marginTop: 6 }}>
                      <strong>{formatINR(d.consultation_fee)}</strong>
                      <Link href={`/patient/book/${d.id}`}><Button size="sm" variant="primary">Book</Button></Link>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
