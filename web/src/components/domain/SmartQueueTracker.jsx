'use client';

import React from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  PauseCircle,
  Radio,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { formatTimeIST } from '@/lib/i18n';
import { Button, Card } from '@/components/ui/primitives';
import { ProgressBar, StatusBadge } from '@/components/ui/dataDisplay';

const JOURNEY_STEPS = [
  { key: 'APPOINTMENT_CONFIRMED', label: 'Confirmed' },
  { key: 'WAITING_AT_HOME', label: 'At Home' },
  { key: 'PREPARE_TO_LEAVE', label: 'Prepare' },
  { key: 'LEAVE_NOW', label: 'Leave Now' },
  { key: 'TRAVELLING', label: 'Travelling' },
  { key: 'ARRIVED_AT_CLINIC', label: 'Arrived' },
  { key: 'CHECKED_IN', label: 'Checked In' },
  { key: 'NEXT_IN_QUEUE', label: 'Next' },
  { key: 'CONSULTATION_IN_PROGRESS', label: 'In Cabin' },
  { key: 'CONSULTATION_COMPLETED', label: 'Done' },
];

export function SmartQueueTracker({ ticket, departure, onUpdateStage, onRefresh }) {
  const { t } = useApp();

  if (!ticket) return null;

  const statusCode = departure?.status_code || ticket.journey_stage || 'WAITING_AT_HOME';
  const statusText = t.queueStates[statusCode] || statusCode.replace(/_/g, ' ');
  const isUrgent = ['LEAVE_NOW', 'NEXT_IN_QUEUE', 'DOCTOR_DELAYED', 'QUEUE_PAUSED'].includes(statusCode);
  const activeStepIdx = Math.max(0, JOURNEY_STEPS.findIndex((s) => s.key === statusCode));
  const route = departure?.route || {};
  const isLiveTraffic = route.source === 'GOOGLE_ROUTES_LIVE';

  return (
    <div className="stackMd" aria-live="polite">
      {/* Screen-reader accessible summary */}
      <p className="srOnly">
        Your token is {ticket.token_number}. Current consultation token is {ticket.active_token || 'None'}.
        {ticket.patients_ahead} patients ahead. Estimated wait {ticket.estimated_wait_range}. Status: {statusText}.
      </p>

      {/* Delay or Pause Alert */}
      {(ticket.is_paused || ticket.doctor_delay_minutes > 0) && (
        <div
          role="alert"
          style={{
            padding: '14px 18px',
            borderRadius: 12,
            background: 'var(--color-warning-bg)',
            color: 'var(--color-warning-text)',
            border: '1px solid var(--color-warning)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          {ticket.is_paused ? <PauseCircle size={22} /> : <AlertTriangle size={22} />}
          <div>
            <strong style={{ display: 'block', fontSize: '0.95rem' }}>
              {ticket.is_paused
                ? 'OPD Queue Temporarily Paused'
                : `Doctor Delayed by +${ticket.doctor_delay_minutes} mins`}
            </strong>
            <span style={{ fontSize: '0.85rem' }}>
              {ticket.is_paused
                ? ticket.pause_reason || 'Wait countdowns are paused until the doctor resumes consultations.'
                : ticket.delay_reason || 'Your recommended departure time has been automatically pushed forward.'}
            </span>
          </div>
        </div>
      )}

      {/* Primary Hero Queue Card */}
      <Card style={{ background: 'linear-gradient(135deg, #006B4E 0%, #00875F 100%)', color: '#FFFFFF', border: 'none' }}>
        <div className="rowBetween" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.9 }}>
              Confirmed Queue Token • {ticket.clinic_name}
            </div>
            <div className="tabularNums" style={{ fontSize: '2.75rem', fontWeight: 800, lineHeight: 1.1, marginTop: 6 }}>
              {ticket.token_number}
            </div>
            <div style={{ fontSize: '0.9rem', opacity: 0.9, marginTop: 4 }}>
              {ticket.doctor_name} ({ticket.specialty})
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 999,
                background: isUrgent ? '#FEF3C7' : 'rgba(255,255,255,0.18)',
                color: isUrgent ? '#92400E' : '#FFFFFF',
                fontSize: '0.8rem',
                fontWeight: 700,
              }}
            >
              <Radio size={14} aria-hidden="true" />
              {statusText}
            </span>
            <div style={{ fontSize: '0.75rem', opacity: 0.85, marginTop: 8 }}>
              Updated {formatTimeIST(departure?.last_updated || ticket.issued_at)}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: 12,
            marginTop: 20,
            paddingTop: 16,
            borderTop: '1px solid rgba(255,255,255,0.2)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', opacity: 0.82 }}>Confirmed In Cabin</div>
            <div className="tabularNums" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{ticket.active_token || 'Starting'}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', opacity: 0.82 }}>Confirmed Ahead</div>
            <div className="tabularNums" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{ticket.patients_ahead}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', opacity: 0.82 }}>Estimated Wait</div>
            <div className="tabularNums" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{ticket.estimated_wait_range}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', opacity: 0.82 }}>Est. Consultation</div>
            <div className="tabularNums" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              {formatTimeIST(departure?.expected_consultation_time)}
            </div>
          </div>
        </div>
      </Card>

      {/* Smart Departure & Traffic Intelligence */}
      <div className="grid2">
        <Card>
          <div className="rowBetween" style={{ marginBottom: 12 }}>
            <div className="rowWrap" style={{ gap: 8 }}>
              <Car size={20} color="var(--color-primary-dark)" />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Smart Departure Intelligence</h3>
            </div>
            <StatusBadge
              status={isLiveTraffic ? 'LIVE TRAFFIC SYNC' : 'FALLBACK ESTIMATE'}
              tone={isLiveTraffic ? 'success' : 'info'}
            />
          </div>

          <div className="stackSm">
            <div className="rowBetween" style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', fontWeight: 600 }}>Recommended Leave Time</div>
                <div className="tabularNums" style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-primary-dark)' }}>
                  {formatTimeIST(departure?.recommended_departure_time)}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Early Arrival Buffer</div>
                <div className="tabularNums" style={{ fontWeight: 700 }}>{departure?.arrival_buffer_minutes || 15} mins</div>
              </div>
            </div>

            <div className="rowBetween" style={{ fontSize: '0.875rem', padding: '6px 0' }}>
              <span style={{ color: 'var(--color-text-secondary)' }}>Estimated Travel Time</span>
              <strong className="tabularNums">
                {route.duration_minutes || 13} mins ({route.distance_km || 4.2} km • {route.traffic_condition || 'MODERATE'})
              </strong>
            </div>

            <div className="rowBetween" style={{ fontSize: '0.875rem', padding: '6px 0' }}>
              <span style={{ color: 'var(--color-text-secondary)' }}>Prediction Confidence</span>
              <StatusBadge status={`${ticket.confidence || 'MEDIUM'} CONFIDENCE`} />
            </div>

            <div className="rowBetween" style={{ fontSize: '0.875rem', padding: '6px 0' }}>
              <span style={{ color: 'var(--color-text-secondary)' }}>Doctor Availability</span>
              <StatusBadge status={ticket.is_available_now ? 'IN CLINIC' : 'AWAY'} tone={ticket.is_available_now ? 'success' : 'warning'} />
            </div>

            {ticket.confidence === 'LOW' && (
              <p style={{ fontSize: '0.78rem', color: 'var(--color-warning-text)', background: 'var(--color-warning-bg)', padding: '8px 10px', borderRadius: 8 }}>
                Wait-time variance is currently elevated; treat ETA as an approximate range ({ticket.estimated_wait_range}).
              </p>
            )}

            <div className="rowWrap" style={{ marginTop: 8 }}>
              {route.maps_url && (
                <a href={route.maps_url} target="_blank" rel="noreferrer">
                  <Button variant="primary" size="sm">
                    <Navigation size={15} /> Open Route in Maps
                  </Button>
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={() => onUpdateStage?.('TRAVELLING')}>
                <MapPin size={15} /> I&apos;m Leaving Now
              </Button>
              <Button variant="outline" size="sm" onClick={() => onUpdateStage?.('CHECKED_IN')}>
                <UserCheck size={15} /> Check In at Clinic
              </Button>
            </div>
          </div>
        </Card>

        {/* Journey Progress & Queue Timeline */}
        <Card>
          <div className="rowBetween" style={{ marginBottom: 12 }}>
            <div className="rowWrap" style={{ gap: 8 }}>
              <Clock size={20} color="var(--color-primary-dark)" />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Patient Visit Journey</h3>
            </div>
            <Button variant="ghost" size="sm" onClick={onRefresh}>Sync Now</Button>
          </div>

          <ProgressBar value={ticket.queue_progress_pct || 40} label="Session Queue Progress" />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 14 }}>
            {JOURNEY_STEPS.map((st, idx) => {
              const reached = idx <= activeStepIdx;
              const current = idx === activeStepIdx;
              return (
                <div
                  key={st.key}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${current ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    background: current ? 'var(--color-mint-tint)' : 'var(--color-surface)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: '0.8rem',
                    fontWeight: current ? 700 : 500,
                    color: reached ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  }}
                >
                  {reached ? (
                    <CheckCircle2 size={15} color={current ? 'var(--color-primary-dark)' : 'var(--color-success)'} />
                  ) : (
                    <ShieldAlert size={15} color="var(--color-border-strong)" />
                  )}
                  <span>{st.label}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
