import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../services/api_client.dart';
import 'core_screens.dart';

class PatientMainShell extends StatefulWidget {
  final ApiClient api;
  final VoidCallback onToggleTheme;
  final VoidCallback onLogout;
  final String locale;
  final VoidCallback? onToggleLocale;

  const PatientMainShell({
    super.key,
    required this.api,
    required this.onToggleTheme,
    required this.onLogout,
    this.locale = 'en',
    this.onToggleLocale,
  });

  @override
  State<PatientMainShell> createState() => _PatientMainShellState();
}

class _PatientMainShellState extends State<PatientMainShell> {
  int _selectedIndex = 0;

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    final screens = [
      PatientHomeScreen(api: widget.api, locale: l, onOpenQueue: () => setState(() => _selectedIndex = 2)),
      AppointmentsScreen(api: widget.api, locale: l),
      LiveQueueTrackerScreen(api: widget.api, locale: l),
      HealthRecordsScreen(api: widget.api, locale: l),
      ProfileSettingsScreen(
        api: widget.api,
        locale: l,
        onToggleLocale: widget.onToggleLocale,
        onToggleTheme: widget.onToggleTheme,
        onLogout: widget.onLogout,
      ),
    ];

    return Scaffold(
      body: SafeArea(child: screens[_selectedIndex]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (idx) => setState(() => _selectedIndex = idx),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: AppStrings.t(l, 'navHome')),
          NavigationDestination(icon: const Icon(Icons.calendar_month_outlined), selectedIcon: const Icon(Icons.calendar_month), label: AppStrings.t(l, 'navVisits')),
          NavigationDestination(icon: const Icon(Icons.radar), selectedIcon: const Icon(Icons.radar), label: AppStrings.t(l, 'navQueue')),
          NavigationDestination(icon: const Icon(Icons.folder_shared_outlined), selectedIcon: const Icon(Icons.folder_shared), label: AppStrings.t(l, 'navRecords')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: AppStrings.t(l, 'navProfile')),
        ],
      ),
    );
  }
}
