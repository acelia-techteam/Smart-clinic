const { getDb, withTransaction, uuid, nowIso } = require('../db/database');

const VISIT_TRANSITIONS = {
  REQUESTED: ['ACCEPTED', 'CANCELLED'],
  PENDING_ASSIGNMENT: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['CONFIRMED', 'PROVIDER_EN_ROUTE', 'CANCELLED'],
  CONFIRMED: ['PROVIDER_EN_ROUTE', 'CANCELLED'],
  PROVIDER_EN_ROUTE: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['SERVICE_IN_PROGRESS', 'CANCELLED'],
  SERVICE_IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

async function maskAddressForRole(booking, viewerUser) {
  if (!booking) return null;
  const isOwnerPatient = viewerUser?.id === booking.patient_user_id;
  const isAdmin = viewerUser?.role === 'SUPER_ADMIN';
  const unmaskedProviderStates = ['ACCEPTED', 'CONFIRMED', 'PROVIDER_EN_ROUTE', 'ARRIVED', 'SERVICE_IN_PROGRESS', 'COMPLETED'];

  let canViewFullAddress = isOwnerPatient || isAdmin;
  if (!canViewFullAddress && viewerUser?.role === 'HOME_PROVIDER') {
    const db = getDb();
    const prv = await db.prepare('SELECT id FROM healthcare_provider_profiles WHERE user_id = ?').get(viewerUser.id);
    if (prv && prv.id === booking.provider_id && unmaskedProviderStates.includes(booking.status)) {
      canViewFullAddress = true;
    }
  }

  return {
    ...booking,
    street_address: canViewFullAddress ? booking.street_address : `[Address Protected] ${booking.city} - ${booking.postal_code}`,
    address_masked: !canViewFullAddress,
    arrival_otp: isOwnerPatient || isAdmin ? booking.arrival_otp : undefined,
  };
}

function calculateBookingPricing(baseFee, distanceKm = 5.0) {
  const numFee = Number(baseFee);
  const travelCharge = distanceKm <= 10 ? 50 : 150;
  const subtotal = Number((numFee + travelCharge).toFixed(2));
  const gstAmount = Number((subtotal * 0.18).toFixed(2));
  const totalPayable = Number((subtotal + gstAmount).toFixed(2));
  const platformCommission = Number((numFee * 0.15).toFixed(2));
  const providerPayout = Number((numFee * 0.85 + travelCharge).toFixed(2));

  return {
    service_fee: Number(numFee.toFixed(2)),
    travel_charge: travelCharge,
    subtotal,
    gst_amount: gstAmount,
    cgst_amount: Number((gstAmount / 2).toFixed(2)),
    sgst_amount: Number((gstAmount / 2).toFixed(2)),
    total_payable: totalPayable,
    platform_commission: platformCommission,
    provider_payout: providerPayout,
  };
}

async function checkProviderBufferAvailability(db, providerId, scheduledDate, scheduledTime, durationMins = 45) {
  const provider = await db.prepare('SELECT * FROM healthcare_provider_profiles WHERE id = ?').get(providerId);
  if (!provider || provider.verification_status !== 'APPROVED') {
    return { available: false, reason: 'Provider not approved for marketplace dispatch' };
  }

  const [hh, mm] = scheduledTime.split(':').map(Number);
  const startMins = hh * 60 + mm;
  const endMins = startMins + durationMins;
  if (startMins < 9 * 60 || endMins > 18 * 60) {
    return { available: false, reason: 'Outside standard provider hours (09:00–18:00)' };
  }

  const dayBookings = await db.prepare(`
    SELECT b.scheduled_time, s.duration_minutes
    FROM home_visit_bookings b
    JOIN healthcare_services s ON s.code = b.service_code
    WHERE b.provider_id = ? AND b.scheduled_date = ? AND b.status != 'CANCELLED'
  `).all(providerId, scheduledDate);

  if (dayBookings.length >= (provider.daily_quota || 6)) {
    return { available: false, reason: 'Provider daily visit quota reached' };
  }

  for (const existing of dayBookings) {
    const [eh, em] = existing.scheduled_time.split(':').map(Number);
    const eStart = eh * 60 + em;
    const eEnd = eStart + (existing.duration_minutes || 45);
    if (startMins < eEnd + 30 && endMins + 30 > eStart) {
      return { available: false, reason: 'Conflicts with existing visit + 30-min travel & sterilization buffer' };
    }
  }
  return { available: true };
}

async function selectBestProvider(db, serviceCode, postalCode, scheduledDate, scheduledTime) {
  const candidates = await db.prepare(`
    SELECT hp.*, COALESCE(ps.custom_price, hs.base_price) as effective_price, hs.duration_minutes
    FROM healthcare_provider_profiles hp
    JOIN provider_services ps ON ps.provider_id = hp.id AND ps.service_code = ? AND ps.is_active = 1
    JOIN healthcare_services hs ON hs.code = ps.service_code
    WHERE hp.verification_status = 'APPROVED' AND hp.is_available = 1
  `).all(serviceCode);

  const scored = [];
  for (const c of candidates) {
    const avail = await checkProviderBufferAvailability(db, c.id, scheduledDate, scheduledTime, c.duration_minutes);
    if (!avail.available) continue;
    const codes = JSON.parse(c.postal_codes_json || '[]');
    const dist = codes.includes(postalCode) ? 3.5 : 8.5;
    const score = 0.6 * (c.rating_avg || 4.5) + 0.4 * (1 / dist);
    scored.push({ ...c, distance_km: dist, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

async function transitionBookingStatus({ bookingId, toStatus, actorUser, arrivalOtp = null, notes = '' }) {
  return withTransaction(async (db) => {
    const booking = await db.prepare('SELECT * FROM home_visit_bookings WHERE id = ?').get(bookingId);
    if (!booking) throw Object.assign(new Error('Booking not found'), { status: 404 });

    const allowed = VISIT_TRANSITIONS[booking.status] || [];
    if (!allowed.includes(toStatus)) {
      throw Object.assign(new Error(`Invalid visit transition from ${booking.status} to ${toStatus}`), { status: 400 });
    }

    if (toStatus === 'ARRIVED' && (!arrivalOtp || String(arrivalOtp).trim() !== String(booking.arrival_otp))) {
      throw Object.assign(new Error('Valid 4-digit patient arrival OTP is required to confirm arrival'), { status: 400 });
    }

    const now = nowIso();
    let assignProviderId = booking.provider_id;
    if (!assignProviderId && toStatus === 'ACCEPTED' && actorUser?.role === 'HOME_PROVIDER') {
      const prv = await db.prepare("SELECT id FROM healthcare_provider_profiles WHERE user_id = ? AND verification_status = 'APPROVED'").get(actorUser.id);
      if (prv) assignProviderId = prv.id;
    }
    await db.prepare('UPDATE home_visit_bookings SET status = ?, provider_id = COALESCE(?, provider_id), updated_at = ? WHERE id = ?')
      .run(toStatus, assignProviderId, now, bookingId);
    await db.prepare(`
      INSERT INTO home_visit_status_history (id, booking_id, from_status, to_status, actor_user_id, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), bookingId, booking.status, toStatus, actorUser?.id || null, notes || null, now);

    return db.prepare('SELECT * FROM home_visit_bookings WHERE id = ?').get(bookingId);
  });
}

module.exports = {
  maskAddressForRole,
  calculateBookingPricing,
  checkProviderBufferAvailability,
  selectBestProvider,
  transitionBookingStatus,
};
