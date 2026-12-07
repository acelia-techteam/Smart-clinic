'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PatientShell } from '@/components/portals/PatientShell';
import { Button, Card, InputField, SelectField } from '@/components/ui/primitives';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function PatientSettingsPage() {
  const router = useRouter();
  const { lang, setLang, theme, setTheme, logout, notify } = useApp();
  const [prefs, setPrefs] = useState({ whatsapp_opt_in: true, sms_opt_in: true, push_opt_in: true, quiet_hours_start: '22:00', quiet_hours_end: '07:00' });
  const [deleteModal, setDeleteModal] = useState(false);

  useEffect(() => {
    api.get('/patient/notifications/preferences').then((p) => {
      if (p) setPrefs({ ...p, whatsapp_opt_in: Boolean(p.whatsapp_opt_in), sms_opt_in: Boolean(p.sms_opt_in), push_opt_in: Boolean(p.push_opt_in) });
    }).catch(() => {});
  }, []);

  return (
    <PatientShell pageTitle="Language, Privacy & Notification Settings" breadcrumbs={[{ label: 'Settings' }]}>
      <div className="grid2">
        <Card className="stackMd">
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Display & Language Preferences</h2>
          <SelectField
            label="Application Language"
            value={lang}
            onChange={(e) => { setLang(e.target.value); notify('Language updated', 'success'); }}
            options={[
              { value: 'en', label: 'English (India)' },
              { value: 'hi', label: 'हिन्दी (Hindi)' },
            ]}
          />
          <SelectField
            label="Color Theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            options={[
              { value: 'light', label: 'Light Mode (Mint & Teal)' },
              { value: 'dark', label: 'Dark Mode' },
              { value: 'system', label: 'Follow System' },
            ]}
          />
        </Card>

        <Card className="stackMd">
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Queue & Departure Notification Channels</h2>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={prefs.whatsapp_opt_in} onChange={(e) => setPrefs({ ...prefs, whatsapp_opt_in: e.target.checked })} />
            <span>WhatsApp Departure & Rx Alerts</span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={prefs.sms_opt_in} onChange={(e) => setPrefs({ ...prefs, sms_opt_in: e.target.checked })} />
            <span>TRAI DLT SMS Fallback Alerts</span>
          </label>
          <div className="grid2">
            <InputField label="Quiet Hours Start" type="time" value={prefs.quiet_hours_start} onChange={(e) => setPrefs({ ...prefs, quiet_hours_start: e.target.value })} />
            <InputField label="Quiet Hours End" type="time" value={prefs.quiet_hours_end} onChange={(e) => setPrefs({ ...prefs, quiet_hours_end: e.target.value })} />
          </div>
          <Button
            variant="primary"
            onClick={async () => {
              await api.put('/patient/notifications/preferences', prefs);
              notify('Notification preferences saved', 'success');
            }}
          >
            Save Notification Preferences
          </Button>
        </Card>
      </div>

      <Card style={{ marginTop: 20, borderColor: 'var(--color-teal-border)' }} className="stackSm">
        <div className="rowBetween">
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>DPDP Act 2023 — Right to Access & Data Portability</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
              Download a structured JSON archive of your profile, appointments, prescriptions, uploaded lab metadata, consents, and share links.
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                const payload = await api.get('/patient/account/export');
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `smart-clinic-dpdp-export-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                notify('Downloaded DPDP personal health data export', 'success');
              } catch (err) {
                notify(err.message || 'Export failed', 'error');
              }
            }}
          >
            Export My Data (JSON)
          </Button>
        </div>
      </Card>

      <Card style={{ marginTop: 20, borderColor: 'var(--color-error)' }}>
        <div className="rowBetween">
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-error)' }}>DPDP Act 2023 — Right to Erasure</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
              Anonymize your discovery profile while retaining statutory clinical records securely per Indian Medical Council rules.
            </p>
          </div>
          <Button variant="danger" onClick={() => setDeleteModal(true)}>Delete Account</Button>
        </div>
      </Card>

      <ModalDialog
        open={deleteModal}
        onClose={() => setDeleteModal(false)}
        title="Confirm Account Erasure"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteModal(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={async () => {
                await api.del('/patient/account');
                await logout();
                notify('Account anonymized per DPDP Act 2023', 'info');
                router.push('/');
              }}
            >
              Confirm Erasure
            </Button>
          </>
        }
      >
        <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
          This permanently deactivates your patient login and scrubs your public discovery identity.
        </p>
      </ModalDialog>
    </PatientShell>
  );
}
