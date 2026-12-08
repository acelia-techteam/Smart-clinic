'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BadgeIndianRupee, CheckCircle2, Monitor, Radio, UserPlus } from 'lucide-react';
import { ReceptionistShell } from '@/components/portals/ReceptionistShell';
import { Button, Card, KpiCard } from '@/components/ui/primitives';
import { DataTable, ErrorState, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

export default function ReceptionistDashboardPage() {
  const router = useRouter();
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    api.get('/clinic/dashboard/receptionist').then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const onKey = (e) => {
      if (e.altKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        router.push('/receptionist/walk-in');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  const totalCollected = (data?.today_collections || []).reduce((s, c) => s + Number(c.total || 0), 0);
  const waitingTotal = (data?.doctors || []).reduce((s, d) => s + Number(d.waiting_count || 0), 0);

  return (
    <ReceptionistShell
      pageTitle="Front-Desk Operations"
      contextualActions={
        <div className="rowWrap">
          <Link href="/receptionist/walk-in"><Button size="sm" variant="primary"><UserPlus size={15} /> Walk-In (Alt+W)</Button></Link>
          <Link href="/receptionist/waiting-room"><Button size="sm" variant="outline"><Monitor size={15} /> TV Display</Button></Link>
        </div>
      }
    >
      {loading ? <SkeletonLoader rows={5} /> : err ? <ErrorState message={err} onRetry={load} /> : (
        <div className="stackLg">
          <div className="kpiGrid">
            <KpiCard label="Today's Appointments" value={data.today_appointments.length} icon={<CheckCircle2 size={18} />} />
            <KpiCard label="Patients Waiting" value={waitingTotal} icon={<Radio size={18} />} tone="warning" />
            <KpiCard label="Today's Cash/UPI Desk" value={formatINR(totalCollected)} icon={<BadgeIndianRupee size={18} />} tone="success" />
            <KpiCard label="Active Doctors" value={data.doctors.length} icon={<UserPlus size={18} />} tone="info" />
          </div>

          <Card>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Doctor Cabins & Live Tokens</h2>
            <div className="grid3">
              {data.doctors.map((d) => (
                <Card key={d.id} compact>
                  <div className="rowBetween">
                    <strong>{d.full_name}</strong>
                    <StatusBadge status={d.is_available_now ? 'AVAILABLE' : 'AWAY'} tone={d.is_available_now ? 'success' : 'warning'} />
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', margin: '4px 0 8px' }}>{d.specialty} • {d.branch_name}</div>
                  <div className="rowBetween" style={{ fontSize: '0.85rem' }}>
                    <span>Current Token: <strong>{d.current_token || '—'}</strong></span>
                    <span>Waiting: <strong>{d.waiting_count}</strong></span>
                  </div>
                </Card>
              ))}
            </div>
          </Card>

          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 12 }}>Today&apos;s Front-Desk Ledger (Demographics & Billing Only)</h2>
            <DataTable
              rows={data.today_appointments}
              searchPlaceholder="Search patient name, phone, SCHID, or token..."
              columns={[
                { key: 'token_number', header: 'Token', render: (r) => <strong>{r.token_number || 'Slot'}</strong> },
                { key: 'patient_name', header: 'Patient', render: (r) => <div><strong>{r.patient_name}</strong><div style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>{r.patient_phone} • {r.schid}</div></div> },
                { key: 'doctor_name', header: 'Doctor' },
                { key: 'booking_type', header: 'Type' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.queue_status || r.status} /> },
                {
                  key: 'actions',
                  header: 'Quick Actions',
                  render: (r) => (
                    <div className="rowWrap">
                      {!['CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(r.status) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              await api.post(`/clinic/appointments/${r.id}/check-in`, {});
                              notify('Patient checked in & token issued', 'success');
                            } catch (e) {
                              notify(e.message, 'error');
                            }
                            load();
                          }}
                        >
                          Check In
                        </Button>
                      )}
                      {!r.payment_id && r.status !== 'CANCELLED' && (
                        <Link href={`/receptionist/ops/payments?appointment_id=${r.id}&patient_id=${r.patient_id}&amount=${r.consultation_fee}`}>
                          <Button size="sm" variant="primary">Collect {formatINR(r.consultation_fee)}</Button>
                        </Link>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}
    </ReceptionistShell>
  );
}
