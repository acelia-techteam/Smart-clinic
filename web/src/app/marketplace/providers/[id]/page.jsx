'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Star } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, ClinicianAvatar } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl } from '@/lib/clinicians';

export default function MarketplaceProviderDetailPage() {
  const params = useParams();
  const [provider, setProvider] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/marketplace/providers/${params.id}`).then(setProvider).finally(() => setLoading(false));
  }, [params.id]);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px', maxWidth: 940 }}>
        {loading ? <SkeletonLoader rows={4} /> : !provider ? <Card>Provider not found.</Card> : (
          <div className="stackLg">
            <Card className="stackSm">
              <div className="rowBetween">
                <StatusBadge status={`VERIFIED • ${provider.council_registration_number}`} tone="success" />
                <span className="rowWrap" style={{ gap: 4, fontWeight: 700 }}><Star size={16} color="var(--color-warning)" fill="var(--color-warning)" /> {provider.rating_avg} ({provider.rating_count} reviews)</span>
              </div>
              <div className="rowWrap" style={{ gap: 16, alignItems: 'center', marginTop: 6 }}>
                <ClinicianAvatar src={getClinicianAvatarUrl(provider)} name={provider.full_name} size={76} />
                <div>
                  <h1 style={{ fontSize: '1.65rem', fontWeight: 800 }}>{provider.full_name}</h1>
                  <p style={{ color: 'var(--color-primary-dark)', fontWeight: 600 }}>{provider.specialty} • {provider.qualification} • {provider.experience_years} yrs exp</p>
                </div>
              </div>
              <Link href="/marketplace"><Button variant="primary" pill style={{ marginTop: 8 }}>Book Home Visit</Button></Link>
            </Card>

            <Card>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 12 }}>Services Offered</h2>
              <div className="stackSm">
                {(provider.services || []).map((s) => (
                  <div key={s.code} className="rowBetween" style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                    <div>
                      <strong>{s.name}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{s.duration_minutes} mins</div>
                    </div>
                    <strong>{formatINR(s.effective_price)}</strong>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
