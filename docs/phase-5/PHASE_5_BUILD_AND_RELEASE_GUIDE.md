# PHASE 5 — BUILD & PLAY STORE RELEASE GUIDE

## 1. Pre-Release Technical State (Verified on Disk)
- **Encrypted JWT Persistence (`MOB-SEC-01` Complete):** Already uses `flutter_secure_storage: ^9.2.2` (`FlutterSecureTokenStore` with `AndroidOptions(encryptedSharedPreferences: true)` & iOS Keychain) plus single-flight `401` token rotation (`ApiClient`).
- **Release Android Hardening (`patient_app/android/`):**
  - `src/main/AndroidManifest.xml` enforces `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and `android:networkSecurityConfig="@xml/network_security_config"`.
  - `src/debug/AndroidManifest.xml` restricts cleartext traffic cleanly to local development builds.
  - `app/build.gradle.kts` enables R8 code shrinking (`isMinifyEnabled = true`, `isShrinkResources = true`) with `app/proguard-rules.pro` and reads `android/key.properties` when present (see `android/key.properties.example`).

## 2. Mandatory Pre-Store Steps Before Uploading `.aab`
1. Provision Flutter SDK `3.24+`, JDK `17`, and Android SDK build-tools (`BLK-001` — missing on current host).
2. Create release signing keystore and copy `android/key.properties.example` -> `android/key.properties` (**never** commit `.jks`, `.keystore`, or `key.properties` to source control).
3. Place authorized `android/app/google-services.json` from Firebase Console for `in.smartclinicos.patient` (`BLK-005`) and uncomment the `com.google.gms.google-services` plugin lines in `android/settings.gradle.kts` and `android/app/build.gradle.kts`.
4. Supply HTTPS production endpoints via `--dart-define`:
   ```bash
   cd patient_app
   flutter pub get
   flutter analyze
   flutter test
   flutter build appbundle --release \
     --dart-define=API_BASE_URL=https://api.smartclinicos.in/api/v1 \
     --dart-define=SOCKET_URL=https://api.smartclinicos.in
   ```
5. Complete Google Play Data Safety & DPDP Act 2023 declarations (encrypted transit, encrypted on-device tokens, patient-initiated export & account deletion implemented via `DpdpConsentSettingsScreen`).
