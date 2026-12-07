'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';

const ERROR_META = {
  400: { title: '400 — Bad Request', msg: 'Some submitted parameters were malformed or incomplete. Review the form fields and try again.' },
  401: { title: '401 — Authentication Required', msg: 'Your session token is missing or expired. Sign in again to continue securely.' },
  403: { title: '403 — Access Denied', msg: 'Your active role does not have permission to view this clinical or administrative resource.' },
  404: { title: '404 — Page Not Found', msg: 'The requested page or record does not exist or has been moved.' },
  429: { title: '429 — Too Many Requests', msg: 'Rate limit reached to protect clinical API availability. Please wait 30 seconds before retrying.' },
  500: { title: '500 — Internal Server Error', msg: 'An unexpected server error occurred. Your clinical records remain safely persisted.' },
  503: { title: '503 — Service Temporarily Unavailable', msg: 'A backend service or database pool is undergoing brief maintenance. Please retry shortly.' },
};

export default function SystemErrorCodePage() {
  const params = useParams();
  const code = params.code || '500';
  const meta = ERROR_META[code] || ERROR_META['500'];

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '64px 16px', maxWidth: 620, textAlign: 'center' }}>
        <Card className="stackMd" style={{ padding: 36 }}>
          <div style={{ margin: '0 auto' }}>
            {code === '403' || code === '401' ? <ShieldAlert size={42} color="var(--color-error)" /> : <AlertTriangle size={42} color="var(--color-warning)" />}
          </div>
          <div style={{ margin: '0 auto' }}><StatusBadge status={`HTTP ${code}`} tone={code === '403' || code === '500' ? 'error' : 'warning'} /></div>
          <h1 className="pageTitle">{meta.title}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>{meta.msg}</p>
          <div className="rowWrap" style={{ justifyContent: 'center', marginTop: 8 }}>
            <Link href="/"><Button variant="primary" pill>Return Home</Button></Link>
            <Link href="/login"><Button variant="outline" pill>Sign In / Switch Role</Button></Link>
            <Button variant="ghost" pill onClick={() => window.location.reload()}><RefreshCw size={15} /> Retry</Button>
          </div>
        </Card>
      </div>
    </PublicLayout>
  );
}
