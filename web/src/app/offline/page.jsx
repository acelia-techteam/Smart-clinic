'use client';

import React from 'react';
import { WifiOff } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';

export default function OfflinePage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '64px 16px', maxWidth: 560, textAlign: 'center' }}>
        <Card className="stackMd" style={{ padding: 36 }}>
          <WifiOff size={42} color="var(--color-warning)" style={{ margin: '0 auto' }} />
          <h1 className="pageTitle">You Are Currently Offline</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            Live queue synchronization and digital prescriptions require an active internet connection. Reconnect and refresh to sync.
          </p>
          <Button variant="primary" pill onClick={() => window.location.reload()}>Check Connection & Reload</Button>
        </Card>
      </div>
    </PublicLayout>
  );
}
