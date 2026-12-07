import React from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';

export default function NotFoundPage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '64px 16px', maxWidth: 600, textAlign: 'center' }}>
        <Card className="stackMd" style={{ padding: 36 }}>
          <div style={{ margin: '0 auto' }}><StatusBadge status="404 PAGE NOT FOUND" tone="warning" /></div>
          <h1 className="pageTitle">We couldn&apos;t find that page</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            Check the web address or jump straight to the Doctor Directory, Patient Portal, or Homepage.
          </p>
          <div className="rowWrap" style={{ justifyContent: 'center' }}>
            <Link href="/"><Button variant="primary" pill>Homepage</Button></Link>
            <Link href="/doctors"><Button variant="outline" pill>Find Doctors</Button></Link>
            <Link href="/help"><Button variant="ghost" pill>Help Center</Button></Link>
          </div>
        </Card>
      </div>
    </PublicLayout>
  );
}
