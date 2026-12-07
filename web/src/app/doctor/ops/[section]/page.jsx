'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { DoctorShell } from '@/components/portals/DoctorShell';
import { Button, Card, InputField, PasswordField, SelectField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN } from '@/lib/i18n';

export default function DoctorOpsSectionPage() {
  const params = useParams();
  const sec = params.section;
  const { user, notify } = useApp();
  const [data, setData] = useState(null);
  const [patients, setPatients] = useState([]);
  const [labForm, setLabForm] = useState({ patient_id: '', lab_code: 'LALPATH', test_name: 'CBC & Lipid Profile' });
  const [followForm, setFollowForm] = useState({ patient_id: '', scheduled_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), reason: '' });
  const [refForm, setRefForm] = useState({ patient_id: '', referred_to_specialty: 'Cardiology', referred_to_doctor_or_facility: '', clinical_reason: '', urgency: 'ROUTINE' });
  const [docForm, setDocForm] = useState({ patient_id: '', title: '', document_type: 'LAB_REPORT', notes: '', file: null });
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pwd, setPwd] = useState({ current_password: '', new_password: '' });

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const load = async () => {
    setLoading(true);
    try {
      if (['labs', 'documents', 'follow-ups', 'referrals'].includes(sec)) {
        const pats = await api.get('/clinic/patients').catch(() => []);
        setPatients(pats || []);
        const firstId = pats?.[0]?.id || '';
        if (firstId) {
          setLabForm((f) => ({ ...f, patient_id: f.patient_id || firstId }));
          setFollowForm((f) => ({ ...f, patient_id: f.patient_id || firstId }));
          setRefForm((f) => ({ ...f, patient_id: f.patient_id || firstId }));
          setDocForm((f) => ({ ...f, patient_id: f.patient_id || firstId }));
        }
      }
      if (sec === 'schedule') setData(await api.get('/clinic/appointments'));
      else if (sec === 'labs') setData(await api.get('/lab-integration/orders'));
      else if (sec === 'documents') setData(await api.get('/clinic/ehr/documents'));
      else if (sec === 'follow-ups') setData(await api.get('/clinic/ehr/follow-ups'));
      else if (sec === 'referrals') setData(await api.get('/clinic/ehr/referrals'));
      else if (sec === 'availability' || sec === 'profile') {
        const dash = await api.get('/clinic/dashboard/doctor');
        setData(dash);
        if (dash?.doctor?.clinic_id) {
          const allDocs = await api.get(`/clinics/${dash.doctor.clinic_id}/doctors`).catch(() => []);
          const me = (allDocs || []).find((d) => d.id === dash.doctor.id);
          setSchedules(
            me?.schedules?.length
              ? me.schedules
              : DAYS.map((_, d) => ({
                  day_of_week: d,
                  start_time: '09:00',
                  end_time: '18:00',
                  break_start_time: '13:30',
                  break_end_time: '14:30',
                  is_available: d === 6 ? 0 : 1,
                }))
          );
        }
      } else if (sec === 'notifications') setData(await api.get('/notifications'));
      else setData({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [sec]);

  const titles = {
    schedule: "Today's Doctor Schedule",
    labs: 'Laboratory Orders & Results',
    documents: 'Patient Diagnostic Documents',
    'follow-ups': 'Scheduled Follow-Ups',
    referrals: 'Specialist Referrals',
    availability: 'OPD Availability & Break Windows',
    profile: 'Doctor Profile & Credentials',
    notifications: 'Clinical Notifications',
    security: 'Doctor Account Security',
  };

  return (
    <DoctorShell pageTitle={titles[sec] || 'Doctor Operations'} breadcrumbs={[{ label: titles[sec] || sec }]}>
      {loading ? <SkeletonLoader rows={4} /> : (() => {
        switch (sec) {
          case 'schedule':
            return (
              <DataTable
                rows={data || []}
                columns={[
                  { key: 'booking_ref', header: 'Ref' },
                  { key: 'patient_name', header: 'Patient' },
                  { key: 'appointment_date', header: 'Date' },
                  { key: 'appointment_time', header: 'Time', render: (r) => r.appointment_time || 'Walk-in/Live' },
                  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  { key: 'open', header: 'Workspace', render: (r) => <Link href={`/doctor/consultations/${r.id}`}><Button size="sm" variant="primary">Open</Button></Link> },
                ]}
              />
            );
          case 'labs':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const ord = await api.post('/lab-integration/orders', { patient_id: labForm.patient_id, lab_code: labForm.lab_code, tests: [{ name: labForm.test_name }] });
                        notify(`Ordered lab panel (${ord.barcode})`, 'success');
                        load();
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    <SelectField label="Patient" value={labForm.patient_id} onChange={(e) => setLabForm({ ...labForm, patient_id: e.target.value })} options={patients.map((p) => ({ value: p.id, label: `${p.full_name} (${p.schid})` }))} />
                    <SelectField label="Lab" value={labForm.lab_code} onChange={(e) => setLabForm({ ...labForm, lab_code: e.target.value })} options={[{ value: 'LALPATH', label: 'Dr Lal PathLabs' }, { value: 'METROPOLIS', label: 'Metropolis' }]} />
                    <InputField label="Tests" required value={labForm.test_name} onChange={(e) => setLabForm({ ...labForm, test_name: e.target.value })} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Order Lab</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'barcode', header: 'Barcode' },
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'lab_code', header: 'Partner Lab' },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                    { key: 'created_at', header: 'Ordered', render: (r) => formatDateIN(r.created_at) },
                  ]}
                />
              </div>
            );
          case 'documents':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!docForm.file) { notify('Select a valid PDF/PNG/JPEG file to upload', 'error'); return; }
                      try {
                        const fd = new FormData();
                        fd.append('patient_id', docForm.patient_id);
                        fd.append('title', docForm.title);
                        fd.append('document_type', docForm.document_type);
                        fd.append('notes', docForm.notes);
                        fd.append('file', docForm.file);
                        await api.upload('/clinic/ehr/documents', fd);
                        notify('Clinical document uploaded cleanly', 'success');
                        setDocForm((f) => ({ ...f, title: '', notes: '', file: null }));
                        load();
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    <SelectField label="Patient" value={docForm.patient_id} onChange={(e) => setDocForm({ ...docForm, patient_id: e.target.value })} options={patients.map((p) => ({ value: p.id, label: p.full_name }))} />
                    <InputField label="Document Title" required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} />
                    <SelectField label="Type" value={docForm.document_type} onChange={(e) => setDocForm({ ...docForm, document_type: e.target.value })} options={[{ value: 'LAB_REPORT', label: 'Lab Report' }, { value: 'RADIOLOGY_SCAN', label: 'Radiology' }, { value: 'DISCHARGE_SUMMARY', label: 'Discharge Summary' }]} />
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setDocForm({ ...docForm, file: e.target.files?.[0] || null })} style={{ marginTop: 22 }} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Upload</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'title', header: 'Document' },
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'document_type', header: 'Type', render: (r) => <StatusBadge status={r.document_type} tone="mint" /> },
                    { key: 'created_at', header: 'Uploaded', render: (r) => formatDateIN(r.created_at) },
                    { key: 'download', header: 'Download', render: (r) => <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/clinic/ehr/documents/${r.id}/download`, `${r.title}.pdf`)}>Download</Button> },
                  ]}
                />
              </div>
            );
          case 'follow-ups':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api.post('/clinic/ehr/follow-ups', followForm);
                        notify('Follow-up scheduled', 'success');
                        setFollowForm((f) => ({ ...f, reason: '' }));
                        load();
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    <SelectField label="Patient" value={followForm.patient_id} onChange={(e) => setFollowForm({ ...followForm, patient_id: e.target.value })} options={patients.map((p) => ({ value: p.id, label: p.full_name }))} />
                    <InputField label="Scheduled Date" type="date" required value={followForm.scheduled_date} onChange={(e) => setFollowForm({ ...followForm, scheduled_date: e.target.value })} />
                    <InputField label="Clinical Reason" required value={followForm.reason} onChange={(e) => setFollowForm({ ...followForm, reason: e.target.value })} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Schedule Review</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'scheduled_date', header: 'Scheduled Date' },
                    { key: 'reason', header: 'Review Reason' },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  ]}
                />
              </div>
            );
          case 'referrals':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api.post('/clinic/ehr/referrals', refForm);
                        notify('Specialist referral issued', 'success');
                        setRefForm((f) => ({ ...f, clinical_reason: '', referred_to_doctor_or_facility: '' }));
                        load();
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    <SelectField label="Patient" value={refForm.patient_id} onChange={(e) => setRefForm({ ...refForm, patient_id: e.target.value })} options={patients.map((p) => ({ value: p.id, label: p.full_name }))} />
                    <InputField label="Target Specialty" required value={refForm.referred_to_specialty} onChange={(e) => setRefForm({ ...refForm, referred_to_specialty: e.target.value })} />
                    <InputField label="Specialist / Hospital" value={refForm.referred_to_doctor_or_facility} onChange={(e) => setRefForm({ ...refForm, referred_to_doctor_or_facility: e.target.value })} />
                    <InputField label="Clinical Summary" required value={refForm.clinical_reason} onChange={(e) => setRefForm({ ...refForm, clinical_reason: e.target.value })} />
                    <SelectField label="Urgency" value={refForm.urgency} onChange={(e) => setRefForm({ ...refForm, urgency: e.target.value })} options={[{ value: 'ROUTINE', label: 'Routine' }, { value: 'URGENT', label: 'Urgent' }]} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Issue Referral</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'referred_to_specialty', header: 'Specialty' },
                    { key: 'referred_to_doctor_or_facility', header: 'Facility' },
                    { key: 'urgency', header: 'Urgency', render: (r) => <StatusBadge status={r.urgency} /> },
                  ]}
                />
              </div>
            );
          case 'availability':
          case 'profile':
            return (
              <div className="stackLg">
                <Card className="stackMd">
                  <div className="rowBetween">
                    <div>
                      <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>{data?.doctor?.full_name}</h2>
                      <div style={{ color: 'var(--color-text-secondary)' }}>{data?.doctor?.qualification} • {data?.doctor?.specialty}</div>
                    </div>
                    <StatusBadge status={data?.doctor?.verification_status} />
                  </div>
                  <div><strong>MCRN:</strong> {data?.doctor?.medical_registration_number} ({data?.doctor?.registration_council})</div>
                  <div className="rowWrap">
                    <Button
                      variant={data?.doctor?.is_available_now ? 'outline' : 'primary'}
                      onClick={async () => {
                        await api.patch(`/clinics/${data.doctor.clinic_id}/doctors/${data.doctor.id}`, { is_available_now: !data.doctor.is_available_now });
                        notify('Doctor availability updated', 'success');
                        load();
                      }}
                    >
                      {data?.doctor?.is_available_now ? 'Mark Away / Break' : 'Mark Available in Clinic'}
                    </Button>
                  </div>
                </Card>

                {schedules.length > 0 && (
                  <Card className="stackMd">
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Weekly OPD Timings & Break Windows</h3>
                    {schedules.map((s, idx) => (
                      <div key={idx} className="rowWrap" style={{ gap: 8, alignItems: 'center', fontSize: '0.84rem' }}>
                        <strong style={{ width: 34 }}>{DAYS[s.day_of_week] || `D${idx}`}</strong>
                        <span>OPD:</span>
                        <input type="time" value={s.start_time || '09:00'} onChange={(e) => setSchedules((p) => p.map((x, i) => (i === idx ? { ...x, start_time: e.target.value } : x)))} />
                        <input type="time" value={s.end_time || '18:00'} onChange={(e) => setSchedules((p) => p.map((x, i) => (i === idx ? { ...x, end_time: e.target.value } : x)))} />
                        <span>Break:</span>
                        <input type="time" value={s.break_start_time || '13:30'} onChange={(e) => setSchedules((p) => p.map((x, i) => (i === idx ? { ...x, break_start_time: e.target.value } : x)))} />
                        <input type="time" value={s.break_end_time || '14:30'} onChange={(e) => setSchedules((p) => p.map((x, i) => (i === idx ? { ...x, break_end_time: e.target.value } : x)))} />
                        <label className="rowWrap" style={{ gap: 4 }}>
                          <input type="checkbox" checked={Boolean(s.is_available)} onChange={(e) => setSchedules((p) => p.map((x, i) => (i === idx ? { ...x, is_available: e.target.checked ? 1 : 0 } : x)))} />
                          Available
                        </label>
                      </div>
                    ))}
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          await api.put(`/clinics/${data.doctor.clinic_id}/doctors/${data.doctor.id}/schedules`, { schedules });
                          notify('OPD weekly schedule & break windows saved', 'success');
                          load();
                        } catch (err) {
                          notify(err.message, 'error');
                        }
                      }}
                    >
                      Save OPD Schedule & Breaks
                    </Button>
                  </Card>
                )}
              </div>
            );
          case 'notifications':
            return (
              <div className="stackSm">
                {(data || []).map((n) => (
                  <Card key={n.id} compact>
                    <strong>{n.title}</strong>
                    <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{n.body}</p>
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
                    await api.post('/auth/change-password', pwd);
                    notify('Password changed', 'success');
                    setPwd({ current_password: '', new_password: '' });
                  }}
                >
                  <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Doctor Account Security ({user?.email})</h2>
                  <PasswordField label="Current Password" value={pwd.current_password} onChange={(e) => setPwd({ ...pwd, current_password: e.target.value })} required />
                  <PasswordField label="New Password" value={pwd.new_password} onChange={(e) => setPwd({ ...pwd, new_password: e.target.value })} showStrength required />
                  <Button type="submit" variant="primary">Update Password</Button>
                </form>
              </Card>
            );
        }
      })()}
    </DoctorShell>
  );
}
