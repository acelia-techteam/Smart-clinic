import 'package:flutter/material.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import 'package:url_launcher/url_launcher.dart';
import '../l10n/app_strings.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';
import 'extra_screens.dart';

bool _isTrue(dynamic v) => v == true || v == 1 || v == '1';

String _formatDateIso(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

class _ErrorRetryCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const _ErrorRetryCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Card(
        margin: const EdgeInsets.all(20),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.wifi_off_rounded, size: 36, color: AppColors.warning),
              const SizedBox(height: 10),
              Text(message, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textSecondary)),
              const SizedBox(height: 14),
              ElevatedButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh),
                label: const Text('Retry Connection'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class SplashWelcomeScreen extends StatefulWidget {
  final ApiClient api;
  final VoidCallback onAuthenticated;

  const SplashWelcomeScreen({super.key, required this.api, required this.onAuthenticated});

  @override
  State<SplashWelcomeScreen> createState() => _SplashWelcomeScreenState();
}

class _SplashWelcomeScreenState extends State<SplashWelcomeScreen> {
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController(text: ApiClient.isDemoMode ? '9876543210' : '');
  final _otpCtrl = TextEditingController(text: ApiClient.isDemoMode ? '123456' : '');
  final _passwordCtrl = TextEditingController();
  bool _registerMode = false;
  bool _dpdpConsent = false;
  bool _otpSent = false;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _otpCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    if (_registerMode && !_dpdpConsent) {
      setState(() => _error = 'Please accept the DPDP Act 2023 Privacy Consent before registering.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.api.post('/auth/request-otp', {
        'phone_number': _phoneCtrl.text.trim(),
        'purpose': _registerMode ? 'SIGNUP' : 'LOGIN',
      });
      if (!mounted) return;
      setState(() => _otpSent = true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _verifyOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.post('/auth/verify-otp', {
        'phone_number': _phoneCtrl.text.trim(),
        'otp_code': _otpCtrl.text.trim(),
      });
      await widget.api.saveTokens(
        accessToken: data['access_token'],
        refreshToken: data['refresh_token'],
      );
      widget.onAuthenticated();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _registerPatient() async {
    if (!_dpdpConsent) {
      setState(() => _error = 'Please accept the DPDP Act 2023 Privacy Consent before registering.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.post('/auth/register', {
        'full_name': _nameCtrl.text.trim(),
        'phone_number': _phoneCtrl.text.trim(),
        'password': _passwordCtrl.text,
        'role': 'PATIENT',
        'dpdp_consent': _dpdpConsent,
        'otp_code': _otpCtrl.text.trim(),
      });
      await widget.api.saveTokens(
        accessToken: data['access_token'],
        refreshToken: data['refresh_token'],
      );
      widget.onAuthenticated();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 24),
              const Text('Smart Clinic OS', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: AppColors.darkTeal)),
              const SizedBox(height: 8),
              const Text('Predictable outpatient queues, live traffic departure alerts, and lifetime prescriptions.'),
              const SizedBox(height: 20),
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(value: false, label: Text('OTP Sign In')),
                  ButtonSegment(value: true, label: Text('New Patient Register')),
                ],
                selected: {_registerMode},
                onSelectionChanged: (s) => setState(() {
                  _registerMode = s.first;
                  _otpSent = false;
                  _otpCtrl.text = ApiClient.isDemoMode ? '123456' : '';
                  _error = null;
                }),
              ),
              const SizedBox(height: 20),
              if (_registerMode) ...[
                TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder())),
                const SizedBox(height: 12),
              ],
              TextField(controller: _phoneCtrl, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: '10-Digit Mobile Number', border: OutlineInputBorder())),
              if (_registerMode) ...[
                const SizedBox(height: 12),
                TextField(controller: _passwordCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Create Password (min 8 chars)', border: OutlineInputBorder())),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _dpdpConsent,
                  onChanged: (v) => setState(() => _dpdpConsent = v ?? false),
                  title: const Text('I consent to medical record processing under DPDP Act 2023', style: TextStyle(fontSize: 13)),
                ),
              ],
              if (_otpSent) ...[
                const SizedBox(height: 12),
                TextField(
                  controller: _otpCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: ApiClient.isDemoMode ? '6-Digit OTP (Demo: 123456)' : '6-Digit OTP',
                    border: const OutlineInputBorder(),
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: const TextStyle(color: AppColors.error)),
              ],
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _loading
                    ? null
                    : (_otpSent ? (_registerMode ? _registerPatient : _verifyOtp) : _sendOtp),
                child: Text(
                  _loading
                      ? 'Please wait...'
                      : (_otpSent
                          ? (_registerMode ? 'Verify & Register' : 'Verify & Sign In')
                          : (_registerMode ? 'Register & Continue' : 'Request 6-Digit OTP')),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class PatientHomeScreen extends StatefulWidget {
  final ApiClient api;
  final VoidCallback onOpenQueue;
  final String locale;

  const PatientHomeScreen({
    super.key,
    required this.api,
    required this.onOpenQueue,
    this.locale = 'en',
  });

  @override
  State<PatientHomeScreen> createState() => _PatientHomeScreenState();
}

class _PatientHomeScreenState extends State<PatientHomeScreen> {
  late Future<dynamic> _ticketFuture;

  @override
  void initState() {
    super.initState();
    _ticketFuture = widget.api.get('/patient/queue-ticket');
  }

  void _reload() => setState(() => _ticketFuture = widget.api.get('/patient/queue-ticket'));

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return FutureBuilder<dynamic>(
      future: _ticketFuture,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return _ErrorRetryCard(message: snapshot.error.toString(), onRetry: _reload);
        }
        final ticket = snapshot.data;
        return RefreshIndicator(
          onRefresh: () async => _reload(),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(AppStrings.t(l, 'appTitle'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                  IconButton(
                    tooltip: AppStrings.t(l, 'notificationsTitle'),
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => NotificationsCenterScreen(api: widget.api, locale: l)),
                    ),
                    icon: const Icon(Icons.notifications_outlined, color: AppColors.darkTeal),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (ticket != null)
                Card(
                  color: AppColors.darkTeal,
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('ACTIVE TOKEN ${ticket['token_number']}', style: const TextStyle(color: AppColors.secondaryMint, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 6),
                        Text('${ticket['doctor_name']} • ${ticket['patients_ahead']} ahead', style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 12),
                        ElevatedButton(onPressed: widget.onOpenQueue, child: const Text('Track Smart Departure')),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  _ShortcutChip(
                    label: 'Find Doctors',
                    icon: Icons.medical_services_outlined,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => DoctorDiscoveryScreen(api: widget.api, locale: l))),
                  ),
                  _ShortcutChip(
                    label: 'Home Care',
                    icon: Icons.home_work_outlined,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => HomeCareMarketplaceScreen(api: widget.api, locale: l))),
                  ),
                  _ShortcutChip(
                    label: 'AI Triage',
                    icon: Icons.auto_awesome_outlined,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AiAssistantScreen(api: widget.api, locale: l))),
                  ),
                  _ShortcutChip(
                    label: 'Family',
                    icon: Icons.family_restroom_outlined,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FamilyProfilesScreen(api: widget.api, locale: l))),
                  ),
                  _ShortcutChip(
                    label: 'Teleconsult',
                    icon: Icons.videocam_outlined,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => TeleconsultWaitingRoomScreen(api: widget.api, locale: l))),
                  ),
                  _ShortcutChip(
                    label: 'QR Check-In',
                    icon: Icons.qr_code_scanner,
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => QrSelfCheckInScreen(api: widget.api, locale: l))),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

