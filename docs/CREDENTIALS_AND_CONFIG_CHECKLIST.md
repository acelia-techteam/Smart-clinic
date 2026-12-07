# SMART CLINIC OS — CONSOLIDATED CREDENTIALS & ENVIRONMENT CHECKLIST

This checklist separates local **Isolated Demo Sandbox** defaults from **External Sandbox** and **Commercial Production** configurations. **Zero real credentials exist in version control.** Never commit keys into Git or mobile `.apk`/`.aab` binaries without CI secret injection.

| Component | Variable Name | Demo Mode Default (`NODE_ENV != production` or `DEMO_MODE=true`) | Commercial Production Requirement | Secret Storage Target |
|---|---|---|---|---|
| **Server & CORS** | `PORT`, `ALLOWED_ORIGINS`, `FRONTEND_URL` | `5050`, `http://localhost:3050` | Exact TLS HTTPS origin(s), fail-fast on wildcard | ECS Task Env / `.env` |
| **PostgreSQL Runtime** | `DATABASE_URL` | `postgresql://scos_app:...@127.0.0.1:5433/smartclinicos` | `scos_app` (`NOBYPASSRLS`) with `?sslmode=require` behind PgBouncer / RDS Proxy | AWS Secrets Manager (`scos/production/runtime-env`) |
| **PostgreSQL Migrations** | `PG_MIGRATE_URL` | `postgresql://scos_owner:...@127.0.0.1:5433/smartclinicos` | Dedicated CI/migration runner ONLY — never mount in runtime ECS API containers | CI/CD Protected Secret |
| **Pool Sizing & Backpressure** | `PG_POOL_MAX`, `PG_MAX_WAITING_QUEUE`, `PG_STATEMENT_TIMEOUT_MS` | `25`, `50`, `15000` | `PG_POOL_MAX=20..25` per pod behind PgBouncer (`pool_mode=transaction`) | Task Definition Env |
| **Redis (BullMQ, Locks, Adapter)** | `REDIS_URL`, `REDIS_PASSWORD` | Optional (`IN_MEMORY_FALLBACK`) | Mandatory TLS `rediss://...` (refuses boot unless `ALLOW_IN_MEMORY_REDIS_FALLBACK=true`) | AWS Secrets Manager |
| **JWT & Signed Tokens** | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TELECONSULT_HMAC_SECRET` | Demo string *(rejected in prod)* | `>= 64`-byte random CSPRNG hex rotated on schedule | AWS Secrets Manager |
| **Razorpay Gateway** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Sandbox fallback *(demo bypass disabled in prod)* | Live Merchant KYC keys (`rzp_live_*`) + HMAC webhook secret (`BLK-003`) | AWS Secrets Manager |
| **Google Maps Routes v2** | `GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_DAILY_QUOTA_CAP` | Empty (`HAVERSINE_FALLBACK`), `2000` | Google Cloud Billing enabled key restricted to Routes API v2 (`BLK-004`) | AWS Secrets Manager |
| **ABDM / ABHA** | `ABDM_SANDBOX_URL`, `ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET` | Dev sandbox URL (`FHIR_EXPORT_ONLY_UNREGISTERED`) | NHA HFR/HPR onboarded credentials post M1–M3 & WASA clearance (`BLK-005`) | AWS Secrets Manager |
| **TRAI DLT SMS** | `SMS_GATEWAY_API_KEY`, `SMS_DLT_PE_ID` | Empty (`DEMO_FIXED_OTP_ONLY`) | Principal Entity ID + DLT-approved OTP/queue/delay templates (`BLK-006`) | AWS Secrets Manager |
| **Meta WhatsApp API** | `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Empty (`SANDBOX_WEBHOOK_LOG_ONLY`) | Meta Business System User permanent token + WABA Phone ID (`BLK-006`) | AWS Secrets Manager |
| **Firebase Cloud Messaging** | `FIREBASE_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` | Empty (`LOCAL_NOTIFICATION_ONLY`) | Firebase Admin service account JSON + mobile `google-services.json` (`BLK-006`) | AWS Secrets Manager |
| **WebRTC TURN Relay** | `WEBRTC_STUN_URL`, `WEBRTC_TURN_URL`, `WEBRTC_TURN_USERNAME`, `WEBRTC_TURN_CREDENTIAL` | Google STUN (`STUN_SIGNALING_ONLY`) | Dedicated authenticated CoTURN/Metered relay for NAT traversal | AWS Secrets Manager |
| **Statutory e-Sign (Rx)** | `PRODUCTION_REQUIRE_ESIGN`, `AADHAAR_ESIGN_PROVIDER` | `false`, Empty (`SHA256_TAMPER_DIGEST_ONLY`) | `PRODUCTION_REQUIRE_ESIGN=true` + licensed CCA India ESP (`BLK-008`) | AWS Secrets Manager |
| **Next.js Public Web** | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_DEMO_MODE` | `http://localhost:5050/api/v1`, `true` | Public HTTPS API URL + `NEXT_PUBLIC_DEMO_MODE=false` (hides quick logins) | Web Build Env |
| **Flutter Mobile App** | `--dart-define=API_BASE_URL`, `--dart-define=DEMO_MODE` | `http://10.0.2.2:5050/api/v1`, `false` | Production HTTPS URL + Android release keystore (never committed; `BLK-001`) | Play App Signing / CI |
