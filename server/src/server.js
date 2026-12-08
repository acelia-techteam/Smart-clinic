const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const env = require('./config/env');
const { getDb, runWithTenantContext, withSystemRlsBypass } = require('./db/database');
const { runAllMigrations } = require('./db/migrate');
const { seedDatabase } = require('./db/seed');
const { initRedis, attachSocketRedisAdapter, closeRedis } = require('./services/redisService');
const { initJobQueues, closeJobQueues } = require('./services/jobQueueService');
const { ensureDefaultDltTemplates } = require('./services/messagingService');
const { closePgPool, getPoolMetrics, checkPoolBackpressure } = require('./db/pgClient');
const { requestIdMiddleware } = require('./middleware/auth');
const { createRateLimiter } = require('./middleware/rateLimit');
const { setSocketIO } = require('./services/queueService');
const logger = require('./utils/logger');

const publicRoutes = require('./routes/public.routes');
const openapiRoutes = require('./routes/openapi');
const authRoutes = require('./routes/auth.routes');
const onboardingRoutes = require('./routes/onboarding.routes');
const adminRoutes = require('./routes/admin.routes');
const clinicRoutes = require('./routes/clinic.routes');
const patientRoutes = require('./routes/patient.routes');
const marketplaceRoutes = require('./routes/marketplace.routes');
const ecosystemRoutes = require('./routes/ecosystem.routes');
const gapAndRolesRoutes = require('./routes/gapAndRoles.routes');

