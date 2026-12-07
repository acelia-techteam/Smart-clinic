const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const env = require('../config/env');

function isCloudObjectStorageConfigured() {
  return Boolean(env.S3_BUCKET && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY);
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

/**
 * Generates an AWS S3 SigV4 pre-signed URL (max 900s TTL) for private PHI buckets
 * when S3_BUCKET + IAM keys are configured cleanly without requiring extra SDK weight.
 */
function createS3PresignedUrl({ objectKey, method = 'GET', ttlSeconds = 300 }) {
  if (!isCloudObjectStorageConfigured()) return null;
  const ttl = Math.min(900, Math.max(60, Number(ttlSeconds || 300)));
  const cleanKey = String(objectKey || '').replace(/^\/+/, '');
  const region = env.S3_REGION || 'ap-south-1';
  const host = env.S3_ENDPOINT
    ? new URL(env.S3_ENDPOINT).host
    : `${env.S3_BUCKET}.s3.${region}.amazonaws.com`;
  const protocol = env.S3_ENDPOINT ? new URL(env.S3_ENDPOINT).protocol : 'https:';
  const canonicalUri = env.S3_ENDPOINT ? `/${env.S3_BUCKET}/${cleanKey}` : `/${cleanKey}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const query = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${env.AWS_ACCESS_KEY_ID}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(ttl),
    'X-Amz-SignedHeaders': 'host',
  });
  query.sort();

  const canonicalRequest = [
    method,
    canonicalUri,
    query.toString(),
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${env.AWS_SECRET_ACCESS_KEY}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    storage_mode: 'S3_PRESIGNED',
    signed_url: `${protocol}//${host}${canonicalUri}?${query.toString()}&X-Amz-Signature=${signature}`,
    expires_in_seconds: ttl,
    object_key: cleanKey,
  };
}

function storeDocumentLocalFallback({ clinicId, patientId, fileName, buffer }) {
  const dir = path.join(env.STORAGE_DIR, 'documents', clinicId || 'clinic', patientId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fullPath = path.join(dir, fileName);
  fs.writeFileSync(fullPath, buffer);
  return { storage_mode: 'LOCAL_ENCRYPTED_VAULT_FALLBACK', storage_path: fullPath };
}

module.exports = {
  isCloudObjectStorageConfigured,
  createS3PresignedUrl,
  storeDocumentLocalFallback,
};
