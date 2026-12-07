'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, HeartHandshake, MapPin, ShieldCheck, Star } from 'lucide-react';
import { PublicLayout } from '@/components/shell/PublicLayout';
import { Button, Card, ClinicianAvatar, InputField, SearchBar, SelectField } from '@/components/ui/primitives';
import { SkeletonLoader, StatusBadge, Tabs } from '@/components/ui/dataDisplay';
import { ModalDialog } from '@/components/ui/overlays';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/i18n';
import { getClinicianAvatarUrl } from '@/lib/clinicians';

export default function HomeHealthcareMarketplacePage() {
  const { user, notify } = useApp();
  const [tab, setTab] = useState('catalog');
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [providers, setProviders] = useState([]);
  const [myBookings, setMyBookings] = useState([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [bookModal, setBookModal] = useState(null); // service object
  const [bookForm, setBookForm] = useState({
    provider_id: '',
    assignment_mode: 'PATIENT_SELECTED',
    scheduled_date: new Date().toISOString().slice(0, 10),
    scheduled_time: '10:30',
    postal_code: '560038',
    street_address: 'Flat 304, Pearl Residency, 14th Cross, Domlur',
  });
  const [reviewModal, setReviewModal] = useState(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });

  const load = async (cat = selectedCat, q = search) => {
    setLoading(true);
    try {
      const [cats, svcs, prvs] = await Promise.all([
        api.get('/marketplace/categories'),
        api.get(`/marketplace/services?category_code=${cat}&search=${encodeURIComponent(q)}`),
        api.get(`/marketplace/providers?category_code=${cat}`),
      ]);
      setCategories(cats || []);
      setServices(svcs || []);
      setProviders(prvs || []);
      if (prvs?.[0]?.id && !bookForm.provider_id) setBookForm((f) => ({ ...f, provider_id: prvs[0].id }));
      if (user) {
        const bks = await api.get('/marketplace/bookings').catch(() => []);
        setMyBookings(bks || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [user]);

  const computePricing = (basePrice) => {
    const travel = 50;
    const subtotal = basePrice + travel;
    const gst = Math.round(subtotal * 0.18 * 100) / 100;
    return { base: basePrice, travel, gst, total: subtotal + gst };
  };

  return (
    <PublicLayout>
      <div className="container" style={{ padding: '40px 16px' }}>
        <div className="pageHeader">
          <div>
            <StatusBadge status="COUNCIL-VERIFIED HOME HEALTHCARE" tone="mint" />
            <h1 className="pageTitle" style={{ marginTop: 8 }}>Home Healthcare Marketplace</h1>
            <p className="pageSubtitle">Book verified nurses, physiotherapists, doctors, and home blood draws with transparent pricing and escrow safety.</p>
          </div>
          <Link href="/provider"><Button variant="outline" size="sm">Provider Portal</Button></Link>
        </div>

        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabs={[
            { key: 'catalog', label: 'Services & Providers' },
            ...(user ? [{ key: 'bookings', label: 'My Home Bookings', count: myBookings.length }] : []),
          ]}
        />

        {tab === 'catalog' ? (
          <div className="stackLg" style={{ marginTop: 20 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <Button size="sm" variant={!selectedCat ? 'primary' : 'outline'} pill onClick={() => { setSelectedCat(''); load('', search); }}>All Categories</Button>
              {categories.map((c) => (
                <Button key={c.code} size="sm" variant={selectedCat === c.code ? 'primary' : 'outline'} pill onClick={() => { setSelectedCat(c.code); load(c.code, search); }}>
                  {c.name} ({c.service_count})
                </Button>
              ))}
            </div>

            <form className="rowWrap" onSubmit={(e) => { e.preventDefault(); load(); }}>
              <SearchBar value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search nursing, wound dressing, physiotherapy, blood draw..." />
              <Button type="submit" variant="primary">Filter</Button>
            </form>

            {loading ? <SkeletonLoader rows={4} /> : (
              <>
                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 14 }}>Clinical Home Services ({services.length})</h2>
                  <div className="grid3">
                    {services.map((s) => (
                      <Card key={s.code} className="stackSm" style={{ justifyContent: 'space-between' }}>
                        <div className="stackSm">
                          <div className="rowBetween">
                            <StatusBadge status={s.category_name} tone="mint" />
                            <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{s.duration_minutes} mins</span>
                          </div>
                          <h3 style={{ fontSize: '1.08rem', fontWeight: 700 }}>{s.name}</h3>
                          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{s.description}</p>
                        </div>
                        <div className="rowBetween" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--color-border)' }}>
                          <div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>Base Fee (+₹50 travel + GST)</div>
                            <strong className="tabularNums" style={{ fontSize: '1.15rem' }}>{formatINR(s.base_price)}</strong>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              if (!user) {
                                notify('Please sign in to book home healthcare', 'info');
                                return;
                              }
                              setBookModal(s);
                            }}
                          >
                            Book Visit
                          </Button>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>

                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 14 }}>Verified Healthcare Providers ({providers.length})</h2>
                  <div className="grid2">
                    {providers.map((p) => (
                      <Card key={p.id} interactive className="stackSm">
                        <div className="rowBetween">
                          <StatusBadge status="COUNCIL VERIFIED" tone="success" />
                          <span className="rowWrap" style={{ gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                            <Star size={14} color="var(--color-warning)" fill="var(--color-warning)" /> {p.rating_avg} ({p.rating_count})
                          </span>
                        </div>
                        <div className="rowWrap" style={{ gap: 12, alignItems: 'center', flexWrap: 'nowrap' }}>
                          <ClinicianAvatar src={getClinicianAvatarUrl(p)} name={p.full_name} size={56} />
                          <div>
                            <h3 style={{ fontSize: '1.08rem', fontWeight: 700 }}>{p.full_name}</h3>
                            <div style={{ fontSize: '0.85rem', color: 'var(--color-primary-dark)', fontWeight: 600 }}>{p.specialty} • {p.experience_years} yrs</div>
                          </div>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>Reg: {p.council_registration_number} • {p.qualification}</div>
                        <Link href={`/marketplace/providers/${p.id}`}><Button size="sm" variant="outline" pill>View Qualifications & Availability</Button></Link>
                      </Card>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="stackMd" style={{ marginTop: 20 }}>
            {myBookings.map((b) => (
              <Card key={b.id} className="rowBetween">
                <div className="stackSm">
                  <div className="rowWrap">
                    <strong>{b.booking_ref}</strong>
                    <StatusBadge status={b.status} />
                    {b.arrival_otp && b.status !== 'COMPLETED' && <StatusBadge status={`Arrival OTP: ${b.arrival_otp}`} tone="mint" />}
                  </div>
                  <div style={{ fontWeight: 700 }}>{b.service_name} — {b.provider_name || 'Assigning'}</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                    <MapPin size={13} /> {b.scheduled_date} {b.scheduled_time} • Total Paid: {formatINR(b.total_payable)}
                  </div>
                </div>
                <div className="rowWrap">
                  {b.status === 'COMPLETED' && (
                    <Button size="sm" variant="secondary" onClick={() => setReviewModal(b)}>Leave Review</Button>
                  )}
                  {!['COMPLETED', 'CANCELLED'].includes(b.status) && (
                    <Button size="sm" variant="outline" onClick={async () => { await api.post(`/marketplace/bookings/${b.id}/cancel`, { reason: 'Patient cancelled' }); notify('Booking cancelled & refund initiated', 'info'); load(); }}>
                      Cancel Visit
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Checkout Modal with Transparent Breakdown */}
      <ModalDialog open={Boolean(bookModal)} onClose={() => setBookModal(null)} title={`Book ${bookModal?.name || ''}`}>
        {bookModal && (() => {
          const p = computePricing(bookModal.base_price);
          return (
            <form
              className="stackMd"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await api.post('/marketplace/bookings', { service_code: bookModal.code, ...bookForm });
                  notify(`Booked ${res.booking_ref}! Arrival OTP: ${res.arrival_otp}`, 'success');
                  setBookModal(null);
                  setTab('bookings');
                  load();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              <SelectField
                label="Assignment Mode"
                value={bookForm.assignment_mode}
                onChange={(e) => setBookForm({ ...bookForm, assignment_mode: e.target.value })}
                options={[
                  { value: 'PATIENT_SELECTED', label: 'Select Verified Provider' },
                  { value: 'PLATFORM_ASSISTED', label: 'Auto-Assign Best Rated Nearest Provider' },
                ]}
              />
              {bookForm.assignment_mode === 'PATIENT_SELECTED' && (
                <SelectField
                  label="Verified Provider"
                  value={bookForm.provider_id}
                  onChange={(e) => setBookForm({ ...bookForm, provider_id: e.target.value })}
                  options={providers.map((pr) => ({ value: pr.id, label: `${pr.full_name} (${pr.rating_avg}★)` }))}
                />
              )}
              <div className="grid2">
                <InputField label="Visit Date" type="date" required value={bookForm.scheduled_date} onChange={(e) => setBookForm({ ...bookForm, scheduled_date: e.target.value })} />
                <SelectField
                  label="Visit Slot (30m Travel Buffer Applied)"
                  value={bookForm.scheduled_time}
                  onChange={(e) => setBookForm({ ...bookForm, scheduled_time: e.target.value })}
                  options={['09:00', '10:30', '12:00', '14:00', '15:30', '17:00'].map((t) => ({ value: t, label: t }))}
                />
              </div>
              <div className="grid2">
                <InputField label="PIN Code" required value={bookForm.postal_code} onChange={(e) => setBookForm({ ...bookForm, postal_code: e.target.value })} />
                <InputField label="Full Street Address (Masked until Accepted)" required value={bookForm.street_address} onChange={(e) => setBookForm({ ...bookForm, street_address: e.target.value })} />
              </div>

              <div style={{ padding: 14, borderRadius: 10, background: 'var(--color-mint-tint)', border: '1px solid var(--color-teal-border)' }} className="stackSm">
                <div className="rowBetween"><span>Service Fee</span><strong>{formatINR(p.base)}</strong></div>
                <div className="rowBetween"><span>Travel Charge (≤10 km)</span><strong>{formatINR(p.travel)}</strong></div>
                <div className="rowBetween"><span>GST (18% • SAC 999312)</span><strong>{formatINR(p.gst)}</strong></div>
                <div className="rowBetween" style={{ borderTop: '1px solid var(--color-teal-border)', paddingTop: 6 }}>
                  <strong>Total Payable (Escrow Protected)</strong>
                  <strong style={{ fontSize: '1.15rem' }}>{formatINR(p.total)}</strong>
                </div>
              </div>

              <Button type="submit" variant="primary" size="lg">Confirm & Pay {formatINR(p.total)}</Button>
            </form>
          );
        })()}
      </ModalDialog>

      <ModalDialog open={Boolean(reviewModal)} onClose={() => setReviewModal(null)} title={`Review ${reviewModal?.provider_name || ''}`}>
        <form
          className="stackMd"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/marketplace/review', { booking_id: reviewModal.id, ...reviewForm });
              notify('Verified review submitted!', 'success');
              setReviewModal(null);
              load();
            } catch (err) {
              notify(err.message, 'error');
            }
          }}
        >
          <SelectField
            label="Rating (1–5)"
            value={reviewForm.rating}
            onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
            options={[5, 4, 3, 2, 1].map((n) => ({ value: n, label: `${n} Stars` }))}
          />
          <InputField label="Comments" value={reviewForm.comment} onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })} placeholder="Punctual, gentle aseptic care..." />
          <Button type="submit" variant="primary">Submit Verified Review</Button>
        </form>
      </ModalDialog>
    </PublicLayout>
  );
}
