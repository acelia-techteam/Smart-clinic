# PHASE 5 — MOBILE APPLICATION SECURITY REVIEW

## 1. Security Controls Verified in Source Code
- **Encrypted Credential Storage (`MOB-SEC-01` — Remediated):** `ApiClient` stores `scos_access_token` and `scos_refresh_token` exclusively in `FlutterSecureTokenStore` backed by `flutter_secure_storage: ^9.2.2` (`AndroidOptions(encryptedSharedPreferences: true)` / iOS Keychain), executes single-flight `POST /auth/refresh` rotation on HTTP `401`, and performs remote + local token erasure in `logout()`.
- **Cleartext & Backup Prevention (`android/`):** Release `AndroidManifest.xml` enforces `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`. `res/xml/network_security_config.xml` explicitly restricts HTTP cleartext traffic exclusively to loopback emulator/ADB development addresses (`10.0.2.2`, `127.0.0.1`, `localhost`).
- **Least-Privilege Device Permissions:**
  - Android declares only `INTERNET`, `CAMERA`, `RECORD_AUDIO`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`.
  - iOS `Info.plist` declares only `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSLocationWhenInUseUsageDescription`, and `remote-notification`.
- **DPDP Act 2023 Data Minimization & Masking:**
  - `LiveQueueTrackerScreen` defaults `location_consent` to `false` until explicit patient opt-in.
  - `FamilyProfilesScreen` blocks under-18 dependent creation unless verifiable parental/guardian consent is checked and guardian identity is supplied.
  - `TeleconsultWaitingRoomScreen` masks `participant_token` values on screen (`substring(0, 8)...`).
  - `DpdpConsentSettingsScreen` provides JSON data portability (`GET /patient/account/export`) and confirmed account anonymization/erasure (`DELETE /patient/account`).
- **Zero Embedded Secrets:** `google-services.json`, Android release `.jks` keystores, `key.properties`, and FCM keys are excluded from version control (`.gitignore` / `.example` template only).

## 2. Risk Register & Remaining Production Hardening
| Risk ID | Finding | Severity | Current Status |
|---|---|---|---|
| MOB-SEC-01 | JWT storage & `401` session lifecycle | Medium | **Code Remediated (`BLK-009`)** across `GET`/`POST`/`PUT`/`DELETE` in `api_client.dart` + `MockClient` tests; on-device Android Keystore verification pending `BLK-001`. |
| MOB-SEC-02 | Local loopback URL defaults (`10.0.2.2:5050`) | Low (Dev Only) | Override cleanly with `--dart-define=API_BASE_URL=https://...` in release CI/CD builds; release manifest blocks arbitrary HTTP cleartext. |
| MOB-SEC-03 | Transport Certificate Pinning | Low | Standard system TLS CA validation via `http.Client`; add SPKI certificate pinning prior to high-assurance production scale. |
| MOB-SEC-04 | Signed Prescription PDF Auth | Informational | `HealthRecordsScreen` verifies prescription checksums via `GET /discovery/verify-rx/:token` cleanly without leaking Bearer tokens in external browser query strings. |
