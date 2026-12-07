# PHASE 5 — FLUTTER APPLICATION ARCHITECTURE

## 1. Architecture Pattern
The Patient Mobile Application (`d:\clinicO\patient_app`) uses a modular feature-first architecture with dependency-injected services (`ApiClient`, `NotificationService`) passed across `SplashWelcomeScreen`, `PatientMainShell`, and sub-routes, paired with pure Dart bilingual localization (`AppStrings` supporting English `en` and Hindi `hi`).

## 2. Directory Structure
```text
patient_app/
├── pubspec.yaml                                      # Flutter 3.24+ / Dart >=3.4.0 dependencies
├── android/
│   ├── settings.gradle.kts                           # Flutter Gradle plugin loader (AGP 8.6.0, Kotlin 2.0.21)
│   ├── build.gradle.kts
│   ├── gradle.properties
│   ├── key.properties.example
│   └── app/
│       ├── build.gradle.kts                          # in.smartclinicos.patient, compileSdk 34, minSdk 24
│       ├── proguard-rules.pro                        # R8 keep rules for OkHttp / Flutter / Gson
│       └── src/
│           ├── main/AndroidManifest.xml              # Least-privilege permissions + HTTPS-only networkSecurityConfig
│           ├── main/res/xml/network_security_config.xml
│           ├── main/kotlin/in/smartclinicos/patient/MainActivity.kt
│           └── debug/AndroidManifest.xml             # Debug-only cleartext override for 10.0.2.2/localhost
├── ios/Runner/Info.plist                             # Camera, Microphone, Location, remote-notification explanations
├── test/widget_test.dart                             # Widget & MockClient contract suite
├── integration_test/patient_journey_test.dart        # End-to-end Android emulator journey
└── lib/
    ├── main.dart                                     # Bootstrap, secure token restore, theme & EN/HI locale state
    ├── l10n/app_strings.dart                         # Bilingual EN / HI copy lookup table
    ├── theme/app_theme.dart                          # Material 3 Emerald (#00875F) & Mint (#BCEEDB) design tokens
    ├── services/
    │   ├── api_client.dart                           # FlutterSecureStorage JWT persistence, single-flight 401 refresh, GET/POST/PUT/DELETE, Socket.IO
    │   └── notification_service.dart                 # Android notification channels (queue_alerts, appointment_reminders)
    └── screens/
        ├── main_shell.dart                           # 5-tab Material 3 NavigationBar
        ├── core_screens.dart                         # Auth, Home, Doctor Discovery & Slots, Appointments, Live Queue & Traffic, Prescriptions/EHR, Family Dependents, Home Care Marketplace, AI Triage, Profile
        └── extra_screens.dart                        # DPDP Share Links + Revocation, Teleconsult Waiting Room, QR Check-In, Notification Center, DPDP Export & Account Erasure
```

## 3. Core Visual & UX Design Alignment
- **Approved Design Palette (`lib/theme/app_theme.dart`):** Primary Emerald `#00875F`, Dark Emerald `#006B4E`, Mint `#BCEEDB`, Soft Mint `#E6F5ED`, Background `#F5F9F7`, Surface `#FFFFFF`, Border `#E4ECE8`, Pill `StadiumBorder()` primary buttons, and 18px rounded cards.
- **Safety & Privacy UX Guardrails:**
  - `LiveQueueTrackerScreen` keeps `location_consent` **OFF by default**, querying `/patient/traffic/departure-recommendation/:id?location_consent=false` until the patient explicitly opts in, and visually separates `GOOGLE ROUTES LIVE` from `TRAFFIC ESTIMATE FALLBACK`.
  - `AiAssistantScreen` shows a prominent **ZERO AUTONOMOUS DIAGNOSIS** card plus immediate `112 / 108` red-flag escalation guidance.
  - `FamilyProfilesScreen` automatically enforces verifiable parental/guardian consent and guardian name input whenever a dependent's DOB calculates age `< 18` years (DPDP Act 2023).
