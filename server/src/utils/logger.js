const SENSITIVE_KEYS = new Set([
  'password', 'password_hash', 'current_password', 'new_password',
  'otp', 'otp_code', 'otp_hash', 'authorization', 'token',
  'access_token', 'refresh_token', 'secret', 'razorpay_signature',
  'mfa_code', 'api_key', 'webhook_secret',
]);

function redact(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redact(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function logEvent(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...redact(meta),
  };
  if (process.env.NODE_ENV !== 'test') {
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else console.log(line);
  }
  return entry;
}

module.exports = {
  redact,
  info: (msg, meta) => logEvent('info', msg, meta),
  warn: (msg, meta) => logEvent('warn', msg, meta),
  error: (msg, meta) => logEvent('error', msg, meta),
};
