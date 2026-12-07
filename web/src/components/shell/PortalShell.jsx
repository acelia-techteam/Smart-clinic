'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Globe,
  HelpCircle,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  WifiOff,
  Building2,
} from 'lucide-react';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { api } from '@/lib/api';
import { Button, IconButton } from '@/components/ui/primitives';
import { Breadcrumbs, EmptyState, StatusBadge } from '@/components/ui/dataDisplay';
import { ModalDialog, SideDrawer } from '@/components/ui/overlays';
import styles from './shell.module.css';

export function PortalShell({
  portalName,
  allowedRoles = [],
  navGroups = [],
  bottomNavItems = null,
  branches = [],
  breadcrumbs = [],
  pageTitle,
  contextualActions = null,
  isAdminTheme = false,
  children,
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    authLoading,
    theme,
    setTheme,
    lang,
    setLang,
    activeBranchId,
    switchBranch,
    isOffline,
    logout,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [logoutModal, setLogoutModal] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const loadNotifications = useCallback(async () => {
    try {
      const rows = await api.get('/notifications');
      setNotifications(rows || []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    if (user) loadNotifications();
  }, [user, loadNotifications]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (authLoading) {
    return (
      <main className="container" style={{ padding: '48px 16px' }}>
        <p style={{ color: 'var(--color-text-secondary)' }}>Verifying session...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="container" style={{ padding: '64px 16px', maxWidth: 520, textAlign: 'center' }}>
        <div className="stackMd" style={{ alignItems: 'center' }}>
          <h1 className="pageTitle">Sign in to access {portalName}</h1>
          <p className="pageSubtitle">Your session is required to open this clinical or operational workspace.</p>
          <div className="rowWrap">
            <Link href={`/login?next=${encodeURIComponent(pathname)}`}>
              <Button variant="primary" pill>Go to Sign In</Button>
            </Link>
            <Link href="/">
              <Button variant="outline" pill>Back to Homepage</Button>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return (
      <main className="container" style={{ padding: '64px 16px', maxWidth: 560, textAlign: 'center' }}>
        <div className="stackMd" style={{ alignItems: 'center' }}>
          <StatusBadge status="403 ACCESS DENIED" tone="error" />
          <h1 className="pageTitle">Role Permission Restricted</h1>
          <p className="pageSubtitle">
            Your signed-in role (<strong>{user.role}</strong>) does not have permission for <strong>{portalName}</strong>.
          </p>
          <div className="rowWrap">
            <Link href={ROLE_HOME_ROUTES[user.role] || '/'}>
              <Button variant="primary" pill>Open Your {user.role.replace(/_/g, ' ')} Portal</Button>
            </Link>
            <Button variant="outline" onClick={() => setLogoutModal(true)}>Switch Account</Button>
          </div>
        </div>
      </main>
    );
  }

  const allNavItems = navGroups.flatMap((g) => g.items);
  const filteredNav = searchTerm.trim()
    ? allNavItems.filter((i) => i.label.toLowerCase().includes(searchTerm.toLowerCase()))
    : allNavItems;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read-all', {});
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      // ignore
    }
  };

  const renderNavContent = (onItemClick) => (
    <div style={{ flex: 1, paddingBottom: 20 }}>
      {navGroups.map((group) => (
        <div key={group.title}>
          {!collapsed && <div className={styles.navGroupLabel}>{group.title}</div>}
          {group.items.map((item) => {
            const active = pathname === item.href || (item.href !== `/${portalName.toLowerCase()}` && item.exact !== true && pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onItemClick}
                className={`${styles.navItem} ${active ? styles.navItemActive : ''}`}
                title={collapsed ? item.label : undefined}
              >
                <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>{item.icon}</span>
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className={styles.portalFrame}>
      {/* Desktop Sidebar */}
      <aside className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''} ${isAdminTheme ? styles.sidebarAdmin : ''}`}>
        <div className={styles.sidebarTop}>
          {!collapsed && (
            <Link href="/" className={styles.brandLink} style={{ color: isAdminTheme ? '#FFFFFF' : undefined }}>
              <span className={styles.brandMark} aria-hidden="true">SC</span>
              <span>{portalName}</span>
            </Link>
          )}
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </IconButton>
        </div>

        {renderNavContent(undefined)}

        <div style={{ padding: 12, borderTop: isAdminTheme ? '1px solid #1A4644' : '1px solid var(--color-border)' }}>
          <Link href="/help" className={styles.navItem} style={{ margin: 0 }}>
            <HelpCircle size={18} />
            {!collapsed && <span>Help & Support</span>}
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div className={styles.portalMain}>
        {isOffline && (
          <div role="alert" style={{ background: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', padding: '8px 16px', fontSize: '0.82rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <WifiOff size={16} /> Offline detected — displaying cached state until connection resumes.
          </div>
        )}

        <header className={`${styles.portalHeader} noPrint`}>
          <div className="rowWrap" style={{ minWidth: 0 }}>
            <IconButton label="Open navigation menu" className={styles.mobileMenuBtn} onClick={() => setMobileDrawer(true)}>
              <Menu size={18} />
            </IconButton>
            <div style={{ minWidth: 0 }}>
              {breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
              {pageTitle && <div style={{ fontWeight: 700, fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pageTitle}</div>}
            </div>
          </div>

          <div className="rowWrap">
            {branches.length > 0 && (
              <div className="rowWrap" style={{ gap: 6 }}>
                <Building2 size={16} color="var(--color-text-secondary)" aria-hidden="true" />
                <select
                  aria-label="Active clinic branch"
                  value={activeBranchId || ''}
                  onChange={(e) => switchBranch(e.target.value)}
                  style={{
                    height: 36,
                    borderRadius: 8,
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface)',
                    color: 'var(--color-text-primary)',
                    padding: '0 8px',
                    fontSize: '0.82rem',
                  }}
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            )}

            {contextualActions}

            <IconButton label="Quick search (Ctrl+K)" onClick={() => setSearchOpen(true)}>
              <Search size={17} />
            </IconButton>
            <IconButton label="Switch language" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
              <Globe size={17} />
            </IconButton>
            <IconButton label="Toggle light or dark theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>

            <div style={{ position: 'relative' }}>
              <IconButton label="Notifications" onClick={() => { loadNotifications(); setNotifOpen(true); }}>
                <Bell size={17} />
              </IconButton>
              {unreadCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -4,
                    background: 'var(--color-error)',
                    color: '#FFFFFF',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    minWidth: 18,
                    height: 18,
                    borderRadius: 99,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </div>

            <Button variant="outline" size="sm" onClick={() => setLogoutModal(true)}>
              <LogOut size={15} />{' '}
              <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {(() => {
                  const parts = (user.full_name || '').split(' ');
                  return ['Dr.', 'Sr.', 'Sister'].includes(parts[0]) && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0];
                })()}
              </span>
            </Button>
          </div>
        </header>

        <main id="main-content" className={`${styles.portalContent} ${bottomNavItems ? styles.portalContentPatientMobile : ''}`}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav (Patient Portal) */}
      {bottomNavItems && (
        <nav aria-label="Patient mobile navigation" className={`${styles.bottomNav} noPrint`}>
          {bottomNavItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className={`${styles.bottomNavItem} ${active ? styles.bottomNavItemActive : ''}`}>
                {item.icon}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {/* Mobile Sidebar Drawer */}
      <SideDrawer open={mobileDrawer} onClose={() => setMobileDrawer(false)} title={portalName}>
        {renderNavContent(() => setMobileDrawer(false))}
      </SideDrawer>

      {/* Notifications Drawer */}
      <SideDrawer open={notifOpen} onClose={() => setNotifOpen(false)} title="Notifications">
        <div className="rowBetween" style={{ marginBottom: 14 }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{unreadCount} unread</span>
          <Button size="sm" variant="ghost" onClick={markAllRead}>Mark all read</Button>
        </div>
        {notifications.length === 0 ? (
          <EmptyState title="No notifications" description="Queue alerts, verification updates, and prescription notices appear here." />
        ) : (
          <div className="stackSm">
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--color-border)',
                  background: n.is_read ? 'var(--color-surface)' : 'var(--color-mint-tint)',
                }}
              >
                <div className="rowBetween">
                  <strong style={{ fontSize: '0.88rem' }}>{n.title}</strong>
                  <StatusBadge status={n.category} />
                </div>
                <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>{n.body}</p>
                {n.action_url && (
                  <Link href={n.action_url} onClick={() => setNotifOpen(false)} style={{ fontSize: '0.78rem', color: 'var(--color-primary-dark)', fontWeight: 600, display: 'inline-block', marginTop: 6 }}>
                    Open →
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </SideDrawer>

      {/* Global Quick Navigation Modal */}
      <ModalDialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Quick Navigation (Ctrl+K)">
        <div className="stackMd">
          <input
            type="search"
            autoFocus
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Jump to any page in this portal..."
            style={{
              width: '100%',
              height: 44,
              padding: '0 14px',
              borderRadius: 10,
              border: '1px solid var(--color-border-strong)',
              background: 'var(--color-surface)',
              color: 'var(--color-text-primary)',
            }}
          />
          <div className="stackSm" style={{ maxHeight: 320, overflowY: 'auto' }}>
            {filteredNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSearchOpen(false)}
                className={styles.navItem}
                style={{ margin: 0, border: '1px solid var(--color-border)' }}
              >
                {item.icon}
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        </div>
      </ModalDialog>

      {/* Logout Confirmation Modal */}
      <ModalDialog
        open={logoutModal}
        onClose={() => setLogoutModal(false)}
        title="Confirm Sign Out"
        footer={
          <>
            <Button variant="outline" onClick={() => setLogoutModal(false)}>Stay Signed In</Button>
            <Button
              variant="danger"
              onClick={async () => {
                await logout();
                setLogoutModal(false);
                router.push('/login');
              }}
            >
              Sign Out Securely
            </Button>
          </>
        }
      >
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
          Signing out revokes your active JWT session on the server. Any unsaved draft edits should be saved first.
        </p>
      </ModalDialog>
    </div>
  );
}
