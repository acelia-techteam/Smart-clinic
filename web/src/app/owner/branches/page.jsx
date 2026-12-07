'use client';

import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { OwnerShell } from '@/components/portals/OwnerShell';
import { Button, Card, InputField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function OwnerBranchesPage() {
  const { activeClinicId, notify } = useApp();
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editBranch, setEditBranch] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', city: 'Bengaluru', state: 'Karnataka', postal_code: '560038' });

  const load = () => {
    if (!activeClinicId) return;
    setLoading(true);
    api.get(`/clinics/${activeClinicId}/branches`).then(setBranches).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [activeClinicId]);

  const createBranch = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/clinics/${activeClinicId}/branches`, form);
      notify('New branch created!', 'success');
      setModalOpen(false);
      setForm({ name: '', phone: '', email: '', address: '', city: 'Bengaluru', state: 'Karnataka', postal_code: '560038' });
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openManageBranch = (b) => {
    setEditBranch({ ...b });
    const baseSched = b.schedules?.length
      ? b.schedules
      : DAYS.map((_, d) => ({
          day_of_week: d,
          opening_time: '09:00',
          closing_time: '20:00',
          break_start_time: '13:30',
          break_end_time: '14:30',
          is_closed: d === 6 ? 1 : 0,
        }));
    setSchedules(baseSched);
  };

  const saveBranchAndSchedules = async (e) => {
    e.preventDefault();
    if (!editBranch) return;
    try {
      await api.patch(`/clinics/${activeClinicId}/branches/${editBranch.id}`, {
        name: editBranch.name,
        phone: editBranch.phone,
        email: editBranch.email,
        address: editBranch.address,
        city: editBranch.city,
        state: editBranch.state,
        postal_code: editBranch.postal_code,
      });
      await api.put(`/clinics/${activeClinicId}/branches/${editBranch.id}/schedules`, { schedules });
      notify('Branch details and shift timings saved!', 'success');
      setEditBranch(null);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <OwnerShell
      pageTitle="Branch Management"
      breadcrumbs={[{ label: 'Branches' }]}
      contextualActions={<Button size="sm" variant="primary" onClick={() => setModalOpen(true)}><Plus size={15} /> Add Branch</Button>}
    >
      {loading ? <SkeletonLoader rows={3} /> : (
        <div className="grid2">
          {branches.map((b) => (
            <Card key={b.id} className="stackSm">
              <div className="rowBetween">
                <div>
                  <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{b.name}</h2>
                  <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{b.is_main_branch ? 'Main Branch' : 'Satellite Branch'}</span>
                </div>
                <StatusBadge status={b.operating_status} tone="success" />
              </div>
              <p style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>{b.address}, {b.city}, {b.state} - {b.postal_code}</p>
              <div style={{ fontSize: '0.82rem' }}>Phone: {b.phone || 'N/A'} • Email: {b.email || 'N/A'}</div>
              <div className="rowWrap" style={{ marginTop: 6 }}>
                <Button size="sm" variant="secondary" onClick={() => openManageBranch(b)}>
                  Edit & Shifts
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const nextStatus = b.operating_status === 'OPEN' ? 'CLOSED' : 'OPEN';
                    await api.patch(`/clinics/${activeClinicId}/branches/${b.id}`, { operating_status: nextStatus });
                    notify(`Branch marked ${nextStatus}`, 'success');
                    load();
                  }}
                >
                  Toggle Open/Closed
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="Add Clinic Branch">
        <form onSubmit={createBranch} className="stackMd">
          <InputField label="Branch Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Whitefield Clinic Wing" />
          <InputField label="Street Address" required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="grid3">
            <InputField label="City" required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            <InputField label="State" required value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            <InputField label="PIN Code" required value={form.postal_code} onChange={(e) => setForm({ ...form, postal_code: e.target.value })} />
          </div>
          <div className="grid2">
            <InputField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <InputField label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <Button type="submit" variant="primary">Create Branch</Button>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(editBranch)} onClose={() => setEditBranch(null)} title={editBranch ? `Manage Branch — ${editBranch.name}` : 'Manage Branch'}>
        {editBranch && (
          <form onSubmit={saveBranchAndSchedules} className="stackMd">
            <InputField label="Branch Name" required value={editBranch.name} onChange={(e) => setEditBranch({ ...editBranch, name: e.target.value })} />
            <InputField label="Address" required value={editBranch.address} onChange={(e) => setEditBranch({ ...editBranch, address: e.target.value })} />
            <div className="grid2">
              <InputField label="Phone" value={editBranch.phone || ''} onChange={(e) => setEditBranch({ ...editBranch, phone: e.target.value })} />
              <InputField label="City" value={editBranch.city || ''} onChange={(e) => setEditBranch({ ...editBranch, city: e.target.value })} />
            </div>
            <div className="stackSm" style={{ maxHeight: 240, overflowY: 'auto' }}>
              <strong>Weekly Branch Timings & Lunch Breaks</strong>
              {schedules.map((s, idx) => (
                <div key={idx} className="rowWrap" style={{ gap: 6, alignItems: 'center', fontSize: '0.82rem' }}>
                  <span style={{ width: 34, fontWeight: 700 }}>{DAYS[s.day_of_week] || `D${idx}`}</span>
                  <input
                    type="time"
                    value={s.opening_time || '09:00'}
                    onChange={(e) => setSchedules((prev) => prev.map((x, i) => (i === idx ? { ...x, opening_time: e.target.value } : x)))}
                  />
                  <span>to</span>
                  <input
                    type="time"
                    value={s.closing_time || '20:00'}
                    onChange={(e) => setSchedules((prev) => prev.map((x, i) => (i === idx ? { ...x, closing_time: e.target.value } : x)))}
                  />
                  <label className="rowWrap" style={{ gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(s.is_closed)}
                      onChange={(e) => setSchedules((prev) => prev.map((x, i) => (i === idx ? { ...x, is_closed: e.target.checked ? 1 : 0 } : x)))}
                    />
                    Closed
                  </label>
                </div>
              ))}
            </div>
            <Button type="submit" variant="primary">Save Branch & Timings</Button>
          </form>
        )}
      </ModalDialog>
    </OwnerShell>
  );
}
