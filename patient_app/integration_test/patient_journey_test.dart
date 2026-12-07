import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:smart_clinic_patient_app/main.dart';
import 'package:smart_clinic_patient_app/services/api_client.dart';

/// End-to-End Flutter Patient Integration Journey
/// Requires live API running on http://10.0.2.2:5050/api/v1 (emulator) or `adb reverse tcp:5050 tcp:5050`:
///   flutter test integration_test/patient_journey_test.dart --dart-define=DEMO_MODE=true --dart-define=API_BASE_URL=http://127.0.0.1:5050/api/v1
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Complete patient journey: OTP -> Home -> Visits -> Queue -> Records -> Profile -> Locale -> Logout',
      (WidgetTester tester) async {
    final api = ApiClient(tokenStore: MemoryTokenStore());
    await tester.pumpWidget(SmartClinicPatientApp(api: api));
    await tester.pumpAndSettle();

    // 1. Login / OTP Verification (Sandbox demo mode)
    await tester.tap(find.text('Request 6-Digit OTP'));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    await tester.tap(find.text('Verify & Sign In'));
    await tester.pumpAndSettle(const Duration(seconds: 2));

    // 2. Navigate bottom tabs: Home -> Visits -> Queue -> Records -> Profile
    expect(find.text('Smart Clinic OS'), findsWidgets);
    await tester.tap(find.text('Visits'));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    await tester.tap(find.text('Queue'));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    await tester.tap(find.text('Records'));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    await tester.tap(find.text('Profile'));
    await tester.pumpAndSettle(const Duration(seconds: 1));

    // 3. Verify EN -> Hindi toggle -> EN toggle works live
    await tester.tap(find.text('Language / भाषा'));
    await tester.pumpAndSettle();
    expect(find.text('प्रोफ़ाइल'), findsOneWidget);
    await tester.tap(find.text('भाषा / Language'));
    await tester.pumpAndSettle();

    // 4. Verify Sign Out wipes tokens cleanly
    await tester.tap(find.text('Sign Out'));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    expect(api.accessToken, null);
    expect(find.text('Request 6-Digit OTP'), findsOneWidget);
  });
}
