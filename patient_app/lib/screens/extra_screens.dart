import 'dart:convert';
import 'package:flutter/material.dart';
import '../l10n/app_strings.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

bool _asBool(dynamic v) => v == true || v == 1 || v == '1';

class RecordSharingScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const RecordSharingScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<RecordSharingScreen> createState() => _RecordSharingScreenState();
}

class _RecordSharingScreenState extends State<RecordSharingScreen> {
  final TextEditingController _purposeCtrl = TextEditingController(text: 'Second Opinion Specialist Review');
  int _ttlHours = 48;
  Map<String, dynamic>? _shareToken;
  List<dynamic> _shares = [];
  bool _loading = false;
  bool _listLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadShares();
  }

  @override
  void dispose() {
    _purposeCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadShares() async {
    setState(() => _listLoading = true);
    try {
      final rows = await widget.api.get('/sharing/shares/my');
      if (mounted) {
        setState(() {
          _shares = (rows as List?) ?? [];
          _listLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _listLoading = false;
        });
      }
    }
  }

  Future<void> _createShareToken() async {
    final recipient = _purposeCtrl.text.trim();
    if (recipient.isEmpty) {
      setState(() => _error = 'Please specify recipient or specialist name.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.post('/sharing/share', {
        'recipient_name': recipient,
        'expires_in_hours': _ttlHours,
      });
      if (!mounted) return;
      setState(() => _shareToken = Map<String, dynamic>.from(data as Map));
      await _loadShares();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _revokeShare(String shareId) async {
    try {
      await widget.api.delete('/sharing/share/$shareId');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Share link revoked cleanly.')),
      );
      await _loadShares();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(widget.locale, 'shareTitle'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'Generate a time-limited zero-login DPDP share link for external specialists or caregivers.',
            style: TextStyle(color: AppColors.textSecondary),
          ),
          const SizedBox(height: 16),
          TextField(
            decoration: const InputDecoration(
              labelText: 'Recipient / Specialist Name',
              border: OutlineInputBorder(),
            ),
            controller: _purposeCtrl,
          ),
          const SizedBox(height: 12),
          SegmentedButton<int>(
            segments: const [
              ButtonSegment(value: 24, label: Text('24h')),
              ButtonSegment(value: 48, label: Text('48h')),
              ButtonSegment(value: 168, label: Text('7 Days')),
            ],
            selected: {_ttlHours},
            onSelectionChanged: (s) => setState(() => _ttlHours = s.first),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: _loading ? null : _createShareToken,
            icon: const Icon(Icons.qr_code_2),
            label: Text(_loading ? 'Generating...' : 'Generate ${_ttlHours}h Share Token'),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: const TextStyle(color: AppColors.error)),
          ],
          if (_shareToken != null) ...[
            const SizedBox(height: 16),
            Card(
              color: AppColors.softMintTint,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Active Share Token Created', style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.darkTeal)),
                    const SizedBox(height: 8),
                    SelectableText('${_shareToken!['share_token'] ?? _shareToken!['token'] ?? 'Generated'}'),
                    const SizedBox(height: 4),
                    Text('Expires: ${_shareToken!['expires_at'] ?? '$_ttlHours hours'}'),
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 20),
          const Text('Existing Share Links', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          if (_listLoading)
            const Center(child: Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator()))
          else if (_shares.isEmpty)
            const Text('No record shares created yet.', style: TextStyle(color: AppColors.textSecondary))
          else
            ..._shares.map((raw) {
              final s = Map<String, dynamic>.from(raw as Map);
              final revoked = _asBool(s['is_revoked']);
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: Icon(revoked ? Icons.block : Icons.verified_user, color: revoked ? AppColors.textSecondary : AppColors.primaryTeal),
                  title: Text('${s['recipient_name'] ?? 'External Specialist'}'),
                  subtitle: Text('${s['share_token'] ?? ''}\nExpires: ${s['expires_at'] ?? ''}${revoked ? ' • REVOKED' : ''}'),
                  isThreeLine: true,
                  trailing: revoked
                      ? const Chip(label: Text('Revoked'))
                      : TextButton(
                          onPressed: () => _revokeShare('${s['id']}'),
                          child: const Text('Revoke', style: TextStyle(color: AppColors.error)),
                        ),
                ),
              );
            }),
        ],
      ),
    );
  }
}

class TeleconsultWaitingRoomScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const TeleconsultWaitingRoomScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<TeleconsultWaitingRoomScreen> createState() => _TeleconsultWaitingRoomScreenState();
}

class _TeleconsultWaitingRoomScreenState extends State<TeleconsultWaitingRoomScreen> {
  List<dynamic> _appointments = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.api.get('/patient/appointments');
      if (mounted) {
        setState(() {
          _appointments = (list as List).where((a) => _asBool(a['is_teleconsultation'])).toList();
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

  Future<void> _joinRoom(Map<String, dynamic> appt) async {
    try {
      String? roomCode = appt['teleconsult_room_code']?.toString() ?? appt['room_code']?.toString();
      if (roomCode == null || roomCode.isEmpty) {
        final created = await widget.api.post('/teleconsultation/rooms', {'appointment_id': appt['id']});
        roomCode = (created as Map)['room_code']?.toString();
      }
      if (roomCode == null || roomCode.isEmpty) {
        throw Exception('Unable to provision teleconsultation room code.');
      }
      final joined = Map<String, dynamic>.from(await widget.api.post('/teleconsultation/rooms/$roomCode/join', {}) as Map);
      if (!mounted) return;
      final token = (joined['participant_token'] ?? '').toString();
      final maskedToken = token.length > 8 ? '${token.substring(0, 8)}••••••••' : 'Verified';
      final iceServers = (joined['ice_servers'] as List?) ?? [];

      await showModalBottomSheet<void>(
        context: context,
        builder: (ctx) => Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('WebRTC Waiting Room Connected', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.darkTeal)),
              const SizedBox(height: 10),
              Text('Doctor: ${joined['doctor_name'] ?? appt['doctor_name'] ?? 'Consulting Physician'}'),
              Text('Room Code: $roomCode'),
              Text('Role: ${joined['participant_role'] ?? 'PATIENT'} · Status: ${joined['status'] ?? 'WAITING_ROOM'}'),
              Text('Signaling Token: $maskedToken'),
              Text('ICE STUN/TURN Servers Ready: ${iceServers.length}'),
              const SizedBox(height: 14),
              const Text(
                'Keep camera & microphone permissions granted. Your doctor will admit you shortly.',
                style: TextStyle(color: AppColors.textSecondary, fontSize: 12),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Stay Ready in Waiting Room')),
              ),
            ],
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(widget.locale, 'teleconsultTitle'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!, style: const TextStyle(color: AppColors.error))))
              : _appointments.isEmpty
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.all(24),
                        child: Text('No upcoming teleconsultations. Book an Online Consultation from Doctors.'),
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _appointments.length,
                      itemBuilder: (_, idx) {
                        final a = Map<String, dynamic>.from(_appointments[idx] as Map);
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            leading: const Icon(Icons.videocam, color: AppColors.primaryTeal),
                            title: Text(a['doctor_name'] ?? 'Doctor'),
                            subtitle: Text('${a['appointment_date']} ${a['appointment_time'] ?? ''} • Status: ${a['status']}'),
                            trailing: FilledButton(
                              onPressed: a['status'] == 'CANCELLED' ? null : () => _joinRoom(a),
                              child: const Text('Join Room'),
                            ),
                          ),
                        );
                      },
                    ),
    );
  }
}

class QrSelfCheckInScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const QrSelfCheckInScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<QrSelfCheckInScreen> createState() => _QrSelfCheckInScreenState();
}