function createServer() {
  const app = express();
  const server = http.createServer(app);
  const corsOriginChecker = (origin, cb) => {
    if (!origin || env.IS_DEMO_ENV) return cb(null, true);
    if (env.ALLOWED_ORIGINS.includes('*') || env.ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
    return cb(new Error('Origin not allowed by CORS'));
  };
  const io = new Server(server, {
    cors: {
      origin: corsOriginChecker,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      credentials: true,
    },
  });

  setSocketIO(io);

  const ready = (async () => {
    getDb();
    await runAllMigrations();
    initRedis();
    await attachSocketRedisAdapter(io);
    initJobQueues();
    if (env.AUTO_SEED_DEMO) {
      await seedDatabase();
    }
    await ensureDefaultDltTemplates();
  })().catch((err) => {
    logger.error('startup_init_error', { error: err.message });
    throw err;
  });

  let activeSocketCount = 0;
  let httpRequestsTotal = 0;

  io.use(async (socket, next) => {
    try {
      await ready;
      const auth = socket.handshake.auth || {};
      const headerAuth = socket.handshake.headers?.authorization || '';
      const rawToken = auth.token || (headerAuth.startsWith('Bearer ') ? headerAuth.slice(7).trim() : '');
      if (!rawToken) {
        if (auth.mode === 'display_kiosk') {
          socket.user = null;
          socket.isDisplayKiosk = true;
          return next();
        }
        return next(new Error('UNAUTHORIZED_SOCKET'));
      }
      const payload = jwt.verify(rawToken, env.JWT_SECRET);
      await withSystemRlsBypass(async () => {
        const db = getDb();
        const revoked = payload.jti ? await db.prepare('SELECT jti FROM jwt_blacklist WHERE jti = ?').get(payload.jti) : null;
        if (revoked) throw new Error('TOKEN_REVOKED');
        socket.user = await db.prepare('SELECT id, role, phone_number, is_active, is_suspended FROM users WHERE id = ?').get(payload.sub);
      });
      if (!socket.user || !socket.user.is_active || socket.user.is_suspended) {
        return next(new Error('UNAUTHORIZED_SOCKET'));
      }
      return next();
    } catch (err) {
      const code = err?.message === 'TOKEN_REVOKED' ? 'TOKEN_REVOKED' : 'INVALID_SOCKET_TOKEN';
      return next(new Error(code));
    }
  });

  io.on('connection', (socket) => {
    activeSocketCount += 1;
    socket.on('join:display', ({ clinicId } = {}) => {
      if (clinicId) socket.join(`display:${clinicId}`);
    });
    socket.on('join:clinic', async ({ clinicId, doctorId } = {}) => {
      if (!socket.user || !clinicId) {
        return socket.emit('ws:error', { code: 'UNAUTHORIZED', message: 'Authenticated user required for clinic room' });
      }
      const authorized = await withSystemRlsBypass(async () => {
        if (socket.user.role === 'SUPER_ADMIN') return true;
        const db = getDb();
        const member = await db.prepare("SELECT id FROM clinic_memberships WHERE user_id = ? AND clinic_id = ? AND status = 'ACTIVE'").get(socket.user.id, clinicId);
        const patientInClinic = await db.prepare('SELECT id FROM patients WHERE (user_id = ? OR phone_number = ?) AND clinic_id = ?').get(socket.user.id, socket.user.phone_number, clinicId);
        return Boolean(member || patientInClinic);
      });
      if (!authorized) {
        return socket.emit('ws:error', { code: 'FORBIDDEN_ROOM', message: 'Not authorized for this clinic live stream' });
      }
      socket.join(`clinic:${clinicId}`);
      if (doctorId) socket.join(`queue:${clinicId}:${doctorId}`);
      return true;
    });
    socket.on('teleconsult:join', async ({ roomCode } = {}) => {
      if (!socket.user || !roomCode) return socket.emit('ws:error', { code: 'UNAUTHORIZED' });
      const room = await withSystemRlsBypass(async () => {
        const db = getDb();
        return db.prepare(`
          SELECT tr.*, dp.user_id as doctor_user_id, p.user_id as patient_user_id, p.phone_number as patient_phone
          FROM teleconsultation_rooms tr
          JOIN doctor_profiles dp ON dp.id = tr.doctor_id
          JOIN patients p ON p.id = tr.patient_id
          WHERE tr.room_code = ?
        `).get(roomCode);
      });
      const isParticipant = room && (
        socket.user.role === 'SUPER_ADMIN'
        || room.doctor_user_id === socket.user.id
        || room.patient_user_id === socket.user.id
        || (socket.user.phone_number && room.patient_phone === socket.user.phone_number)
      );
      if (!isParticipant) {
        return socket.emit('ws:error', { code: 'FORBIDDEN_ROOM', message: 'Not authorized for this teleconsultation room' });
      }
      socket.authorizedTeleRoom = roomCode;
      socket.join(`tele:${roomCode}`);
      return true;
    });
    socket.on('teleconsult:signal', ({ roomCode, signal } = {}) => {
      if (!socket.user || !roomCode || socket.authorizedTeleRoom !== roomCode) {
        return socket.emit('ws:error', { code: 'FORBIDDEN_SIGNAL' });
      }
      socket.to(`tele:${roomCode}`).emit('teleconsult:signal', { signal, from: socket.user.id });
      return true;
    });
    socket.on('disconnect', () => {
      activeSocketCount = Math.max(0, activeSocketCount - 1);
    });
  });

  app.use((_req, _res, next) => {
    runWithTenantContext({ clinicId: '', userId: '', role: 'PUBLIC', bypassRls: false, txClient: null }, next);
  });

  app.use((_req, _res, next) => {
    ready.then(() => next()).catch(next);
  });

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({ origin: corsOriginChecker, credentials: true }));
  app.use(requestIdMiddleware);
  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  app.use((req, _res, next) => {
    httpRequestsTotal += 1;
    logger.info('http_request', { requestId: req.requestId, method: req.method, path: req.path });
    next();
  });

  app.use('/api/v1', checkPoolBackpressure);
  app.use('/api/v1/auth', createRateLimiter({ windowMs: 60000, max: 60, name: 'auth' }));
  app.use('/api/v1', createRateLimiter({ windowMs: 60000, max: 400, name: 'api' }));

  app.get('/metrics', (_req, res) => {
    const mem = process.memoryUsage();
    const pgM = getPoolMetrics();
    res.type('text/plain').send(
      [
        `scos_http_requests_total ${httpRequestsTotal}`,
        `scos_active_socket_connections ${activeSocketCount}`,
        `scos_process_uptime_seconds ${Math.round(process.uptime())}`,
        `scos_process_memory_bytes ${mem.heapUsed}`,
        `scos_pg_pool_total ${pgM.total_count}`,
        `scos_pg_pool_idle ${pgM.idle_count}`,
        `scos_pg_pool_waiting ${pgM.waiting_count}`,
      ].join('\n')
    );
  });

  app.use('/api/v1', openapiRoutes);
  app.use('/api/v1', publicRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/onboarding', onboardingRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1', gapAndRolesRoutes);
  app.use('/api/v1', clinicRoutes);
  app.use('/api/v1', patientRoutes);
  app.use('/api/v1', marketplaceRoutes);
  app.use('/api/v1', ecosystemRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'ENDPOINT_NOT_FOUND', message: 'API route not found' },
    });
  });

  app.use((err, _req, res, _next) => {
    console.error('[API Error]', err);
    const status = err.status || 500;
    // Internal errors can quote SQL or file paths; keep those in the server log only.
    const hide = status >= 500 && !env.IS_DEMO_ENV;
    res.status(status).json({
      success: false,
      error: {
        code: hide ? 'INTERNAL_ERROR' : err.code || 'INTERNAL_ERROR',
        message: hide ? 'Unexpected server error' : err.message || 'Unexpected server error',
      },
    });
  });

  async function shutdown() {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueues();
    await closeRedis();
    await closePgPool();
  }

  return { app, server, io, ready, shutdown };
}

if (require.main === module) {
  const { server, ready } = createServer();
  ready
    .then(() => {
      server.listen(env.PORT, () => {
        console.log(`Smart Clinic OS API + Socket.IO (${env.DB_ENGINE.toUpperCase()}) listening on http://localhost:${env.PORT}`);
      });
    })
    .catch((err) => {
      console.error('Fatal startup error:', err);
      process.exit(1);
    });
}

module.exports = { createServer };
