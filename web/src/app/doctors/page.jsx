'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, MapPin, Star, Stethoscope } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, ClinicianAvatar, SearchBar, SelectField } from '@/components/ui/primitives';
import { EmptyState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl } from '@/lib/clinicians';

export default function DoctorDirectoryPage() {
  const [doctors, setDoctors] = useState([]);
  const [specialties, setSpecialties] = useState([]);
  const [search, setSearch] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async (q = search, spec = specialty) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (spec) params.set('specialty', spec);
      const rows = await api.get(`/discovery/doctors?${params.toString()}`);
      setDoctors(rows || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/discovery/specialties').then(setSpecialties).catch(() => {});
    const initialQ = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('q') || new URLSearchParams(window.location.search).get('search') || '') : '';
    if (initialQ) setSearch(initialQ);
    load(initialQ, '');
  }, []);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px' }}>
        <div className="pageHeader">
          <div>
            <h1 className="pageTitle">Verified Doctor Directory</h1>
            <p className="pageSubtitle">Discover NMC/State Council-verified doctors with live OPD wait times and instant slot booking.</p>
          </div>
          <Link href="/clinics"><Button variant="outline" size="sm">Browse Clinics</Button></Link>
        </div>

        <Card compact style={{ marginBottom: 24 }}>
          <form
            className="rowWrap"
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
          >
            <SearchBar value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search doctor name, specialty, or clinic..." />
            <div style={{ minWidth: 200 }}>
              <SelectField
                id="spec_filter"
                aria-label="Filter by Specialty"
                value={specialty}
                onChange={(e) => {
                  setSpecialty(e.target.value);
                  load(search, e.target.value);
                }}
                options={[
                  { value: '', label: 'All Specialties' },
                  ...specialties.map((s) => ({ value: s.specialty, label: `${s.specialty} (${s.doctor_count})` })),
                ]}
              />
            </div>
            <Button type="submit" variant="primary">Search</Button>
          </form>
        </Card>

        {loading ? (
          <SkeletonLoader rows={4} />
        ) : doctors.length === 0 ? (
          <EmptyState title="No verified doctors match your filter" description="Try clearing your search filter or browsing another specialty." />
        ) : (
          <div className="grid3">
            {doctors.map((d) => (
              <Card key={d.id} interactive className="stackSm" style={{ justifyContent: 'space-between' }}>
                <div className="stackSm">
                  <div className="rowBetween">
                    <StatusBadge status="NMC VERIFIED" tone="success" />
                    <span className="rowWrap" style={{ gap: 4, fontSize: '0.82rem', fontWeight: 700 }}>
                      <Star size={14} color="var(--color-warning)" fill="var(--color-warning)" /> {d.rating_avg} ({d.rating_count})
                    </span>
                  </div>
                  <div className="rowWrap" style={{ gap: 12, marginTop: 6, flexWrap: 'nowrap', alignItems: 'center' }}>
                    <ClinicianAvatar src={getClinicianAvatarUrl(d)} name={d.full_name} size={58} />
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>{d.full_name}</h2>
                      <div style={{ fontSize: '0.84rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>{d.specialty} • {d.experience_years} yrs exp</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{d.qualification}</div>
                  <div className="rowWrap" style={{ gap: 6, fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                    <MapPin size={14} /> {d.clinic_name} ({d.clinic_city})
                  </div>
                  <div className="rowBetween" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--color-mint-tint)', marginTop: 4, fontSize: '0.82rem' }}>
                    <span className="rowWrap" style={{ gap: 5 }}><Clock size={14} /> {d.patients_waiting} waiting (~{d.estimated_wait_mins}m)</span>
                    <strong className="tabularNums">{formatINR(d.consultation_fee)}</strong>
                  </div>
                </div>
                <div className="rowWrap" style={{ marginTop: 10 }}>
                  <Link href={`/doctors/${d.id}`} style={{ flex: 1 }}>
                    <Button variant="outline" fullWidth size="sm" pill>View Profile</Button>
                  </Link>
                  <Link href={`/patient/book/${d.id}`} style={{ flex: 1 }}>
                    <Button variant="primary" fullWidth size="sm" pill><Stethoscope size={14} /> Book</Button>
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
