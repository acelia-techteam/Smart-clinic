'use client';

import React from 'react';
import {
  BadgeIndianRupee,
  Calendar,
  CheckCircle2,
  ClipboardList,
  HelpCircle,
  LayoutDashboard,
  MapPin,
  ShieldCheck,
  Star,
  UserCircle,
  Wallet,
} from 'lucide-react';
import { PortalShell } from '@/components/shell/PortalShell';

export const PROVIDER_NAV_GROUPS = [
  {
    title: 'Home Visits',
    items: [
      { label: 'Provider Dashboard', href: '/provider', exact: true, icon: <LayoutDashboard size={17} /> },
      { label: 'Incoming Requests', href: '/provider/ops/requests', icon: <ClipboardList size={17} /> },
      { label: 'Accepted Bookings', href: '/provider/ops/bookings', icon: <CheckCircle2 size={17} /> },
      { label: 'Verification & Credentials', href: '/provider/ops/verification', icon: <ShieldCheck size={17} /> },
    ],
  },
  {
    title: 'Catalog & Schedule',
    items: [
      { label: 'Services & Pricing', href: '/provider/ops/services', icon: <BadgeIndianRupee size={17} /> },
      { label: 'Availability Calendar', href: '/provider/ops/availability', icon: <Calendar size={17} /> },
      { label: 'Service Areas', href: '/provider/ops/areas', icon: <MapPin size={17} /> },
    ],
  },
  {
    title: 'Payouts & Profile',
    items: [
      { label: 'Earnings & Commissions', href: '/provider/ops/earnings', icon: <Wallet size={17} /> },
      { label: 'Settlements & Payouts', href: '/provider/ops/settlements', icon: <BadgeIndianRupee size={17} /> },
      { label: 'Patient Reviews', href: '/provider/ops/reviews', icon: <Star size={17} /> },
      { label: 'Support', href: '/provider/ops/support', icon: <HelpCircle size={17} /> },
      { label: 'Provider Profile', href: '/provider/ops/profile', icon: <UserCircle size={17} /> },
    ],
  },
];

export function ProviderShell({ pageTitle, breadcrumbs = [], contextualActions = null, children }) {
  return (
    <PortalShell
      portalName="Home Provider"
      allowedRoles={['HOME_PROVIDER', 'SUPER_ADMIN']}
      navGroups={PROVIDER_NAV_GROUPS}
      breadcrumbs={[{ label: 'Provider', href: '/provider' }, ...breadcrumbs]}
      pageTitle={pageTitle}
      contextualActions={contextualActions}
    >
      {children}
    </PortalShell>
  );
}
