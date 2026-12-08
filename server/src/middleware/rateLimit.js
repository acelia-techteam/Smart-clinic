const { nowIso } = require('../db/database');

function createRateLimiter({ windowMs = 60000, max = 400, name = 'api', keyBy = () => '' } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === 'true') return next();
    const key = `${name}:${req.ip || '127.0.0.1'}:${keyBy(req)}`;
    const now = Date.now();
    const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs);
    if (timestamps.length >= max) {
      const retrySecs = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retrySecs)));
      return res.status(429).json({
        success: false,
        timestamp: nowIso(),
        error: { code: 'RATE_LIMIT_EXCEEDED', message: `Too many requests on ${name}. Retry in ${retrySecs}s.` },
      });
    }
    timestamps.push(now);
    buckets.set(key, timestamps);
    return next();
  };
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

function matchesMagicBytes(ext, buf) {
  if (!buf || buf.length < 4) return false;
  if (ext === '.pdf') return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.jpg' || ext === '.jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return false;
}

function validateUploadFile(file, maxBytes = 15 * 1024 * 1024) {
  if (!file) return { valid: true };
  const rawName = file.originalname || '';
  const dotIdx = rawName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? rawName.toLowerCase().slice(dotIdx) : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { valid: false, code: 'INVALID_FILE_TYPE', message: 'Only .pdf, .jpg, .jpeg, and .png files are permitted' };
  }
  const strHead = file.buffer?.subarray(0, 64).toString('utf8') || '';
  if (strHead.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR')) {
    return { valid: false, code: 'SECURITY_REJECTED', message: 'Upload rejected by security signature check' };
  }
  if (file.mimetype && !ALLOWED_MIMES.has(file.mimetype)) {
    return { valid: false, code: 'INVALID_FILE_TYPE', message: `Disallowed MIME type: ${file.mimetype}` };
  }
  if (file.size <= 0 || file.size > maxBytes) {
    return { valid: false, code: 'INVALID_FILE_SIZE', message: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB` };
  }
  if (file.buffer && !matchesMagicBytes(ext, file.buffer)) {
    return { valid: false, code: 'INVALID_FILE_TYPE', message: `File header bytes do not match ${ext} signature` };
  }
  return { valid: true };
}

module.exports = {
  createRateLimiter,
  validateUploadFile,
};
