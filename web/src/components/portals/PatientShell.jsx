'use client';

import React from 'react';
import {
  Calendar,
  FileHeart,
  HeartHandshake,
  Home,
  Radio,
  Settings,
  Sparkles,
  Stethoscope,
  User,
  Users,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';

export const PATIENT_NAV_GROUPS = [
  {
    title: 'Care & Queue',
    items: [
      { label: 'Home', href: '/patient', exact: true, icon: <Home size={17} /> },
      { label: 'Live Queue & Traffic', href: '/patient/queue', icon: <Radio size={17} /> },
      { label: 'Appointments', href: '/patient/appointments', icon: <Calendar size={17} /> },
      { label: 'Find Doctors', href: '/doctors', icon: <Stethoscope size={17} /> },
    ],
  },
  {
    title: 'Health Vault & Services',
    items: [
      { label: 'Medical Records & Rx', href: '/patient/records', icon: <FileHeart size={17} /> },
      { label: 'Family Profiles', href: '/patient/family', icon: <Users size={17} /> },
      { label: 'Home Healthcare', href: '/marketplace', icon: <HeartHandshake size={17} /> },
      { label: 'AI Health Assistant', href: '/patient/assistant', icon: <Sparkles size={17} /> },
    ],
  },
  {
    title: 'Account',
    items: [
      { label: 'Profile & ABHA', href: '/patient/profile', icon: <User size={17} /> },
      { label: 'Language & Privacy', href: '/patient/settings', icon: <Settings size={17} /> },
    ],
  },
];

export const PATIENT_BOTTOM_NAV = [
  { label: 'Home', href: '/patient', icon: <Home size={19} /> },
  { label: 'Visits', href: '/patient/appointments', icon: <Calendar size={19} /> },
  { label: 'Queue', href: '/patient/queue', icon: <Radio size={20} /> },
  { label: 'Records', href: '/patient/records', icon: <FileHeart size={19} /> },
  { label: 'Profile', href: '/patient/profile', icon: <User size={19} /> },
];

export function PatientShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  return (
    <PortalShell
      portalName="Patient Care"
      allowedRoles={['PATIENT', 'SUPER_ADMIN']}
      navGroups={PATIENT_NAV_GROUPS}
      bottomNavItems={PATIENT_BOTTOM_NAV}
      breadcrumbs={[{ label: 'Patient', href: '/patient' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
    >
      {children}
    </PortalShell>
  );
}
