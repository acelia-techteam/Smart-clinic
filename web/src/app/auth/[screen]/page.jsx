'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { CheckCircle2, Lock, ShieldAlert, UserCheck } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, InputField, OtpInput, PasswordField } from '@/components/ui/primitives';
import { StatusBadge } from '@/components/ui/dataDisplay';
import { useApp, ROLE_HOME_ROUTES } from '@/context/AppContext';
import { api } from '@/lib/api';

export default function AuthFlowScreen() {
  const params = useParams();
  const router = useRouter();
  const { user, logout, notify, loginWithAuthPayload } = useApp();
  const screen = params.screen;

  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [deliveryInfo, setDeliveryInfo] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [isErr, setIsErr] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleForgot = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg('');
    setIsErr(false);
    try {
      const r = await api.post('/auth/forgot-password', { identifier: phone, phone_number: phone });
      setDeliveryInfo(r);
      setMsg(r.sandbox_hint ? `${r.message} (${r.sandbox_hint})` : r.message);
    } catch (err) {
      setIsErr(true);
      setMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg('');
    setIsErr(false);
    try {
      const r = await api.post('/auth/reset-password', { phone_number: phone, otp_code: otp, new_password: newPassword });
      setMsg(r.message);
      notify('Password reset complete', 'success');
    } catch (err) {
      setIsErr(true);
      setMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const renderScreen = () => {
    switch (screen) {
      case 'welcome':
        return (
          <Card className="stackMd" style={{ textAlign: 'center' }}>
            <StatusBadge status="WELCOME TO SMART CLINIC OS" tone="mint" />
            <h1 className="pageTitle">Healthcare Built Around Predictable Time</h1>
            <p className="pageSubtitle">Choose whether you are visiting as a patient or operating a clinic practice.</p>
            <div className="rowWrap" style={{ justifyContent: 'center' }}>
              <Link href="/auth/role-select"><Button variant="primary" pill>Select Your Role</Button></Link>
              <Link href="/login"><Button variant="outline" pill>Sign In</Button></Link>
            </div>
          </Card>
        );
      case 'role-select':
        return (
          <Card className="stackMd">
            <h1 className="pageTitle">Select Portal Role</h1>
            <div className="grid2">
              {[
                { label: 'Patient & Family', href: '/login?mode=mobile', desc: 'Smart queue, traffic alerts, prescriptions & home care' },
                { label: 'Clinic Owner', href: '/login', desc: 'Branches, staff RBAC, revenue & SaaS subscription' },
                { label: 'Branch Admin', href: '/login', desc: 'Branch OPD queue, inventory & staff monitoring' },
                { label: 'Doctor', href: '/login', desc: 'OPD queue, clinical notes, 60s Rx & teleconsultation' },
                { label: 'Receptionist', href: '/login', desc: 'Walk-ins, tokens, check-ins & POS receipts' },
                { label: 'Home Provider', href: '/login', desc: 'Home visits, arrival OTP, notes & payouts' },
                { label: 'Super Admin', href: '/login', desc: 'Clinic verification, MRR/ARR & audit logs' },
                { label: 'Finance Admin', href: '/login', desc: 'GST invoices, T+1 settlements, refunds & reconciliation' },
                { label: 'Support Admin', href: '/login', desc: 'Support tickets, SLA escalations & clinic assistance' },
              ].map((r) => (
                <Link key={r.label} href={r.href}>
                  <Card compact interactive>
                    <strong>{r.label}</strong>
                    <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>{r.desc}</p>
                  </Card>
                </Link>
              ))}
            </div>
          </Card>
        );
      case 'forgot-password':
        return (
          <Card className="stackMd">
            <h1 className="pageTitle">Account Recovery</h1>
            <p className="pageSubtitle">Enter your registered email or mobile number. We never expose whether an account exists.</p>
            <form onSubmit={handleForgot} className="stackMd">
              <InputField label="Email or Mobile Number" required value={phone} onChange={(e) => setPhone(e.target.value)} />
              <Button type="submit" variant="primary" loading={loading}>Send Recovery Instructions</Button>
            </form>
            {msg && <p style={{ color: 'var(--color-primary-dark)', fontWeight: 600, fontSize: '0.88rem' }}>{msg}</p>}
            <Link href="/auth/reset-password" style={{ fontSize: '0.85rem', fontWeight: 600 }}>Proceed with OTP reset →</Link>
          </Card>
        );
      case 'reset-password':
        return (
          <Card className="stackMd">
            <h1 className="pageTitle">Reset Password</h1>
            <form onSubmit={handleReset} className="stackMd">
              <InputField label="Registered Mobile Number" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" />
              <div>
                <span style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: 6 }}>6-Digit Recovery OTP</span>
                <OtpInput value={otp} onChange={setOtp} />
              </div>
              <PasswordField label="New Password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} showStrength required />
              <Button type="submit" variant="primary" loading={loading}>Update Password</Button>
            </form>
            {msg && <p style={{ fontWeight: 600, fontSize: '0.88rem' }}>{msg}</p>}
            <Link href="/login" style={{ fontSize: '0.85rem', fontWeight: 600 }}>Return to Sign In →</Link>
          </Card>
        );
      case 'mfa':
      case 'otp':
        return (
          <Card className="stackMd">
            <Lock size={28} color="var(--color-primary-dark)" />
            <h1 className="pageTitle">{screen === 'mfa' ? 'Multi-Factor Verification' : 'OTP Verification'}</h1>
            <p className="pageSubtitle">Enter your registered mobile number and 6-digit verification code.</p>
            {screen === 'otp' ? (
              <div className="stackMd">
                <InputField label="Mobile Number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" />
                {!otpSent ? (
                  <Button
                    variant="secondary"
                    loading={loading}
                    onClick={async () => {
                      setLoading(true);
                      setMsg('');
                      setIsErr(false);
                      try {
                        const res = await api.post('/auth/request-otp', { phone_number: phone, purpose: 'LOGIN' });
                        setOtpSent(true);
                        setDeliveryInfo(res);
                        setCooldown(Number(res?.resend_cooldown_seconds || 30));
                        notify(res?.sent ? `6-digit OTP sent via ${res.provider || 'SMS'}` : (res?.sandbox_hint || '6-digit OTP requested'), 'success');
                      } catch (err) {
                        setIsErr(true);
                        setMsg(err.message);
                      } finally {
                        setLoading(false);
                      }
                    }}
                  >
                    Send 6-Digit OTP
                  </Button>
                ) : (
                  <>
                    <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--color-soft-green)', fontSize: '0.8rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>
                      {deliveryInfo?.sent
                        ? `SMS dispatched via ${deliveryInfo.provider || 'SMS Gateway'} (${deliveryInfo.delivery_channel})`
                        : (deliveryInfo?.sandbox_hint || 'Demo mode active — enter 123456')}
                    </div>
                    <OtpInput value={otp} onChange={setOtp} />
                    <div className="rowWrap">
                      <Button
                        variant="primary"
                        loading={loading}
                        disabled={otp.length < 6}
                        onClick={async () => {
                          setLoading(true);
                          setMsg('');
                          setIsErr(false);
                          try {
                            const data = await api.post('/auth/verify-otp', { phone_number: phone, otp_code: otp });
                            const signedUser = loginWithAuthPayload(data);
                            notify('OTP verified', 'success');
                            router.push(ROLE_HOME_ROUTES[signedUser.role] || '/patient');
                          } catch (err) {
                            setIsErr(true);
                            setMsg(err.message);
                          } finally {
                            setLoading(false);
                          }
                        }}
                      >
                        Verify Code
                      </Button>
                      <Button
                        variant="outline"
                        disabled={cooldown > 0 || loading}
                        onClick={async () => {
                          setLoading(true);
                          setMsg('');
                          setIsErr(false);
                          try {
                            const res = await api.post('/auth/request-otp', { phone_number: phone, purpose: 'LOGIN' });
                            setDeliveryInfo(res);
                            setCooldown(Number(res?.resend_cooldown_seconds || 30));
                            notify(res?.sent ? 'OTP re-sent' : (res?.sandbox_hint || 'OTP refreshed'), 'success');
                          } catch (err) {
                            setIsErr(true);
                            setMsg(err.message);
                          } finally {
                            setLoading(false);
                          }
                        }}
                      >
                        {cooldown > 0 ? `Resend (${cooldown}s)` : 'Resend OTP'}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="stackMd">
                <InputField label="MFA Challenge Token" value={challengeToken} onChange={(e) => setChallengeToken(e.target.value)} placeholder="Paste MFA challenge token from /login" />
                <OtpInput value={otp} onChange={setOtp} />
                <Button
                  variant="primary"
                  loading={loading}
                  onClick={async () => {
                    if (!challengeToken.trim()) {
                      router.push('/login');
                      return;
                    }
                    setLoading(true);
                    setMsg('');
                    setIsErr(false);
                    try {
                      const data = await api.post('/auth/mfa/verify', { mfa_challenge_token: challengeToken.trim(), mfa_code: otp });
                      const signedUser = loginWithAuthPayload(data);
                      router.push(ROLE_HOME_ROUTES[signedUser.role] || '/patient');
                    } catch (err) {
                      setIsErr(true);
                      setMsg(err.message);
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  Verify Code
                </Button>
              </div>
            )}
            {msg && <p style={{ color: isErr ? 'var(--color-error)' : 'var(--color-primary-dark)', fontWeight: 600, fontSize: '0.88rem' }}>{msg}</p>}
          </Card>
        );
      case 'verify-email':
        return (
          <Card className="stackMd">
            <CheckCircle2 size={32} color="var(--color-primary-dark)" />
            <h1 className="pageTitle">Verify Your Email Address</h1>
            <InputField label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="doctor@smartclinicos.in" />
            <OtpInput value={otp} onChange={setOtp} />
            <div className="rowWrap">
              <Button
                variant="outline"
                loading={loading}
                onClick={async () => {
                  setLoading(true);
                  setMsg('');
                  setIsErr(false);
                  try {
                    const res = await api.post('/auth/request-email-otp', { email });
                    setMsg(
                      res?.email_dispatched
                        ? `Verification email sent via ${res.provider || 'Email Gateway'} (${res.delivery_channel}).`
                        : (res?.sandbox_hint || 'Verification code ready in local demo mode.')
                    );
                  } catch (err) {
                    setIsErr(true);
                    setMsg(err.message);
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                Send Verification Code
              </Button>
              <Button
                variant="primary"
                loading={loading}
                onClick={async () => {
                  setLoading(true);
                  setMsg('');
                  setIsErr(false);
                  try {
                    await api.post('/auth/verify-email', { email, verification_code: otp });
                    notify('Email verified', 'success');
                    router.push('/login');
                  } catch (err) {
                    setIsErr(true);
                    setMsg(err.message);
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                Verify Email
              </Button>
            </div>
            {msg && <p style={{ color: isErr ? 'var(--color-error)' : 'var(--color-primary-dark)', fontWeight: 600, fontSize: '0.88rem' }}>{msg}</p>}
          </Card>
        );
      case 'activate':
        return (
          <Card className="stackMd">
            <UserCheck size={32} color="var(--color-primary-dark)" />
            <h1 className="pageTitle">Activate Invited Account</h1>
            <InputField label="Email or Mobile Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <OtpInput value={otp} onChange={setOtp} />
            <Button
              variant="primary"
              loading={loading}
              onClick={async () => {
                setLoading(true);
                setMsg('');
                try {
                  await api.post('/auth/activate', { identifier: phone, activation_code: otp });
                  notify('Account activated! Please sign in.', 'success');
                  router.push('/login');
                } catch (err) {
                  setMsg(err.message);
                } finally {
                  setLoading(false);
                }
              }}
            >
              Activate Account
            </Button>
            {msg && <p style={{ color: 'var(--color-error)', fontWeight: 600, fontSize: '0.88rem' }}>{msg}</p>}
          </Card>
        );
      case 'success':
        return (
          <Card className="stackMd" style={{ textAlign: 'center' }}>
            <CheckCircle2 size={42} color="var(--color-success)" style={{ margin: '0 auto' }} />
            <h1 className="pageTitle">Registration Complete</h1>
            <p className="pageSubtitle">Your Smart Clinic OS credentials are active and ready to use.</p>
            <Link href="/login"><Button variant="primary" pill>Continue to Sign In</Button></Link>
          </Card>
        );
      case 'session-expired':
      case 'suspended':
      case 'access-denied':
        return (
          <Card className="stackMd" style={{ textAlign: 'center' }}>
            <ShieldAlert size={42} color="var(--color-error)" style={{ margin: '0 auto' }} />
            <h1 className="pageTitle">
              {screen === 'session-expired' ? 'Session Expired' : screen === 'suspended' ? 'Account Suspended' : 'Access Denied (403)'}
            </h1>
            <p className="pageSubtitle">
              {screen === 'session-expired'
                ? 'For clinical security, idle sessions expire automatically. Please sign in again.'
                : screen === 'suspended'
                ? 'This account has been temporarily suspended by a platform administrator.'
                : 'Your role does not authorize access to the requested resource.'}
            </p>
            <div className="rowWrap" style={{ justifyContent: 'center' }}>
              <Link href="/login"><Button variant="primary" pill>Sign In</Button></Link>
              <Link href="/contact"><Button variant="outline" pill>Contact Support</Button></Link>
            </div>
          </Card>
        );
      case 'consent':
        return (
          <Card className="stackMd">
            <UserCheck size={28} color="var(--color-primary-dark)" />
            <h1 className="pageTitle">DPDP Act 2023 Consent</h1>
            <p className="pageSubtitle">Review and confirm purpose-limited health data processing consent.</p>
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await api.post('/auth/consent', {});
                  notify('Consent recorded', 'success');
                  router.push(user ? (ROLE_HOME_ROUTES[user.role] || '/patient') : '/login');
                } catch {
                  router.push('/login');
                }
              }}
            >
              Accept & Continue
            </Button>
          </Card>
        );
      case 'logout':
        return (
          <Card className="stackMd" style={{ textAlign: 'center' }}>
            <h1 className="pageTitle">Sign Out of Smart Clinic OS</h1>
            <p className="pageSubtitle">Confirm to revoke your current JWT session token.</p>
            <div className="rowWrap" style={{ justifyContent: 'center' }}>
              <Button variant="danger" onClick={async () => { await logout(); router.push('/login'); }}>Confirm Sign Out</Button>
              <Button variant="outline" onClick={() => router.back()}>Cancel</Button>
            </div>
          </Card>
        );
      default:
        return (
          <Card className="stackMd">
            <h1 className="pageTitle">Account Assistance</h1>
            <Link href="/login"><Button variant="primary">Go to Sign In</Button></Link>
          </Card>
        );
    }
  };

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '48px 16px', maxWidth: 640 }}>
        {renderScreen()}
      </div>
    </PublicLayout>
  );
}
