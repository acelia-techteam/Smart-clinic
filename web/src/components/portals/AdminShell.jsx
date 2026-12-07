'use client';

import React from 'react';
import {
  Activity,
  BadgeIndianRupee,
  Bell,
  Building2,
  CheckSquare,
  CreditCard,
  FileSearch,
  Flag,
  HeartHandshake,
  HelpCircle,
  LayoutDashboard,
  Lock,
  Plug,
  Receipt,
  RefreshCcw,
  Settings,
  ShieldCheck,
  Stethoscope,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';

export const ADMIN_NAV_GROUPS = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', href: '/admin', exact: true, icon: <LayoutDashboard size={17} /> },
      { label: 'Platform Analytics', href: '/admin/analytics', icon: <TrendingUp size={17} /> },
      { label: 'System Health', href: '/admin/ops/system-health', icon: <Activity size={17} /> },
    ],
  },
  {
    title: 'Verification & Directory',
    items: [
      { label: 'Pending Approvals', href: '/admin/clinics/pending', icon: <CheckSquare size={17} /> },
      { label: 'Clinic Directory', href: '/admin/clinics', icon: <Building2 size={17} /> },
      { label: 'Doctor Verification', href: '/admin/doctors', icon: <Stethoscope size={17} /> },
      { label: 'Provider Verification', href: '/admin/providers', icon: <HeartHandshake size={17} /> },
      { label: 'User Management', href: '/admin/ops/users', icon: <Users size={17} /> },
      { label: 'Roles & Permissions', href: '/admin/ops/roles', icon: <UserCog size={17} /> },
    ],
  },
  {
    title: 'Revenue & Billing',
    items: [
      { label: 'Revenue Analytics', href: '/admin/revenue', icon: <BadgeIndianRupee size={17} /> },
      { label: 'Subscriptions', href: '/admin/ops/subscriptions', icon: <Receipt size={17} /> },
      { label: 'Plan Configuration', href: '/admin/ops/plans', icon: <Settings size={17} /> },
      { label: 'Payments', href: '/admin/ops/payments', icon: <CreditCard size={17} /> },
      { label: 'Commissions', href: '/admin/ops/commissions', icon: <Wallet size={17} /> },
      { label: 'Settlements', href: '/admin/ops/settlements', icon: <BadgeIndianRupee size={17} /> },
      { label: 'Refunds', href: '/admin/ops/refunds', icon: <RefreshCcw size={17} /> },
    ],
  },
  {
    title: 'Governance & Ops',
    items: [
      { label: 'Integrations', href: '/admin/ops/integrations', icon: <Plug size={17} /> },
      { label: 'Feature Flags', href: '/admin/ops/feature-flags', icon: <Flag size={17} /> },
      { label: 'Notifications', href: '/admin/ops/notifications', icon: <Bell size={17} /> },
      { label: 'Support Tickets', href: '/admin/ops/support', icon: <HelpCircle size={17} /> },
      { label: 'Audit Logs', href: '/admin/ops/audit-logs', icon: <FileSearch size={17} /> },
      { label: 'Security Monitoring', href: '/admin/ops/security', icon: <ShieldCheck size={17} /> },
      { label: 'Platform Settings', href: '/admin/ops/settings', icon: <Settings size={17} /> },
      { label: 'Profile & Security', href: '/admin/ops/profile', icon: <Lock size={17} /> },
    ],
  },
];

export function AdminShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  return (
    <PortalShell
      portalName="Super Admin"
      allowedRoles={['SUPER_ADMIN']}
      navGroups={ADMIN_NAV_GROUPS}
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
      isAdminTheme
    >
      {children}
    </PortalShell>
  );
}
