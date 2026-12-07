# PHASE 5 — ANDROID & FLUTTER SETUP GUIDE (SMART CLINIC OS)

## 1. Environment & Toolchain Status
- **Target Framework:** Flutter (`Dart SDK >=3.4.0 <4.0.0`, Material 3)
- **App Package ID:** `in.smartclinicos.patient` (`d:\clinicO\patient_app\android`)
- **Current Host Check:**
  - Read-only Android SDK artifacts detected at `C:\Program Files (x86)\Android\android-sdk\` (`cmdline-tools\latest`, `platforms\android-36`).
  - `flutter`, `dart`, `java`, `adb`, Android `platform-tools`, and build-tools are **not installed** on this non-admin Windows workstation (`IS_ADMIN=False`).
  - Accordingly, the complete Android Gradle Kotlin DSL scaffold, ProGuard config, network security XML, Dart code, and widget/integration tests are implemented on disk, while native compilation (`flutter analyze`, `flutter test`, `.apk`/`.aab`) and emulator runs remain **`BLOCKED BY EXTERNAL DEPENDENCY` (`BLK-001`)**.

## 2. Scaffolded Native Android Configuration (`patient_app/android/`)
- **Package & ID:** `namespace = "in.smartclinicos.patient"`, `applicationId = "in.smartclinicos.patient"`.
- **SDK Targets:** `compileSdk = 34`, `minSdk = 24` (required by `flutter_secure_storage` / AES-GCM Keystore), `targetSdk = 34`.
- **Toolchain Versions:** Android Gradle Plugin `8.6.0`, Kotlin `2.0.21`, Java `17`, `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.2")`.
- **Network Security:** Release `src/main/AndroidManifest.xml` enforces `android:usesCleartextTraffic="false"` and `android:allowBackup="false"`, paired with `res/xml/network_security_config.xml` permitting HTTP only on loopback development hosts (`10.0.2.2`, `127.0.0.1`, `localhost`). Debug flavor overrides cleartext cleanly via `src/debug/AndroidManifest.xml`.

## 3. Isolated Backend Endpoint Configuration
- Do **not** bind to reserved host port `5000`. Smart Clinic OS API runs isolated on port **`5050`**, Web on **`3050`**, and PostgreSQL `18.6` on **`5433`**.
- Defaults in `patient_app/lib/services/api_client.dart`:
  - `API_BASE_URL` = `http://10.0.2.2:5050/api/v1`
  - `SOCKET_URL` = `http://10.0.2.2:5050`
- For USB physical device testing over ADB:
  ```bash
  adb reverse tcp:5050 tcp:5050
  flutter run --dart-define=DEMO_MODE=true --dart-define=API_BASE_URL=http://127.0.0.1:5050/api/v1 --dart-define=SOCKET_URL=http://127.0.0.1:5050
  ```

## 4. Verified Dependency Manifest (`pubspec.yaml`)
- `http: ^1.2.2` — REST API client with timeouts & offline error normalization
- `socket_io_client: ^2.0.3+1` — Real-time OPD queue channel (`join:clinic` / `queue:updated`)
- `flutter_secure_storage: ^9.2.2` — Encrypted Keystore (`AndroidOptions(encryptedSharedPreferences: true)`) / iOS Keychain JWT persistence (`MOB-SEC-01` remediated)
- `shared_preferences: ^2.3.2` — Non-sensitive UI preference storage support
- `flutter_local_notifications: ^17.2.2` — Android `queue_alerts` and `appointment_reminders` channels
- `firebase_core: ^3.4.0` & `firebase_messaging: ^15.1.0` — Remote FCM push transport
- `url_launcher: ^6.3.0` — External Google Maps route launch
