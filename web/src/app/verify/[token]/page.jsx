'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge } from '@/components/ui/dataDisplay';
import { api } from '@/lib/api';

export default function VerifyPrescriptionPage() {
  const { token } = useParams();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    api
      .get(`/discovery/verify-rx/${token}`)
      .then(setResult)
      .catch((err) => setError(err.message || 'Invalid verification token'))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 680 }}>
        <Card className="stackMd">
          <div className="rowBetween">
            <h1 className="pageTitle">Prescription Authenticity Check</h1>
            <StatusBadge status={result ? (result.is_valid ? 'VERIFIED DIGEST' : result.status) : 'CHECK'} tone={result?.is_valid ? 'mint' : 'warning'} />
          </div>
          {loading ? (
            <SkeletonLoader rows={3} />
          ) : error ? (
            <div className="stackMd">
              <div className="rowWrap" style={{ color: 'var(--color-error)' }}>
                <ShieldAlert size={20} />
                <strong>{error}</strong>
              </div>
              <Link href="/"><Button variant="outline">Back to Home</Button></Link>
            </div>
          ) : (
            <div className="stackSm" style={{ fontSize: '0.92rem' }}>
              <div className="rowWrap" style={{ color: result.is_valid ? 'var(--color-success)' : 'var(--color-error)', fontWeight: 700 }}>
                <CheckCircle2 size={20} />
                <span>{result.is_valid ? 'Non-PHI SHA-256 tamper digest matches published prescription record.' : `Prescription is currently ${result.status}.`}</span>
              </div>
              <div><strong>Prescription No:</strong> {result.prescription_number} (v{result.version_number})</div>
              <div><strong>Clinic:</strong> {result.clinic_name}</div>
              <div><strong>Doctor:</strong> {result.doctor_name}</div>
              <div><strong>Medical Reg No (MCRN):</strong> {result.medical_registration_number} ({result.registration_council})</div>
              <div><strong>Published At:</strong> {result.issue_date}</div>
              <div style={{ wordBreak: 'break-all' }}><strong>SHA-256 Digest:</strong> <code>{result.checksum}</code></div>
            </div>
          )}
        </Card>
      </div>
    </PublicLayout>
  );
}
