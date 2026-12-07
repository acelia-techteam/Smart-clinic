const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const ROOT_DIR = path.resolve(__dirname, '../..');
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_DEMO_ENV = NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';

if (!IS_DEMO_ENV) {
  const missing = [];
  if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.startsWith('postgres')) {
    missing.push('DATABASE_URL (PostgreSQL required in production; SQLite disabled)');
  }
  if (!process.env.REDIS_URL && process.env.ALLOW_SINGLE_NODE_MEMORY_FALLBACK !== 'true') {
    missing.push('REDIS_URL (Redis required for multi-instance queues/locks/adapters in production)');
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.includes('change-in-prod')) missing.push('JWT_SECRET');
  if (!process.env.JWT_REFRESH_SECRET || process.env.JWT_REFRESH_SECRET.length < 32 || process.env.JWT_REFRESH_SECRET.includes('change-in-prod')) missing.push('JWT_REFRESH_SECRET');
  if (!process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET.includes('smartclinicos_2026')) missing.push('RAZORPAY_WEBHOOK_SECRET');
  if (missing.length > 0 && process.env.ALLOW_INSECURE_DEFAULTS !== 'true') {
    throw new Error(`[STRICT PROD CONFIG ERROR] Refusing to start without production configuration: ${missing.join(', ')}`);
  }
}

module.exports = {
  PORT: Number(process.env.PORT || 5050),
  NODE_ENV,
  IS_DEMO_ENV,
  AUTO_SEED_DEMO: IS_DEMO_ENV ? process.env.AUTO_SEED_DEMO !== 'false' : process.env.AUTO_SEED_DEMO === 'true',
  DB_ENGINE: process.env.DATABASE_URL ? 'postgres' : 'sqlite',
  DB_PATH: process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'smart_clinic_os.db'),
  DATABASE_URL: process.env.DATABASE_URL || '',
  PG_MIGRATE_URL: process.env.PG_MIGRATE_URL || process.env.DATABASE_URL || '',
  REDIS_URL: process.env.REDIS_URL || '',
  REDIS_PASSWORD: process.env.REDIS_PASSWORD || '',
  STORAGE_DIR: process.env.STORAGE_DIR || path.join(ROOT_DIR, 'storage'),
  JWT_SECRET: process.env.JWT_SECRET || (IS_DEMO_ENV ? 'smart-clinic-os-dev-jwt-secret-change-in-prod-2026-min-64-chars' : ''),
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || (IS_DEMO_ENV ? 'smart-clinic-os-dev-refresh-secret-change-in-prod-2026' : ''),
  TELECONSULT_HMAC_SECRET: process.env.TELECONSULT_HMAC_SECRET || (IS_DEMO_ENV ? 'smart-clinic-os-teleconsult-hmac-2026' : ''),
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || (IS_DEMO_ENV ? 'rzp_test_smartclinicos' : ''),
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || (IS_DEMO_ENV ? 'rzp_test_secret_smartclinicos_2026' : ''),
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || (IS_DEMO_ENV ? 'whsec_smartclinicos_2026' : ''),
  GOOGLE_MAPS_API_KEY: process.env.GOOGLE_MAPS_API_KEY || '',
  GOOGLE_MAPS_TRAFFIC_CACHE_TTL_MINUTES: Number(process.env.GOOGLE_MAPS_TRAFFIC_CACHE_TTL_MINUTES || 10),
  GOOGLE_MAPS_DAILY_QUOTA_CAP: Number(process.env.GOOGLE_MAPS_DAILY_QUOTA_CAP || 2000),
  WEBRTC_STUN_URL: process.env.WEBRTC_STUN_URL || 'stun:stun.l.google.com:19302',
  WEBRTC_TURN_URL: process.env.WEBRTC_TURN_URL || '',
  WEBRTC_TURN_USERNAME: process.env.WEBRTC_TURN_USERNAME || '',
  WEBRTC_TURN_CREDENTIAL: process.env.WEBRTC_TURN_CREDENTIAL || '',
  ABDM_SANDBOX_URL: process.env.ABDM_SANDBOX_URL || 'https://dev.abdm.gov.in/gateway/v0.5',
  ABDM_CLIENT_ID: process.env.ABDM_CLIENT_ID || '',
  ABDM_CLIENT_SECRET: process.env.ABDM_CLIENT_SECRET || '',
  WHATSAPP_API_TOKEN: process.env.WHATSAPP_API_TOKEN || '',
  WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  SMS_GATEWAY_API_KEY: process.env.SMS_GATEWAY_API_KEY || '',
  SMS_GATEWAY_PROVIDER: process.env.SMS_GATEWAY_PROVIDER || '',
  SMS_SENDER_ID: process.env.SMS_SENDER_ID || 'SMRTCL',
  SMS_DLT_PE_ID: process.env.SMS_DLT_PE_ID || '',
  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID || '',
  TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN || '',
  TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER || '',
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || '',
  SMTP_URL: process.env.SMTP_URL || '',
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_SECURE: process.env.SMTP_SECURE === 'true',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'Smart Clinic OS <no-reply@smartclinicos.in>',
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  RESEND_FROM: process.env.RESEND_FROM || 'Smart Clinic OS <onboarding@resend.dev>',
  REQUIRE_SIGNUP_OTP: process.env.REQUIRE_SIGNUP_OTP === 'true',
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID || '',
  AADHAAR_ESIGN_PROVIDER: process.env.AADHAAR_ESIGN_PROVIDER || '',
  PRODUCTION_REQUIRE_ESIGN: process.env.PRODUCTION_REQUIRE_ESIGN === 'true',
  ENABLE_AI_DIFFERENTIAL_SUGGESTIONS: process.env.ENABLE_AI_DIFFERENTIAL_SUGGESTIONS === 'true',
  S3_BUCKET: process.env.S3_BUCKET || '',
  S3_REGION: process.env.S3_REGION || process.env.AWS_REGION || 'ap-south-1',
  S3_ENDPOINT: process.env.S3_ENDPOINT || '',
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID || '',
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY || '',
  METROPOLIS_WEBHOOK_SECRET: process.env.METROPOLIS_WEBHOOK_SECRET || (IS_DEMO_ENV ? 'metropolis_wh_secret_2026' : ''),
  LALPATH_WEBHOOK_SECRET: process.env.LALPATH_WEBHOOK_SECRET || (IS_DEMO_ENV ? 'lalpath_wh_secret_2026' : ''),
  ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || 'http://localhost:3050,http://127.0.0.1:3050').split(','),
  PLATFORM_TAX: {
    legal_name: 'Smart Clinic OS Technologies Pvt Ltd',
    state_code: '29',
    state_name: 'Karnataka',
    gstin: '29AABCS1429B1Z8',
    sac_code: '998313',
    gst_rate: 0.18,
  },
};
