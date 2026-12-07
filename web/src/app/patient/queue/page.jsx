'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { io } from 'socket.io-client';
import { PatientShell } from '@/components/portals/PatientShell';
import { SmartQueueTracker } from '@/components/domain/SmartQueueTracker';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { EmptyState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function PatientSmartQueuePage() {
  const { notify } = useApp();
  const [ticket, setTicket] = useState(null);
  const [departure, setDeparture] = useState(null);
  const [bufferMins, setBufferMins] = useState(15);
  const [originAddress, setOriginAddress] = useState('Domlur 2nd Stage, Bengaluru');
  const [locationConsent, setLocationConsent] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    if (!api.getStored(api.keys.ACCESS_TOKEN)) {
      setLoading(false);
      return;
    }
    try {
      const tk = await api.get('/patient/queue-ticket');
      setTicket(tk);
      if (tk?.appointment_id) {
        const dep = await api.get(`/patient/traffic/departure-recommendation/${tk.appointment_id}?arrival_buffer_minutes=${bufferMins}&origin_address=${encodeURIComponent(originAddress)}&location_consent=${locationConsent}`);
        setDeparture(dep);
      }
    } catch (err) {
      notify(err?.message || 'Unable to sync queue status while offline', 'error');
    } finally {
      setLoading(false);
    }
  }, [bufferMins, originAddress, locationConsent, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!ticket?.clinic_id) return undefined;
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = io(api.socketBase, {
      transports: ['websocket', 'polling'],
      auth: { token },
    });
    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('join:clinic', { clinicId: ticket.clinic_id, doctorId: ticket.doctor_id });
    });
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('queue:updated', loadAll);
    const pollTimer = setInterval(() => {
      if (!socket.connected) loadAll();
    }, 10000);
    return () => {
      clearInterval(pollTimer);
      socket.disconnect();
    };
  }, [ticket?.clinic_id, ticket?.doctor_id, loadAll]);

  const handleQrCheckIn = async () => {
    if (!ticket) return;
    await api.post('/patient/qr-checkin', { clinic_id: ticket.clinic_id, appointment_id: ticket.appointment_id });
    notify('QR Self Check-In completed! Reception notified.', 'success');
    loadAll();
  };

  const updateStage = async (stage) => {
    if (!ticket) return;
    await api.post('/patient/traffic/update-origin', { appointment_id: ticket.appointment_id, journey_stage: stage });
    notify(`Status updated to ${stage.replace(/_/g, ' ')}`, 'success');
    loadAll();
  };

  return (
    <PatientShell pageTitle="Live Queue & Smart Traffic Intelligence" breadcrumbs={[{ label: 'Smart Queue' }]}>
      {loading ? <SkeletonLoader rows={5} /> : !ticket ? (
        <EmptyState
          title="No active OPD queue ticket right now"
          description="Book a doctor or join a live virtual queue to track real-time turns and traffic-calibrated departure times."
          action={<Link href="/doctors"><Button variant="primary" pill>Find Doctors & Join Queue</Button></Link>}
        />
      ) : (
        <div className="stackLg">
          <div className="rowBetween">
            <div className="rowWrap" style={{ gap: 8 }}>
              <StatusBadge
                status={socketConnected ? 'LIVE WEBSOCKET CONNECTED' : '10S POLLING FALLBACK ACTIVE'}
                tone={socketConnected ? 'success' : 'warning'}
              />
              {departure && (
                <StatusBadge
                  status={departure.is_live_traffic ? 'GOOGLE ROUTES LIVE TRAFFIC' : 'TRAFFIC ESTIMATE FALLBACK'}
                  tone={departure.is_live_traffic ? 'success' : 'neutral'}
                />
              )}
            </div>
            {ticket.journey_stage !== 'CHECKED_IN' && ticket.queue_status === 'WAITING' && (
              <Button size="sm" variant="primary" onClick={handleQrCheckIn}>
                Scan Lobby QR / Self Check-In
              </Button>
            )}
          </div>
          <SmartQueueTracker ticket={ticket} departure={departure} onUpdateStage={updateStage} onRefresh={loadAll} />

          <Card>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: 10 }}>Customize Departure Origin & Arrival Buffer</h3>
            <div className="rowWrap" style={{ alignItems: 'flex-end' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <InputField label="Starting Neighborhood / Location" value={originAddress} onChange={(e) => setOriginAddress(e.target.value)} />
              </div>
              <div style={{ width: 180 }}>
                <InputField label="Early Arrival Buffer (mins)" type="number" value={bufferMins} onChange={(e) => setBufferMins(Number(e.target.value))} />
              </div>
              <Button variant="primary" onClick={loadAll}>Recalculate Departure</Button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: '0.84rem', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={locationConsent}
                onChange={(e) => setLocationConsent(e.target.checked)}
              />
              Allow GPS location sharing for live Google Routes ETA calibration (DPDP Act 2023 consent; fallback estimate used if disabled)
            </label>
          </Card>
        </div>
      )}
    </PatientShell>
  );
}
