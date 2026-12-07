# SMART CLINIC OS — WORKSTATION & STAGING SETUP GUIDE (USER ACTION REQUIRED)

Because this Windows workstation lacks Docker/WSL2, Redis, Flutter, Java JDK, Android build-tools, and external service API keys/OAuth tokens, follow these exact commands (with administrator permission where needed) to unlock the remaining blocked deliverables:

---

## 1. Install Docker Desktop + WSL2 (Unlocks `BLK-002`: Compose, Redis, Nginx, Prometheus, Grafana)
```powershell
wsl --install
winget install -e --id Docker.DockerDesktop
```
Reboot once Docker Desktop finishes installing, start Docker Desktop, then run:
```powershell
cd d:\clinicO
Copy-Item .env.example .env
# Edit .env with non-demo random secrets before starting
docker compose up -d --build
```

## 2. Optional Native Redis / Memurai (Local Non-Docker BullMQ & Socket Adapter Testing)
```powershell
# Either run Redis via Docker:
docker run -d --name scos-redis -p 6379:6379 redis:7-alpine
# Then verify server against live Redis:
cd d:\clinicO
$env:REDIS_URL = 'redis://127.0.0.1:6379'
$env:DATABASE_URL = 'postgresql://scos_app:ScosAppUser2026!@127.0.0.1:5433/smartclinicos_test'
node --test tests/pg_rls_and_integrations.test.mjs
```

## 3. Install Flutter SDK + OpenJDK 17 + Android Build Tools (Unlocks `BLK-001` & `BLK-009`)
*(Host currently has only `C:\Program Files (x86)\Android\android-sdk\cmdline-tools\latest` and `platforms\android-36`.)*
```powershell
winget install -e --id EclipseAdoptium.Temurin.17.JDK
winget install -e --id Google.Flutter
# Accept licenses and install missing build-tools / platform-tools / emulator:
& 'C:\Program Files (x86)\Android\android-sdk\cmdline-tools\latest\bin\sdkmanager.bat' --licenses
& 'C:\Program Files (x86)\Android\android-sdk\cmdline-tools\latest\bin\sdkmanager.bat' "platform-tools" "build-tools;35.0.0" "emulator" "system-images;android-35;google_apis;x86_64"
flutter doctor -v

# Update token storage from shared_preferences to flutter_secure_storage, then build & test:
cd d:\clinicO\patient_app
flutter pub get
flutter analyze
flutter test
flutter build apk --release
flutter build appbundle --release
```

## 4. Reconnect Google Stitch MCP (`BLK-010`)
- `StitchMCP` currently fails with `mcp-remote: Incompatible auth server: does not support dynamic client registration`.
- Re-authenticate / reconfigure the Stitch MCP plugin credentials in Antigravity Plugin Manager (or upload static mockup PNGs) before running external reference comparison.

## 5. Supply External Integration Credentials (`BLK-003`–`BLK-008`)
Set valid sandbox/production environment variables in `d:\clinicO\server\.env` (with `NODE_ENV=production`, `IS_DEMO_ENV=false`, `PRODUCTION_REQUIRE_ESIGN=true` for staging/prod):
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `GOOGLE_MAPS_API_KEY`
- `ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET`
- `SMS_GATEWAY_API_KEY`, `WHATSAPP_API_TOKEN`, `FCM_SERVICE_ACCOUNT_JSON`
- `TURN_SERVER_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`
- `AADHAAR_ESIGN_PROVIDER` (licensed CCA India ESP)
