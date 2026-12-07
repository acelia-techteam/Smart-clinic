'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { io } from 'socket.io-client';
import { Button } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function WaitingRoomTvDisplayPage() {
  const params = useParams();
  const routeClinicId = params?.clinicId;
  const clinicId = routeClinicId || api.getStored(api.keys.CLINIC_ID) || 'cln_careplus';
  const [doctorId, setDoctorId] = useState('');
  const [queueData, setQueueData] = useState(null);

  const load = useCallback(() => {
    const qs = doctorId ? `?doctor_id=${encodeURIComponent(doctorId)}` : '';
    api.get(`/discovery/display/${clinicId}${qs}`).then(setQueueData).catch(() => {});
  }, [clinicId, doctorId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    const socket = io(api.socketBase, {
      transports: ['websocket', 'polling'],
      auth: { mode: 'display_kiosk' },
    });
    socket.on('connect', () => {
      socket.emit('join:display', { clinicId });
    });
    socket.on('queue:updated', load);
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, [clinicId, load]);

  const entries = queueData?.entries || [];
  const inCabin = entries.find((e) => e.queue_status === 'IN_CONSULTATION');
  const nextUp = entries.filter((e) => ['CALLED', 'WAITING'].includes(e.queue_status)).slice(0, 6);
  const doctors = queueData?.doctors || [];

  return (
    <main id="main-content" style={{ minHeight: '100vh', background: '#0B1411', color: '#F5F9F7', padding: 32, display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div className="rowBetween">
        <div>
          <div style={{ fontSize: '0.9rem', color: '#BCEEDB', fontWeight: 700, textTransform: 'uppercase' }}>
            {queueData?.clinic?.name || 'Smart Clinic OS'} • Waiting Room Display (Zero PHI)
          </div>
          <h1 style={{ fontSize: '1.85rem', fontWeight: 800, color: '#FFFFFF' }}>
            {queueData?.doctor ? `${queueData.doctor.full_name} — ${queueData.doctor.specialty}` : 'OPD Consultation Display'}
          </h1>
        </div>
        <div className="rowWrap">
          {doctors.length > 1 && (
            <select
              aria-label="Select Doctor Display"
              value={doctorId || queueData?.doctor?.id || ''}
              onChange={(e) => setDoctorId(e.target.value)}
              style={{ padding: '6px 12px', borderRadius: 8, background: '#12201B', color: '#FFFFFF', border: '1px solid #22382F' }}
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.full_name} ({d.specialty})</option>
              ))}
            </select>
          )}
          <StatusBadge status={queueData?.session?.is_paused ? 'QUEUE PAUSED' : 'OPD LIVE'} tone={queueData?.session?.is_paused ? 'warning' : 'success'} />
          <Link href="/receptionist/queue" className="noPrint"><Button variant="outline" size="sm">Back to Desk</Button></Link>
        </div>
      </div>

      <div className="gridAsym" style={{ flex: 1 }}>
        <div style={{ background: '#006B4E', borderRadius: 24, padding: 36, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
          <div style={{ fontSize: '1.15rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#BCEEDB' }}>Now Consulting</div>
          <div className="tabularNums" style={{ fontSize: 'clamp(4rem, 10vw, 7rem)', fontWeight: 900, lineHeight: 1.05, margin: '14px 0', color: '#FFFFFF' }}>
            {inCabin?.token_number || queueData?.active_token || 'READY'}
          </div>
          <div style={{ fontSize: '1.15rem', color: '#E6F5ED' }}>
            Please proceed to Cabin 1 when your token appears
          </div>
        </div>

        <div style={{ background: '#12201B', borderRadius: 24, padding: 28, border: '1px solid #22382F' }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#FFFFFF', marginBottom: 16 }}>Upcoming Tokens</h2>
          <div className="stackSm">
            {nextUp.length === 0 ? (
              <div style={{ color: '#94A3B8' }}>No waiting tokens right now.</div>
            ) : nextUp.map((e) => (
              <div key={e.id} className="rowBetween" style={{ padding: '14px 18px', borderRadius: 12, background: e.queue_status === 'CALLED' ? '#00875F' : '#0B1411' }}>
                <span className="tabularNums" style={{ fontSize: '1.5rem', fontWeight: 800 }}>{e.token_number}</span>
                <StatusBadge status={e.queue_status} />
                <span className="tabularNums" style={{ fontSize: '0.95rem', color: '#CBD5E1' }}>~{e.estimated_wait_minutes} mins</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
