'use client';

import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { OwnerShell } from '@/components/portals/OwnerShell';
import { Button, InputField, SelectField } from '@/components/ui/primitives';
import { DataTable, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function OwnerDoctorsPage() {
  const { activeClinicId, notify } = useApp();
  const [doctors, setDoctors] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [manageDoc, setManageDoc] = useState(null);
  const [docSchedules, setDocSchedules] = useState([]);
  const [credFile, setCredFile] = useState(null);
  const [form, setForm] = useState({
    full_name: '', phone_number: '', email: '', qualification: 'MBBS, MD', specialty: 'General Physician',
    medical_registration_number: '', registration_council: 'Karnataka Medical Council', experience_years: 6,
    consultation_fee: 600, teleconsult_fee: 450, consultation_duration_minutes: 15, primary_branch_id: '',
  });

  const load = () => {
    if (!activeClinicId) return;
    setLoading(true);
    Promise.all([
      api.get(`/clinics/${activeClinicId}/doctors`),
      api.get(`/clinics/${activeClinicId}/branches`),
    ])
      .then(([docs, brs]) => {
        setDoctors(docs || []);
        setBranches(brs || []);
        if (brs?.[0]?.id && !form.primary_branch_id) {
          setForm((f) => ({ ...f, primary_branch_id: brs[0].id }));
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [activeClinicId]);

  const onboardDoctor = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/clinics/${activeClinicId}/doctors`, form);
      notify('Doctor onboarded! Pending MCRN verification by Super Admin.', 'success');
      setModalOpen(false);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openManageDoctor = (doc) => {
    setManageDoc({ ...doc });
    const baseSched = doc.schedules?.length
      ? doc.schedules
      : DAYS.map((_, d) => ({
          day_of_week: d,
          start_time: '09:00',
          end_time: '18:00',
          break_start_time: '13:30',
          break_end_time: '14:30',
          is_available: d === 6 ? 0 : 1,
        }));
    setDocSchedules(baseSched);
    setCredFile(null);
  };

  const saveDoctorChanges = async (e) => {
    e.preventDefault();
    if (!manageDoc) return;
    try {
      await api.patch(`/clinics/${activeClinicId}/doctors/${manageDoc.id}`, {
        consultation_fee: Number(manageDoc.consultation_fee),
        teleconsult_fee: Number(manageDoc.teleconsult_fee),
        consultation_duration_minutes: Number(manageDoc.consultation_duration_minutes || 15),
        primary_branch_id: manageDoc.primary_branch_id,
      });
      await api.put(`/clinics/${activeClinicId}/doctors/${manageDoc.id}/schedules`, { schedules: docSchedules });
      if (credFile) {
        const fd = new FormData();
        fd.append('document_type', 'MEDICAL_COUNCIL_CERTIFICATE');
        fd.append('file', credFile);
        await api.upload(`/clinics/${activeClinicId}/doctors/${manageDoc.id}/credentials`, fd);
      }
      notify('Doctor schedule, fee, and credentials updated!', 'success');
      setManageDoc(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <OwnerShell
      pageTitle="Doctors & Schedules"
      breadcrumbs={[{ label: 'Doctors' }]}
      contextualActions={<Button size="sm" variant="primary" onClick={() => setModalOpen(true)}><Plus size={15} /> Onboard Doctor</Button>}
    >
      <DataTable
        loading={loading}
        rows={doctors}
        searchPlaceholder="Search doctors by name, specialty, or MCRN..."
        columns={[
          { key: 'full_name', header: 'Doctor', render: (r) => <div><strong>{r.full_name}</strong><div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{r.qualification}</div></div> },
          { key: 'specialty', header: 'Specialty' },
          { key: 'branch_name', header: 'Branch' },
          { key: 'medical_registration_number', header: 'MCRN' },
          { key: 'consultation_fee', header: 'OPD Fee', render: (r) => formatINR(r.consultation_fee) },
          { key: 'verification_status', header: 'Verification', render: (r) => <StatusBadge status={r.verification_status} /> },
          {
            key: 'manage',
            header: 'Actions',
            render: (r) => <Button size="sm" variant="outline" onClick={() => openManageDoctor(r)}>Edit & Schedule</Button>,
          },
        ]}
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="Onboard Clinic Doctor">
        <form onSubmit={onboardDoctor} className="stackMd">
          <InputField label="Doctor Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Dr. Priya Deshpande" />
          <div className="grid2">
            <InputField label="Mobile Number" required value={form.phone_number} onChange={(e) => setForm({ ...form, phone_number: e.target.value })} />
            <InputField label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="grid2">
            <InputField label="Qualification" required value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
            <InputField label="Specialty" required value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />
          </div>
          <div className="grid2">
            <InputField label="MCRN / Council No." required value={form.medical_registration_number} onChange={(e) => setForm({ ...form, medical_registration_number: e.target.value })} placeholder="KMC-2018-77120" />
            <InputField label="Registration Council" required value={form.registration_council} onChange={(e) => setForm({ ...form, registration_council: e.target.value })} />
          </div>
          <div className="grid3">
            <InputField label="In-Clinic Fee (INR)" type="number" required value={form.consultation_fee} onChange={(e) => setForm({ ...form, consultation_fee: Number(e.target.value) })} />
            <InputField label="Teleconsult Fee" type="number" required value={form.teleconsult_fee} onChange={(e) => setForm({ ...form, teleconsult_fee: Number(e.target.value) })} />
            <SelectField
              label="Primary Branch"
              value={form.primary_branch_id}
              onChange={(e) => setForm({ ...form, primary_branch_id: e.target.value })}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          </div>
          <Button type="submit" variant="primary">Submit Doctor Onboarding</Button>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(manageDoc)} onClose={() => setManageDoc(null)} title={manageDoc ? `Manage ${manageDoc.full_name}` : 'Manage Doctor'}>
        {manageDoc && (
          <form onSubmit={saveDoctorChanges} className="stackMd">
            <div className="grid3">
              <InputField label="In-Clinic Fee" type="number" value={manageDoc.consultation_fee} onChange={(e) => setManageDoc({ ...manageDoc, consultation_fee: e.target.value })} />
              <InputField label="Teleconsult Fee" type="number" value={manageDoc.teleconsult_fee || 400} onChange={(e) => setManageDoc({ ...manageDoc, teleconsult_fee: e.target.value })} />
              <InputField label="Slot (Mins)" type="number" value={manageDoc.consultation_duration_minutes || 15} onChange={(e) => setManageDoc({ ...manageDoc, consultation_duration_minutes: e.target.value })} />
            </div>
            <div className="stackSm" style={{ maxHeight: 220, overflowY: 'auto' }}>
              <strong>Weekly OPD Schedule & Break Windows</strong>
              {docSchedules.map((s, idx) => (
                <div key={idx} className="rowWrap" style={{ gap: 6, alignItems: 'center', fontSize: '0.8rem' }}>
                  <span style={{ width: 30, fontWeight: 700 }}>{DAYS[s.day_of_week] || `D${idx}`}</span>
                  <input type="time" value={s.start_time || '09:00'} onChange={(e) => setDocSchedules((p) => p.map((x, i) => (i === idx ? { ...x, start_time: e.target.value } : x)))} />
                  <span>-</span>
                  <input type="time" value={s.end_time || '18:00'} onChange={(e) => setDocSchedules((p) => p.map((x, i) => (i === idx ? { ...x, end_time: e.target.value } : x)))} />
                  <label className="rowWrap" style={{ gap: 4 }}>
                    <input type="checkbox" checked={Boolean(s.is_available)} onChange={(e) => setDocSchedules((p) => p.map((x, i) => (i === idx ? { ...x, is_available: e.target.checked ? 1 : 0 } : x)))} />
                    Active
                  </label>
                </div>
              ))}
            </div>
            <div>
              <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: 4 }}>Upload MCRN Credential (Optional PDF/JPG/PNG)</label>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setCredFile(e.target.files?.[0] || null)} />
            </div>
            <Button type="submit" variant="primary">Save Doctor Configuration</Button>
          </form>
        )}
      </ModalDialog>
    </OwnerShell>
  );
}
