const { getDb, withTransaction, withSystemRlsBypass, uuid, nowIso, todayDateStr } = require('../db/database');
const { acquireLock, releaseLock } = require('./redisService');

const ALLOWED_TRANSITIONS = {
  WAITING: ['CALLED', 'ON_HOLD', 'NO_SHOW', 'CANCELLED'],
  CALLED: ['IN_CONSULTATION', 'SKIPPED', 'NO_SHOW', 'CANCELLED'],
  IN_CONSULTATION: ['COMPLETED'],
  SKIPPED: ['CALLED', 'NO_SHOW', 'CANCELLED'],
  ON_HOLD: ['WAITING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

let ioRef = null;
function setSocketIO(io) {
  ioRef = io;
}

async function getOrCreateSession(db, clinicId, branchId, doctorId, sessionDate = todayDateStr()) {
  let session = await db.prepare(`
    SELECT * FROM queue_sessions
    WHERE clinic_id = ? AND branch_id = ? AND doctor_id = ? AND session_date = ?
  `).get(clinicId, branchId, doctorId, sessionDate);

  if (!session) {
    const id = uuid();
    await db.prepare(`
      INSERT INTO queue_sessions (id, clinic_id, branch_id, doctor_id, session_date, is_paused, doctor_delay_minutes, status, created_at)
      VALUES (?, ?, ?, ?, ?, 0, 0, 'ACTIVE', ?)
      ON CONFLICT (clinic_id, branch_id, doctor_id, session_date) DO NOTHING
    `).run(id, clinicId, branchId, doctorId, sessionDate, nowIso());
    session = await db.prepare(`
      SELECT * FROM queue_sessions
      WHERE clinic_id = ? AND branch_id = ? AND doctor_id = ? AND session_date = ?
    `).get(clinicId, branchId, doctorId, sessionDate);
  }
  return session;
}

async function issueNextToken(db, clinicId, branchId, doctorId, counterDate = todayDateStr(), prefix = 'A') {
  const lockKey = `tok:${clinicId}:${branchId}:${doctorId}:${counterDate}`;
  const lock = await acquireLock(lockKey, 4000);
  try {
    const now = nowIso();
    const res = await db.prepare(`
      INSERT INTO queue_token_counters (id, clinic_id, branch_id, doctor_id, counter_date, prefix, current_counter, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(clinic_id, branch_id, doctor_id, counter_date) DO UPDATE SET
        current_counter = queue_token_counters.current_counter + 1,
        updated_at = excluded.updated_at
      RETURNING prefix, current_counter
    `).get(uuid(), clinicId, branchId, doctorId, counterDate, prefix, now);

    const counterRow = res || await db.prepare(`
      SELECT prefix, current_counter FROM queue_token_counters
      WHERE clinic_id = ? AND branch_id = ? AND doctor_id = ? AND counter_date = ?
    `).get(clinicId, branchId, doctorId, counterDate);

    const padded = String(counterRow.current_counter).padStart(3, '0');
    return {
      token_sequence: counterRow.current_counter,
      token_number: `${counterRow.prefix}${padded}`,
    };
  } finally {
    if (lock.acquired) await releaseLock(lockKey, lock.token);
  }
}

async function computeSessionIntelligence(db, sessionId) {
  const session = await db.prepare('SELECT * FROM queue_sessions WHERE id = ?').get(sessionId);
  if (!session) return null;

  const policy = await db.prepare(`
    SELECT * FROM queue_policies WHERE clinic_id = ? AND branch_id = ? AND doctor_id = ?
  `).get(session.clinic_id, session.branch_id, session.doctor_id);

  const completedRecent = await db.prepare(`
    SELECT consultation_started_at, completed_at
    FROM queue_entries
    WHERE session_id = ? AND queue_status = 'COMPLETED' AND consultation_started_at IS NOT NULL AND completed_at IS NOT NULL
    ORDER BY completed_at DESC LIMIT 5
  `).all(sessionId);

  let avgDuration = policy?.avg_consultation_minutes || 15;
  if (completedRecent.length > 0) {
    const totalMins = completedRecent.reduce((sum, item) => {
      const diff = (new Date(item.completed_at).getTime() - new Date(item.consultation_started_at).getTime()) / 60000;
      return sum + Math.max(4, Math.min(45, diff));
    }, 0);
    avgDuration = Math.round(totalMins / completedRecent.length);
  }

  const entries = await db.prepare(`
    SELECT qe.*, p.full_name as patient_name, p.phone_number as patient_phone, p.schid as patient_schid,
           p.allergies, p.chronic_conditions, a.booking_ref, a.appointment_time, a.appointment_source,
           a.chief_complaint, a.is_teleconsultation, a.status as appointment_status
    FROM queue_entries qe
    JOIN patients p ON p.id = qe.patient_id
    JOIN appointments a ON a.id = qe.appointment_id
    WHERE qe.session_id = ?
    ORDER BY
      CASE qe.queue_status
        WHEN 'IN_CONSULTATION' THEN 0
        WHEN 'CALLED' THEN 1
        WHEN 'WAITING' THEN 2
        WHEN 'ON_HOLD' THEN 3
        WHEN 'SKIPPED' THEN 4
        ELSE 5
      END,
      qe.priority_flag DESC,
      qe.token_sequence ASC
  `).all(sessionId);

  const activeConsult = entries.find((e) => e.queue_status === 'IN_CONSULTATION');
  const nextCalled = entries.find((e) => e.queue_status === 'CALLED');
  const waitingList = entries.filter((e) => e.queue_status === 'WAITING');

  let ongoingElapsed = 0;
  if (activeConsult?.consultation_started_at) {
    ongoingElapsed = Math.max(0, (Date.now() - new Date(activeConsult.consultation_started_at).getTime()) / 60000);
    ongoingElapsed = Math.min(ongoingElapsed, avgDuration * 1.5);
  }

  let confidence = 'MEDIUM';
  if (session.is_paused || session.doctor_delay_minutes >= 15) {
    confidence = 'LOW';
  } else if (completedRecent.length >= 3 && session.doctor_delay_minutes === 0) {
    confidence = 'HIGH';
  }

  let aheadCounter = 0;
  const enriched = entries.map((e) => {
    let estWait = 0;
    if (e.queue_status === 'CALLED') {
      estWait = activeConsult ? Math.max(1, Math.round(avgDuration - ongoingElapsed)) : 2;
      aheadCounter += 1;
    } else if (e.queue_status === 'WAITING') {
      const pauseOffset = session.is_paused ? 10 : 0;
      estWait = Math.max(
        2,
        Math.round(aheadCounter * avgDuration + (activeConsult ? Math.max(1, avgDuration - ongoingElapsed) : 0) + session.doctor_delay_minutes + pauseOffset)
      );
      aheadCounter += 1;
    }
    return {
      ...e,
      estimated_wait_minutes: estWait,
      estimated_wait_range: estWait > 0 ? `${Math.max(1, estWait - 4)}–${estWait + 6} mins` : 'Now',
    };
  });

  for (const item of enriched) {
    if (['WAITING', 'CALLED'].includes(item.queue_status)) {
      await db.prepare('UPDATE queue_entries SET estimated_wait_minutes = ? WHERE id = ?')
        .run(item.estimated_wait_minutes, item.id);
    }
  }

  return {
    session,
    policy,
    avg_consultation_minutes: avgDuration,
    confidence,
    active_token: activeConsult?.token_number || null,
    next_token: nextCalled?.token_number || waitingList[0]?.token_number || null,
    waiting_count: waitingList.length,
    checked_in_count: entries.filter((e) => e.journey_stage === 'CHECKED_IN' || e.appointment_source === 'WALK_IN').length,
    remote_queue_count: entries.filter((e) => e.booking_type === 'LIVE_QUEUE' && e.queue_status === 'WAITING').length,
    entries: enriched,
  };
}

async function broadcastQueueUpdate(clinicId, doctorId, eventName = 'queue.position_updated', payload = {}) {
  if (!ioRef) return;
  try {
    await withSystemRlsBypass(async () => {
      const db = getDb();
      const session = await db.prepare(`
        SELECT id FROM queue_sessions
        WHERE clinic_id = ? AND doctor_id = ? AND session_date = ? LIMIT 1
      `).get(clinicId, doctorId, todayDateStr());

      const summary = session ? await computeSessionIntelligence(db, session.id) : null;
      const safePayload = {
        event: eventName,
        clinic_id: clinicId,
        doctor_id: doctorId,
        active_token: summary?.active_token || null,
        next_token: summary?.next_token || null,
        waiting_count: summary?.waiting_count || 0,
        is_paused: Boolean(summary?.session?.is_paused),
        doctor_delay_minutes: summary?.session?.doctor_delay_minutes || 0,
        confidence: summary?.confidence || 'MEDIUM',
        avg_consultation_minutes: summary?.avg_consultation_minutes || 15,
        last_updated: nowIso(),
        ...payload,
      };

      ioRef.to(`clinic:${clinicId}`).emit(eventName, safePayload);
      ioRef.to(`queue:${clinicId}:${doctorId}`).emit(eventName, safePayload);
      ioRef.to(`clinic:${clinicId}`).emit('queue:updated', safePayload);
      ioRef.to(`display:${clinicId}`).emit('queue:updated', safePayload);
    });
  } catch (_) {
    // non-fatal socket broadcast failure
  }
}

async function transitionQueueEntry({ entryId, toStatus, actor, clinicId, reason = '', roleCheck = null }) {
  return withTransaction(async (db) => {
    const entry = await db.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entryId);
    if (!entry || (clinicId && entry.clinic_id !== clinicId)) {
      const err = new Error('Queue entry not found');
      err.status = 404;
      throw err;
    }

    const allowed = ALLOWED_TRANSITIONS[entry.queue_status] || [];
    if (!allowed.includes(toStatus)) {
      const err = new Error(`Invalid transition from ${entry.queue_status} to ${toStatus}`);
      err.status = 400;
      throw err;
    }

    if (roleCheck && !roleCheck(actor.role)) {
      const err = new Error(`Role ${actor.role} is not permitted to move queue entry to ${toStatus}`);
      err.status = 403;
      throw err;
    }

    const now = nowIso();
    const sets = ['queue_status = ?'];
    const vals = [toStatus];

    if (toStatus === 'CALLED') {
      sets.push('called_at = ?');
      vals.push(now);
    } else if (toStatus === 'IN_CONSULTATION') {
      sets.push('consultation_started_at = ?', "journey_stage = 'CONSULTATION_IN_PROGRESS'");
      vals.push(now);
      await db.prepare("UPDATE appointments SET status = 'IN_CONSULTATION' WHERE id = ?").run(entry.appointment_id);
    } else if (toStatus === 'COMPLETED') {
      sets.push('completed_at = ?', "journey_stage = 'CONSULTATION_COMPLETED'");
      vals.push(now);
      await db.prepare("UPDATE appointments SET status = 'COMPLETED', completed_at = ? WHERE id = ?").run(now, entry.appointment_id);
    } else if (toStatus === 'CANCELLED') {
      sets.push('cancelled_at = ?', "journey_stage = 'APPOINTMENT_CANCELLED'");
      vals.push(now);
      await db.prepare("UPDATE appointments SET status = 'CANCELLED', cancellation_reason = ? WHERE id = ?").run(reason || 'Cancelled in queue', entry.appointment_id);
    } else if (toStatus === 'NO_SHOW') {
      sets.push("journey_stage = 'APPOINTMENT_MISSED'");
      await db.prepare("UPDATE appointments SET status = 'NO_SHOW' WHERE id = ?").run(entry.appointment_id);
    } else if (toStatus === 'WAITING') {
      sets.push("journey_stage = 'CHECKED_IN'");
    }

    vals.push(entryId);
    await db.prepare(`UPDATE queue_entries SET ${sets.join(', ')} WHERE id = ?`).run(...vals);

    await db.prepare(`
      INSERT INTO queue_state_history (id, queue_entry_id, actor_user_id, from_status, to_status, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), entryId, actor.id, entry.queue_status, toStatus, reason || null, now);

    return {
      previous_status: entry.queue_status,
      entry: await db.prepare('SELECT * FROM queue_entries WHERE id = ?').get(entryId),
    };
  });
}

module.exports = {
  setSocketIO,
  getOrCreateSession,
  issueNextToken,
  computeSessionIntelligence,
  broadcastQueueUpdate,
  transitionQueueEntry,
};