class _QrSelfCheckInScreenState extends State<QrSelfCheckInScreen> {
  final _clinicCtrl = TextEditingController(text: 'cln_careplus');
  String _statusMsg = '';
  bool _submitting = false;

  @override
  void dispose() {
    _clinicCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkIn() async {
    setState(() {
      _submitting = true;
      _statusMsg = '';
    });
    try {
      final res = await widget.api.post('/patient/qr-checkin', {'clinic_id': _clinicCtrl.text.trim()});
      if (!mounted) return;
      setState(() => _statusMsg = 'Checked in! Token: ${res['token_number'] ?? 'Assigned'}');
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(widget.locale, 'qrTitle'))),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Enter clinic lobby QR code / ID to check into today\'s appointment queue.'),
            const SizedBox(height: 12),
            TextField(
              controller: _clinicCtrl,
              decoration: const InputDecoration(labelText: 'Clinic ID', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: _submitting ? null : _checkIn,
              icon: const Icon(Icons.qr_code_scanner),
              label: Text(_submitting ? 'Checking In...' : 'Check In to Lobby Queue'),
            ),
            if (_statusMsg.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(_statusMsg, style: const TextStyle(fontWeight: FontWeight.w700)),
            ],
          ],
        ),
      ),
    );
  }
}

class NotificationsCenterScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  const NotificationsCenterScreen({super.key, required this.api, this.locale = 'en'});

  @override
  State<NotificationsCenterScreen> createState() => _NotificationsCenterScreenState();
}

