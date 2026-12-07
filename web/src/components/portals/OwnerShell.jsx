'use client';

import React, { useEffect, useState } from 'react';
import {
  BadgeIndianRupee,
  Bell,
  Building2,
  Calendar,
  CreditCard,
  Database,
  FileSpreadsheet,
  HelpCircle,
  LayoutDashboard,
  MessageSquareHeart,
  Palette,
  Package,
  Radio,
  Receipt,
  Settings,
  Stethoscope,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';

export const OWNER_NAV_GROUPS = [
  {
    title: 'Clinic Operations',
    items: [
      { label: 'Overview Dashboard', href: '/owner', exact: true, icon: <LayoutDashboard size={17} /> },
      { label: 'Live Queue Overview', href: '/owner/ops/queue', icon: <Radio size={17} /> },
      { label: 'Appointments', href: '/owner/ops/appointments', icon: <Calendar size={17} /> },
      { label: 'Patient Directory', href: '/owner/ops/patients', icon: <Users size={17} /> },
      { label: 'Pharmacy & Inventory', href: '/owner/ops/inventory', icon: <Package size={17} /> },
    ],
  },
  {
    title: 'Branches & Team',
    items: [
      { label: 'Branches & Hours', href: '/owner/branches', icon: <Building2 size={17} /> },
      { label: 'Doctors & Schedules', href: '/owner/doctors', icon: <Stethoscope size={17} /> },
      { label: 'Staff & Permissions', href: '/owner/ops/staff', icon: <UserCheck size={17} /> },
      { label: 'Consultation Fees', href: '/owner/ops/fees', icon: <BadgeIndianRupee size={17} /> },
    ],
  },
  {
    title: 'Financials & SaaS',
    items: [
      { label: 'Revenue & Reports', href: '/owner/ops/revenue', icon: <TrendingUp size={17} /> },
      { label: 'Expenses', href: '/owner/ops/expenses', icon: <Receipt size={17} /> },
      { label: 'Payment History', href: '/owner/ops/payments', icon: <CreditCard size={17} /> },
      { label: 'Subscription & Invoices', href: '/owner/subscription', icon: <FileSpreadsheet size={17} /> },
    ],
  },
  {
    title: 'Intelligence & Settings',
    items: [
      { label: 'Business Analytics', href: '/owner/ops/analytics', icon: <TrendingUp size={17} /> },
      { label: 'Automation Alerts', href: '/owner/ops/notifications', icon: <Bell size={17} /> },
      { label: 'Clinic Branding', href: '/owner/ops/branding', icon: <Palette size={17} /> },
      { label: 'Patient Feedback', href: '/owner/ops/feedback', icon: <MessageSquareHeart size={17} /> },
      { label: 'Data Import & Export', href: '/owner/ops/data', icon: <Database size={17} /> },
      { label: 'Support Center', href: '/owner/ops/support', icon: <HelpCircle size={17} /> },
      { label: 'Clinic & Profile Settings', href: '/owner/ops/settings', icon: <Settings size={17} /> },
    ],
  },
];

export function OwnerShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  const { activeClinicId } = useApp();
  const [branches, setBranches] = useState([]);

  useEffect(() => {
    if (activeClinicId) {
      api.get(`/clinics/${activeClinicId}/branches`).then(setBranches).catch(() => {});
    }
  }, [activeClinicId]);

  return (
    <PortalShell
      portalName="Clinic Owner"
      allowedRoles={['CLINIC_OWNER', 'SUPER_ADMIN']}
      navGroups={OWNER_NAV_GROUPS}
      branches={branches}
      breadcrumbs={[{ label: 'Clinic Owner', href: '/owner' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
    >
      {children}
    </PortalShell>
  );
}
