'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { DICTIONARIES } from '@/lib/i18n';

const AppContext = createContext(null);

export const ROLE_HOME_ROUTES = {
  SUPER_ADMIN: '/admin',
  CLINIC_OWNER: '/owner',
  BRANCH_ADMIN: '/branch-admin',
  DOCTOR: '/doctor',
  RECEPTIONIST: '/receptionist',
  PATIENT: '/patient',
  HOME_PROVIDER: '/provider',
  FINANCE_ADMIN: '/finance',
  SUPPORT_ADMIN: '/support-admin',
};

export function AppProvider({ children }) {
  const [theme, setThemeState] = useState('light');
  const [lang, setLangState] = useState('en');
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [activeClinicId, setActiveClinicId] = useState(null);
  const [activeBranchId, setActiveBranchId] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, variant = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const applyTheme = useCallback((mode) => {
    setThemeState(mode);
    api.setStored(api.keys.THEME, mode);
    if (typeof document !== 'undefined') {
      const resolved = mode === 'system'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : mode;
      document.documentElement.setAttribute('data-theme', resolved);
    }
  }, []);

  const setLang = useCallback((l) => {
    const next = DICTIONARIES[l] ? l : 'en';
    setLangState(next);
    api.setStored(api.keys.LANG, next);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', next);
    }
  }, []);

  const hydrateSession = useCallback(async () => {
    const token = api.getStored(api.keys.ACCESS_TOKEN);
    if (!token) {
      setUser(null);
      setMemberships([]);
      setAuthLoading(false);
      return;
    }
    try {
      const data = await api.get('/auth/me');
      setUser(data.user);
      setMemberships(data.memberships || []);
      const storedClinic = api.getStored(api.keys.CLINIC_ID);
      const validClinic = data.memberships?.find((m) => m.clinic_id === storedClinic)?.clinic_id
        || data.memberships?.[0]?.clinic_id
        || (data.user.role === 'SUPER_ADMIN' ? 'cln_careplus' : null);
      if (validClinic) {
        setActiveClinicId(validClinic);
        api.setStored(api.keys.CLINIC_ID, validClinic);
      }
    } catch {
      api.setStored(api.keys.ACCESS_TOKEN, null);
      api.setStored(api.keys.REFRESH_TOKEN, null);
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedTheme = api.getStored(api.keys.THEME, 'light');
    applyTheme(savedTheme);
    const savedLang = api.getStored(api.keys.LANG, 'en');
    setLang(savedLang);
    hydrateSession();

    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    setIsOffline(!navigator.onLine);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [applyTheme, setLang, hydrateSession]);

  const loginWithAuthPayload = useCallback((authData) => {
    api.setStored(api.keys.ACCESS_TOKEN, authData.access_token);
    if (authData.refresh_token) api.setStored(api.keys.REFRESH_TOKEN, authData.refresh_token);
    setUser(authData.user);
    setMemberships(authData.memberships || []);
    const cid = authData.memberships?.[0]?.clinic_id || (authData.user?.role === 'SUPER_ADMIN' ? 'cln_careplus' : null);
    if (cid) {
      setActiveClinicId(cid);
      api.setStored(api.keys.CLINIC_ID, cid);
    }
    return authData.user;
  }, []);

  const switchClinic = useCallback((clinicId) => {
    setActiveClinicId(clinicId);
    api.setStored(api.keys.CLINIC_ID, clinicId);
    setActiveBranchId(null);
    api.setStored(api.keys.BRANCH_ID, null);
  }, []);

  const switchBranch = useCallback((branchId) => {
    setActiveBranchId(branchId || null);
    api.setStored(api.keys.BRANCH_ID, branchId || null);
  }, []);

  const logout = useCallback(async () => {
    try {
      const refreshToken = api.getStored(api.keys.REFRESH_TOKEN);
      await api.post('/auth/logout', refreshToken ? { refresh_token: refreshToken } : {});
    } catch {
      // ignore if token already expired
    }
    api.setStored(api.keys.ACCESS_TOKEN, null);
    api.setStored(api.keys.REFRESH_TOKEN, null);
    api.setStored(api.keys.CLINIC_ID, null);
    api.setStored(api.keys.BRANCH_ID, null);
    setUser(null);
    setMemberships([]);
    setActiveClinicId(null);
  }, []);

  const t = DICTIONARIES[lang] || DICTIONARIES.en;

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme: applyTheme,
        lang,
        setLang,
        t,
        user,
        memberships,
        activeClinicId,
        activeBranchId,
        switchClinic,
        switchBranch,
        authLoading,
        isOffline,
        notify,
        toasts,
        dismissToast: (id) => setToasts((p) => p.filter((x) => x.id !== id)),
        loginWithAuthPayload,
        hydrateSession,
        logout,
      }}
    >
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 9500,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxWidth: 380,
          }}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              style={{
                background: toast.variant === 'error' ? 'var(--color-error)' : toast.variant === 'success' ? 'var(--color-success)' : 'var(--color-primary-dark)',
                color: '#FFFFFF',
                padding: '12px 16px',
                borderRadius: '10px',
                boxShadow: 'var(--shadow-lg)',
                fontSize: '0.875rem',
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToasts((p) => p.filter((x) => x.id !== toast.id))}
                aria-label="Dismiss notification"
                style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', fontWeight: 700 }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
