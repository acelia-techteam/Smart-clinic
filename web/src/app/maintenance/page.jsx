import React from 'react';
import { Wrench } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Card } from '@/components/ui/primitives';

export default function MaintenancePage() {
  return (
    <PublicLayout>
      <div className="container" style={{ padding: '64px 16px', maxWidth: 560, textAlign: 'center' }}>
        <Card className="stackMd" style={{ padding: 36 }}>
          <Wrench size={42} color="var(--color-primary-dark)" style={{ margin: '0 auto' }} />
          <h1 className="pageTitle">Scheduled Platform Maintenance</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            Smart Clinic OS is performing a brief database optimization window. For urgent medical emergencies in India, call <strong>112</strong> or <strong>108</strong> immediately.
          </p>
        </Card>
      </div>
    </PublicLayout>
  );
}
