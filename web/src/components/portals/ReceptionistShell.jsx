'use client';

import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CreditCard,
  LayoutDashboard,
  Monitor,
  Radio,
  Receipt,
  Settings,
  Stethoscope,
  UserPlus,
  Users,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export const RECEPTIONIST_NAV_GROUPS = [
  {
    title: 'Front Desk (Shortcuts)',
    items: [
      { label: 'Reception Dashboard', href: '/receptionist', exact: true, icon: <LayoutDashboard size={17} /> },
      { label: 'Walk-In & Token (Alt+W)', href: '/receptionist/walk-in', icon: <UserPlus size={17} /> },
      { label: 'Live Queue Desk', href: '/receptionist/queue', icon: <Radio size={17} /> },
      { label: "Today's Appointments", href: '/receptionist/ops/appointments', icon: <Calendar size={17} /> },
      { label: 'Book Appointment', href: '/receptionist/ops/book', icon: <Calendar size={17} /> },
    ],
  },
  {
    title: 'Patients & Doctors',
    items: [
      { label: 'Patient Search & Register', href: '/receptionist/ops/patients', icon: <Users size={17} /> },
      { label: 'Doctor Availability', href: '/receptionist/ops/doctors', icon: <Stethoscope size={17} /> },
    ],
  },
  {
    title: 'Billing & Display',
    items: [
      { label: 'Collect Payment', href: '/receptionist/ops/payments', icon: <CreditCard size={17} /> },
      { label: 'Receipt History', href: '/receptionist/ops/receipts', icon: <Receipt size={17} /> },
      { label: 'Waiting-Room TV', href: '/receptionist/waiting-room', icon: <Monitor size={17} /> },
      { label: 'Desk Settings', href: '/receptionist/ops/settings', icon: <Settings size={17} /> },
    ],
  },
];

export function ReceptionistShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  const { activeClinicId } = useApp();
  const [branches, setBranches] = useState([]);

  useEffect(() => {
    if (activeClinicId) {
      api.get(`/clinics/${activeClinicId}/branches`).then(setBranches).catch(() => {});
    }
  }, [activeClinicId]);

  return (
    <PortalShell
      portalName="Reception Desk"
      allowedRoles={['RECEPTIONIST', 'CLINIC_OWNER', 'SUPER_ADMIN']}
      navGroups={RECEPTIONIST_NAV_GROUPS}
      branches={branches}
      breadcrumbs={[{ label: 'Receptionist', href: '/receptionist' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
    >
      {children}
    </PortalShell>
  );
}
