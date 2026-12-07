# PHASE 5 — PUSH NOTIFICATIONS & FIREBASE SETUP GUIDE

## 1. Notification Architecture
Smart Clinic OS combines three delivery layers:
1. **In-App Realtime Socket.IO (`ApiClient.connectQueueSocket`):** Subscribes to `join:clinic` (`{ clinicId, doctorId }`) using JWT auth and immediately refreshes queue position and traffic ETA when `queue:updated` arrives.
2. **Local Android Notifications (`NotificationService`):** Uses `flutter_local_notifications: ^17.2.2` to create Android O+ channels on startup and surface heads-up queue turn notifications even without external FCM credentials.
3. **Remote Firebase Cloud Messaging (`firebase_core: ^3.4.0`, `firebase_messaging: ^15.1.0`):** Declared in `patient_app/pubspec.yaml` and synced with `POST /api/v1/notifications/devices` (`ApiClient.registerFcmToken`), with safe startup fallback (`catchError((_) {})` in `main.dart`) when `google-services.json` is not provisioned yet (`BLK-005`).

## 2. Configured Android Notification Channels
Declared in `lib/services/notification_service.dart` and wired to `AndroidManifest.xml` (`com.google.firebase.messaging.default_notification_channel_id` = `queue_alerts`):

| Channel ID | Name | Importance | Purpose |
|---|---|---|---|
| `queue_alerts` | Queue Alerts | `Importance.max` | Urgent token `CALLED`, smart leave-now advisories, doctor delay / pause alerts |
| `appointment_reminders` | Appointment Reminders | `Importance.defaultImportance` | 24-hour and 2-hour consultation reminders |

## 3. Reconciled Android Firebase Provisioning Checklist
*(Supersedes early archive package ID `com.smartclinicos.patient_app`)*:
1. Register Android application package **`in.smartclinicos.patient`** in Firebase Console.
2. Download authorized `google-services.json` into `d:\clinicO\patient_app\android\app\google-services.json` (**never** commit secrets or synthetic config to VCS).
3. Uncomment the `com.google.gms.google-services` plugin lines prepared in `android/settings.gradle.kts` and `android/app/build.gradle.kts`.
4. Supply Firebase Admin SDK credentials (`FCM_SERVER_KEY` or `GOOGLE_APPLICATION_CREDENTIALS`) to the backend notification worker so `/api/v1/notifications/devices` deliveries send via FCM (`BLK-005`).
5. Manage per-patient opt-ins (`whatsapp_opt_in`, `sms_opt_in`, `push_opt_in`) in `NotificationsCenterScreen` via `GET/PUT /api/v1/patient/notifications/preferences`.
