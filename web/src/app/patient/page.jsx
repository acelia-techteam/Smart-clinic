'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, FileHeart, HeartHandshake, Radio, Sparkles, Stethoscope, Video } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, ClinicianAvatar } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl } from '@/lib/clinicians';

const SPECIALTY_CHIPS = ['General Physician', 'Cardiology', 'Pediatrics', 'Dermatology', 'Orthopedics'];

export default function PatientHomeDashboardPage() {
  const { user } = useApp();
  const [ticket, setTicket] = useState(null);
  const [appts, setAppts] = useState([]);
  const [rxs, setRxs] = useState([]);
  const [dependents, setDependents] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/patient/queue-ticket').catch(() => null),
      api.get('/patient/appointments?filter=UPCOMING').catch(() => []),
      api.get('/patient/prescriptions').catch(() => []),
      api.get('/patient/dependents').catch(() => []),
      api.get('/discovery/doctors').catch(() => []),
    ])
      .then(([tk, ap, rx, dep, docs]) => {
        setTicket(tk);
        setAppts(ap || []);
        setRxs(rx || []);
        setDependents(dep || []);
        setDoctors(docs || []);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <PatientShell
      pageTitle={`Welcome, ${user?.full_name?.split(' ')[0] || 'Patient'}`}
      contextualActions={
        <Link href="/doctors"><Button size="sm" variant="primary" pill><Stethoscope size={14} /> Book Doctor</Button></Link>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : (
        <div className="stackLg">
          {/* Active Smart Queue Card */}
          {ticket ? (
            <Card style={{ background: 'linear-gradient(135deg, #006B4E 0%, #00875F 100%)', color: '#FFFFFF', border: 'none' }}>
              <div className="rowBetween">
                <div>
                  <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', opacity: 0.85 }}>Active OPD Queue Token</span>
                  <div className="tabularNums" style={{ fontSize: '2.2rem', fontWeight: 800, marginTop: 4 }}>
                    {ticket.token_number} • {ticket.doctor_name}
                  </div>
                  <div style={{ fontSize: '0.88rem', opacity: 0.9 }}>
                    {ticket.patients_ahead} ahead • Est. wait {ticket.estimated_wait_range} • {ticket.clinic_name}
                  </div>
                </div>
                <Link href="/patient/queue">
                  <Button variant="secondary" pill><Radio size={16} /> Open Smart Departure</Button>
                </Link>
              </div>
            </Card>
          ) : (
            <Card className="rowBetween">
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Need an Outpatient Consultation?</h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>Find verified doctors near Bengaluru or join a live virtual queue.</p>
              </div>
              <Link href="/doctors"><Button variant="primary" pill>Discover Doctors</Button></Link>
            </Card>
          )}

          {/* Specialty Quick Discovery Strip */}
          <div className="stackSm">
            <div className="rowBetween">
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Browse by Specialty</h2>
              <Link href="/doctors" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-primary-dark)' }}>All Doctors →</Link>
            </div>
            <div className="rowWrap" style={{ gap: 8 }}>
              {SPECIALTY_CHIPS.map((sp) => (
                <Link key={sp} href={`/doctors?specialty=${encodeURIComponent(sp)}`}>
                  <Button size="sm" variant="secondary" pill>{sp}</Button>
                </Link>
              ))}
            </div>
          </div>

          {/* Featured Verified Doctors */}
          {doctors.length > 0 && (
            <div className="stackSm">
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Verified Doctors & Live OPD Queues</h2>
              <div className="grid3">
                {doctors.slice(0, 3).map((d) => (
                  <Card key={d.id} interactive compact className="stackSm">
                    <div className="rowWrap" style={{ gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
                      <ClinicianAvatar src={getClinicianAvatarUrl(d)} name={d.full_name} size={54} />
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', fontSize: '0.96rem' }}>{d.full_name}</strong>
                        <span style={{ fontSize: '0.8rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>{d.specialty}</span>
                      </div>
                    </div>
                    <div className="rowBetween" style={{ fontSize: '0.8rem', padding: '8px 10px', borderRadius: 10, background: 'var(--color-mint-tint)' }}>
                      <span><Clock size={12} style={{ display: 'inline' }} /> Est. ~{d.estimated_wait_mins}m wait</span>
                      <strong className="tabularNums">{formatINR(d.consultation_fee)}</strong>
                    </div>
                    <Link href={`/patient/book/${d.id}`}>
                      <Button size="sm" variant="primary" pill fullWidth>Book Appointment</Button>
                    </Link>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* Quick Actions Grid */}
          <div className="kpiGrid">
            <Link href="/doctors">
              <Card interactive compact className="stackSm">
                <Stethoscope size={22} color="var(--color-primary-dark)" />
                <strong>Find Doctors</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Book fixed slots or join queue</span>
              </Card>
            </Link>
            <Link href="/marketplace">
              <Card interactive compact className="stackSm">
                <HeartHandshake size={22} color="var(--color-primary-dark)" />
                <strong>Home Healthcare</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Nurses, physio & lab draws</span>
              </Card>
            </Link>
            <Link href="/patient/records">
              <Card interactive compact className="stackSm">
                <FileHeart size={22} color="var(--color-primary-dark)" />
                <strong>Health Vault ({rxs.length} Rx)</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Prescriptions, labs & sharing</span>
              </Card>
            </Link>
            <Link href="/patient/assistant">
              <Card interactive compact className="stackSm">
                <Sparkles size={22} color="var(--color-primary-dark)" />
                <strong>AI Health Assistant</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Guidance & 112/108 triage</span>
              </Card>
            </Link>
          </div>

          <div className="grid2">
            <Card className="stackSm">
              <div className="rowBetween">
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Upcoming Visits ({appts.length})</h2>
                <Link href="/patient/appointments" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-primary-dark)' }}>View All →</Link>
              </div>
              {appts.length === 0 ? (
                <p style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>No upcoming visits scheduled.</p>
              ) : appts.slice(0, 3).map((a) => (
                <div key={a.id} className="rowBetween" style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <div>
                    <strong>{a.doctor_name}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                      {a.appointment_date} {a.appointment_time || 'Live Queue'} • {a.clinic_name}
                    </div>
                  </div>
                  {a.teleconsult_room_code ? (
                    <Link href={`/patient/teleconsultation/${a.teleconsult_room_code}`}>
                      <Button size="sm" variant="primary"><Video size={14} /> Join</Button>
                    </Link>
                  ) : (
                    <StatusBadge status={a.status} />
                  )}
                </div>
              ))}
            </Card>

            <Card className="stackSm">
              <div className="rowBetween">
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Family Profiles ({dependents.length}/8)</h2>
                <Link href="/patient/family" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-primary-dark)' }}>Manage →</Link>
              </div>
              {dependents.map((d) => (
                <div key={d.id} className="rowBetween" style={{ padding: 10, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                  <div>
                    <strong>{d.full_name}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{d.relationship} • Blood: {d.blood_group || '—'}</div>
                  </div>
                  <StatusBadge status={d.is_minor ? 'MINOR (GUARDIAN CONSENT)' : 'ADULT'} tone="mint" />
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}
    </PatientShell>
  );
}
