'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Globe, Menu, Moon, Sun, ShieldCheck } from 'lucide-react';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { Button, IconButton } from '@/components/ui/primitives';
import { SideDrawer } from '@/components/ui/overlays';
import styles from './shell.module.css';

export function PublicLayout({ children }) {
  const { theme, setTheme, lang, setLang, t, user } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');
  const toggleLang = () => setLang(lang === 'en' ? 'hi' : 'en');

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className={styles.pubHeader}>
        <div className={`container ${styles.pubNavRow}`}>
          <Link href="/" className={styles.brandLink}>
            <span className={styles.brandMark} aria-hidden="true">SC</span>
            <span>{t.brandName}</span>
          </Link>

          <nav aria-label="Primary navigation" className={styles.pubLinks}>
            <Link href="/product">{t.nav.product}</Link>
            <Link href="/solutions/smart-queue">Smart Queue</Link>
            <Link href="/doctors">{t.nav.directory}</Link>
            <Link href="/marketplace">{t.nav.marketplace}</Link>
            <Link href="/pricing">{t.nav.pricing}</Link>
            <Link href="/security">Security</Link>
          </nav>

          <div className={styles.pubActions}>
            <IconButton label={lang === 'en' ? 'Switch to Hindi' : 'Switch to English'} onClick={toggleLang}>
              <Globe size={18} />
            </IconButton>
            <IconButton label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </IconButton>
            {user ? (
              <Link href={ROLE_HOME_ROUTES[user.role] || '/patient'}>
                <Button variant="primary" size="sm" pill>Open Workspace</Button>
              </Link>
            ) : (
              <>
                <Link href="/login"><Button variant="ghost" size="sm">{t.nav.login}</Button></Link>
                <Link href="/request-demo"><Button variant="secondary" size="sm">{t.nav.requestDemo}</Button></Link>
                <Link href="/register"><Button variant="primary" size="sm" pill>{t.nav.getStarted}</Button></Link>
              </>
            )}
          </div>

          <div className={`${styles.mobileMenuBtn} rowWrap`}>
            <IconButton label="Toggle theme" onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </IconButton>
            <IconButton label="Open menu" onClick={() => setMenuOpen(true)}>
              <Menu size={20} />
            </IconButton>
          </div>
        </div>
      </header>

      <SideDrawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Smart Clinic OS">
        <nav aria-label="Mobile menu" className="stackMd">
          <Link href="/product" onClick={() => setMenuOpen(false)}>Product Overview</Link>
          <Link href="/solutions/clinic-management" onClick={() => setMenuOpen(false)}>Clinic Management</Link>
          <Link href="/solutions/smart-queue" onClick={() => setMenuOpen(false)}>Smart Queue Management</Link>
          <Link href="/solutions/traffic-intelligence" onClick={() => setMenuOpen(false)}>Traffic Intelligence</Link>
          <Link href="/solutions/ehr" onClick={() => setMenuOpen(false)}>Electronic Health Records</Link>
          <Link href="/solutions/prescriptions" onClick={() => setMenuOpen(false)}>Digital Prescriptions</Link>
          <Link href="/solutions/teleconsultation" onClick={() => setMenuOpen(false)}>Teleconsultation</Link>
          <Link href="/solutions/ai-healthcare" onClick={() => setMenuOpen(false)}>AI Healthcare Features</Link>
          <Link href="/doctors" onClick={() => setMenuOpen(false)}>Doctor Directory</Link>
          <Link href="/clinics" onClick={() => setMenuOpen(false)}>Clinic Directory</Link>
          <Link href="/marketplace" onClick={() => setMenuOpen(false)}>Home Healthcare</Link>
          <Link href="/pricing" onClick={() => setMenuOpen(false)}>Pricing</Link>
          <Link href="/faq" onClick={() => setMenuOpen(false)}>FAQ & Help Center</Link>
          <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', width: '100%' }} />
          <Button variant="outline" onClick={() => { toggleLang(); setMenuOpen(false); }}>
            Language: {lang === 'en' ? 'English -> हिन्दी' : 'हिन्दी -> English'}
          </Button>
          <Link href="/login" onClick={() => setMenuOpen(false)}>
            <Button variant="secondary" fullWidth>Sign In</Button>
          </Link>
          <Link href="/register" onClick={() => setMenuOpen(false)}>
            <Button variant="primary" fullWidth>Create Account</Button>
          </Link>
        </nav>
      </SideDrawer>

      <main id="main-content" style={{ flex: '1 1 auto' }}>
        {children}
      </main>

      <footer className={styles.pubFooter}>
        <div className="container">
          <div className={styles.footerGrid}>
            <div className="stackSm">
              <div className={styles.brandLink}>
                <span className={styles.brandMark} aria-hidden="true">SC</span>
                <span>Smart Clinic OS</span>
              </div>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', maxWidth: 280 }}>
                Predictable outpatient operations, traffic-aware smart queues, and DPDP-compliant EHR across India.
              </p>
              <div className="rowWrap" style={{ fontSize: '0.75rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>
                <ShieldCheck size={16} /> DPDP Act 2023 & ABDM Ready
              </div>
            </div>

            <div>
              <div className={styles.footerColTitle}>Platform</div>
              <ul className={styles.footerList}>
                <li><Link href="/product">Product Overview</Link></li>
                <li><Link href="/solutions/clinic-management">Clinic Management</Link></li>
                <li><Link href="/solutions/smart-queue">Smart Queue</Link></li>
                <li><Link href="/solutions/traffic-intelligence">Traffic Intelligence</Link></li>
                <li><Link href="/solutions/ehr">EHR Vault</Link></li>
                <li><Link href="/solutions/prescriptions">Digital Rx</Link></li>
              </ul>
            </div>

            <div>
              <div className={styles.footerColTitle}>Care & AI</div>
              <ul className={styles.footerList}>
                <li><Link href="/solutions/home-healthcare">Home Healthcare</Link></li>
                <li><Link href="/solutions/teleconsultation">Teleconsultation</Link></li>
                <li><Link href="/solutions/ai-healthcare">AI Safety & Triage</Link></li>
                <li><Link href="/doctors">Doctor Directory</Link></li>
                <li><Link href="/clinics">Clinic Directory</Link></li>
                <li><Link href="/marketplace">Book Home Care</Link></li>
              </ul>
            </div>

            <div>
              <div className={styles.footerColTitle}>Company & Support</div>
              <ul className={styles.footerList}>
                <li><Link href="/about">About Us</Link></li>
                <li><Link href="/pricing">Pricing & Plans</Link></li>
                <li><Link href="/request-demo">Request a Demo</Link></li>
                <li><Link href="/contact">Contact Us</Link></li>
                <li><Link href="/faq">FAQ</Link></li>
                <li><Link href="/help">Help Center</Link></li>
                <li><Link href="/blog">Healthcare Blog</Link></li>
              </ul>
            </div>

            <div>
              <div className={styles.footerColTitle}>Trust & Legal</div>
              <ul className={styles.footerList}>
                <li><Link href="/security">Security & Trust Center</Link></li>
                <li><Link href="/legal/privacy">Privacy Policy</Link></li>
                <li><Link href="/legal/terms">Terms & Conditions</Link></li>
                <li><Link href="/legal/refund-cancellation">Refund & Cancellation</Link></li>
              </ul>
            </div>
          </div>

          <div className="rowBetween" style={{ marginTop: 32, paddingTop: 20, borderTop: '1px solid var(--color-border)', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
            <span>© 2026 Smart Clinic OS Technologies Pvt Ltd. Bengaluru, India.</span>
            <span>All patient & clinical workflows comply with NMC Telemedicine & DPDP 2023 guidelines.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
