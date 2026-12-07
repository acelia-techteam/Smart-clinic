import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:smart_clinic_patient_app/main.dart';
import 'package:smart_clinic_patient_app/screens/core_screens.dart';
import 'package:smart_clinic_patient_app/screens/extra_screens.dart';
import 'package:smart_clinic_patient_app/services/api_client.dart';
import 'package:smart_clinic_patient_app/theme/app_theme.dart';

Widget _wrapTestApp(Widget child) => MaterialApp(theme: AppTheme.light(), home: child);

http.Response _jsonRes(dynamic body, [int statusCode = 200]) => http.Response(
      jsonEncode(body),
      statusCode,
      headers: const {'content-type': 'application/json; charset=utf-8'},
    );

void main() {
  testWidgets('Smart Clinic OS patient login and registration renders DPDP gate cleanly', (WidgetTester tester) async {
    final store = MemoryTokenStore();
    final api = ApiClient(tokenStore: store);
    await tester.pumpWidget(SmartClinicPatientApp(api: api));
    await tester.pumpAndSettle();

    expect(find.text('Smart Clinic OS'), findsWidgets);
    expect(find.byType(TextField), findsWidgets);

    await tester.tap(find.text('New Patient Register'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Register & Continue'));
    await tester.pumpAndSettle();
    expect(find.textContaining('DPDP Act 2023'), findsWidgets);
  });

  test('Secure token storage persists, rotates on 401 across GET/PUT/DELETE, and wipes on logout', () async {
    final store = MemoryTokenStore();
    int callNum = 0;
    bool loggedOutRemote = false;
    bool putCalled = false;
    bool deleteCalled = false;

    final mockClient = MockClient((req) async {
      callNum += 1;
      if (req.url.path.endsWith('/patient/queue-ticket') && callNum == 1) {
        return http.Response(jsonEncode({'success': false, 'error': {'message': 'Expired'}}), 401);
      }
      if (req.url.path.endsWith('/auth/refresh')) {
        return http.Response(
          jsonEncode({
            'success': true,
            'data': {'access_token': 'acc_rotated_2', 'refresh_token': 'ref_rotated_2'},
          }),
          200,
        );
      }
      if (req.url.path.endsWith('/patient/queue-ticket') && callNum > 1) {
        return http.Response(jsonEncode({'success': true, 'data': {'token_number': 'A004'}}), 200);
      }
      if (req.url.path.endsWith('/patient/notifications/preferences') && req.method == 'PUT') {
        putCalled = true;
        return http.Response(jsonEncode({'success': true, 'data': {'updated': true}}), 200);
      }
      if (req.url.path.endsWith('/sharing/share/sh_1') && req.method == 'DELETE') {
        deleteCalled = true;
        return http.Response(jsonEncode({'success': true, 'data': {'revoked': true}}), 200);
      }
      if (req.url.path.endsWith('/auth/logout')) {
        loggedOutRemote = true;
        return http.Response(jsonEncode({'success': true, 'data': {'logged_out': true}}), 200);
      }
      return http.Response('{}', 404);
    });

    final api = ApiClient(tokenStore: store, httpClient: mockClient);
    await api.saveTokens(accessToken: 'acc_initial', refreshToken: 'ref_initial');
    expect(await store.read('scos_access_token'), 'acc_initial');

    final ticket = await api.get('/patient/queue-ticket');
    expect(ticket['token_number'], 'A004');
    expect(api.accessToken, 'acc_rotated_2');
    expect(await store.read('scos_refresh_token'), 'ref_rotated_2');

    await api.put('/patient/notifications/preferences', {'push_opt_in': false});
    await api.delete('/sharing/share/sh_1');
    expect(putCalled, true);
    expect(deleteCalled, true);

    await api.logout();
    expect(loggedOutRemote, true);
    expect(api.accessToken, null);
    expect(await store.read('scos_access_token'), null);
    expect(await store.read('scos_refresh_token'), null);
  });

  testWidgets('HomeCareMarketplaceScreen renders backend base_price and Scheduled Visits OTP', (WidgetTester tester) async {
    final mockClient = MockClient((req) async {
      if (req.url.path.endsWith('/marketplace/services')) {
        return http.Response(
          jsonEncode({
            'success': true,
            'data': [
              {
                'code': 'HOME_CBC',
                'name': 'Home Blood Sample Collection',
                'category_name': 'Diagnostics',
                'base_price': 499,
                'duration_minutes': 30,
              }
            ],
          }),
          200,
        );
      }
      if (req.url.path.endsWith('/marketplace/bookings')) {
        return http.Response(
          jsonEncode({
            'success': true,
            'data': [
              {
                'id': 'hb_1',
                'booking_ref': 'HC-2026-01',
                'service_name': 'Home Blood Sample Collection',
                'scheduled_date': '2026-12-08',
                'scheduled_time': '09:00',
                'status': 'CONFIRMED',
                'total_payable': 499,
                'arrival_otp': '4829',
              }
            ],
          }),
          200,
        );
      }
      return http.Response('{}', 404);
    });

    final api = ApiClient(tokenStore: MemoryTokenStore(), httpClient: mockClient);
    await api.saveTokens(accessToken: 'tok_demo');
    await tester.pumpWidget(_wrapTestApp(HomeCareMarketplaceScreen(api: api)));
    await tester.pumpAndSettle();

    expect(find.textContaining('Base ₹499'), findsOneWidget);
    await tester.tap(find.text('Scheduled Visits'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Arrival OTP: 4829'), findsOneWidget);
  });

  testWidgets('LiveQueueTrackerScreen keeps location consent OFF by default and renders fallback badge', (WidgetTester tester) async {
    final requestedUrls = <String>[];
    final mockClient = MockClient((req) async {
      requestedUrls.add(req.url.toString());
      if (req.url.path.endsWith('/patient/queue-ticket')) {
        return http.Response(
          jsonEncode({
            'success': true,
            'data': {
              'appointment_id': 'apt_1',
              'token_number': 'A007',
              'active_token': 'A005',
              'patients_ahead': 2,
              'estimated_wait_range': '15-20 mins',
              'confidence': 'HIGH',
              'doctor_name': 'Dr. Sunita Rao',
              'clinic_name': 'CarePlus Clinic',
              'queue_progress_pct': 60,
              'is_paused': false,
              'doctor_delay_minutes': 0,
            },
          }),
          200,
        );
      }
      if (req.url.path.contains('/patient/traffic/departure-recommendation/apt_1')) {
        final consentTrue = req.url.queryParameters['location_consent'] == 'true';
        return http.Response(
          jsonEncode({
            'success': true,
            'data': {
              'status_code': 'PREPARE_TO_LEAVE',
              'recommended_departure_time': '2026-12-07T11:20:00Z',
              'route': {
                'source': consentTrue ? 'GOOGLE_ROUTES_API' : 'HAVERSINE_FALLBACK',
                'duration_minutes': 18,
                'distance_km': 4.2,
              },
            },
          }),
          200,
        );
      }
      return http.Response('{}', 404);
    });

    final api = ApiClient(tokenStore: MemoryTokenStore(), httpClient: mockClient);
    await api.saveTokens(accessToken: 'tok_demo');
    await tester.pumpWidget(_wrapTestApp(Scaffold(body: LiveQueueTrackerScreen(api: api))));
    await tester.pumpAndSettle();

    expect(find.text('Token A007'), findsOneWidget);
    expect(find.text('TRAFFIC ESTIMATE FALLBACK'), findsOneWidget);
    expect(requestedUrls.any((u) => u.contains('location_consent=false')), true);

    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(find.text('GOOGLE ROUTES LIVE'), findsOneWidget);
    expect(requestedUrls.any((u) => u.contains('location_consent=true')), true);
  });

  testWidgets('FamilyProfilesScreen enforces DPDP guardian consent for minor (<18) dependents', (WidgetTester tester) async {
    final mockClient = MockClient((req) async {
      if (req.url.path.endsWith('/patient/dependents') && req.method == 'GET') {
        return http.Response(jsonEncode({'success': true, 'data': []}), 200);
      }
      return http.Response('{}', 404);
    });

    final api = ApiClient(tokenStore: MemoryTokenStore(), httpClient: mockClient);
    await api.saveTokens(accessToken: 'tok_demo');
    await tester.pumpWidget(_wrapTestApp(FamilyProfilesScreen(api: api)));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Add Member'));
    await tester.pumpAndSettle();
    expect(find.textContaining('DPDP Act 2023 Minor Rule (<18 yrs)'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextField, 'Full Name'), 'Aarav Sharma');
    await tester.tap(find.text('Save Member'));
    await tester.pumpAndSettle();
    expect(find.textContaining('guardian consent is required'), findsOneWidget);
  });

  testWidgets('DpdpConsentSettingsScreen and AiAssistantScreen enforce privacy & zero-diagnosis UX', (WidgetTester tester) async {
    bool erased = false;
    final mockClient = MockClient((req) async {
      if (req.url.path.endsWith('/patient/account') && req.method == 'DELETE') {
        return http.Response(jsonEncode({'success': true, 'data': {'erased': true}}), 200);
      }
      if (req.url.path.endsWith('/ai/assistant/query')) {
        return http.Response(
          jsonEncode({'success': true, 'data': {'is_emergency': false, 'response': 'Drink fluids and book OP consult.'}}),
          200,
        );
      }
      return http.Response('{}', 404);
    });

    final api = ApiClient(tokenStore: MemoryTokenStore(), httpClient: mockClient);
    await api.saveTokens(accessToken: 'tok_demo', refreshToken: 'ref_demo');

    await tester.pumpWidget(_wrapTestApp(AiAssistantScreen(api: api)));
    await tester.pumpAndSettle();
    expect(find.textContaining('ZERO AUTONOMOUS DIAGNOSIS'), findsOneWidget);

    await tester.pumpWidget(_wrapTestApp(DpdpConsentSettingsScreen(api: api, onAccountErased: () => erased = true)));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.textContaining('Delete My Account'));
    await tester.tap(find.textContaining('Delete My Account'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete Permanently'));
    await tester.pumpAndSettle();
    expect(erased, true);
    expect(api.accessToken, null);
  });

  testWidgets('SmartClinicPatientApp toggles EN / Hindi navigation labels cleanly', (WidgetTester tester) async {
    final mockClient = MockClient((req) async {
      if (req.url.path.endsWith('/patient/queue-ticket')) {
        return _jsonRes({'success': true, 'data': null});
      }
      return _jsonRes({'success': true, 'data': []});
    });

    final api = ApiClient(tokenStore: MemoryTokenStore(), httpClient: mockClient);
    await api.saveTokens(accessToken: 'tok_demo');
    await tester.pumpWidget(SmartClinicPatientApp(api: api));
    await tester.pumpAndSettle();

    expect(find.text('Home'), findsOneWidget);
    await tester.tap(find.text('Profile'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Language / भाषा'));
    await tester.tap(find.text('Language / भाषा'));
    await tester.pumpAndSettle();
    expect(find.text('प्रोफ़ाइल'), findsOneWidget);
  });
}
