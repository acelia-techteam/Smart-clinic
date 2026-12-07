const crypto = require('crypto');
const env = require('../config/env');
const { getDb, uuid, nowIso, withSystemRlsBypass } = require('../db/database');
const { getCache, setCache, incrWithDailyTtl } = require('./redisService');

const circuitBreaker = {
  state: 'CLOSED', // CLOSED | OPEN | HALF_OPEN
  failures: 0,
  threshold: 3,
  cooldownMs: 60000,
  openedAt: 0,
  lastError: null,
};

function getTrafficCircuitState() {
  if (circuitBreaker.state === 'OPEN' && Date.now() - circuitBreaker.openedAt >= circuitBreaker.cooldownMs) {
    circuitBreaker.state = 'HALF_OPEN';
  }
  return { ...circuitBreaker };
}

function resetTrafficCircuitForTest() {
  circuitBreaker.state = 'CLOSED';
  circuitBreaker.failures = 0;
  circuitBreaker.openedAt = 0;
  circuitBreaker.lastError = null;
}

function recordGoogleApiFailure(reason) {
  circuitBreaker.failures += 1;
  circuitBreaker.lastError = reason;
  if (circuitBreaker.failures >= circuitBreaker.threshold) {
    circuitBreaker.state = 'OPEN';
    circuitBreaker.openedAt = Date.now();
  }
}

function recordGoogleApiSuccess() {
  circuitBreaker.state = 'CLOSED';
  circuitBreaker.failures = 0;
  circuitBreaker.openedAt = 0;
  circuitBreaker.lastError = null;
}

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function timeOfDayFallbackSpeedKmh(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60;
  if ((hour >= 8.5 && hour <= 11.5) || (hour >= 17 && hour <= 20.5)) {
    return { speedKmh: 14, condition: 'HEAVY' };
  }
  if (hour > 11.5 && hour < 17) {
    return { speedKmh: 22, condition: 'MODERATE' };
  }
  return { speedKmh: 34, condition: 'NORMAL' };
}

