const { Queue, Worker } = require('bullmq');
const env = require('../config/env');
const { getDb, uuid, nowIso, withSystemRlsBypass } = require('../db/database');
const logger = require('../utils/logger');

let bullQueue = null;
let bullWorker = null;
const processedJobKeys = new Set();
const localSchedulerStats = {
  mode: 'LOCAL_DURABLE_FALLBACK',
  enqueued: 0,
  completed: 0,
  retried: 0,
  deduplicated: 0,
  delayed: 0,
  dead_lettered: 0,
};

async function recordDeadLetterJob({ queueName, jobName, jobId, clinicId = null, payload = {}, errorMessage, attempts = 1 }) {
  localSchedulerStats.dead_lettered += 1;
  try {
    await withSystemRlsBypass(async () => {
      const db = getDb();
      await db.prepare(`
        INSERT INTO dead_letter_jobs (id, queue_name, job_name, job_id, clinic_id, payload_json, error_message, attempts, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'FAILED_DLQ', ?)
      `).run(uuid(), queueName, jobName, String(jobId), clinicId, JSON.stringify(payload), String(errorMessage), attempts, nowIso());
    });
  } catch (err) {
    logger.error('dlq_persist_failed', { error: err.message });
  }
}

async function executeJobHandler(jobName, payload = {}) {
  if (payload?.forceFail) {
    throw new Error(payload.failMessage || `Simulated worker error for ${jobName}`);
  }
  if (jobName === 'NOTIFICATION_DISPATCH' || jobName === 'DELAY_BROADCAST') {
    await withSystemRlsBypass(async () => {
      const db = getDb();
      const idempKey = payload.idempotency_key || `job_${jobName}_${uuid()}`;
      await db.prepare(`
        INSERT INTO automation_job_logs (id, clinic_id, idempotency_key, channel, recipient, template_name, status, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (idempotency_key) DO NOTHING
      `).run(
        uuid(),
        payload.clinic_id || 'platform',
        idempKey,
        payload.channel || 'IN_APP',
        payload.recipient || 'patient',
        payload.template_name || jobName,
        env.SMS_GATEWAY_API_KEY || env.WHATSAPP_API_TOKEN ? 'DISPATCHED' : 'SANDBOX_LOGGED',
        JSON.stringify({ queued_by: 'SmartClinicJobEngine', ...payload }),
        nowIso()
      );
    });
  }
  localSchedulerStats.completed += 1;
  return { processed: true, jobName, processed_at: nowIso() };
}

function initJobQueues() {
  const redisUrl = process.env.REDIS_URL || env.REDIS_URL;
  if (!redisUrl || bullQueue) return { mode: bullQueue ? 'BULLMQ_REDIS' : 'LOCAL_DURABLE_FALLBACK' };

  try {
    const connection = { url: redisUrl, maxRetriesPerRequest: null };
    bullQueue = new Queue('smart-clinic-jobs', {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
    bullWorker = new Worker(
      'smart-clinic-jobs',
      async (job) => executeJobHandler(job.name, job.data),
      { connection, concurrency: 5 }
    );
    bullWorker.on('failed', async (job, err) => {
      if (job && job.attemptsMade >= (job.opts?.attempts || 3)) {
        await recordDeadLetterJob({
          queueName: 'smart-clinic-jobs',
          jobName: job.name,
          jobId: job.id,
          clinicId: job.data?.clinic_id || null,
          payload: job.data,
          errorMessage: err?.message || 'Worker failed after max attempts',
          attempts: job.attemptsMade,
        });
      }
    });
    localSchedulerStats.mode = 'BULLMQ_REDIS';
  } catch (err) {
    logger.warn('bullmq_init_fallback', { error: err.message });
    localSchedulerStats.mode = 'LOCAL_DURABLE_FALLBACK';
  }
  return { mode: localSchedulerStats.mode };
}

async function enqueueJob(jobName, payload = {}, { delayMs = 0, maxAttempts = 3, jobId: explicitJobId = null } = {}) {
  const dedupKey = explicitJobId || payload?.idempotency_key || null;
  if (delayMs > 0) localSchedulerStats.delayed += 1;

  if (bullQueue && localSchedulerStats.mode === 'BULLMQ_REDIS') {
    localSchedulerStats.enqueued += 1;
    try {
      const job = await bullQueue.add(jobName, payload, {
        delay: delayMs,
        attempts: maxAttempts,
        ...(dedupKey ? { jobId: String(dedupKey) } : {}),
      });
      return { queued: true, engine: 'BULLMQ_REDIS', job_id: job.id };
    } catch (err) {
      logger.warn('bullmq_enqueue_fallback', { error: err.message });
    }
  }

  if (dedupKey) {
    const cacheKey = `${jobName}:${dedupKey}`;
    if (processedJobKeys.has(cacheKey)) {
      localSchedulerStats.deduplicated += 1;
      return { queued: false, deduplicated: true, engine: 'LOCAL_DURABLE_FALLBACK', job_id: cacheKey };
    }
    processedJobKeys.add(cacheKey);
    if (processedJobKeys.size > 5000) processedJobKeys.clear();
  }

  localSchedulerStats.enqueued += 1;
  // Deterministic local retry + dead-letter handler
  const jobId = dedupKey || uuid();
  const runWithRetry = async () => {
    let attempt = 0;
    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        await executeJobHandler(jobName, payload);
        return;
      } catch (err) {
        if (attempt < maxAttempts) {
          localSchedulerStats.retried += 1;
        } else {
          await recordDeadLetterJob({
            queueName: 'smart-clinic-local',
            jobName,
            jobId,
            clinicId: payload.clinic_id || null,
            payload,
            errorMessage: err.message,
            attempts: attempt,
          });
        }
      }
    }
  };

  if (delayMs > 0) {
    setTimeout(() => runWithRetry().catch(() => {}), delayMs);
    return { queued: true, engine: 'LOCAL_DURABLE_FALLBACK', job_id: jobId, scheduled_delay_ms: delayMs };
  }
  await runWithRetry();
  return { queued: true, engine: 'LOCAL_DURABLE_FALLBACK', job_id: jobId };
}

async function listDeadLetterJobs(clinicId = null) {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    if (clinicId) {
      return db.prepare('SELECT * FROM dead_letter_jobs WHERE clinic_id = ? ORDER BY created_at DESC LIMIT 100').all(clinicId);
    }
    return db.prepare('SELECT * FROM dead_letter_jobs ORDER BY created_at DESC LIMIT 100').all();
  });
}

async function replayDeadLetterJob(id) {
  return withSystemRlsBypass(async () => {
    const db = getDb();
    const row = await db.prepare('SELECT * FROM dead_letter_jobs WHERE id = ?').get(id);
    if (!row) return null;
    const payload = JSON.parse(row.payload_json || '{}');
    delete payload.forceFail;
    const res = await executeJobHandler(row.job_name, payload);
    await db.prepare("UPDATE dead_letter_jobs SET status = 'REPLAYED' WHERE id = ?").run(id);
    return { replayed: true, dlq_id: id, result: res };
  });
}

function getJobQueueStatus() {
  return { ...localSchedulerStats };
}

async function closeJobQueues() {
  if (bullWorker) await bullWorker.close().catch(() => {});
  if (bullQueue) await bullQueue.close().catch(() => {});
  bullWorker = null;
  bullQueue = null;
}

module.exports = {
  initJobQueues,
  enqueueJob,
  recordDeadLetterJob,
  listDeadLetterJobs,
  replayDeadLetterJob,
  getJobQueueStatus,
  closeJobQueues,
};
