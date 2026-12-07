'use client';

import React, { useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  CalendarCheck,
  Clock,
  FileText,
  FlaskConical,
  FolderHeart,
  LayoutDashboard,
  Lock,
  Radio,
  Send,
  Sparkles,
  UserCircle,
  Video,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export const DOCTOR_NAV_GROUPS = [
  {
    title: 'OPD Workspace',
    items: [
      { label: 'Doctor Dashboard', href: '/doctor', exact: true, icon: <LayoutDashboard size={17} /> },
      { label: 'Patient Queue', href: '/doctor/queue', icon: <Radio size={17} /> },
      { label: "Today's Schedule", href: '/doctor/ops/schedule', icon: <Calendar size={17} /> },
      { label: 'Prescriptions', href: '/doctor/prescriptions', icon: <FileText size={17} /> },
    ],
  },
  {
    title: 'Clinical & Virtual',
    items: [
      { label: 'AI Clinical Assistant', href: '/doctor/ai-assistant', icon: <Sparkles size={17} /> },
      { label: 'Teleconsultation', href: '/doctor/teleconsultation/TELE-8421-9901', icon: <Video size={17} /> },
      { label: 'Lab Orders & Results', href: '/doctor/ops/labs', icon: <FlaskConical size={17} /> },
      { label: 'Diagnostic Documents', href: '/doctor/ops/documents', icon: <FolderHeart size={17} /> },
      { label: 'Follow-Ups', href: '/doctor/ops/follow-ups', icon: <CalendarCheck size={17} /> },
      { label: 'Referrals', href: '/doctor/ops/referrals', icon: <Send size={17} /> },
    ],
  },
  {
    title: 'Profile & Settings',
    items: [
      { label: 'Availability & Breaks', href: '/doctor/ops/availability', icon: <Clock size={17} /> },
      { label: 'Doctor Profile', href: '/doctor/ops/profile', icon: <UserCircle size={17} /> },
      { label: 'Notifications', href: '/doctor/ops/notifications', icon: <Bell size={17} /> },
      { label: 'Account Security', href: '/doctor/ops/security', icon: <Lock size={17} /> },
    ],
  },
];

export function DoctorShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  const { activeClinicId } = useApp();
  const [branches, setBranches] = useState([]);

  useEffect(() => {
    if (activeClinicId) {
      api.get(`/clinics/${activeClinicId}/branches`).then(setBranches).catch(() => {});
    }
  }, [activeClinicId]);

  return (
    <PortalShell
      portalName="Doctor Studio"
      allowedRoles={['DOCTOR', 'CLINIC_OWNER', 'SUPER_ADMIN']}
      navGroups={DOCTOR_NAV_GROUPS}
      branches={branches}
      breadcrumbs={[{ label: 'Doctor', href: '/doctor' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
    >
      {children}
    </PortalShell>
  );
}
