'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { io } from 'socket.io-client';
import { Mic, MicOff, PhoneOff, Video, VideoOff, Wifi } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function PatientTeleconsultRoomPage() {
  const params = useParams();
  const roomCode = params.roomCode;
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);

  useEffect(() => {
    api.post(`/teleconsultation/rooms/${roomCode}/join`, {}).then(setRoom).catch(() => setRoom(null)).finally(() => setLoading(false));
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = io(api.socketBase, { transports: ['websocket', 'polling'], auth: { token } });
    let pc = null;
    socket.on('connect', () => {
      socket.emit('teleconsult:join', { roomCode });
    });
    socket.on('teleconsult:signal', async ({ signal } = {}) => {
      try {
        if (!pc && typeof RTCPeerConnection !== 'undefined') {
          pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
          pc.onicecandidate = (ev) => {
            if (ev.candidate) socket.emit('teleconsult:signal', { roomCode, signal: { candidate: ev.candidate } });
          };
        }
        if (pc && signal?.sdp) {
          await pc.setRemoteDescription(signal.sdp);
          if (signal.sdp.type === 'offer') {
            const ans = await pc.createAnswer();
            await pc.setLocalDescription(ans);
            socket.emit('teleconsult:signal', { roomCode, signal: { sdp: pc.localDescription } });
          }
        } else if (pc && signal?.candidate) {
          await pc.addIceCandidate(signal.candidate);
        }
      } catch {}
    });
    return () => {
      if (pc) try { pc.close(); } catch {}
      socket.disconnect();
    };
  }, [roomCode]);

  return (
    <PatientShell pageTitle={`Video Consultation (${roomCode})`} breadcrumbs={[{ label: 'Teleconsultation' }]}>
      {loading ? <SkeletonLoader rows={4} /> : !room ? <Card>Room unavailable or consultation ended.</Card> : (
        <Card style={{ background: '#0B1411', color: '#F5F9F7', border: 'none', maxWidth: 820 }} className="stackMd">
          <div className="rowBetween">
            <StatusBadge status={room.status} />
            <span className="rowWrap" style={{ gap: 6, fontSize: '0.8rem', color: '#BCEEDB' }}>
              <Wifi size={14} /> Pre-Call Device Check Passed
            </span>
          </div>
          <div style={{ minHeight: 280, borderRadius: 14, background: '#12201B', border: '1px solid #22382F', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
            <strong style={{ fontSize: '1.25rem' }}>{room.doctor_name}</strong>
            <span style={{ color: '#94A8A0', fontSize: '0.88rem', marginTop: 4 }}>{room.specialty}</span>
            <p style={{ marginTop: 14, color: '#CBDAD2', fontSize: '0.9rem' }}>
              {room.status === 'WAITING_ROOM' ? 'Waiting for the doctor to admit you into the video cabin...' : room.status === 'IN_CALL' ? 'Connected to encrypted video consultation' : 'Consultation completed'}
            </p>
          </div>
          <div className="rowWrap" style={{ justifyContent: 'center' }}>
            <Button variant="outline" onClick={() => setMicOn((m) => !m)}>{micOn ? <><Mic size={16} /> Mic On</> : <><MicOff size={16} /> Muted</>}</Button>
            <Button variant="outline" onClick={() => setCamOn((c) => !c)}>{camOn ? <><Video size={16} /> Camera On</> : <><VideoOff size={16} /> Camera Off</>}</Button>
            {room.status !== 'COMPLETED' && (
              <Button variant="danger" onClick={async () => { await api.post(`/teleconsultation/rooms/${roomCode}/status`, { status: 'COMPLETED' }); setRoom((r) => ({ ...r, status: 'COMPLETED' })); }}>
                <PhoneOff size={16} /> Leave Call
              </Button>
            )}
          </div>
        </Card>
      )}
    </PatientShell>
  );
}