function computeRouteCacheKey(oLat, oLng, dLat, dLng) {
  const raw = `${Number(oLat).toFixed(3)}:${Number(oLng).toFixed(3)}->${Number(dLat).toFixed(3)}:${Number(dLng).toFixed(3)}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

async function estimateTravelRoute(originLat, originLng, destLat, destLng, { bypassCache = false, fetchImpl = null } = {}) {
  const db = getDb();
  const keyHash = computeRouteCacheKey(originLat, originLng, destLat, destLng);
  const now = nowIso();

  if (!bypassCache) {
    const redisHit = await getCache(`route:${keyHash}`);
    if (redisHit) {
      return { ...redisHit, cached: true, cache_layer: 'REDIS_OR_MEM' };
    }

    const cached = await db.prepare('SELECT * FROM traffic_route_snapshots WHERE cache_key_hash = ? AND expires_at > ?').get(keyHash, now);
    if (cached) {
      return {
        distance_km: Number(cached.distance_km.toFixed(2)),
        duration_seconds: cached.duration_seconds,
        duration_minutes: Math.max(4, Math.round(cached.duration_seconds / 60)),
        traffic_condition: cached.traffic_condition,
        source: cached.source,
        is_live_traffic: cached.source === 'GOOGLE_ROUTES_LIVE',
        cached: true,
        circuit_state: getTrafficCircuitState().state,
        maps_url: `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${destLat},${destLng}&travelmode=driving`,
      };
    }
  }

  let distanceKm = haversineKm(originLat, originLng, destLat, destLng) * 1.35;
  if (distanceKm < 0.8) distanceKm = 1.2;
  const fallback = timeOfDayFallbackSpeedKmh();
  let durationSeconds = Math.round((distanceKm / fallback.speedKmh) * 3600);
  let trafficCondition = fallback.condition;
  let source = 'FALLBACK_ESTIMATE';

  const cb = getTrafficCircuitState();
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || env.GOOGLE_MAPS_API_KEY;
  if (apiKey && cb.state !== 'OPEN') {
    const todayKey = `gmaps_quota:${new Date().toISOString().slice(0, 10)}`;
    const usedQuota = await incrWithDailyTtl(todayKey, 86400);
    if (usedQuota <= env.GOOGLE_MAPS_DAILY_QUOTA_CAP) {
      try {
        const doFetch = fetchImpl || fetch;
        const resp = await doFetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
            destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
          }),
        });
        if (resp.ok) {
          const json = await resp.json();
          const route = json.routes?.[0];
          if (route?.duration && route?.distanceMeters) {
            durationSeconds = parseInt(String(route.duration).replace('s', ''), 10) || durationSeconds;
            distanceKm = Number((route.distanceMeters / 1000).toFixed(2));
            const avgSpeed = distanceKm / Math.max(durationSeconds / 3600, 0.05);
            trafficCondition = avgSpeed < 16 ? 'HEAVY' : avgSpeed < 25 ? 'MODERATE' : 'NORMAL';
            source = 'GOOGLE_ROUTES_LIVE';
            recordGoogleApiSuccess();
          } else {
            recordGoogleApiFailure('Empty routes payload');
          }
        } else {
          recordGoogleApiFailure(`Google Routes HTTP ${resp.status}`);
        }
      } catch (err) {
        recordGoogleApiFailure(err.message || 'Network failure');
      }
    }
  }

  const ttlMs = env.GOOGLE_MAPS_TRAFFIC_CACHE_TTL_MINUTES * 60000;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  await withSystemRlsBypass(async () => {
    await db.prepare(`
      INSERT INTO traffic_route_snapshots (id, cache_key_hash, origin_lat, origin_lng, dest_lat, dest_lng, distance_km, duration_seconds, traffic_condition, source, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cache_key_hash) DO UPDATE SET
        distance_km = excluded.distance_km,
        duration_seconds = excluded.duration_seconds,
        traffic_condition = excluded.traffic_condition,
        source = excluded.source,
        expires_at = excluded.expires_at
    `).run(uuid(), keyHash, originLat, originLng, destLat, destLng, distanceKm, durationSeconds, trafficCondition, source, expiresAt, now);
  });

  const outPayload = {
    distance_km: Number(distanceKm.toFixed(2)),
    duration_seconds: durationSeconds,
    duration_minutes: Math.max(4, Math.round(durationSeconds / 60)),
    traffic_condition: trafficCondition,
    source,
    is_live_traffic: source === 'GOOGLE_ROUTES_LIVE',
    cached: false,
    circuit_state: getTrafficCircuitState().state,
    maps_url: `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${destLat},${destLng}&travelmode=driving`,
  };
  await setCache(`route:${keyHash}`, outPayload, env.GOOGLE_MAPS_TRAFFIC_CACHE_TTL_MINUTES * 60);
  return outPayload;
}

function resolveJourneyStatus({ queueStatus, isPaused, doctorDelayMinutes, recommendedDepartureAt, journeyStage }) {
  if (queueStatus === 'CANCELLED') return 'APPOINTMENT_CANCELLED';
  if (queueStatus === 'NO_SHOW' || queueStatus === 'SKIPPED') return 'APPOINTMENT_MISSED';
  if (queueStatus === 'COMPLETED') return 'CONSULTATION_COMPLETED';
  if (queueStatus === 'IN_CONSULTATION') return 'CONSULTATION_IN_PROGRESS';
  if (queueStatus === 'CALLED') return 'NEXT_IN_QUEUE';
  if (isPaused) return 'QUEUE_PAUSED';
  if (journeyStage === 'CHECKED_IN' || journeyStage === 'ARRIVED_AT_CLINIC') return journeyStage;
  if (journeyStage === 'TRAVELLING') return 'TRAVELLING';
  if (doctorDelayMinutes >= 10) return 'DOCTOR_DELAYED';

  const minsUntilLeave = Math.round((new Date(recommendedDepartureAt).getTime() - Date.now()) / 60000);
  if (minsUntilLeave <= 2) return 'LEAVE_NOW';
  if (minsUntilLeave <= 15) return 'PREPARE_TO_LEAVE';
  return 'WAITING_AT_HOME';
}

module.exports = {
  haversineKm,
  estimateTravelRoute,
  resolveJourneyStatus,
  getTrafficCircuitState,
  resetTrafficCircuitForTest,
};
