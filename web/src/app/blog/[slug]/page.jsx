'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function BlogDetailPage() {
  const params = useParams();
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/public/blog/${params.slug}`).then(setPost).finally(() => setLoading(false));
  }, [params.slug]);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 820 }}>
        {loading ? <SkeletonLoader rows={3} /> : !post ? <Card>Article not found.</Card> : (
          <Card className="stackMd">
            <div className="rowBetween">
              <StatusBadge status={post.category} tone="mint" />
              <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{post.read_time_mins} min read • {post.author_name}</span>
            </div>
            <h1 style={{ fontSize: '1.8rem', fontWeight: 800, lineHeight: 1.25 }}>{post.title}</h1>
            <div style={{ whiteSpace: 'pre-line', lineHeight: 1.75, color: 'var(--color-text-primary)', fontSize: '0.98rem' }}>
              {post.content_markdown}
            </div>
            <div>
              <Link href="/blog"><Button variant="outline" size="sm">← Back to Blog</Button></Link>
            </div>
          </Card>
        )}
      </div>
    </PublicLayout>
  );
}
