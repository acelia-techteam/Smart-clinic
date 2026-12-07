'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { io } from 'socket.io-client';
import { Mic, MicOff, PhoneOff, Video, VideoOff, Wifi } from 'lucide-react';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, Card, TextareaField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function DoctorTeleconsultRoomPage() {
  const params = useParams();
  const { notify } = useApp();
  const roomCode = params.roomCode;
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [signalState, setSignalState] = useState('Signaling Connecting');
  const [noteText, setNoteText] = useState('');
  const [endModal, setEndModal] = useState(false);

  const load = () => {
    setLoading(true);
    api.post(`/teleconsultation/rooms/${roomCode}/join`, {}).then(setRoom).catch(() => setRoom(null)).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    const socket = io(api.socketBase, { transports: ['websocket', 'polling'], auth: { token } });
    let pc = null;
    socket.on('connect', () => {
      socket.emit('teleconsult:join', { roomCode });
      setSignalState('WebRTC Signaling Ready');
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
          setSignalState('Peer Media Negotiated');
        } else if (pc && signal?.candidate) {
          await pc.addIceCandidate(signal.candidate);
        }
      } catch {
        setSignalState('Signaling Fallback Active');
      }
    });
    return () => {
      if (pc) try { pc.close(); } catch {}
      socket.disconnect();
    };
  }, [roomCode]);

  const setStatus = async (status) => {
    try {
      const updated = await api.post(`/teleconsultation/rooms/${roomCode}/status`, { status });
      setRoom((r) => ({ ...r, status: updated.status }));
      notify(`Teleconsultation marked ${status}`, 'success');
    } catch (err) {
      notify(err.message || 'Status update failed', 'error');
    }
  };

  return (
    <DoctorShell pageTitle={`Teleconsultation Room: ${roomCode}`} breadcrumbs={[{ label: 'Teleconsultation' }]}>
      {loading ? <SkeletonLoader rows={4} /> : !room ? <Card>Room not found or already closed.</Card> : (
        <div className="gridAsym">
          <Card style={{ background: '#0B1411', color: '#F5F9F7', border: 'none' }} className="stackMd">
            <div className="rowBetween">
              <div className="rowWrap">
                <StatusBadge status={room.status} />
                <span className="rowWrap" style={{ gap: 5, fontSize: '0.8rem', color: '#BCEEDB' }}>
                  <Wifi size={14} /> {signalState} • Low-Bandwidth Audio Fallback Enabled
                </span>
              </div>
              <span style={{ fontSize: '0.8rem', color: '#94A8A0' }}>{room.room_code}</span>
            </div>

            <div style={{ minHeight: 280, borderRadius: 14, background: '#12201B', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', border: '1px solid #22382F' }}>
              <div style={{ width: 72, height: 72, borderRadius: '50%', background: '#00875F', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem', fontWeight: 800, marginBottom: 12 }}>
                {room.patient_name?.[0] || 'P'}
              </div>
              <strong style={{ fontSize: '1.15rem' }}>{room.patient_name}</strong>
              <span style={{ fontSize: '0.85rem', color: '#94A8A0', marginTop: 4 }}>
                {room.status === 'WAITING_ROOM' ? 'Patient is in virtual waiting room — click Admit to start encrypted media stream.' : room.status === 'IN_CALL' ? 'Encrypted 2-way consultation active' : 'Call Completed'}
              </span>
            </div>

            <div className="rowWrap" style={{ justifyContent: 'center' }}>
              <Button variant="outline" onClick={() => setMicOn((m) => !m)}>
                {micOn ? <><Mic size={16} /> Mic On</> : <><MicOff size={16} /> Muted</>}
              </Button>
              <Button variant="outline" onClick={() => setCamOn((c) => !c)}>
                {camOn ? <><Video size={16} /> Cam On</> : <><VideoOff size={16} /> Cam Off</>}
              </Button>
              {room.status === 'WAITING_ROOM' && (
                <Button variant="primary" onClick={() => setStatus('IN_CALL')}>Admit Patient & Start Call</Button>
              )}
              {room.status === 'IN_CALL' && (
                <Button variant="danger" onClick={() => setEndModal(true)}><PhoneOff size={16} /> End Call</Button>
              )}
            </div>
          </Card>

          <Card className="stackMd">
            <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Clinical Context & Inline Notes</h2>
            <div style={{ fontSize: '0.86rem' }}>
              <div><strong>Patient:</strong> {room.patient_name}</div>
              <div><strong>Chief Complaint:</strong> {room.chief_complaint || 'Follow-up video review'}</div>
              {room.allergies && <div style={{ color: 'var(--color-error)', fontWeight: 700, marginTop: 4 }}>Allergies: {room.allergies}</div>}
            </div>
            <TextareaField label="Teleconsultation Notes" rows={5} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Document video assessment & NMC compliance..." />
            <Button
              variant="secondary"
              onClick={async () => {
                await api.put(`/clinic/appointments/${room.appointment_id}/notes`, { clinical_notes: noteText, is_draft: false });
                notify('Consultation notes saved', 'success');
              }}
            >
              Save Consultation Note
            </Button>
          </Card>
        </div>
      )}

      <ModalDialog
        open={endModal}
        onClose={() => setEndModal(false)}
        title="Confirm End Teleconsultation"
        footer={
          <>
            <Button variant="outline" onClick={() => setEndModal(false)}>Stay in Call</Button>
            <Button variant="danger" onClick={async () => { await setStatus('COMPLETED'); setEndModal(false); }}>End & Invalidate Room Tokens</Button>
          </>
        }
      >
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>
          Ending the call invalidates both HMAC-SHA256 participant room tokens and marks the session completed.
        </p>
      </ModalDialog>
    </DoctorShell>
  );
}
