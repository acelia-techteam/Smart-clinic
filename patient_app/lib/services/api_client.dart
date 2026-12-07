import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:socket_io_client/socket_io_client.dart' as io;

abstract class SecureTokenStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class FlutterSecureTokenStore implements SecureTokenStore {
  final FlutterSecureStorage _storage = const FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MemoryTokenStore implements SecureTokenStore {
  final Map<String, String> _mem = {};

  @override
  Future<String?> read(String key) async => _mem[key];

  @override
  Future<void> write(String key, String value) async => _mem[key] = value;

  @override
  Future<void> delete(String key) async => _mem.remove(key);
}

class NetworkOfflineException implements Exception {
  final String message;
  NetworkOfflineException([this.message = 'Unable to reach Smart Clinic OS server. Check internet connection and retry.']);
  @override
  String toString() => message;
}

class ApiClient {
  static const bool isDemoMode = bool.fromEnvironment('DEMO_MODE', defaultValue: false);

  /// Default 10.0.2.2 targets host loopback on Android Emulator; override with
  /// `--dart-define=API_BASE_URL=http://127.0.0.1:5050/api/v1` when using `adb reverse tcp:5050 tcp:5050`.
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:5050/api/v1',
  );
  static const String socketUrl = String.fromEnvironment(
    'SOCKET_URL',
    defaultValue: 'http://10.0.2.2:5050',
  );

  static const _accessKey = 'scos_access_token';
  static const _refreshKey = 'scos_refresh_token';

  final SecureTokenStore _tokenStore;
  final http.Client _httpClient;
  VoidCallback? onSessionExpired;

  String? accessToken;
  String? refreshToken;
  Future<bool>? _refreshInFlight;

  ApiClient({
    SecureTokenStore? tokenStore,
    http.Client? httpClient,
    this.onSessionExpired,
  })  : _tokenStore = tokenStore ?? FlutterSecureTokenStore(),
        _httpClient = httpClient ?? http.Client();

  Future<void> restoreToken() async {
    accessToken = await _tokenStore.read(_accessKey);
    refreshToken = await _tokenStore.read(_refreshKey);
  }

  Future<void> saveTokens({required String accessToken, String? refreshToken}) async {
    this.accessToken = accessToken;
    await _tokenStore.write(_accessKey, accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      this.refreshToken = refreshToken;
      await _tokenStore.write(_refreshKey, refreshToken);
    }
  }

  Future<void> saveToken(String token) => saveTokens(accessToken: token);

  Future<void> clearToken() async {
    accessToken = null;
    refreshToken = null;
    await _tokenStore.delete(_accessKey);
    await _tokenStore.delete(_refreshKey);
  }

  Future<void> logout() async {
    final currentRefresh = refreshToken;
    final currentAccess = accessToken;
    try {
      if (currentAccess != null) {
        await _httpClient
            .post(
              Uri.parse('$baseUrl/auth/logout'),
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer $currentAccess',
              },
              body: jsonEncode({
                if (currentRefresh != null) 'refresh_token': currentRefresh,
              }),
            )
            .timeout(const Duration(seconds: 6));
      }
    } catch (_) {
      // Always wipe local secure storage even if network is offline during logout
    } finally {
      await clearToken();
    }
  }

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (accessToken != null) 'Authorization': 'Bearer $accessToken',
      };

  Future<bool> _refreshAccessToken() {
    if (_refreshInFlight != null) return _refreshInFlight!;
    final completer = Completer<bool>();
    _refreshInFlight = completer.future;

    () async {
      try {
        if (refreshToken == null || refreshToken!.isEmpty) {
          completer.complete(false);
          return;
        }
        final res = await _httpClient
            .post(
              Uri.parse('$baseUrl/auth/refresh'),
              headers: const {'Content-Type': 'application/json'},
              body: jsonEncode({'refresh_token': refreshToken}),
            )
            .timeout(const Duration(seconds: 10));
        if (res.statusCode == 200) {
          final parsed = jsonDecode(res.body);
          final data = parsed['data'] as Map<String, dynamic>?;
          final newAccess = data?['access_token'] as String?;
          final newRefresh = data?['refresh_token'] as String?;
          if (newAccess != null && newAccess.isNotEmpty) {
            await saveTokens(accessToken: newAccess, refreshToken: newRefresh);
            completer.complete(true);
            return;
          }
        }
        await clearToken();
        onSessionExpired?.call();
        completer.complete(false);
      } catch (_) {
        completer.complete(false);
      } finally {
        _refreshInFlight = null;
      }
    }();

    return completer.future;
  }

  Future<dynamic> _sendWithRetry(
    Future<http.Response> Function() requestFn, {
    bool allowRefresh = true,
  }) async {
    http.Response res;
    try {
      res = await requestFn().timeout(const Duration(seconds: 12));
    } on SocketException {
      throw NetworkOfflineException();
    } on TimeoutException {
      throw NetworkOfflineException('Request timed out. Server may be temporarily unreachable.');
    }

    if (res.statusCode == 401 && allowRefresh && refreshToken != null) {
      final refreshed = await _refreshAccessToken();
      if (refreshed) {
        return _sendWithRetry(requestFn, allowRefresh: false);
      }
    }

    final body = jsonDecode(res.body);
    if (res.statusCode >= 400 || body['success'] == false) {
      throw Exception(body['error']?['message'] ?? 'Request failed (${res.statusCode})');
    }
    return body['data'];
  }

  Future<dynamic> get(String path) => _sendWithRetry(
        () => _httpClient.get(Uri.parse('$baseUrl$path'), headers: _headers()),
      );

  Future<dynamic> post(String path, Map<String, dynamic> payload) => _sendWithRetry(
        () => _httpClient.post(
          Uri.parse('$baseUrl$path'),
          headers: _headers(),
          body: jsonEncode(payload),
        ),
      );

  Future<dynamic> put(String path, Map<String, dynamic> payload) => _sendWithRetry(
        () => _httpClient.put(
          Uri.parse('$baseUrl$path'),
          headers: _headers(),
          body: jsonEncode(payload),
        ),
      );

  Future<dynamic> delete(String path, [Map<String, dynamic>? payload]) => _sendWithRetry(
        () => _httpClient.delete(
          Uri.parse('$baseUrl$path'),
          headers: _headers(),
          body: payload != null ? jsonEncode(payload) : null,
        ),
      );

  Future<void> registerFcmToken(String fcmToken, {String deviceLabel = 'Android'}) async {
    if (fcmToken.trim().length < 8) return;
    await post('/notifications/devices', {
      'fcm_token': fcmToken,
      'platform': Platform.isIOS ? 'IOS' : 'ANDROID',
      'device_label': deviceLabel,
    });
  }

  io.Socket connectQueueSocket({
    required String clinicId,
    required String doctorId,
    required void Function(dynamic) onQueueUpdated,
    void Function(bool connected)? onConnectionChange,
  }) {
    final socket = io.io(socketUrl, <String, dynamic>{
      'transports': ['websocket', 'polling'],
      'autoConnect': true,
      'reconnection': true,
      'reconnectionAttempts': 10,
      if (accessToken != null) 'auth': {'token': accessToken},
    });
    socket.onConnect((_) {
      onConnectionChange?.call(true);
      socket.emit('join:clinic', {'clinicId': clinicId, 'doctorId': doctorId});
    });
    socket.onDisconnect((_) => onConnectionChange?.call(false));
    socket.onConnectError((_) => onConnectionChange?.call(false));
    socket.on('queue:updated', onQueueUpdated);
    return socket;
  }
}
