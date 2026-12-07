'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import styles from './ui.module.css';
import { IconButton } from './primitives';

export function ModalDialog({ open, onClose, title, children, size = 'md', footer = null }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.backdrop} onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`${styles.modal} ${size === 'lg' ? styles.modalLg : ''}`}
      >
        <div className="rowBetween" style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>{title}</h2>
          <IconButton label="Close dialog" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div>{children}</div>
        {footer && (
          <div className="rowWrap" style={{ justifyContent: 'flex-end', marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--color-border)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function SideDrawer({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.backdrop} style={{ justifyContent: 'flex-end', padding: 0 }} onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <aside role="dialog" aria-modal="true" aria-label={title} className={styles.drawer}>
        <div className="rowBetween" style={{ marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--color-border)' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>{title}</h2>
          <IconButton label="Close drawer" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        {children}
      </aside>
    </div>
  );
}