class _NotificationsCenterScreenState extends State<NotificationsCenterScreen> {
  List<dynamic> _items = [];
  bool _whatsapp = true;
  bool _sms = true;
  bool _push = true;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.get('/notifications'),
        widget.api.get('/patient/notifications/preferences'),
      ]);
      final list = (results[0] as List?) ?? [];
      final prefs = Map<String, dynamic>.from((results[1] as Map?) ?? {});
      if (mounted) {
        setState(() {
          _items = list;
          _whatsapp = _asBool(prefs['whatsapp_opt_in'] ?? true);
          _sms = _asBool(prefs['sms_opt_in'] ?? true);
          _push = _asBool(prefs['push_opt_in'] ?? true);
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

  Future<void> _savePrefs() async {
    try {
      await widget.api.put('/patient/notifications/preferences', {
        'whatsapp_opt_in': _whatsapp,
        'sms_opt_in': _sms,
        'push_opt_in': _push,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Notification preferences updated.')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _markAllRead() async {
    try {
      await widget.api.post('/notifications/read-all', {});
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(AppStrings.t(widget.locale, 'notificationsTitle')),
        actions: [
          TextButton(
            onPressed: _items.isEmpty ? null : _markAllRead,
            child: Text(AppStrings.t(widget.locale, 'markAllRead')),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!, style: const TextStyle(color: AppColors.error))))
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Alert Channels', style: TextStyle(fontWeight: FontWeight.w700)),
                            SwitchListTile(
                              title: const Text('Push Queue Alerts (FCM)'),
                              value: _push,
                              onChanged: (v) => setState(() => _push = v),
                            ),
                            SwitchListTile(
                              title: const Text('WhatsApp Visit Updates'),
                              value: _whatsapp,
                              onChanged: (v) => setState(() => _whatsapp = v),
                            ),
                            SwitchListTile(
                              title: const Text('SMS Backup Alerts'),
                              value: _sms,
                              onChanged: (v) => setState(() => _sms = v),
                            ),
                            FilledButton(onPressed: _savePrefs, child: const Text('Save Alert Preferences')),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text('Recent Alerts', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                    if (_items.isEmpty)
                      const Text('No notifications yet.', style: TextStyle(color: AppColors.textSecondary))
                    else
                      ..._items.map((raw) {
                        final n = Map<String, dynamic>.from(raw as Map);
                        final isRead = _asBool(n['is_read']);
                        return Card(
                          color: isRead ? null : AppColors.softMintTint,
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            leading: Icon(isRead ? Icons.notifications_none : Icons.notifications_active, color: AppColors.darkTeal),
                            title: Text('${n['title'] ?? 'Queue Update'}', style: TextStyle(fontWeight: isRead ? FontWeight.w500 : FontWeight.w700)),
                            subtitle: Text('${n['body'] ?? ''}'),
                            onTap: isRead
                                ? null
                                : () async {
                                    await widget.api.post('/notifications/${n['id']}/read', {});
                                    await _load();
                                  },
                          ),
                        );
                      }),
                  ],
                ),
    );
  }
}

class DpdpConsentSettingsScreen extends StatefulWidget {
  final ApiClient api;
  final String locale;
  final VoidCallback? onAccountErased;
  const DpdpConsentSettingsScreen({
    super.key,
    required this.api,
    this.locale = 'en',
    this.onAccountErased,
  });

  @override
  State<DpdpConsentSettingsScreen> createState() => _DpdpConsentSettingsScreenState();
}

class _DpdpConsentSettingsScreenState extends State<DpdpConsentSettingsScreen> {
  bool _clinicalConsent = true;
  bool _trafficConsent = false;
  bool _busy = false;
  String _msg = '';

  Future<void> _saveConsent() async {
    setState(() => _busy = true);
    try {
      await widget.api.post('/auth/consent', {'dpdp_consent_accepted': _clinicalConsent});
      if (!mounted) return;
      setState(() => _msg = 'DPDP Act 2023 consent preferences recorded with audit timestamp.');
    } catch (e) {
      if (!mounted) return;
      setState(() => _msg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _exportData() async {
    setState(() => _busy = true);
    try {
      final exportData = await widget.api.get('/patient/account/export');
      if (!mounted) return;
      final pretty = const JsonEncoder.withIndent('  ').convert(exportData);
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('DPDP Personal Data Export'),
          content: SizedBox(
            width: double.maxFinite,
            height: 320,
            child: SingleChildScrollView(child: SelectableText(pretty, style: const TextStyle(fontSize: 12))),
          ),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))],
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deleteAccount() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Confirm Account Erasure'),
        content: const Text(
          'Under DPDP Act 2023 Right to Erasure, your profile identifiers will be permanently anonymized while preserving statutory medical audit hashes. This action signs you out immediately.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete Permanently'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    setState(() => _busy = true);
    try {
      await widget.api.delete('/patient/account');
      await widget.api.clearToken();
      widget.api.onSessionExpired?.call();
      widget.onAccountErased?.call();
      if (mounted) Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.t(widget.locale, 'dpdpTitle'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SwitchListTile(
            title: const Text('Clinical Records & Rx Processing'),
            subtitle: const Text('Required for OPD visits and digital prescriptions.'),
            value: _clinicalConsent,
            onChanged: (v) => setState(() => _clinicalConsent = v),
          ),
          SwitchListTile(
            title: const Text('Traffic & Departure ETA Intelligence'),
            subtitle: const Text('Opt-in GPS share for Google Routes live traffic lookup.'),
            value: _trafficConsent,
            onChanged: (v) => setState(() => _trafficConsent = v),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : _saveConsent,
            child: const Text('Confirm & Record Consent'),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _busy ? null : _exportData,
            icon: const Icon(Icons.download_rounded),
            label: Text(AppStrings.t(widget.locale, 'exportData')),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: AppColors.error, side: const BorderSide(color: AppColors.error)),
            onPressed: _busy ? null : _deleteAccount,
            icon: const Icon(Icons.delete_forever_outlined),
            label: Text(AppStrings.t(widget.locale, 'deleteAccount')),
          ),
          if (_msg.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(_msg, style: const TextStyle(color: AppColors.success, fontWeight: FontWeight.w600)),
          ],
        ],
      ),
    );
  }
}
