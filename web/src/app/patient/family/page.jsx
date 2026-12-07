'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function PatientFamilyProfilesPage() {
  const { user, notify } = useApp();
  const [dependents, setDependents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: '',
    relationship: 'CHILD',
    gender: 'Female',
    date_of_birth: '2019-05-10',
    blood_group: 'O+',
    allergies: '',
    guardian_consent_signed: false,
    guardian_name: '',
  });

  const load = () => {
    if (!api.getStored(api.keys.ACCESS_TOKEN)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api.get('/patient/dependents')
      .then((d) => setDependents(d || []))
      .catch((err) => notify(err.message, 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    if (user?.full_name) setForm((f) => ({ ...f, guardian_name: user.full_name }));
  }, [user]);

  const isMinor = (Date.now() - new Date(form.date_of_birth).getTime()) / (365.25 * 86400000) < 18;

  return (
    <PatientShell
      pageTitle="Family Profiles & Guardian Consent"
      breadcrumbs={[{ label: 'Family' }]}
      contextualActions={
        <Button size="sm" variant="primary" disabled={dependents.length >= 8} onClick={() => setOpen(true)}>
          <Plus size={15} /> Add Family Member ({dependents.length}/8)
        </Button>
      }
    >
      {loading ? <SkeletonLoader rows={3} /> : (
        <div className="grid2">
          {dependents.map((d) => (
            <Card key={d.id} className="stackSm">
              <div className="rowBetween">
                <div className="rowWrap" style={{ gap: 8 }}>
                  <Users size={18} color="var(--color-primary-dark)" />
                  <strong style={{ fontSize: '1.08rem' }}>{d.full_name}</strong>
                </div>
                <StatusBadge status={d.relationship} tone="mint" />
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
                DOB: {d.date_of_birth} • Gender: {d.gender} • Blood: {d.blood_group || 'N/A'}
              </div>
              <div style={{ fontSize: '0.84rem' }}>Allergies: {d.allergies || 'None reported'}</div>
              {d.is_minor === 1 && (
                <StatusBadge status={`MINOR • GUARDIAN CONSENT: ${d.guardian_name}`} tone="success" />
              )}
            </Card>
          ))}
        </div>
      )}

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Add Family Dependent">
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/patient/dependents', form);
              notify('Family profile added', 'success');
              setOpen(false);
              load();
            } catch (err) {
              notify(err.message, 'error');
            }
          }}
        >
          <InputField label="Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <div className="grid2">
            <SelectField
              label="Relationship"
              value={form.relationship}
              onChange={(e) => setForm({ ...form, relationship: e.target.value })}
              options={[
                { value: 'CHILD', label: 'Child' },
                { value: 'PARENT', label: 'Parent' },
                { value: 'SPOUSE', label: 'Spouse' },
                { value: 'OTHER', label: 'Other Dependent' },
              ]}
            />
            <SelectField label="Gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }, { value: 'Other', label: 'Other' }]} />
          </div>
          <div className="grid2">
            <InputField label="Date of Birth" type="date" required value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
            <InputField label="Blood Group" value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} />
          </div>
          <InputField label="Known Allergies" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} />

          {isMinor && (
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }} className="stackSm">
              <strong style={{ fontSize: '0.84rem' }}>DPDP Act 2023 Minor Guardian Consent Required</strong>
              <InputField label="Legal Guardian Name" required value={form.guardian_name} onChange={(e) => setForm({ ...form, guardian_name: e.target.value })} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.guardian_consent_signed} onChange={(e) => setForm({ ...form, guardian_consent_signed: e.target.checked })} />
                <span>I confirm I am the parent/legal guardian consenting to process this minor&apos;s health records.</span>
              </label>
            </div>
          )}

          <Button type="submit" variant="primary">Save Family Profile</Button>
        </form>
      </ModalDialog>
    </PatientShell>
  );
}
