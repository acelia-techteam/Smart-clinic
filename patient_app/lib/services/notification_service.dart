import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class NotificationService {
  static const String queueChannelId = 'queue_alerts';
  static const String reminderChannelId = 'appointment_reminders';

  final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();

  Future<void> initialize() async {
    const androidSettings = AndroidInitializationSettings('@mipmap/ic_launcher');
    const settings = InitializationSettings(android: androidSettings);
    await _plugin.initialize(settings);

    final androidPlugin = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await androidPlugin?.createNotificationChannel(const AndroidNotificationChannel(
      queueChannelId,
      'Queue Alerts',
      description: 'Urgent token calls, leave-now traffic alerts, and doctor delay warnings.',
      importance: Importance.max,
    ));
    await androidPlugin?.createNotificationChannel(const AndroidNotificationChannel(
      reminderChannelId,
      'Appointment Reminders',
      description: '24-hour and 2-hour consultation reminders.',
      importance: Importance.defaultImportance,
    ));
  }

  Future<void> showQueueAlert({required String title, required String body}) async {
    const details = NotificationDetails(
      android: AndroidNotificationDetails(
        queueChannelId,
        'Queue Alerts',
        importance: Importance.max,
        priority: Priority.high,
      ),
    );
    await _plugin.show(1001, title, body, details);
  }
}
