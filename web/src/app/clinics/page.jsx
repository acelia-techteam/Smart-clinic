'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, MapPin, Users } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, SearchBar } from '@/components/ui/primitives';
import { EmptyState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function ClinicDirectoryPage() {
  const [clinics, setClinics] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async (q = search) => {
    setLoading(true);
    try {
      const rows = await api.get(`/discovery/clinics?search=${encodeURIComponent(q)}`);
      setClinics(rows || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(''); }, []);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px' }}>
        <div className="pageHeader">
          <div>
            <h1 className="pageTitle">Verified Clinic Directory</h1>
            <p className="pageSubtitle">Explore CEA-verified polyclinics and specialty centers running live Smart Queue schedules.</p>
          </div>
          <Link href="/doctors"><Button variant="outline" size="sm">Browse Doctors</Button></Link>
        </div>

        <Card compact style={{ marginBottom: 24 }}>
          <form className="rowWrap" onSubmit={(e) => { e.preventDefault(); load(); }}>
            <SearchBar value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clinic name, neighborhood, or city..." />
            <Button type="submit" variant="primary">Search Clinics</Button>
          </form>
        </Card>

        {loading ? <SkeletonLoader rows={3} /> : clinics.length === 0 ? (
          <EmptyState title="No clinics found" description="Try broadening your search query." />
        ) : (
          <div className="grid3">
            {clinics.map((c) => (
              <Card key={c.id} interactive className="stackSm" style={{ justifyContent: 'space-between' }}>
                <div className="stackSm">
                  <div className="rowBetween">
                    <StatusBadge status={c.clinic_type} tone="mint" />
                    <StatusBadge status="CEA VERIFIED" tone="success" />
                  </div>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: 4 }}>{c.name}</h2>
                  <p className="rowWrap" style={{ gap: 6, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    <MapPin size={14} /> {c.address}, {c.city} - {c.postal_code}
                  </p>
                  <div className="rowBetween" style={{ fontSize: '0.82rem', paddingTop: 8, borderTop: '1px solid var(--color-border)' }}>
                    <span><Building2 size={14} /> {c.branch_count} Branches</span>
                    <span><Users size={14} /> {c.doctor_count} Doctors</span>
                    <strong>{c.live_waiting_count} in queue</strong>
                  </div>
                </div>
                <Link href={`/clinics/${c.id}`} style={{ marginTop: 10 }}>
                  <Button variant="primary" fullWidth size="sm">View Clinic Profile</Button>
                </Link>
              </Card>
            ))}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
