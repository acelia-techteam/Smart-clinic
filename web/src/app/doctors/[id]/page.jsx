'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Calendar, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, ClinicianAvatar } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl } from '@/lib/clinicians';

export default function DoctorProfilePublicPage() {
  const params = useParams();
  const [doctor, setDoctor] = useState(null);
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    Promise.all([
      api.get(`/discovery/doctors/${params.id}`),
      api.get(`/discovery/slots?doctor_id=${params.id}&date=${today}`),
    ])
      .then(([doc, sl]) => {
        setDoctor(doc);
        setSlots((sl || []).slice(0, 12));
      })
      .finally(() => setLoading(false));
  }, [params.id, today]);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px', maxWidth: 980 }}>
        {loading ? (
          <SkeletonLoader rows={4} />
        ) : !doctor ? (
          <Card><p>Doctor profile not found.</p></Card>
        ) : (
          <div className="stackLg">
            <Card>
              <div className="rowBetween" style={{ alignItems: 'flex-start' }}>
                <div className="stackSm">
                  <div className="rowWrap">
                    <StatusBadge status="VERIFIED PRACTITIONER" tone="success" />
                    <StatusBadge status={`MCRN: ${doctor.medical_registration_number}`} tone="mint" />
                  </div>
                  <div className="rowWrap" style={{ gap: 16, marginTop: 8, alignItems: 'center' }}>
                    <ClinicianAvatar src={getClinicianAvatarUrl(doctor)} name={doctor.full_name} size={84} />
                    <div>
                      <h1 style={{ fontSize: '1.65rem', fontWeight: 800 }}>{doctor.full_name}</h1>
                      <p style={{ color: 'var(--color-primary-dark)', fontWeight: 600 }}>
                        {doctor.specialty} • {doctor.qualification} • {doctor.experience_years} years experience
                      </p>
                    </div>
                  </div>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem', maxWidth: 660 }}>{doctor.bio}</p>
                  <div className="rowWrap" style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    <MapPin size={15} /> {doctor.clinic_name} — {doctor.branch_name} ({doctor.clinic_address})
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>In-Clinic Fee</div>
                  <div className="tabularNums" style={{ fontSize: '1.6rem', fontWeight: 800 }}>{formatINR(doctor.consultation_fee)}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    Teleconsult: {formatINR(doctor.teleconsult_fee)}
                  </div>
                </div>
              </div>
              <div className="rowWrap" style={{ marginTop: 18 }}>
                <Link href={`/patient/book/${doctor.id}`}>
                  <Button variant="primary" pill><Calendar size={16} /> Book Fixed Slot or Join Live Queue</Button>
                </Link>
                <Link href="/doctors"><Button variant="outline" pill>Back to Directory</Button></Link>
              </div>
            </Card>

            <div className="grid2">
              <Card>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700, marginBottom: 12 }}>Today&apos;s Consultation Slots</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  {slots.map((s) => (
                    <Link
                      key={s.time}
                      href={s.is_available ? `/patient/book/${doctor.id}?slot=${s.time}` : '#'}
                      style={{
                        padding: '10px 8px',
                        borderRadius: 9999,
                        textAlign: 'center',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        border: `1.5px solid ${s.is_available ? 'var(--color-teal-border)' : 'var(--color-border)'}`,
                        background: s.is_available ? 'var(--color-mint-tint)' : 'var(--color-surface-subtle)',
                        color: s.is_available ? 'var(--color-primary-dark)' : 'var(--color-text-secondary)',
                        pointerEvents: s.is_available ? 'auto' : 'none',
                      }}
                    >
                      {s.time} {s.reason === 'BREAK' ? '(Break)' : ''}
                    </Link>
                  ))}
                </div>
              </Card>

              <Card>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700, marginBottom: 12 }}>Live OPD Snapshot</h2>
                <div className="stackSm" style={{ fontSize: '0.9rem' }}>
                  <div className="rowBetween">
                    <span style={{ color: 'var(--color-text-secondary)' }}>Current Queue</span>
                    <strong className="tabularNums">{doctor.patients_waiting} patients waiting</strong>
                  </div>
                  <div className="rowBetween">
                    <span style={{ color: 'var(--color-text-secondary)' }}>Estimated Wait</span>
                    <strong className="tabularNums">~{doctor.estimated_wait_mins} mins</strong>
                  </div>
                  <div className="rowBetween">
                    <span style={{ color: 'var(--color-text-secondary)' }}>Registration Council</span>
                    <strong>{doctor.registration_council}</strong>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
