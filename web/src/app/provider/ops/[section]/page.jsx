'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ProviderShell } from '@/components/portals/ProviderShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ProviderOpsSectionPage() {
  const params = useParams();
  const sec = params.section;
  const { notify } = useApp();
  const [dash, setDash] = useState(null);
  const [catalogServices, setCatalogServices] = useState([]);
  const [selectedServices, setSelectedServices] = useState({});
  const [availRows, setAvailRows] = useState([]);
  const [postalText, setPostalText] = useState('');
  const [loading, setLoading] = useState(true);
  const [profileForm, setProfileForm] = useState({});
  const [credName, setCredName] = useState('council_registration_2026.pdf');

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const load = async () => {
    setLoading(true);
    try {
      const [d, catSvcs] = await Promise.all([
        api.get('/marketplace/provider/dashboard'),
        sec === 'services' ? api.get('/marketplace/services').catch(() => []) : Promise.resolve([]),
      ]);
      setDash(d);
      setProfileForm(d.provider || {});
      try { setPostalText((JSON.parse(d.provider?.postal_codes_json || '[]') || []).join(', ')); } catch { setPostalText(''); }
      if (sec === 'services') {
        setCatalogServices(catSvcs || []);
        const map = {};
        for (const ps of (d.services || [])) map[ps.service_code] = ps.custom_price || ps.base_price;
        setSelectedServices(map);
      }
      if (sec === 'availability') {
        setAvailRows(
          (d.availability || []).length
            ? d.availability
            : DAYS.map((_, idx) => ({ day_of_week: idx, start_time: '09:00', end_time: '18:00', is_available: idx === 6 ? 0 : 1 }))
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [sec]);

  const titles = {
    requests: 'Incoming Booking Requests',
    bookings: 'Accepted & Completed Visits',
    verification: 'Credential Upload & Verification Status',
    services: 'Service & Custom Pricing Management',
    availability: 'Weekly Shift Calendar (30m Buffer)',
    areas: 'Service Area PIN Codes',
    earnings: 'Earnings & 15% Commission Ledger',
    settlements: 'Settlement History & UPI Payout Settings',
    reviews: 'Patient Reviews',
    support: 'Provider Support',
    profile: 'Provider Profile',
  };

  return (
    <ProviderShell pageTitle={titles[sec] || 'Provider Operations'} breadcrumbs={[{ label: titles[sec] || sec }]}>
      {loading ? <SkeletonLoader rows={4} /> : (() => {
        switch (sec) {
          case 'requests':
          case 'bookings':
            return (
              <DataTable
                rows={dash?.bookings || []}
                columns={[
                  { key: 'booking_ref', header: 'Ref' },
                  { key: 'service_name', header: 'Service' },
                  { key: 'street_address', header: 'Location' },
                  { key: 'provider_payout', header: 'Payout', render: (r) => formatINR(r.provider_payout) },
                  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  { key: 'open', header: 'Manage', render: (r) => <Link href={`/provider/bookings/${r.id}`}><Button size="sm" variant="primary">Open</Button></Link> },
                ]}
              />
            );
          case 'verification':
            return (
              <div className="stackLg">
                <Card className="rowBetween">
                  <div>
                    <strong>Verification Status</strong>
                    <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>Council: {dash?.provider?.council_registration_number}</div>
                  </div>
                  <StatusBadge status={dash?.provider?.verification_status} />
                </Card>
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Upload Nursing / Medical Council Credential</h2>
                  <div className="rowWrap">
                    <InputField label="Document Filename" value={credName} onChange={(e) => setCredName(e.target.value)} />
                    <Button
                      variant="primary"
                      style={{ marginTop: 22 }}
                      onClick={async () => {
                        await api.post('/marketplace/provider/credentials', { credential_type: 'COUNCIL_REGISTRATION', file_name: credName });
                        notify('Credential uploaded for review', 'success');
                        load();
                      }}
                    >
                      Upload Credential
                    </Button>
                  </div>
                </Card>
              </div>
            );
          case 'services':
            return (
              <div className="stackLg">
                <div className="grid2">
                  {(catalogServices.length ? catalogServices : dash?.services || []).map((s) => {
                    const code = s.service_code || s.code;
                    const enabled = selectedServices[code] !== undefined;
                    return (
                      <Card key={code} compact className="stackSm">
                        <div className="rowBetween">
                          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={(e) => {
                                setSelectedServices((prev) => {
                                  const next = { ...prev };
                                  if (e.target.checked) next[code] = s.base_price || 600;
                                  else delete next[code];
                                  return next;
                                });
                              }}
                            />
                            <span>{s.name}</span>
                          </label>
                          <StatusBadge status={`${s.duration_minutes || 45}m`} tone="mint" />
                        </div>
                        {enabled && (
                          <InputField
                            label="Custom Service Fee (INR)"
                            type="number"
                            value={selectedServices[code]}
                            onChange={(e) => setSelectedServices((prev) => ({ ...prev, [code]: Number(e.target.value) }))}
                          />
                        )}
                      </Card>
                    );
                  })}
                </div>
                <Button
                  variant="primary"
                  onClick={async () => {
                    try {
                      const payload = Object.entries(selectedServices).map(([service_code, custom_price]) => ({ service_code, custom_price: Number(custom_price) }));
                      await api.put('/marketplace/provider/services', { services: payload });
                      notify('Offered home healthcare services updated', 'success');
                      load();
                    } catch (err) { notify(err.message, 'error'); }
                  }}
                >
                  Save Services & Custom Pricing
                </Button>
              </div>
            );
          case 'availability':
            return (
              <Card className="stackMd">
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Weekly Home Visit Availability (30-Min Sterilization Buffer Applied)</h2>
                {availRows.map((a, idx) => (
                  <div key={idx} className="rowWrap" style={{ gap: 10, alignItems: 'center' }}>
                    <strong style={{ width: 38 }}>{DAYS[a.day_of_week] || `D${idx}`}</strong>
                    <input type="time" value={a.start_time || '09:00'} onChange={(e) => setAvailRows((p) => p.map((x, i) => (i === idx ? { ...x, start_time: e.target.value } : x)))} />
                    <input type="time" value={a.end_time || '18:00'} onChange={(e) => setAvailRows((p) => p.map((x, i) => (i === idx ? { ...x, end_time: e.target.value } : x)))} />
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input type="checkbox" checked={Boolean(a.is_available)} onChange={(e) => setAvailRows((p) => p.map((x, i) => (i === idx ? { ...x, is_available: e.target.checked ? 1 : 0 } : x)))} />
                      Available
                    </label>
                  </div>
                ))}
                <Button
                  variant="primary"
                  onClick={async () => {
                    try {
                      await api.put('/marketplace/provider/availability', { availability: availRows });
                      notify('Provider shift calendar saved', 'success');
                      load();
                    } catch (err) { notify(err.message, 'error'); }
                  }}
                >
                  Save Availability Windows
                </Button>
              </Card>
            );
          case 'areas':
            return (
              <Card>
                <form
                  className="stackMd"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const codes = postalText.split(',').map((s) => s.trim()).filter(Boolean);
                      await api.patch('/marketplace/provider/profile', {
                        city: profileForm.city,
                        service_radius_km: Number(profileForm.service_radius_km || 10),
                        postal_codes: codes,
                      });
                      notify('Service PIN codes updated', 'success');
                      load();
                    } catch (err) { notify(err.message, 'error'); }
                  }}
                >
                  <div className="grid2">
                    <InputField label="Operating City" required value={profileForm.city || ''} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} />
                    <InputField label="Service Radius (km)" type="number" required value={profileForm.service_radius_km || 10} onChange={(e) => setProfileForm({ ...profileForm, service_radius_km: Number(e.target.value) })} />
                  </div>
                  <InputField label="Serviced PIN Codes (comma-separated)" required value={postalText} onChange={(e) => setPostalText(e.target.value)} placeholder="560038, 560034, 560102" />
                  <Button type="submit" variant="primary">Save Service Area Coverage</Button>
                </form>
              </Card>
            );
          case 'support':
            return (
              <Card className="stackMd">
                <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Provider Onboarding & Payout Desk</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                  For urgent home visit routing issues, arrival OTP disputes, or T+1 settlement holds, email <strong>providers@smartclinicos.in</strong> or call escalation helpline <strong>1800-108-7247</strong>.
                </p>
                <div className="rowWrap">
                  <StatusBadge status="ESCROW PROTECTED (85% + 100% TRAVEL)" tone="success" />
                  <StatusBadge status={`VERIFICATION: ${dash?.provider?.verification_status || 'PENDING'}`} tone="mint" />
                </div>
              </Card>
            );
          case 'earnings':
          case 'settlements':
            return (
              <div className="stackLg">
                <div className="kpiGrid">
                  <Card><div className="kpiLabel">Completed Payouts</div><div className="kpiValue">{formatINR(dash?.earnings?.completed_payout_inr)}</div></Card>
                  <Card><div className="kpiLabel">15% Platform Commission</div><div className="kpiValue">{formatINR(dash?.earnings?.platform_commission_inr)}</div></Card>
                  <Card><div className="kpiLabel">Pending Escrow</div><div className="kpiValue">{formatINR(dash?.earnings?.pending_escrow_inr)}</div></Card>
                  <Card><div className="kpiLabel">Payout UPI</div><div className="kpiValue" style={{ fontSize: '1rem' }}>{dash?.provider?.payout_upi_id || 'Not set'}</div></Card>
                </div>
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.patch('/marketplace/provider/profile', { payout_upi_id: profileForm.payout_upi_id });
                      notify('Payout UPI updated', 'success');
                      load();
                    }}
                  >
                    <InputField label="Settlement UPI ID" value={profileForm.payout_upi_id} onChange={(e) => setProfileForm({ ...profileForm, payout_upi_id: e.target.value })} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Save Payout UPI</Button>
                  </form>
                </Card>
              </div>
            );
          case 'reviews':
            return (
              <div className="stackSm">
                {(dash?.reviews || []).map((r) => (
                  <Card key={r.id} compact>
                    <strong>{r.patient_name} — {r.rating} ★</strong>
                    <p style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>{r.comment}</p>
                  </Card>
                ))}
              </div>
            );
          default:
            return (
              <Card>
                <form
                  className="stackMd"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.patch('/marketplace/provider/profile', profileForm);
                    notify('Provider profile saved', 'success');
                    load();
                  }}
                >
                  <div className="grid2">
                    <InputField label="Specialty" value={profileForm.specialty} onChange={(e) => setProfileForm({ ...profileForm, specialty: e.target.value })} />
                    <InputField label="Service Radius (km)" type="number" value={profileForm.service_radius_km} onChange={(e) => setProfileForm({ ...profileForm, service_radius_km: Number(e.target.value) })} />
                  </div>
                  <Button type="submit" variant="primary">Save Provider Profile</Button>
                </form>
              </Card>
            );
        }
      })()}
    </ProviderShell>
  );
}
