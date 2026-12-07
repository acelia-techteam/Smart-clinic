'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { OwnerShell } from '@/components/portals/OwnerShell';
import { Button, Card, InputField, SelectField, TextareaField } from '@/components/ui/primitives';
import { DataTable, SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { BarChartWidget, HeatmapWidget } from '@/components/ui/charts';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatDateIN, formatINR } from '@/lib/i18n';

export default function OwnerOpsSectionPage() {
  const params = useParams();
  const sec = params.section;
  const { activeClinicId, user, notify } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState([]);
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundForm, setRefundForm] = useState({ adjustment_amount: '', reason: '' });
  const [feeEdits, setFeeEdits] = useState({});
  const [newStaff, setNewStaff] = useState({ full_name: '', phone_number: '', email: '', role_name: 'RECEPTIONIST', branch_id: '' });
  const [newExp, setNewExp] = useState({ category: 'MEDICAL_SUPPLIES', title: '', amount: '' });
  const [newTicket, setNewTicket] = useState({ subject: '', description: '' });
  const [newBatch, setNewBatch] = useState({ medicine_name: '', generic_name: '', batch_no: '', expiry_date: '2027-06-30', stock_qty: '50', unit_price: '45', schedule_class: 'OTC' });
  const [csvText, setCsvText] = useState('full_name,phone_number,gender,age\nSample Patient,9888777666,Female,32');
  const [dupGroups, setDupGroups] = useState([]);
  const [automationLogs, setAutomationLogs] = useState([]);

  const load = async () => {
    setLoading(true);
    try {
      if (sec === 'queue') setData(await api.get('/clinic/queue/live'));
      else if (sec === 'appointments') setData(await api.get('/clinic/appointments'));
      else if (sec === 'patients') setData(await api.get('/clinic/patients'));
      else if (sec === 'inventory') setData(await api.get('/clinic/inventory'));
      else if (sec === 'data') {
        const dups = await api.get('/clinic/patients/duplicates');
        setDupGroups(dups?.duplicate_groups || []);
        setData(dups);
      }
      else if (sec === 'staff' && activeClinicId) {
        const [members, brs] = await Promise.all([
          api.get(`/clinics/${activeClinicId}/members`),
          api.get(`/clinics/${activeClinicId}/branches`),
        ]);
        setBranches(brs || []);
        if (brs?.[0]?.id && !newStaff.branch_id) setNewStaff((s) => ({ ...s, branch_id: brs[0].id }));
        setData(members);
      } else if (sec === 'fees' && activeClinicId) {
        const [docs, policies] = await Promise.all([
          api.get(`/clinics/${activeClinicId}/doctors`),
          api.get('/clinic/queue/policies'),
        ]);
        setData({ doctors: docs || [], policies: policies || [] });
      }
      else if (sec === 'revenue') setData(await api.get('/clinic/analytics'));
      else if (sec === 'expenses') setData(await api.get('/clinic/expenses'));
      else if (sec === 'payments') setData(await api.get('/clinic/payments'));
      else if (sec === 'analytics') setData(await api.get('/clinic-intelligence/forecast'));
      else if (sec === 'notifications') {
        const [cfg, logs] = await Promise.all([
          api.get('/clinic/automation/settings'),
          api.get('/clinic/automation/logs').catch(() => []),
        ]);
        setData(cfg);
        setAutomationLogs(logs || []);
      }
      else if (sec === 'branding' || sec === 'settings') setData(await api.get('/clinic/profile'));
      else if (sec === 'feedback') setData(await api.get('/marketplace/providers'));
      else if (sec === 'support') setData(await api.get('/clinic/support-tickets'));
      else setData({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [sec, activeClinicId]);

  const titleMap = {
    queue: 'Live Queue Overview',
    appointments: 'Appointment Calendar & Schedule',
    patients: 'Clinic Patient Directory',
    inventory: 'Pharmacy & Inventory Batches',
    staff: 'Staff & RBAC Permissions',
    fees: 'Consultation Fee Settings',
    revenue: 'Revenue & Financial Margin',
    expenses: 'Clinic Expenses',
    payments: 'OPD Payment History',
    analytics: 'Business Intelligence & Queue Forecast',
    notifications: 'Automated Patient Alerts',
    branding: 'Clinic Branding & Rx Header',
    feedback: 'Patient Feedback',
    data: 'Data Import & Export',
    support: 'Clinic Support Center',
    settings: 'Clinic & Owner Settings',
  };

  return (
    <OwnerShell pageTitle={titleMap[sec] || 'Clinic Operations'} breadcrumbs={[{ label: titleMap[sec] || sec }]}>
      {loading ? <SkeletonLoader rows={4} /> : (() => {
        switch (sec) {
          case 'queue':
            return (
              <DataTable
                rows={data?.entries || []}
                columns={[
                  { key: 'token_number', header: 'Token', render: (r) => <strong>{r.token_number}</strong> },
                  { key: 'patient_name', header: 'Patient' },
                  { key: 'booking_type', header: 'Type' },
                  { key: 'queue_status', header: 'Status', render: (r) => <StatusBadge status={r.queue_status} /> },
                  { key: 'estimated_wait_range', header: 'Est. Wait' },
                ]}
              />
            );
          case 'appointments':
            return (
              <DataTable
                rows={data || []}
                columns={[
                  { key: 'booking_ref', header: 'Ref' },
                  { key: 'patient_name', header: 'Patient' },
                  { key: 'doctor_name', header: 'Doctor' },
                  { key: 'appointment_date', header: 'Date' },
                  { key: 'appointment_time', header: 'Time', render: (r) => r.appointment_time || 'Walk-in/Live' },
                  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                ]}
              />
            );
          case 'patients':
            return (
              <DataTable
                rows={data || []}
                columns={[
                  { key: 'schid', header: 'SCHID' },
                  { key: 'full_name', header: 'Name', render: (r) => <strong>{r.full_name}</strong> },
                  { key: 'phone_number', header: 'Phone' },
                  { key: 'gender', header: 'Gender' },
                  { key: 'visit_count', header: 'Visits' },
                ]}
              />
            );
          case 'staff':
            return (
              <div className="stackLg">
                <Card>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 12 }}>Invite Staff Member</h2>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api.post(`/clinics/${activeClinicId}/members`, newStaff);
                        notify('Staff member added', 'success');
                        setNewStaff({ full_name: '', phone_number: '', email: '', role_name: 'RECEPTIONIST', branch_id: branches[0]?.id || '' });
                        load();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    <InputField label="Name" required value={newStaff.full_name} onChange={(e) => setNewStaff({ ...newStaff, full_name: e.target.value })} />
                    <InputField label="Mobile" required value={newStaff.phone_number} onChange={(e) => setNewStaff({ ...newStaff, phone_number: e.target.value })} />
                    <InputField label="Email" value={newStaff.email} onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })} />
                    <SelectField
                      label="Role"
                      value={newStaff.role_name}
                      onChange={(e) => setNewStaff({ ...newStaff, role_name: e.target.value })}
                      options={[
                        { value: 'RECEPTIONIST', label: 'Receptionist' },
                        { value: 'BRANCH_ADMIN', label: 'Branch Admin' },
                      ]}
                    />
                    <SelectField
                      label="Branch"
                      value={newStaff.branch_id}
                      onChange={(e) => setNewStaff({ ...newStaff, branch_id: e.target.value })}
                      options={branches.map((b) => ({ value: b.id, label: b.name }))}
                    />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Invite Staff</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'full_name', header: 'Name' },
                    { key: 'role_name', header: 'Role', render: (r) => <StatusBadge status={r.role_name} tone="mint" /> },
                    { key: 'branch_name', header: 'Branch' },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                    {
                      key: 'action',
                      header: 'Action',
                      render: (r) => (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const nextStatus = r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
                            await api.patch(`/clinics/${activeClinicId}/members/${r.id}`, { status: nextStatus });
                            notify(`Staff status set to ${nextStatus}`, 'success');
                            load();
                          }}
                        >
                          {r.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            );
          case 'fees':
            return (
              <div className="grid2">
                {(data?.doctors || []).map((d) => {
                  const pol = (data?.policies || []).find((p) => p.doctor_id === d.id) || { walk_in_ratio_pct: 40, slot_ratio_pct: 60, max_daily_capacity: 60, patient_convenience_fee_inr: 0 };
                  const feeState = feeEdits[d.id] || {
                    consultation_fee: d.consultation_fee,
                    teleconsult_fee: d.teleconsult_fee || 400,
                  };
                  return (
                    <Card key={d.id} compact className="stackSm">
                      <strong>{d.full_name} ({d.specialty})</strong>
                      <div className="grid2" style={{ gap: 8 }}>
                        <InputField
                          label="In-Clinic Fee (INR)"
                          type="number"
                          value={feeState.consultation_fee}
                          onChange={(e) => setFeeEdits((p) => ({ ...p, [d.id]: { ...feeState, consultation_fee: e.target.value } }))}
                        />
                        <InputField
                          label="Teleconsult Fee (INR)"
                          type="number"
                          value={feeState.teleconsult_fee}
                          onChange={(e) => setFeeEdits((p) => ({ ...p, [d.id]: { ...feeState, teleconsult_fee: e.target.value } }))}
                        />
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                        Queue Policy: {pol.slot_ratio_pct ?? 60}% Fixed Slots / {pol.walk_in_ratio_pct ?? 40}% Walk-ins • Cap {pol.max_daily_capacity}/day • Conv Fee {formatINR(pol.patient_convenience_fee_inr || 0)}
                      </div>
                      <div className="rowWrap">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={async () => {
                            await api.patch(`/clinics/${activeClinicId}/doctors/${d.id}`, {
                              consultation_fee: Number(feeState.consultation_fee),
                              teleconsult_fee: Number(feeState.teleconsult_fee),
                            });
                            notify('Doctor fee schedule saved', 'success');
                            load();
                          }}
                        >
                          Save Exact Fees
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await api.put('/clinic/queue/policies', {
                              doctor_id: d.id,
                              walk_in_ratio_pct: pol.walk_in_ratio_pct === 40 ? 50 : 40,
                              slot_ratio_pct: pol.walk_in_ratio_pct === 40 ? 50 : 60,
                              max_daily_capacity: pol.max_daily_capacity || 60,
                            });
                            notify('Walk-in / slot allocation ratio updated', 'success');
                            load();
                          }}
                        >
                          Toggle 60/40 ↔ 50/50 Ratio
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            );
          case 'revenue':
            return (
              <div className="stackLg">
                <div className="kpiGrid">
                  <Card><div className="kpiLabel">OPD Collections</div><div className="kpiValue">{formatINR(data?.patient_consultation_collections)}</div></Card>
                  <Card><div className="kpiLabel">SaaS Expense</div><div className="kpiValue">{formatINR(data?.platform_saas_subscription_expense)}</div></Card>
                  <Card><div className="kpiLabel">Other Expenses</div><div className="kpiValue">{formatINR(data?.other_clinic_expenses)}</div></Card>
                  <Card><div className="kpiLabel">Net Margin</div><div className="kpiValue">{formatINR(data?.net_clinic_operational_margin)}</div></Card>
                </div>
                <BarChartWidget title="Collections by Payment Method" data={data?.payment_method_breakdown || []} labelKey="payment_method" valueKey="total" formatValue={(v) => formatINR(v)} />
              </div>
            );
          case 'expenses':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="rowWrap"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.post('/clinic/expenses', newExp);
                      notify('Expense recorded', 'success');
                      setNewExp({ category: 'MEDICAL_SUPPLIES', title: '', amount: '' });
                      load();
                    }}
                  >
                    <InputField label="Expense Title" required value={newExp.title} onChange={(e) => setNewExp({ ...newExp, title: e.target.value })} />
                    <InputField label="Amount (INR)" type="number" required value={newExp.amount} onChange={(e) => setNewExp({ ...newExp, amount: e.target.value })} />
                    <Button type="submit" variant="primary" style={{ marginTop: 22 }}>Record Expense</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'title', header: 'Expense' },
                    { key: 'category', header: 'Category' },
                    { key: 'amount', header: 'Amount', render: (r) => formatINR(r.amount) },
                    { key: 'expense_date', header: 'Date' },
                  ]}
                />
              </div>
            );
          case 'payments':
            return (
              <>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'receipt_number', header: 'Receipt No.', render: (r) => <strong>{r.receipt_number}</strong> },
                    { key: 'patient_name', header: 'Patient' },
                    { key: 'payment_method', header: 'Method' },
                    { key: 'amount', header: 'Amount', render: (r) => formatINR(r.amount) },
                    { key: 'payment_status', header: 'Status', render: (r) => <StatusBadge status={r.payment_status} /> },
                    { key: 'created_at', header: 'Date', render: (r) => formatDateIN(r.created_at) },
                    {
                      key: 'actions',
                      header: 'Actions',
                      render: (r) => (
                        <div className="rowWrap">
                          <Button size="sm" variant="outline" onClick={() => api.downloadBlob(`/clinic/payments/${r.id}/receipt/pdf`, `${r.receipt_number}.pdf`)}>
                            PDF
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRefundTarget(r);
                              setRefundForm({ adjustment_amount: String(r.amount), reason: '' });
                            }}
                          >
                            Refund
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                />
                <ModalDialog
                  open={Boolean(refundTarget)}
                  onClose={() => setRefundTarget(null)}
                  title={refundTarget ? `Refund Payment — ${refundTarget.receipt_number}` : 'Refund'}
                >
                  {refundTarget && (
                    <form
                      className="stackMd"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await api.post(`/clinic/payments/${refundTarget.id}/adjustments`, {
                            adjustment_type: 'REFUND',
                            adjustment_amount: Number(refundForm.adjustment_amount),
                            reason: refundForm.reason,
                          });
                          notify('Refund adjustment processed', 'success');
                          setRefundTarget(null);
                          load();
                        } catch (err) {
                          notify(err.message, 'error');
                        }
                      }}
                    >
                      <InputField label="Refund Amount (INR)" type="number" required value={refundForm.adjustment_amount} onChange={(e) => setRefundForm({ ...refundForm, adjustment_amount: e.target.value })} />
                      <InputField label="Audit Reason" required value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} placeholder="Duplicate UPI capture / visit cancelled" />
                      <Button type="submit" variant="danger">Confirm Refund</Button>
                    </form>
                  )}
                </ModalDialog>
              </>
            );
          case 'analytics':
            return (
              <div className="stackLg">
                <BarChartWidget title="7-Day Predicted Patient Volume" data={data?.predicted_daily_volume || []} labelKey="day" valueKey="predicted_patients" />
                <HeatmapWidget title="Hourly OPD Congestion Heatmap (8 AM – 8 PM)" subtitle={data?.staffing_recommendation} hours={data?.heatmap_hours || []} />
              </div>
            );
          case 'notifications':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="stackMd"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api.put('/clinic/automation/settings', data);
                        notify('Automation rules updated', 'success');
                      } catch (err) { notify(err.message, 'error'); }
                    }}
                  >
                    <h2 style={{ fontSize: '1.08rem', fontWeight: 700 }}>Smart Reminders, Delay & Traffic Alert Rules</h2>
                    <div className="grid2">
                      <InputField label="Default Arrival Buffer (Minutes)" type="number" value={data?.default_arrival_buffer_minutes ?? 10} onChange={(e) => setData({ ...data, default_arrival_buffer_minutes: Number(e.target.value) })} />
                      <InputField label="Turn Approaching Alert (Tokens Ahead)" type="number" value={data?.turn_approaching_threshold ?? 2} onChange={(e) => setData({ ...data, turn_approaching_threshold: Number(e.target.value) })} />
                    </div>
                    <div className="grid3" style={{ fontSize: '0.86rem' }}>
                      {[
                        ['reminders_enabled', '24h / 2h Reminders'],
                        ['queue_alerts_enabled', 'Queue Turn Alerts'],
                        ['delay_alerts_enabled', 'OPD Delay Broadcasts'],
                        ['traffic_departure_enabled', 'Traffic Departure Engine'],
                        ['whatsapp_enabled', 'WhatsApp Dispatch'],
                        ['sms_enabled', 'TRAI DLT SMS'],
                      ].map(([key, label]) => (
                        <label key={key} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(data?.[key])}
                            onChange={(e) => setData({ ...data, [key]: e.target.checked })}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                    <div className="rowWrap">
                      <Button type="submit" variant="primary">Save Automation Preferences</Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={async () => {
                          try {
                            const r = await api.post('/clinic/automation/run-reminders', {});
                            notify(`Scanned ${r.scanned || 0} upcoming visits; dispatched ${r.dispatched || 0} reminder(s)`, 'success');
                            load();
                          } catch (err) { notify(err.message, 'error'); }
                        }}
                      >
                        Run Reminder Sweep Now
                      </Button>
                    </div>
                  </form>
                </Card>
                <DataTable
                  rows={automationLogs}
                  emptyTitle="No clinic automation dispatches yet"
                  columns={[
                    { key: 'template_name', header: 'Template / Trigger' },
                    { key: 'channel', header: 'Channel', render: (r) => <StatusBadge status={r.channel} tone="mint" /> },
                    { key: 'recipient', header: 'Recipient' },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                    { key: 'created_at', header: 'Timestamp', render: (r) => formatDateIN(r.created_at) },
                  ]}
                />
              </div>
            );
          case 'branding':
          case 'settings':
            return (
              <Card>
                <form
                  className="stackMd"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.patch('/clinic/profile', data.clinic);
                    notify('Clinic profile updated', 'success');
                  }}
                >
                  <div className="grid2">
                    <InputField label="Clinic Name" value={data?.clinic?.name} onChange={(e) => setData({ ...data, clinic: { ...data.clinic, name: e.target.value } })} />
                    <InputField label="Brand Accent Hex" value={data?.clinic?.brand_color} onChange={(e) => setData({ ...data, clinic: { ...data.clinic, brand_color: e.target.value } })} />
                  </div>
                  <InputField label="Prescription Header Note" value={data?.clinic?.rx_header_note} onChange={(e) => setData({ ...data, clinic: { ...data.clinic, rx_header_note: e.target.value } })} placeholder="Open Mon–Sat 8:30 AM – 8:30 PM" />
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>Owner: {user?.full_name} ({user?.email})</div>
                  <Button type="submit" variant="primary">Save Settings</Button>
                </form>
              </Card>
            );
          case 'inventory':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="stackMd"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.post('/clinic/inventory', newBatch);
                      notify('Inventory batch added/updated', 'success');
                      setNewBatch({ medicine_name: '', generic_name: '', batch_no: '', expiry_date: '2027-06-30', stock_qty: '50', unit_price: '45', schedule_class: 'OTC' });
                      load();
                    }}
                  >
                    <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Add Stock Batch</h2>
                    <div className="grid3">
                      <InputField label="Medicine Name" required value={newBatch.medicine_name} onChange={(e) => setNewBatch({ ...newBatch, medicine_name: e.target.value })} />
                      <InputField label="Batch No." required value={newBatch.batch_no} onChange={(e) => setNewBatch({ ...newBatch, batch_no: e.target.value })} />
                      <InputField label="Expiry Date" type="date" required value={newBatch.expiry_date} onChange={(e) => setNewBatch({ ...newBatch, expiry_date: e.target.value })} />
                    </div>
                    <div className="grid3">
                      <InputField label="Stock Qty" type="number" required value={newBatch.stock_qty} onChange={(e) => setNewBatch({ ...newBatch, stock_qty: e.target.value })} />
                      <InputField label="Unit Price (₹)" type="number" value={newBatch.unit_price} onChange={(e) => setNewBatch({ ...newBatch, unit_price: e.target.value })} />
                      <InputField label="Schedule (OTC/SCHEDULE_H/H1/X)" value={newBatch.schedule_class} onChange={(e) => setNewBatch({ ...newBatch, schedule_class: e.target.value })} />
                    </div>
                    <Button type="submit" variant="primary" size="sm">Add Batch to Inventory</Button>
                  </form>
                </Card>
                <DataTable
                  rows={Array.isArray(data) ? data : []}
                  columns={[
                    { key: 'medicine_name', header: 'Medicine', render: (r) => <strong>{r.medicine_name}</strong> },
                    { key: 'batch_no', header: 'Batch' },
                    { key: 'schedule_class', header: 'Schedule', render: (r) => <StatusBadge status={r.schedule_class} tone={r.schedule_class === 'SCHEDULE_X' ? 'error' : 'info'} /> },
                    { key: 'expiry_date', header: 'Expiry', render: (r) => <span style={{ color: r.is_expiring_soon ? 'var(--color-error)' : 'inherit', fontWeight: r.is_expiring_soon ? 700 : 400 }}>{r.expiry_date}{r.is_expiring_soon ? ' (Expiring)' : ''}</span> },
                    { key: 'stock_qty', header: 'Stock', render: (r) => <span style={{ color: r.is_low_stock ? 'var(--color-warning)' : 'inherit', fontWeight: 700 }}>{r.stock_qty}</span> },
                    {
                      key: 'dispense',
                      header: 'Quick Dispense',
                      render: (r) => (
                        <Button size="sm" variant="outline" disabled={r.stock_qty <= 0} onClick={async () => { await api.patch(`/clinic/inventory/${r.id}`, { dispense_qty: 1 }); notify('Dispensed 1 unit', 'info'); load(); }}>
                          -1 Unit
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            );
          case 'data':
            return (
              <div className="stackLg">
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Patient & Operational Data Export</h2>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>Export your clinic-isolated patient directory in CSV format for DPDP portability.</p>
                  <Button variant="primary" onClick={() => api.downloadBlob('/clinic/data/export', 'clinic-patients-export.csv')}>
                    <Download size={16} /> Export Patients CSV
                  </Button>
                </Card>
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Bulk Patient CSV Import</h2>
                  <TextareaField label="Paste CSV Rows (header: full_name,phone_number,gender,age)" rows={4} value={csvText} onChange={(e) => setCsvText(e.target.value)} />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const res = await api.post('/clinic/patients/import-csv', { csv_text: csvText });
                      notify(`Imported ${res.imported} patient(s); skipped ${res.skipped_duplicates} duplicate(s).`, 'success');
                      load();
                    }}
                  >
                    Import Patients from CSV
                  </Button>
                </Card>
                <Card className="stackMd">
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Duplicate Patient Scanner ({dupGroups.length} candidate groups)</h2>
                  {dupGroups.length === 0 ? (
                    <p style={{ fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>No duplicate patient records detected across your clinic.</p>
                  ) : dupGroups.map((grp, idx) => (
                    <div key={idx} className="rowBetween" style={{ padding: 12, borderRadius: 10, border: '1px solid var(--color-border)' }}>
                      <div>
                        <strong>{grp[0].full_name}</strong> ({grp.length} records: {grp.map((x) => `${x.schid} / ${x.phone_number}`).join(', ')})
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await api.post('/clinic/patients/merge', { primary_patient_id: grp[0].id, duplicate_patient_id: grp[1].id });
                          notify('Merged duplicate patient records', 'success');
                          load();
                        }}
                      >
                        Merge Latest Into {grp[0].schid}
                      </Button>
                    </div>
                  ))}
                </Card>
              </div>
            );
          case 'support':
            return (
              <div className="stackLg">
                <Card>
                  <form
                    className="stackMd"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.post('/clinic/support-tickets', newTicket);
                      notify('Support ticket opened', 'success');
                      setNewTicket({ subject: '', description: '' });
                      load();
                    }}
                  >
                    <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Raise Support Ticket</h2>
                    <InputField label="Subject" required value={newTicket.subject} onChange={(e) => setNewTicket({ ...newTicket, subject: e.target.value })} />
                    <TextareaField label="Description" required value={newTicket.description} onChange={(e) => setNewTicket({ ...newTicket, description: e.target.value })} />
                    <Button type="submit" variant="primary">Submit Ticket</Button>
                  </form>
                </Card>
                <DataTable
                  rows={data || []}
                  columns={[
                    { key: 'ticket_ref', header: 'Ticket' },
                    { key: 'subject', header: 'Subject' },
                    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  ]}
                />
              </div>
            );
          default:
            return <Card>Select a clinic management section from the sidebar.</Card>;
        }
      })()}
    </OwnerShell>
  );
}
