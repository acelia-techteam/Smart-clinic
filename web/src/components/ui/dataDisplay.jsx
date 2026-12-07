'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Inbox,
  Info,
  XCircle,
} from 'lucide-react';
import styles from './ui.module.css';
import { Button, SearchBar } from './primitives';

export function StatusBadge({ status, tone }) {
  const normalized = String(status || '').toUpperCase();
  const resolvedTone = tone || (() => {
    if (['APPROVED', 'ACTIVE', 'COMPLETED', 'PUBLISHED', 'VERIFIED', 'HEALTHY', 'SUCCESS', 'SETTLED', 'GRANTED', 'HIGH'].includes(normalized)) return 'success';
    if (['WAITING', 'PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CORRECTION', 'ON_HOLD', 'GRACE_PERIOD', 'DRAFT', 'PREPARE_TO_LEAVE', 'DOCTOR_DELAYED', 'QUEUE_PAUSED', 'MEDIUM', 'TRIALING'].includes(normalized)) return 'warning';
    if (['REJECTED', 'SUSPENDED', 'VOIDED', 'CANCELLED', 'NO_SHOW', 'ERROR', 'LEAVE_NOW', 'CRITICAL_HIGH', 'LOW', 'PAST_DUE'].includes(normalized)) return 'error';
    if (['IN_CONSULTATION', 'CALLED', 'IN_CALL', 'PROVIDER_EN_ROUTE', 'ARRIVED', 'CHECKED_IN', 'NEXT_IN_QUEUE', 'TRAVELLING'].includes(normalized)) return 'info';
    return 'mint';
  })();

  const cls = {
    success: styles.badgeSuccess,
    warning: styles.badgeWarning,
    error: styles.badgeError,
    info: styles.badgeInfo,
    mint: styles.badgeMint,
    neutral: styles.badgeNeutral,
  }[resolvedTone] || styles.badgeMint;

  const icon = resolvedTone === 'success'
    ? <CheckCircle2 size={12} aria-hidden="true" />
    : resolvedTone === 'error'
    ? <XCircle size={12} aria-hidden="true" />
    : resolvedTone === 'warning'
    ? <Clock size={12} aria-hidden="true" />
    : <Info size={12} aria-hidden="true" />;

  return (
    <span className={`${styles.badge} ${cls}`}>
      {icon}
      <span>{String(status || '').replace(/_/g, ' ')}</span>
    </span>
  );
}

export function DataTable({
  columns = [],
  rows = [],
  searchPlaceholder = 'Filter records...',
  emptyTitle = 'No matching records',
  emptyDescription = 'Adjust filters or add a new record to get started.',
  emptyAction = null,
  pageSize = 8,
  toolbarExtra = null,
  loading = false,
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const filtered = query.trim()
    ? rows.filter((row) =>
        columns.some((col) => {
          const val = col.searchValue ? col.searchValue(row) : row[col.key];
          return String(val ?? '').toLowerCase().includes(query.trim().toLowerCase());
        })
      )
    : rows;

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (loading) {
    return (
      <div className={styles.tableWrap} style={{ padding: 20 }}>
        <div className="stackSm">
          <div className={styles.skeleton} style={{ height: 38, width: '40%' }} />
          <div className={styles.skeleton} style={{ height: 42, width: '100%' }} />
          <div className={styles.skeleton} style={{ height: 42, width: '100%' }} />
          <div className={styles.skeleton} style={{ height: 42, width: '100%' }} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.tableWrap}>
      <div className={styles.tableToolbar}>
        <SearchBar
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          placeholder={searchPlaceholder}
        />
        {toolbarExtra && <div className="rowWrap">{toolbarExtra}</div>}
      </div>

      {pagedRows.length === 0 ? (
        <div style={{ padding: 32 }}>
          <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
        </div>
      ) : (
        <div className="tableScroll">
          <table className={styles.table}>
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col.key} scope="col">{col.header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((row, idx) => (
                <tr key={row.id || idx}>
                  {columns.map((col) => (
                    <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > pageSize && (
        <div className={styles.paginationBar}>
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}
          </span>
          <div className="rowWrap">
            <Button size="sm" variant="outline" disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={14} /> Prev
            </Button>
            <span>Page {safePage} / {totalPages}</span>
            <Button size="sm" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Tabs({ tabs = [], activeKey, onChange }) {
  return (
    <div className={styles.tabsBar} role="tablist">
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className={`${styles.badge} ${active ? styles.badgeMint : styles.badgeNeutral}`}>{tab.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Accordion({ items = [] }) {
  const [openIdx, setOpenIdx] = useState(0);
  return (
    <div className="stackSm">
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={idx} className={styles.accordionItem}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenIdx(isOpen ? -1 : idx)}
              className={styles.accordionTrigger}
            >
              <span>{item.question || item.title}</span>
              <ChevronDown
                size={18}
                style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 180ms' }}
                aria-hidden="true"
              />
            </button>
            {isOpen && <div className={styles.accordionBody}>{item.answer || item.content}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function Breadcrumbs({ items = [] }) {
  return (
    <nav aria-label="Breadcrumb" style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {items.map((item, idx) => {
        const last = idx === items.length - 1;
        return (
          <React.Fragment key={idx}>
            {idx > 0 && <span aria-hidden="true">/</span>}
            {item.href && !last ? (
              <Link href={item.href} style={{ color: 'var(--color-primary-dark)', fontWeight: 500 }}>
                {item.label}
              </Link>
            ) : (
              <span aria-current={last ? 'page' : undefined} style={{ fontWeight: last ? 600 : 400, color: last ? 'var(--color-text-primary)' : undefined }}>
                {item.label}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}

export function SkeletonLoader({ rows = 3 }) {
  return (
    <div className="stackSm" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={styles.skeleton} style={{ height: i === 0 ? 32 : 76, width: '100%' }} />
      ))}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', description, action }) {
  return (
    <div className={styles.stateBox}>
      <Inbox size={32} color="var(--color-text-secondary)" aria-hidden="true" />
      <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
      {description && <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', maxWidth: 420 }}>{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div className={styles.stateBox} role="alert" style={{ borderColor: 'var(--color-error)' }}>
      <AlertCircle size={32} color="var(--color-error)" aria-hidden="true" />
      <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
      {message && <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', maxWidth: 460 }}>{message}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function StepperForm({ steps = [], currentStep = 0 }) {
  return (
    <div className={styles.stepper} role="list" aria-label="Progress steps">
      {steps.map((label, idx) => {
        const done = idx < currentStep;
        const active = idx === currentStep;
        return (
          <div
            key={idx}
            role="listitem"
            aria-current={active ? 'step' : undefined}
            className={`${styles.stepItem} ${active ? styles.stepItemActive : ''} ${done ? styles.stepItemDone : ''}`}
          >
            <span className={styles.stepCircle}>{done ? '✓' : idx + 1}</span>
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ProgressBar({ value = 0, label }) {
  const pct = Math.max(0, Math.min(100, Number(value)));
  return (
    <div className="stackSm">
      {label && (
        <div className="rowBetween" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
          <span>{label}</span>
          <span className="tabularNums">{pct}%</span>
        </div>
      )}
      <div className={styles.progressTrack} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={styles.progressFill} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