class _ShortcutChip extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  const _ShortcutChip({required this.label, required this.icon, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        width: 156,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: AppColors.softMintTint, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.borderLight)),
        child: Column(children: [Icon(icon, color: AppColors.darkTeal), const SizedBox(height: 6), Text(label, style: const TextStyle(fontWeight: FontWeight.w600))]),
      ),
    );
  }
}

class LiveQueueTrackerScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const LiveQueueTrackerScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<LiveQueueTrackerScreen> createState() => _LiveQueueTrackerScreenState();
}

class _LiveQueueTrackerScreenState extends State<LiveQueueTrackerScreen> {
  io.Socket? _socket;
  String? _joinedRoomKey;
  bool _socketConnected = false;
  bool _locationConsent = false; // DPDP default OFF until patient opts in
  Map<String, dynamic>? _ticket;
  Map<String, dynamic>? _dep;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _socket?.dispose();
    super.dispose();
  }

  void _ensureSocketConnected(Map<String, dynamic> ticket) {
    final clinicId = (ticket['clinic_id'] ?? '').toString();
    final doctorId = (ticket['doctor_id'] ?? '').toString();
    if (clinicId.isEmpty || doctorId.isEmpty) return;
    final key = '$clinicId:$doctorId';
    if (_joinedRoomKey == key && _socket != null) return;

    _socket?.dispose();
    _joinedRoomKey = key;
    try {
      _socket = widget.api.connectQueueSocket(
        clinicId: clinicId,
        doctorId: doctorId,
        onQueueUpdated: (_) {
          if (mounted) _load(silent: true);
        },
        onConnectionChange: (connected) {
          if (mounted) setState(() => _socketConnected = connected);
        },
      );
    } catch (_) {
      // Fall back cleanly to manual refresh if socket library cannot bind in headless test mode
    }
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final rawTicket = await widget.api.get('/patient/queue-ticket');
      if (rawTicket == null) {
        if (mounted) {
          setState(() {
            _ticket = null;
            _dep = null;
            _loading = false;
          });
        }
        return;
      }
      final ticket = Map<String, dynamic>.from(rawTicket as Map);
      _ensureSocketConnected(ticket);

      final apptId = ticket['appointment_id'];
      Map<String, dynamic>? dep;
      if (apptId != null) {
        final rawDep = await widget.api.get('/patient/traffic/departure-recommendation/$apptId?location_consent=$_locationConsent');
        if (rawDep != null) dep = Map<String, dynamic>.from(rawDep as Map);
      }

      if (mounted) {
        setState(() {
          _ticket = ticket;
          _dep = dep;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return _ErrorRetryCard(message: _error!, onRetry: _load);
    if (_ticket == null) {
      return RefreshIndicator(
        onRefresh: () => _load(),
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: const [Center(child: Text('No active queue token right now.'))],
        ),
      );
    }

    final ticket = _ticket!;
    final dep = _dep;
    final route = (dep?['route'] is Map) ? Map<String, dynamic>.from(dep!['route'] as Map) : null;
    final source = (route?['source'] ?? '').toString();
    final isGoogleLive = source == 'GOOGLE_ROUTES_API';
    final isPaused = _isTrue(ticket['is_paused']);
    final delayMins = (ticket['doctor_delay_minutes'] is num) ? (ticket['doctor_delay_minutes'] as num).toInt() : 0;
    final progressPct = (ticket['queue_progress_pct'] is num) ? ((ticket['queue_progress_pct'] as num).toDouble() / 100.0).clamp(0.0, 1.0) : 0.0;

    return RefreshIndicator(
      onRefresh: () => _load(),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(AppStrings.t(l, 'liveQueue'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              Chip(
                backgroundColor: _socketConnected ? AppColors.softMintTint : AppColors.borderLight,
                avatar: Icon(Icons.circle, size: 10, color: _socketConnected ? AppColors.success : AppColors.warning),
                label: Text(_socketConnected ? 'LIVE SOCKET' : 'SYNC READY', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (isPaused || delayMins > 0)
            Card(
              color: const Color(0xFFFEF3C7),
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                leading: const Icon(Icons.warning_amber_rounded, color: AppColors.warning),
                title: Text(
                  isPaused ? 'Queue Temporarily Paused' : 'Doctor Running $delayMins min Behind Schedule',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text('${ticket['pause_reason'] ?? ticket['delay_reason'] ?? 'Hold departure until session resumes.'}'),
              ),
            ),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Token ${ticket['token_number']}', style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w800, color: AppColors.darkTeal)),
                  const SizedBox(height: 4),
                  Text('${ticket['doctor_name'] ?? ''} · ${ticket['clinic_name'] ?? ''}', style: const TextStyle(color: AppColors.textSecondary)),
                  const SizedBox(height: 10),
                  Text('Now Consulting: ${ticket['active_token'] ?? 'Starting'} • Ahead: ${ticket['patients_ahead'] ?? 0}'),
                  Text('Estimated Wait: ${ticket['estimated_wait_range'] ?? '--'} (${ticket['confidence'] ?? 'MEDIUM'} Confidence)'),
                  const SizedBox(height: 10),
                  LinearProgressIndicator(value: progressPct, minHeight: 8, borderRadius: BorderRadius.circular(4)),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: SwitchListTile(
              title: Text(AppStrings.t(l, 'locationConsentTitle'), style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text(AppStrings.t(l, 'locationConsentSubtitle'), style: const TextStyle(fontSize: 12)),
              value: _locationConsent,
              onChanged: (v) {
                setState(() => _locationConsent = v);
                _load();
              },
            ),
          ),
          const SizedBox(height: 12),
          if (dep != null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(AppStrings.t(l, 'departureAlert'), style: const TextStyle(fontWeight: FontWeight.w700)),
                        Chip(
                          backgroundColor: isGoogleLive ? AppColors.softMintTint : const Color(0xFFFEF3C7),
                          label: Text(
                            AppStrings.t(l, isGoogleLive ? 'googleRoutesLive' : 'trafficFallback'),
                            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: isGoogleLive ? AppColors.darkTeal : AppColors.warning),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text('Advisory Status: ${dep['status_code'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text('Recommended Leave Time: ${dep['recommended_departure_time'] ?? '--'}'),
                    Text('Travel ETA: ${route?['duration_minutes'] ?? '--'} mins (${route?['distance_km'] ?? '--'} km • $source)'),
                    const SizedBox(height: 12),
                    if (route?['maps_url'] != null)
                      ElevatedButton.icon(
                        onPressed: () => launchUrl(Uri.parse(route!['maps_url'].toString())),
                        icon: const Icon(Icons.directions),
                        label: const Text('Open Route in Google Maps'),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class DoctorDiscoveryScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const DoctorDiscoveryScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<DoctorDiscoveryScreen> createState() => _DoctorDiscoveryScreenState();
}

class _DoctorDiscoveryScreenState extends State<DoctorDiscoveryScreen> {
  final _searchCtrl = TextEditingController();
  String _selectedSpecialty = 'All';
  late Future<dynamic> _docsFuture;

  static const _specialties = ['All', 'General Medicine', 'Cardiology', 'Pediatrics', 'Dermatology', 'Orthopedics'];

  @override
  void initState() {
    super.initState();
    _docsFuture = _fetchDoctors();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<dynamic> _fetchDoctors() {
    final params = <String>[];
    if (_searchCtrl.text.trim().isNotEmpty) {
      params.add('search=${Uri.encodeQueryComponent(_searchCtrl.text.trim())}');
    }
    if (_selectedSpecialty != 'All') {
      params.add('specialty=${Uri.encodeQueryComponent(_selectedSpecialty)}');
    }
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    return widget.api.get('/discovery/doctors$qs');
  }

  void _reload() => setState(() => _docsFuture = _fetchDoctors());

  Future<void> _joinLiveQueue(Map<String, dynamic> doc) async {
    try {
      final res = await widget.api.post('/patient/join-live', {
        'clinic_id': doc['clinic_id'],
        'doctor_id': doc['id'],
        'chief_complaint': 'Walk-in mobile live queue check-in',
      });
      if (!mounted) return;
      final token = (res['queue_entry'] as Map?)?['token_number'] ?? 'Assigned';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Joined live queue! Token: $token')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openSlotPicker(Map<String, dynamic> doc) async {
    final today = DateTime.now();
    final dates = [
      today,
      today.add(const Duration(days: 1)),
      today.add(const Duration(days: 2)),
    ];
    String selectedDate = _formatDateIso(dates[1]);
    String? selectedSlot;
    bool isTeleconsult = false;
    final complaintCtrl = TextEditingController(text: 'Outpatient consultation');
    List<dynamic> slots = [];
    bool slotsLoading = true;
    bool initialized = false;

    Future<void> loadSlots(StateSetter setSheetState) async {
      setSheetState(() {
        slotsLoading = true;
        selectedSlot = null;
      });
      try {
        final raw = await widget.api.get('/discovery/slots?doctor_id=${doc['id']}&date=$selectedDate');
        slots = (raw as List?) ?? [];
      } catch (_) {
        slots = [];
      } finally {
        setSheetState(() => slotsLoading = false);
      }
    }

    try {
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setSheetState) {
            if (!initialized) {
              initialized = true;
              Future.microtask(() => loadSlots(setSheetState));
            }
            return Padding(
              padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Book with ${doc['full_name']}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                    Text('${doc['specialty']} • ₹${isTeleconsult ? (doc['teleconsult_fee'] ?? doc['consultation_fee']) : doc['consultation_fee']}',
                        style: const TextStyle(color: AppColors.textSecondary)),
                    const SizedBox(height: 12),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Video Teleconsultation'),
                      value: isTeleconsult,
                      onChanged: (v) => setSheetState(() => isTeleconsult = v),
                    ),
                    const Text('Select Date', style: TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      children: dates.map((d) {
                        final ds = _formatDateIso(d);
                        return ChoiceChip(
                          label: Text(ds),
                          selected: selectedDate == ds,
                          onSelected: (_) {
                            selectedDate = ds;
                            loadSlots(setSheetState);
                          },
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 12),
                    const Text('Select Time Slot', style: TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    if (slotsLoading)
                      const Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator())
                    else if (slots.isEmpty)
                      const Text('No slots published for this date.', style: TextStyle(color: AppColors.textSecondary))
                    else
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: slots.map((raw) {
                          final s = Map<String, dynamic>.from(raw as Map);
                          final avail = _isTrue(s['is_available']);
                          final time = '${s['time']}';
                          return ChoiceChip(
                            label: Text(avail ? time : '$time (${s['reason'] ?? 'Busy'})'),
                            selected: selectedSlot == time,
                            onSelected: avail ? (_) => setSheetState(() => selectedSlot = time) : null,
                          );
                        }).toList(),
                      ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: complaintCtrl,
                      decoration: const InputDecoration(labelText: 'Chief Complaint', border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: selectedSlot == null
                            ? null
                            : () async {
                                try {
                                  final res = await widget.api.post('/patient/book-slot', {
                                    'clinic_id': doc['clinic_id'],
                                    'doctor_id': doc['id'],
                                    'appointment_date': selectedDate,
                                    'appointment_time': selectedSlot,
                                    'is_teleconsultation': isTeleconsult,
                                    'chief_complaint': complaintCtrl.text.trim(),
                                  });
                                  if (!ctx.mounted) return;
                                  Navigator.pop(ctx);
                                  if (!mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text('Confirmed ${res['booking_ref']} • ${isTeleconsult ? 'Teleconsult' : 'In-Clinic'} $selectedSlot')),
                                  );
                                } catch (e) {
                                  if (!mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                                }
                              },
                        child: Text(AppStrings.t(widget.locale, 'bookSlot')),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      );
    } finally {
      complaintCtrl.dispose();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(widget.locale, 'doctorsTitle'))),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
            child: TextField(
              controller: _searchCtrl,
              decoration: InputDecoration(
                hintText: 'Search doctor or clinic',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(icon: const Icon(Icons.arrow_forward), onPressed: _reload),
                border: const OutlineInputBorder(),
              ),
              onSubmitted: (_) => _reload(),
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: _specialties
                  .map((sp) => Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: FilterChip(
                          label: Text(sp),
                          selected: _selectedSpecialty == sp,
                          onSelected: (_) {
                            _selectedSpecialty = sp;
                            _reload();
                          },
                        ),
                      ))
                  .toList(),
            ),
          ),
          Expanded(
            child: FutureBuilder<dynamic>(
              future: _docsFuture,
              builder: (context, snap) {
                if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
                if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
                final docs = (snap.data as List?) ?? [];
                if (docs.isEmpty) return const Center(child: Text('No doctors match your search filters.'));
                return ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: docs.length,
                  itemBuilder: (_, i) {
                    final d = Map<String, dynamic>.from(docs[i] as Map);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(d['full_name'] ?? '', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 4),
                            Text('${d['specialty']} • ${d['clinic_name']} • Fee ₹${d['consultation_fee']}'),
                            Text('Waiting now: ${d['patients_waiting'] ?? 0}', style: const TextStyle(color: AppColors.textSecondary, fontSize: 12)),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                FilledButton(
                                  onPressed: () => _openSlotPicker(d),
                                  child: const Text('Book Slot'),
                                ),
                                const SizedBox(width: 8),
                                OutlinedButton(
                                  onPressed: () => _joinLiveQueue(d),
                                  child: Text(AppStrings.t(widget.locale, 'joinLiveQueue')),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class AppointmentsScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const AppointmentsScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<AppointmentsScreen> createState() => _AppointmentsScreenState();
}

class _AppointmentsScreenState extends State<AppointmentsScreen> {
  String _filter = 'ALL';
  late Future<dynamic> _apptsFuture;

  @override
  void initState() {
    super.initState();
    _apptsFuture = widget.api.get('/patient/appointments?filter=$_filter');
  }

  void _reload() => setState(() => _apptsFuture = widget.api.get('/patient/appointments?filter=$_filter'));

  Future<void> _cancelAppt(String id) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel Appointment?'),
        content: const Text('This releases your scheduled slot or active queue token.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Cancel Visit'),
          ),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await widget.api.post('/patient/appointments/$id/cancel', {'reason': 'Cancelled from mobile app'});
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Appointment cancelled.')));
      _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: ['ALL', 'UPCOMING', 'COMPLETED', 'CANCELLED']
                  .map((f) => Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          label: Text(f),
                          selected: _filter == f,
                          onSelected: (_) {
                            _filter = f;
                            _reload();
                          },
                        ),
                      ))
                  .toList(),
            ),
          ),
        ),
        Expanded(
          child: FutureBuilder<dynamic>(
            future: _apptsFuture,
            builder: (context, snap) {
              if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
              if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
              final list = (snap.data as List?) ?? [];
              if (list.isEmpty) return const Center(child: Text('No appointments found for this filter.'));
              return RefreshIndicator(
                onRefresh: () async => _reload(),
                child: ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: list.length,
                  itemBuilder: (_, i) {
                    final a = Map<String, dynamic>.from(list[i] as Map);
                    final status = '${a['status'] ?? ''}';
                    final cancellable = ['BOOKED', 'CONFIRMED', 'CHECKED_IN'].contains(status);
                    final isTele = _isTrue(a['is_teleconsultation']);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Text('${a['doctor_name']} (${a['booking_ref']})'),
                        subtitle: Text(
                          '${a['appointment_date']} ${a['appointment_time'] ?? 'Live Queue'} • $status${isTele ? ' • TELECONSULT' : ''}',
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (isTele && status != 'CANCELLED' && status != 'COMPLETED')
                              IconButton(
                                tooltip: 'Waiting Room',
                                icon: const Icon(Icons.videocam, color: AppColors.primaryTeal),
                                onPressed: () => Navigator.push(
                                  context,
                                  MaterialPageRoute(builder: (_) => TeleconsultWaitingRoomScreen(api: widget.api, locale: widget.locale)),
                                ),
                              ),
                            if (cancellable)
                              TextButton(
                                onPressed: () => _cancelAppt('${a['id']}'),
                                child: const Text('Cancel', style: TextStyle(color: AppColors.error)),
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class HealthRecordsScreen extends StatelessWidget {
  final ApiClient api;
  final String locale;
  const HealthRecordsScreen({super.key, required this.api, this.locale = 'en'});

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(AppStrings.t(locale, 'recordsTitle')),
          actions: [
            IconButton(
              tooltip: AppStrings.t(locale, 'shareTitle'),
              icon: const Icon(Icons.share),
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => RecordSharingScreen(api: api, locale: locale)),
              ),
            ),
          ],
          bottom: const TabBar(tabs: [Tab(text: 'Prescriptions'), Tab(text: 'Lab Reports'), Tab(text: 'Timeline')]),
        ),
        body: TabBarView(
          children: [
            _PrescriptionsTab(api: api),
            _SimpleRecordList(futureLoader: () => api.get('/patient/documents'), titleKey: 'title', subKey: 'document_type'),
            _SimpleRecordList(futureLoader: () => api.get('/patient/timeline'), titleKey: 'title', subKey: 'event_date'),
          ],
        ),
      ),
    );
  }
}

class _PrescriptionsTab extends StatefulWidget {
  final ApiClient api;
  const _PrescriptionsTab({required this.api});

  @override
  State<_PrescriptionsTab> createState() => _PrescriptionsTabState();
}

class _PrescriptionsTabState extends State<_PrescriptionsTab> {
  late Future<dynamic> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.api.get('/patient/prescriptions');
  }

  void _reload() => setState(() => _future = widget.api.get('/patient/prescriptions'));

  void _openDetail(Map<String, dynamic> rx) {
    final meds = (rx['medications'] as List?) ?? [];
    final vToken = (rx['verification_token'] ?? '').toString();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${rx['prescription_number'] ?? 'Prescription'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.darkTeal)),
              Text('${rx['doctor_name'] ?? ''} · ${rx['clinic_name'] ?? ''}', style: const TextStyle(color: AppColors.textSecondary)),
              const SizedBox(height: 10),
              Text('Diagnosis: ${rx['diagnosis'] ?? '--'}', style: const TextStyle(fontWeight: FontWeight.w600)),
              const Divider(height: 20),
              const Text('Medications', style: TextStyle(fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              if (meds.isEmpty)
                const Text('No medications listed.')
              else
                ...meds.map((raw) {
                  final m = Map<String, dynamic>.from(raw as Map);
                  return ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.medication_outlined, color: AppColors.primaryTeal),
                    title: Text('${m['medicine_name'] ?? ''} (${m['dosage'] ?? ''})'),
                    subtitle: Text('${m['frequency'] ?? ''} • ${m['duration'] ?? ''} • ${m['food_instructions'] ?? ''}'),
                  );
                }),
              if (rx['advice_and_precautions'] != null && '${rx['advice_and_precautions']}'.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('Advice: ${rx['advice_and_precautions']}'),
              ],
              if (rx['document_checksum'] != null) ...[
                const SizedBox(height: 8),
                Text('SHA-256: ${rx['document_checksum']}', style: const TextStyle(fontSize: 11, color: AppColors.textSecondary)),
              ],
              const SizedBox(height: 14),
              if (vToken.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () async {
                    try {
                      final verified = await widget.api.get('/discovery/verify-rx/$vToken');
                      if (!ctx.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text('Rx Integrity Verified: ${(verified as Map)['status'] ?? 'VALID'}')),
                      );
                    } catch (e) {
                      if (!ctx.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  },
                  icon: const Icon(Icons.verified_outlined),
                  label: const Text('Verify Rx Checksum'),
                ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<dynamic>(
      future: _future,
      builder: (_, snap) {
        if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
        if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
        final rows = (snap.data as List?) ?? [];
        if (rows.isEmpty) return const Center(child: Text('No finalized prescriptions yet.'));
        return ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: rows.length,
          itemBuilder: (_, i) {
            final rx = Map<String, dynamic>.from(rows[i] as Map);
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                leading: const Icon(Icons.description_outlined, color: AppColors.darkTeal),
                title: Text('${rx['prescription_number'] ?? ''}'),
                subtitle: Text('${rx['diagnosis'] ?? ''} • ${rx['doctor_name'] ?? ''}'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openDetail(rx),
              ),
            );
          },
        );
      },
    );
  }
}

class _SimpleRecordList extends StatefulWidget {
  final Future<dynamic> Function() futureLoader;
  final String titleKey;
  final String subKey;
  const _SimpleRecordList({required this.futureLoader, required this.titleKey, required this.subKey});

  @override
  State<_SimpleRecordList> createState() => _SimpleRecordListState();
}

class _SimpleRecordListState extends State<_SimpleRecordList> {
  late Future<dynamic> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.futureLoader();
  }

  void _reload() => setState(() => _future = widget.futureLoader());

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<dynamic>(
      future: _future,
      builder: (_, snap) {
        if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
        if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
        final rows = (snap.data as List?) ?? [];
        if (rows.isEmpty) return const Center(child: Text('No records available.'));
        return ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: rows.length,
          itemBuilder: (_, i) => Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: ListTile(title: Text('${rows[i][widget.titleKey] ?? ''}'), subtitle: Text('${rows[i][widget.subKey] ?? ''}')),
          ),
        );
      },
    );
  }
}

class FamilyProfilesScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const FamilyProfilesScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<FamilyProfilesScreen> createState() => _FamilyProfilesScreenState();
}

class _FamilyProfilesScreenState extends State<FamilyProfilesScreen> {
  late Future<dynamic> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.api.get('/patient/dependents');
  }

  void _reload() => setState(() => _future = widget.api.get('/patient/dependents'));

  Future<void> _openAddDependentDialog() async {
    final nameCtrl = TextEditingController();
    final dobCtrl = TextEditingController(text: '2016-05-14');
    final bloodCtrl = TextEditingController();
    final guardianCtrl = TextEditingController();
    String relationship = 'Child';
    bool guardianConsent = false;
    String? dialogError;

    bool checkIsMinor(String rawDob) {
      final parsed = DateTime.tryParse(rawDob.trim());
      if (parsed == null) return false;
      final ageYears = DateTime.now().difference(parsed).inDays / 365.25;
      return ageYears < 18.0;
    }

    try {
      await showDialog<void>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setDialogState) {
            final isMinor = checkIsMinor(dobCtrl.text);
            return AlertDialog(
              title: const Text('Add Family Dependent'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      value: relationship,
                      items: const ['Child', 'Spouse', 'Parent', 'Sibling']
                          .map((r) => DropdownMenuItem(value: r, child: Text(r)))
                          .toList(),
                      onChanged: (v) => setDialogState(() => relationship = v ?? 'Child'),
                      decoration: const InputDecoration(labelText: 'Relationship'),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: dobCtrl,
                      decoration: const InputDecoration(labelText: 'DOB (YYYY-MM-DD)'),
                      onChanged: (_) => setDialogState(() {}),
                    ),
                    const SizedBox(height: 8),
                    TextField(controller: bloodCtrl, decoration: const InputDecoration(labelText: 'Blood Group (optional)')),
                    if (isMinor) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF3C7),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          children: [
                            const Text(
                              'DPDP Act 2023 Minor Rule (<18 yrs): Verifiable parental/guardian consent is mandatory.',
                              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                            ),
                            TextField(
                              controller: guardianCtrl,
                              decoration: const InputDecoration(labelText: 'Guardian Full Name'),
                            ),
                            CheckboxListTile(
                              contentPadding: EdgeInsets.zero,
                              value: guardianConsent,
                              onChanged: (v) => setDialogState(() => guardianConsent = v ?? false),
                              title: const Text('Guardian consent signed', style: TextStyle(fontSize: 12)),
                            ),
                          ],
                        ),
                      ),
                    ],
                    if (dialogError != null) ...[
                      const SizedBox(height: 8),
                      Text(dialogError!, style: const TextStyle(color: AppColors.error, fontSize: 12)),
                    ],
                  ],
                ),
              ),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                FilledButton(
                  onPressed: () async {
                    if (nameCtrl.text.trim().isEmpty || dobCtrl.text.trim().isEmpty) {
                      setDialogState(() => dialogError = 'Full name and DOB are required.');
                      return;
                    }
                    if (isMinor && !guardianConsent) {
                      setDialogState(() => dialogError = 'Parental/guardian consent is required for dependents under 18.');
                      return;
                    }
                    try {
                      await widget.api.post('/patient/dependents', {
                        'full_name': nameCtrl.text.trim(),
                        'relationship': relationship,
                        'date_of_birth': dobCtrl.text.trim(),
                        'blood_group': bloodCtrl.text.trim().isEmpty ? null : bloodCtrl.text.trim(),
                        'guardian_consent_signed': guardianConsent,
                        'guardian_name': guardianCtrl.text.trim(),
                      });
                      if (!ctx.mounted) return;
                      Navigator.pop(ctx);
                      _reload();
                    } catch (e) {
                      setDialogState(() => dialogError = e.toString());
                    }
                  },
                  child: const Text('Save Member'),
                ),
              ],
            );
          },
        ),
      );
    } finally {
      nameCtrl.dispose();
      dobCtrl.dispose();
      bloodCtrl.dispose();
      guardianCtrl.dispose();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('${AppStrings.t(widget.locale, 'familyTitle')} (Max 8)')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openAddDependentDialog,
        icon: const Icon(Icons.person_add_alt_1),
        label: const Text('Add Member'),
      ),
      body: FutureBuilder<dynamic>(
        future: _future,
        builder: (_, snap) {
          if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
          if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
          final rows = (snap.data as List?) ?? [];
          if (rows.isEmpty) return const Center(child: Text('No family dependents added yet.'));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final dep = Map<String, dynamic>.from(rows[i] as Map);
              final isMinor = _isTrue(dep['is_minor']);
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: Icon(isMinor ? Icons.child_care : Icons.person_outline, color: AppColors.darkTeal),
                  title: Text('${dep['full_name'] ?? ''}'),
                  subtitle: Text('${dep['relationship'] ?? ''} • DOB: ${dep['date_of_birth'] ?? ''}${isMinor ? ' • DPDP Minor Verified' : ''}'),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class HomeCareMarketplaceScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const HomeCareMarketplaceScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<HomeCareMarketplaceScreen> createState() => _HomeCareMarketplaceScreenState();
}

class _HomeCareMarketplaceScreenState extends State<HomeCareMarketplaceScreen> {
  late Future<dynamic> _servicesFuture;
  late Future<dynamic> _bookingsFuture;

  @override
  void initState() {
    super.initState();
    _servicesFuture = widget.api.get('/marketplace/services');
    _bookingsFuture = widget.api.get('/marketplace/bookings');
  }

  void _reload() => setState(() {
        _servicesFuture = widget.api.get('/marketplace/services');
        _bookingsFuture = widget.api.get('/marketplace/bookings');
      });

  Future<void> _bookHomeCare(Map<String, dynamic> svc) async {
    final now = DateTime.now().add(const Duration(days: 1));
    final dateStr = _formatDateIso(now);
    try {
      final res = await widget.api.post('/marketplace/bookings', {
        'service_code': svc['code'],
        'scheduled_date': dateStr,
        'scheduled_time': '10:00',
        'postal_code': '560038',
        'city': 'Bengaluru',
        'street_address': 'Indiranagar 100 Feet Road, Bengaluru',
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Home Care Scheduled: ${res['booking_ref']} • Total ₹${res['total_payable']}')),
      );
      _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _cancelBooking(String bookingId) async {
    try {
      await widget.api.post('/marketplace/bookings/$bookingId/cancel', {'reason': 'Cancelled from mobile app'});
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Home visit cancelled.')));
      _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: Text(AppStrings.t(widget.locale, 'homeCareTitle')),
          bottom: const TabBar(tabs: [Tab(text: 'Services Catalog'), Tab(text: 'Scheduled Visits')]),
        ),
        body: TabBarView(
          children: [
            FutureBuilder<dynamic>(
              future: _servicesFuture,
              builder: (_, snap) {
                if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
                if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
                final svcs = (snap.data as List?) ?? [];
                return ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: svcs.length,
                  itemBuilder: (_, i) {
                    final s = Map<String, dynamic>.from(svcs[i] as Map);
                    final price = s['base_price'] ?? s['base_price_inr'] ?? '--';
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Text('${s['name'] ?? ''}'),
                        subtitle: Text('${s['category_name'] ?? ''} • Base ₹$price • ${s['duration_minutes'] ?? 45} mins'),
                        trailing: FilledButton(
                          onPressed: () => _bookHomeCare(s),
                          child: const Text('Request'),
                        ),
                      ),
                    );
                  },
                );
              },
            ),
            FutureBuilder<dynamic>(
              future: _bookingsFuture,
              builder: (_, snap) {
                if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
                if (snap.hasError) return _ErrorRetryCard(message: snap.error.toString(), onRetry: _reload);
                final visits = (snap.data as List?) ?? [];
                if (visits.isEmpty) return const Center(child: Text('No home care visits scheduled yet.'));
                return ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: visits.length,
                  itemBuilder: (_, i) {
                    final b = Map<String, dynamic>.from(visits[i] as Map);
                    final status = '${b['status'] ?? ''}';
                    final otp = b['arrival_otp'];
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        title: Text('${b['service_name'] ?? b['service_code'] ?? ''} (${b['booking_ref'] ?? ''})'),
                        subtitle: Text(
                          '${b['scheduled_date']} ${b['scheduled_time'] ?? ''} • ₹${b['total_payable'] ?? ''} • $status'
                          '${otp != null ? '\nArrival OTP: $otp' : ''}',
                        ),
                        isThreeLine: otp != null,
                        trailing: (status != 'CANCELLED' && status != 'COMPLETED')
                            ? TextButton(
                                onPressed: () => _cancelBooking('${b['id']}'),
                                child: const Text('Cancel', style: TextStyle(color: AppColors.error)),
                              )
                            : null,
                      ),
                    );
                  },
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

class AiAssistantScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const AiAssistantScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<AiAssistantScreen> createState() => _AiAssistantScreenState();
}

class _AiAssistantScreenState extends State<AiAssistantScreen> {
  final _ctrl = TextEditingController();
  Map<String, dynamic>? _resp;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    final prompt = _ctrl.text.trim();
    if (prompt.isEmpty) {
      setState(() => _error = 'Please describe your question or queue query.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.post('/ai/assistant/query', {'query': prompt});
      if (!mounted) return;
      setState(() => _resp = Map<String, dynamic>.from(res as Map));
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = widget.locale;
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(l, 'aiGuideTitle'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: AppColors.softMintTint,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                '${AppStrings.t(l, 'aiSafetyBanner')}\n${AppStrings.t(l, 'aiEmergencyNote')}',
                style: const TextStyle(fontSize: 12, color: AppColors.darkTeal, fontWeight: FontWeight.w600),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _ctrl,
            minLines: 2,
            maxLines: 4,
            decoration: const InputDecoration(labelText: 'Ask about queue, symptoms, or records', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          ElevatedButton(
            onPressed: _loading ? null : _ask,
            child: Text(_loading ? 'Analyzing safely...' : 'Ask Assistant'),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: const TextStyle(color: AppColors.error)),
          ],
          const SizedBox(height: 16),
          if (_resp != null)
            Card(
              color: _resp!['is_emergency'] == true ? const Color(0xFFFEE2E2) : AppColors.softMintTint,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (_resp!['is_emergency'] == true)
                      const Text('EMERGENCY TRIAGE: CALL 112 / 108 IMMEDIATELY', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.w800)),
                    Text('${_resp!['response'] ?? ''}'),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class ProfileSettingsScreen extends StatelessWidget {
  final ApiClient api;
  final VoidCallback onToggleTheme;
  final VoidCallback onLogout;
  final String locale;
  final VoidCallback? onToggleLocale;

  const ProfileSettingsScreen({
    super.key,
    required this.api,
    required this.onToggleTheme,
    required this.onLogout,
    this.locale = 'en',
    this.onToggleLocale,
  });

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(AppStrings.t(locale, 'profileTitle'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 16),
        ListTile(
          leading: const Icon(Icons.notifications_outlined),
          title: Text(AppStrings.t(locale, 'notificationsTitle')),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => NotificationsCenterScreen(api: api, locale: locale))),
        ),
        ListTile(
          leading: const Icon(Icons.home_work_outlined),
          title: Text(AppStrings.t(locale, 'homeCareTitle')),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => HomeCareMarketplaceScreen(api: api, locale: locale))),
        ),
        ListTile(
          leading: const Icon(Icons.share),
          title: Text(AppStrings.t(locale, 'shareTitle')),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordSharingScreen(api: api, locale: locale))),
        ),
        ListTile(
          leading: const Icon(Icons.videocam),
          title: Text(AppStrings.t(locale, 'teleconsultTitle')),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => TeleconsultWaitingRoomScreen(api: api, locale: locale))),
        ),
        ListTile(
          leading: const Icon(Icons.qr_code_scanner),
          title: Text(AppStrings.t(locale, 'qrTitle')),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => QrSelfCheckInScreen(api: api, locale: locale))),
        ),
        ListTile(
          leading: const Icon(Icons.privacy_tip_outlined),
          title: Text(AppStrings.t(locale, 'dpdpTitle')),
          onTap: () => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => DpdpConsentSettingsScreen(api: api, locale: locale, onAccountErased: onLogout),
            ),
          ),
        ),
        if (onToggleLocale != null)
          ListTile(
            leading: const Icon(Icons.translate),
            title: Text(AppStrings.t(locale, 'languageLabel')),
            subtitle: Text(AppStrings.t(locale, locale == 'hi' ? 'languageValueHi' : 'languageValueEn')),
            onTap: onToggleLocale,
          ),
        ListTile(leading: const Icon(Icons.brightness_6), title: const Text('Toggle Light / Dark Theme'), onTap: onToggleTheme),
        ListTile(
          leading: const Icon(Icons.logout, color: AppColors.error),
          title: Text(AppStrings.t(locale, 'signOut')),
          onTap: onLogout,
        ),
      ],
    );
  }
}
