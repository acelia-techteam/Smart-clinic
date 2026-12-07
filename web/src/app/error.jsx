'use client';

import React from 'react';
import Link from 'next/link';
import { Button, Card } from '@/components/ui/primitives';

export default function GlobalErrorPage({ error, reset }) {
  return (
    <div className="container" style={{ padding: '64px 16px', maxWidth: 600, textAlign: 'center' }}>
      <Card className="stackMd" style={{ padding: 36 }}>
        <h1 className="pageTitle">Something went wrong</h1>
        <p style={{ color: 'var(--color-text-secondary)' }}>{error?.message || 'An unexpected UI error occurred.'}</p>
        <div className="rowWrap" style={{ justifyContent: 'center' }}>
          <Button variant="primary" pill onClick={() => reset?.()}>Try Again</Button>
          <Link href="/"><Button variant="outline" pill>Return Home</Button></Link>
        </div>
      </Card>
    </div>
  );
}
