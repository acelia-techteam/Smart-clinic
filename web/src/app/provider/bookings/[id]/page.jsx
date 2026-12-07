'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { MapPin, Navigation, ShieldCheck } from 'lucide-react';
import { ProviderShell } from '@/components/portals/ProviderShell';
import { Button, Card, InputField, TextareaField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ProviderBookingExecutionPage() {
  const params = useParams();
  const { notify } = useApp();
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [arrivalOtp, setArrivalOtp] = useState('');
  const [vitals, setVitals] = useState({ bp: '122/78', pulse: '76', temp: '98.4°F', spo2: '98%' });
  const [observations, setObservations] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [checklist, setChecklist] = useState({
    identity_vitals: true,
    sterile_consumables: true,
    post_care_explained: true,
  });

  const load = () => {
    setLoading(true);
    api.get(`/marketplace/bookings/${params.id}`).then(setDetail).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [params.id]);

  const b = detail?.booking;

  const advance = async (status, extra = {}) => {
    try {
      await api.post(`/marketplace/provider/bookings/${params.id}/status`, { status, ...extra });
      notify(`Visit status updated to ${status}`, 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <ProviderShell pageTitle={b ? `Home Visit ${b.booking_ref}` : 'Visit Execution'} breadcrumbs={[{ label: 'Visit' }]}>
      {loading ? <SkeletonLoader rows={4} /> : !b ? <Card>Booking not found.</Card> : (
        <div className="grid2">
          <Card className="stackMd">
            <div className="rowBetween">
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>{b.service_name}</h2>
              <StatusBadge status={b.status} />
            </div>
            <div style={{ fontSize: '0.9rem' }}>
              <div><strong>Patient:</strong> {b.patient_name} ({b.patient_phone})</div>
              <div><strong>Schedule:</strong> {b.scheduled_date} at {b.scheduled_time}</div>
              <div style={{ marginTop: 6 }}><MapPin size={14} /> <strong>Address:</strong> {b.street_address}</div>
              <div style={{ marginTop: 6 }}><strong>Your Net Payout:</strong> {formatINR(b.provider_payout)} (Escrow: {b.settlement_status})</div>
            </div>

            <div className="stackSm" style={{ paddingTop: 10, borderTop: '1px solid var(--color-border)' }}>
              {b.status === 'REQUESTED' && (
                <Button variant="primary" onClick={() => advance('ACCEPTED')}>Accept Visit & Unlock Address</Button>
              )}
              {['ACCEPTED', 'CONFIRMED'].includes(b.status) && (
                <Button variant="primary" onClick={() => advance('PROVIDER_EN_ROUTE')}><Navigation size={15} /> Mark En Route</Button>
              )}
              {b.status === 'PROVIDER_EN_ROUTE' && (
                <div className="stackSm">
                  <InputField label="4-Digit Patient Arrival OTP" value={arrivalOtp} onChange={(e) => setArrivalOtp(e.target.value)} placeholder="Ask patient for 4-digit OTP" />
                  <Button variant="primary" onClick={() => advance('ARRIVED', { arrival_otp: arrivalOtp })}><ShieldCheck size={15} /> Confirm Arrival with OTP</Button>
                </div>
              )}
              {b.status === 'ARRIVED' && (
                <Button variant="primary" onClick={() => advance('SERVICE_IN_PROGRESS')}>Start Clinical Procedure</Button>
              )}
            </div>
          </Card>

          <Card className="stackMd">
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Clinical Service Notes & Completion</h2>
            {b.status === 'COMPLETED' ? (
              <div className="stackSm">
                <StatusBadge status="COMPLETED & T+1 SETTLEMENT SCHEDULED" tone="success" />
                <p style={{ fontSize: '0.9rem' }}><strong>Observations:</strong> {detail.service_record?.observations}</p>
              </div>
            ) : (
              <form
                className="stackMd"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const selectedChecks = Object.entries(checklist).filter(([, v]) => v).map(([k]) => k);
                  if (selectedChecks.length === 0) {
                    notify('Complete at least one clinical checklist item before closing visit', 'error');
                    return;
                  }
                  try {
                    await api.post(`/marketplace/provider/bookings/${params.id}/complete`, {
                      vitals,
                      observations,
                      checklist: selectedChecks,
                      follow_up_recommendation: followUp,
                    });
                    notify('Home visit completed & T+1 payout queued!', 'success');
                    load();
                  } catch (err) {
                    notify(err.message || 'Could not complete home visit', 'error');
                  }
                }}
              >
                <div className="grid2">
                  <InputField label="BP" value={vitals.bp} onChange={(e) => setVitals({ ...vitals, bp: e.target.value })} />
                  <InputField label="Pulse" value={vitals.pulse} onChange={(e) => setVitals({ ...vitals, pulse: e.target.value })} />
                  <InputField label="Temp" value={vitals.temp} onChange={(e) => setVitals({ ...vitals, temp: e.target.value })} />
                  <InputField label="SpO2" value={vitals.spo2} onChange={(e) => setVitals({ ...vitals, spo2: e.target.value })} />
                </div>
                <div className="stackSm" style={{ padding: 10, borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)', fontSize: '0.84rem' }}>
                  <strong>Clinical Completion Checklist (Required for T+1 Payout)</strong>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="checkbox" checked={checklist.identity_vitals} onChange={(e) => setChecklist({ ...checklist, identity_vitals: e.target.checked })} />
                    <span>Patient identity & baseline vitals verified</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="checkbox" checked={checklist.sterile_consumables} onChange={(e) => setChecklist({ ...checklist, sterile_consumables: e.target.checked })} />
                    <span>Sterile protocol & single-use consumables verified</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="checkbox" checked={checklist.post_care_explained} onChange={(e) => setChecklist({ ...checklist, post_care_explained: e.target.checked })} />
                    <span>Post-procedure instructions explained to patient</span>
                  </label>
                </div>
                <TextareaField label="Clinical Observations & Procedure Notes" required value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Sterile dressing changed; wound clean with zero exudate..." />
                <InputField label="Follow-Up Recommendation" value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="Re-dressing in 48 hours" />
                <Button type="submit" variant="primary" disabled={b.status !== 'SERVICE_IN_PROGRESS' && b.status !== 'ARRIVED'}>Complete Home Visit</Button>
              </form>
            )}
          </Card>
        </div>
      )}
    </ProviderShell>
  );
}
