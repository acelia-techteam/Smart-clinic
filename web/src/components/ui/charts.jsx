'use client';

import React from 'react';
import { Card } from './primitives';

export function BarChartWidget({ title, subtitle, data = [], valueKey = 'value', labelKey = 'label', formatValue = (v) => v }) {
  const maxVal = Math.max(1, ...data.map((d) => Number(d[valueKey] || 0)));

  return (
    <Card>
      <div className="rowBetween" style={{ marginBottom: 14 }}>
        <div>
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
          {subtitle && <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{subtitle}</p>}
        </div>
      </div>

      {data.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>No chart data available.</p>
      ) : (
        <div role="img" aria-label={title} className="stackSm">
          {data.map((item, idx) => {
            const val = Number(item[valueKey] || 0);
            const pct = Math.max(4, Math.round((val / maxVal) * 100));
            return (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 76px', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item[labelKey]}
                </span>
                <div style={{ height: 12, background: 'var(--color-surface-subtle)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: 'var(--color-primary)', borderRadius: 99 }} />
                </div>
                <span className="tabularNums" style={{ fontSize: '0.8rem', fontWeight: 700, textAlign: 'right' }}>
                  {formatValue(val)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function HeatmapWidget({ title, subtitle, hours = [] }) {
  return (
    <Card>
      <div style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
        {subtitle && <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{subtitle}</p>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(72px, 1fr))', gap: 8 }}>
        {hours.map((h) => {
          const level = h.congestion >= 85 ? 'var(--color-error-bg)' : h.congestion >= 65 ? 'var(--color-warning-bg)' : 'var(--color-mint-soft)';
          const textClr = h.congestion >= 85 ? 'var(--color-error-text)' : h.congestion >= 65 ? 'var(--color-warning-text)' : 'var(--color-primary-dark)';
          return (
            <div
              key={h.hour}
              style={{
                padding: '10px 8px',
                borderRadius: 10,
                background: level,
                color: textClr,
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>{h.hour}</div>
              <div className="tabularNums" style={{ fontSize: '1rem', fontWeight: 700 }}>{h.congestion}%</div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
