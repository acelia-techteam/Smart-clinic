'use client';

import React, { useState, useRef } from 'react';
import { Eye, EyeOff, Loader2, Search } from 'lucide-react';
import styles from './ui.module.css';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  pill = false,
  fullWidth = false,
  loading = false,
  disabled = false,
  type = 'button',
  onClick,
  className = '',
  ...rest
}) {
  const variantCls = {
    primary: styles.btnPrimary,
    secondary: styles.btnSecondary,
    outline: styles.btnOutline,
    ghost: styles.btnGhost,
    danger: styles.btnDanger,
  }[variant] || styles.btnPrimary;

  const sizeCls = { sm: styles.btnSm, md: '', lg: styles.btnLg }[size] || '';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={onClick}
      className={`${styles.btn} ${variantCls} ${sizeCls} ${pill ? styles.btnPill : ''} ${fullWidth ? styles.btnFull : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 size={16} className="spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, onClick, disabled = false, className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`${styles.iconBtn} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ children, compact = false, interactive = false, className = '', style = {} }) {
  return (
    <div
      className={`${styles.card} ${compact ? styles.cardCompact : ''} ${interactive ? styles.cardInteractive : ''} ${className}`}
      style={style}
    >
      {children}
    </div>
  );
}

export function KpiCard({ label, value, meta, icon, tone = 'teal' }) {
  const toneColor = {
    teal: 'var(--color-primary-dark)',
    success: 'var(--color-success)',
    warning: 'var(--color-warning)',
    info: 'var(--color-info)',
    error: 'var(--color-error)',
  }[tone] || 'var(--color-primary-dark)';

  return (
    <Card className={styles.kpiCard}>
      <div className="rowBetween">
        <span className={styles.kpiLabel}>{label}</span>
        {icon && (
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'var(--color-mint-tint)',
              color: toneColor,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </div>
      <div className={styles.kpiValue}>{value}</div>
      {meta && <div className={styles.kpiMeta}>{meta}</div>}
    </Card>
  );
}

export function InputField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  required = false,
  error,
  hint,
  prefixIcon,
  disabled = false,
  readOnly = false,
  ...rest
}) {
  const inputId = id || `field_${label?.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const errId = error ? `${inputId}_err` : undefined;
  return (
    <div className={styles.fieldWrap}>
      {label && (
        <label htmlFor={inputId} className={styles.fieldLabel}>
          {label}
          {required && <span className={styles.reqMark} aria-hidden="true">*</span>}
        </label>
      )}
      <div className={styles.inputShell}>
        {prefixIcon && <span className={styles.inputPrefix}>{prefixIcon}</span>}
        <input
          id={inputId}
          type={type}
          value={value ?? ''}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={Boolean(error)}
          aria-describedby={errId}
          className={`${styles.inputControl} ${prefixIcon ? styles.inputWithPrefix : ''} ${error ? styles.inputControlError : ''}`}
          {...rest}
        />
      </div>
      {hint && !error && <span className={styles.fieldHint}>{hint}</span>}
      {error && (
        <span id={errId} role="alert" className={styles.fieldError}>
          {error}
        </span>
      )}
    </div>
  );
}

export function PasswordField({ id = 'password', label = 'Password', value, onChange, required = false, showStrength = false, error, placeholder = 'Enter password' }) {
  const [visible, setVisible] = useState(false);
  const strength = (() => {
    const v = String(value || '');
    if (!v) return { score: 0, label: '' };
    let s = 0;
    if (v.length >= 8) s++;
    if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
    if (/\d/.test(v)) s++;
    if (/[^A-Za-z0-9]/.test(v)) s++;
    const labels = ['Weak', 'Fair', 'Good', 'Strong'];
    return { score: s, label: labels[Math.max(0, s - 1)] };
  })();

  return (
    <div className={styles.fieldWrap}>
      <label htmlFor={id} className={styles.fieldLabel}>
        {label}
        {required && <span className={styles.reqMark} aria-hidden="true">*</span>}
      </label>
      <div className={styles.inputShell}>
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value ?? ''}
          onChange={onChange}
          required={required}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={`${styles.inputControl} ${styles.inputWithSuffix} ${error ? styles.inputControlError : ''}`}
        />
        <button
          type="button"
          className={styles.inputSuffixBtn}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {showStrength && value && (
        <div className="rowBetween" style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
          <div style={{ flex: 1, height: 5, borderRadius: 99, background: 'var(--color-surface-subtle)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${(strength.score / 4) * 100}%`,
                height: '100%',
                background: strength.score >= 3 ? 'var(--color-success)' : strength.score === 2 ? 'var(--color-warning)' : 'var(--color-error)',
              }}
            />
          </div>
          <span>{strength.label}</span>
        </div>
      )}
      {error && <span role="alert" className={styles.fieldError}>{error}</span>}
    </div>
  );
}

