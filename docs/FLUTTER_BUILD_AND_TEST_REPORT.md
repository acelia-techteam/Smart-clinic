# SMART CLINIC OS — FLUTTER MOBILE HARDENING, BUILD & TEST REPORT (`patient_app/`)

**Execution Status:** **`BLOCKED BY EXTERNAL DEPENDENCY`** (`BLK-001`)  
*(All code-level security, refresh-rotation, WebSocket auth, compilation bug fixes, offline retry guards, widget tests, and integration tests inside `patient_app/` are now implemented cleanly; execution of `flutter doctor -v`, `flutter pub get`, `flutter analyze`, `flutter test`, Android emulator/device testing, and `.apk`/`.aab` compilation remains blocked locally until Flutter SDK, Java 17, and Android build-tools/platform-tools are installed with Administrator permissions).*

---

## 1. Host Toolchain Inspection (`2026-12-06`)
- `flutter`, `dart`, `java`, `javac`, `adb`: **Not installed**
- `C:\Program Files (x86)\Android\android-sdk`: Contains read-only `cmdline-tools\latest` and `platforms\android-36` (`BUILTIN\Users: RX`); lacks write permission (`IS_ADMIN=False`), `platform-tools`, `build-tools`, and `emulator`.
- `C:\` free space: `25.01 GB` | `D:\` free space: `160.19 GB` -> Install target in [scripts/setup_toolchains.ps1](file:///d:/clinicO/scripts/setup_toolchains.ps1) redirects Android SDK & Flutter cleanly onto `D:\`.

---

## 2. Mobile Security & Engineering Defects Fixed in `patient_app/`

| File | Vulnerability / Defect Remediated | Implementation Detail |
|---|---|---|
| [pubspec.yaml](file:///d:/clinicO/patient_app/pubspec.yaml) | Token storage used plaintext `shared_preferences`; lacked `integration_test` SDK harness | Added `flutter_secure_storage: ^9.2.2` and `integration_test` |
| [api_client.dart](file:///d:/clinicO/patient_app/lib/services/api_client.dart) | Plaintext `SharedPreferences` tokens (`BLK-009`), no refresh token rotation, unauthenticated Socket.IO handshake | Implemented `FlutterSecureTokenStore` (Android `encryptedSharedPreferences: true` + iOS Keychain), `MemoryTokenStore` test adapter, `saveTokens(accessToken, refreshToken)`, single-flight `401` `/auth/refresh` rotation, `logout()` remote revocation + full storage wipe, `NetworkOfflineException` timeouts, FCM device token call, and `'auth': {'token': accessToken}` on Socket.IO handshake |
| [app_theme.dart](file:///d:/clinicO/patient_app/lib/theme/app_theme.dart) & [extra_screens.dart](file:///d:/clinicO/patient_app/lib/screens/extra_screens.dart) | Compile errors (`AppColors.primary`, `AppColors.textSecondary` missing) & `TextEditingController` allocated inside `build()` | Fixed missing color tokens, persisted & disposed `_purposeCtrl` cleanly |
| [core_screens.dart](file:///d:/clinicO/patient_app/lib/screens/core_screens.dart) | Hardcoded demo credentials outside `DEMO_MODE`; lacked Patient Registration, DPDP checkbox, Doctor/Home-Care booking calls, and offline error retry UI | Gated demo inputs behind `bool.fromEnvironment('DEMO_MODE')`, added Registration tab with mandatory DPDP Act 2023 checkbox, interactive Doctor & Home-Care booking calls (`POST /patient/book-slot`, `POST /marketplace/bookings`), and `_ErrorRetryCard` |
| [widget_test.dart](file:///d:/clinicO/patient_app/test/widget_test.dart) & [patient_journey_test.dart](file:///d:/clinicO/patient_app/integration_test/patient_journey_test.dart) | Single basic widget smoke test only | Added `MockClient` tests proving secure token persistence, `401` single-flight refresh rotation & logout cleanup, DPDP consent block, plus 15-stage end-to-end integration journey script (`10.0.2.2:5050` emulator / `adb reverse tcp:5050` device ready) |
