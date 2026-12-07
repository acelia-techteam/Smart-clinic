'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function BlogPage() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/public/blog').then(setPosts).finally(() => setLoading(false));
  }, []);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px' }}>
        <div style={{ marginBottom: 28 }}>
          <h1 className="pageTitle">Healthcare Operations & Engineering Blog</h1>
          <p className="pageSubtitle">Practical insights on Indian outpatient workflows, DPDP compliance, and smart queue design.</p>
        </div>
        {loading ? <SkeletonLoader rows={3} /> : (
          <div className="grid3">
            {posts.map((p) => (
              <Link key={p.slug} href={`/blog/${p.slug}`}>
                <Card interactive style={{ height: '100%' }} className="stackSm">
                  <div className="rowBetween">
                    <StatusBadge status={p.category} tone="mint" />
                    <span style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>{p.read_time_mins} min read</span>
                  </div>
                  <h2 style={{ fontSize: '1.12rem', fontWeight: 700, marginTop: 4 }}>{p.title}</h2>
                  <p style={{ fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>{p.excerpt}</p>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--color-primary-dark)', marginTop: 'auto' }}>Read Article →</span>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