export function OtpInput({ value = '', onChange, length = 6 }) {
  const refs = useRef([]);
  const digits = Array.from({ length }, (_, i) => value[i] || '');

  const handleChange = (idx, char) => {
    const clean = char.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[idx] = '';
      onChange(next.join(''));
      return;
    }
    if (clean.length > 1) {
      const pasted = clean.slice(0, length).split('');
      onChange(pasted.join(''));
      refs.current[Math.min(pasted.length - 1, length - 1)]?.focus();
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    onChange(next.join(''));
    if (idx < length - 1) refs.current[idx + 1]?.focus();
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    }
  };

  return (
    <div className={styles.otpGrid} role="group" aria-label="One-time verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={length}
          aria-label={`Digit ${i + 1} of ${length}`}
          value={d}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          className={styles.otpBox}
        />
      ))}
    </div>
  );
}

export function SelectField({ id, label, value, onChange, options = [], required = false, error, ...rest }) {
  const selectId = id || `sel_${label?.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  return (
    <div className={styles.fieldWrap}>
      {label && (
        <label htmlFor={selectId} className={styles.fieldLabel}>
          {label}
          {required && <span className={styles.reqMark} aria-hidden="true">*</span>}
        </label>
      )}
      <select
        id={selectId}
        value={value ?? ''}
        onChange={onChange}
        required={required}
        className={`${styles.inputControl} ${error ? styles.inputControlError : ''}`}
        {...rest}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <span role="alert" className={styles.fieldError}>{error}</span>}
    </div>
  );
}

export function TextareaField({ id, label, value, onChange, rows = 3, placeholder, required = false, error }) {
  const tid = id || `ta_${label?.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  return (
    <div className={styles.fieldWrap}>
      {label && (
        <label htmlFor={tid} className={styles.fieldLabel}>
          {label}
          {required && <span className={styles.reqMark} aria-hidden="true">*</span>}
        </label>
      )}
      <textarea
        id={tid}
        rows={rows}
        value={value ?? ''}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        className={styles.inputControl}
        style={{ minHeight: 'auto', resize: 'vertical' }}
      />
      {error && <span role="alert" className={styles.fieldError}>{error}</span>}
    </div>
  );
}

export function SearchBar({ value, onChange, placeholder = 'Search...', ariaLabel = 'Search' }) {
  return (
    <div className={styles.inputShell} role="search" style={{ minWidth: 220, flex: '1 1 240px' }}>
      <span className={styles.inputPrefix}><Search size={16} aria-hidden="true" /></span>
      <input
        type="search"
        value={value ?? ''}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`${styles.inputControl} ${styles.inputWithPrefix}`}
      />
    </div>
  );
}

export function ClinicianAvatar({ src, name = 'Doctor', size = 56, rounded = 'circle' }) {
  const radius = rounded === 'circle' ? '9999px' : '16px';
  return (
    <img
      src={src || '/images/doctors/doc-sunita.jpg'}
      alt={`${name} portrait`}
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        objectFit: 'cover',
        objectPosition: 'center top',
        backgroundColor: 'var(--color-mint-tint)',
        border: '1.5px solid var(--color-border)',
        flexShrink: 0,
      }}
    />
  );
}
