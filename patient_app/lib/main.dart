import 'package:flutter/material.dart';
import 'services/api_client.dart';
import 'services/notification_service.dart';
import 'theme/app_theme.dart';
import 'screens/core_screens.dart';
import 'screens/main_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = ApiClient();
  await api.restoreToken();
  final notifications = NotificationService();
  await notifications.initialize().catchError((_) {});
  runApp(SmartClinicPatientApp(api: api));
}

class SmartClinicPatientApp extends StatefulWidget {
  final ApiClient api;
  const SmartClinicPatientApp({super.key, required this.api});

  @override
  State<SmartClinicPatientApp> createState() => _SmartClinicPatientAppState();
}

class _SmartClinicPatientAppState extends State<SmartClinicPatientApp> {
  ThemeMode _themeMode = ThemeMode.light;
  String _locale = 'en';

  @override
  Widget build(BuildContext context) {
    widget.api.onSessionExpired = () {
      if (mounted) setState(() {});
    };
    return MaterialApp(
      title: 'Smart Clinic OS',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: _themeMode,
      home: widget.api.accessToken == null
          ? SplashWelcomeScreen(
              api: widget.api,
              onAuthenticated: () => setState(() {}),
            )
          : PatientMainShell(
              api: widget.api,
              locale: _locale,
              onToggleLocale: () => setState(() {
                _locale = _locale == 'en' ? 'hi' : 'en';
              }),
              onToggleTheme: () => setState(() {
                _themeMode = _themeMode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
              }),
              onLogout: () async {
                await widget.api.logout();
                if (mounted) setState(() {});
              },
            ),
    );
  }
}
