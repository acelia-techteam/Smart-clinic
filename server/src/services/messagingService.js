const env = require('../config/env');
const { getDb, uuid, nowIso, withSystemRlsBypass } = require('../db/database');
const { enqueueJob } = require('./jobQueueService');

const DLT_DEFAULT_TEMPLATES = [
  {
    id: 'dlt_otp',
    template_code: 'OTP_LOGIN',
    dlt_template_id: '1107168900010001',
    sender_id: 'SMRTCL',
    channel: 'SMS',
    body_template: 'Your Smart Clinic OS OTP is {#var#}. Valid for 5 minutes. Do not share.',
    is_approved: 0,
  },
  {
    id: 'dlt_appt',
    template_code: 'APPT_CONFIRM',
    dlt_template_id: '1107168900010002',
    sender_id: 'SMRTCL',
    channel: 'WHATSAPP',
    body_template: 'Appointment confirmed with {#doctor#} at {#clinic#} on {#date#}. Ref: {#ref#}.',
    is_approved: 0,
  },
  {
    id: 'dlt_queue',
    template_code: 'QUEUE_DEPARTURE_ALERT',
    dlt_template_id: '1107168900010003',
    sender_id: 'SMRTCL',
    channel: 'WHATSAPP',
    body_template: 'Token {#token#}: Recommended departure {#time#} based on live OPD queue.',
    is_approved: 0,
  },
];

async function ensureDefaultDltTemplates() {
  await withSystemRlsBypass(async () => {
    const db = getDb();
    const now = nowIso();
    for (const t of DLT_DEFAULT_TEMPLATES) {
      await db.prepare(`
        INSERT INTO dlt_templates (id, template_code, dlt_template_id, sender_id, channel, body_template, is_approved, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (template_code) DO NOTHING
      `).run(t.id, t.template_code, t.dlt_template_id, t.sender_id, t.channel, t.body_template, t.is_approved, now);
    }
  });
}

function assertNoPhiNotification(title = '', body = '') {
  const combined = `${title} ${body}`;
  if (/(diagnosis|alprazolam|hiv|cancer|schizophrenia|prescription_meds)/i.test(combined)) {
    throw new Error('Notification push preview blocked: potential confidential PHI detected');
  }
}

async function registerDeviceToken({ userId, platform = 'ANDROID', fcmToken, deviceLabel = '' }) {
  const db = getDb();
  const now = nowIso();
  await db.prepare(`
    INSERT INTO device_tokens (id, user_id, platform, fcm_token, device_label, is_active, last_refreshed_at, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT (fcm_token) DO UPDATE SET
      user_id = excluded.user_id,
      platform = excluded.platform,
      device_label = excluded.device_label,
      is_active = 1,
      last_refreshed_at = excluded.last_refreshed_at
  `).run(uuid(), userId, String(platform).toUpperCase(), String(fcmToken).trim(), deviceLabel || null, now, now);

  return db.prepare('SELECT id, user_id, platform, device_label, is_active, last_refreshed_at FROM device_tokens WHERE fcm_token = ?').get(String(fcmToken).trim());
}

async function sendSmsGateway({ phone, message, dltTemplateId = '' }) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!cleanPhone) return { sent: false, status: 'SKIPPED_NO_PHONE' };

  if (env.SMS_GATEWAY_PROVIDER === 'TWILIO' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
    try {
      const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const form = new URLSearchParams({
        To: cleanPhone.startsWith('91') && cleanPhone.length === 12 ? `+${cleanPhone}` : `+91${cleanPhone.slice(-10)}`,
        From: env.TWILIO_FROM_NUMBER,
        Body: message,
      });
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      return { sent: resp.ok, status: resp.ok ? 'EXTERNAL_TWILIO_SMS_SENT' : `EXTERNAL_TWILIO_HTTP_${resp.status}` };
    } catch (_) {
      return { sent: false, status: 'EXTERNAL_TWILIO_SMS_FAILED' };
    }
  }

  if (env.SMS_GATEWAY_API_KEY) {
    try {
      const resp = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { authkey: env.SMS_GATEWAY_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_id: dltTemplateId || 'OTP_LOGIN',
          sender: env.SMS_SENDER_ID || 'SMRTCL',
          short_url: '0',
          mobiles: cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone,
          VAR1: message,
        }),
      });
      return { sent: resp.ok, status: resp.ok ? 'EXTERNAL_MSG91_SMS_SENT' : `EXTERNAL_MSG91_HTTP_${resp.status}` };
    } catch (_) {
      return { sent: false, status: 'EXTERNAL_MSG91_SMS_FAILED' };
    }
  }

  return { sent: false, status: 'LOCAL_SANDBOX_LOG_ONLY' };
}

async function dispatchPatientNotification({ userId, clinicId = 'platform', title, body, category = 'QUEUE', actionUrl = '/patient/queue', idempotencyKey = null, channels = ['IN_APP', 'PUSH'] }) {
  assertNoPhiNotification(title, body);
  const db = getDb();
  const key = idempotencyKey || `notif_${userId}_${category}_${uuid()}`;

  const existing = await db.prepare('SELECT id FROM automation_job_logs WHERE idempotency_key LIKE ? LIMIT 1').get(`${key}%`);
  if (existing) {
    return { deduplicated: true, idempotency_key: key };
  }

  const prefs = await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(userId);
  const user = await db.prepare('SELECT id, phone_number FROM users WHERE id = ?').get(userId);
  const now = nowIso();

  if (channels.includes('IN_APP')) {
    await db.prepare(`
      INSERT INTO notifications (id, user_id, clinic_id, title, body, category, action_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), userId, clinicId === 'platform' ? null : clinicId, title, body, category, actionUrl, now);
  }

  const results = [];
  for (const ch of channels) {
    if (ch === 'SMS' && prefs && !prefs.sms_opt_in) {
      results.push({ channel: 'SMS', status: 'SKIPPED_OPT_OUT' });
      continue;
    }
    if (ch === 'WHATSAPP' && prefs && !prefs.whatsapp_opt_in) {
      results.push({ channel: 'WHATSAPP', status: 'SKIPPED_OPT_OUT' });
      continue;
    }
    if (ch === 'PUSH' && prefs && !prefs.push_opt_in) {
      results.push({ channel: 'PUSH', status: 'SKIPPED_OPT_OUT' });
      continue;
    }

    let deliveryStatus = 'SANDBOX_LOGGED_NO_EXTERNAL_SEND';
    if (ch === 'WHATSAPP' && env.WHATSAPP_API_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && user?.phone_number) {
      try {
        const resp = await fetch(`https://graph.facebook.com/v20.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${env.WHATSAPP_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: user.phone_number.replace(/\+/g, ''),
            type: 'text',
            text: { body: `${title}: ${body}` },
          }),
        });
        deliveryStatus = resp.ok ? 'EXTERNAL_WHATSAPP_SENT' : `EXTERNAL_WHATSAPP_HTTP_${resp.status}`;
      } catch (err) {
        deliveryStatus = 'EXTERNAL_WHATSAPP_FAILED';
      }
    } else if (ch === 'SMS' && user?.phone_number) {
      const smsRes = await sendSmsGateway({ phone: user.phone_number, message: `${title}: ${body}`, dltTemplateId: category });
      deliveryStatus = smsRes.status;
    } else if (ch === 'IN_APP') {
      deliveryStatus = 'DELIVERED_IN_APP';
    }

    await enqueueJob('NOTIFICATION_DISPATCH', {
      clinic_id: clinicId,
      idempotency_key: `${key}_${ch}`,
      channel: ch,
      recipient: user?.phone_number || userId,
      template_name: category,
      status_note: deliveryStatus,
    });
    results.push({ channel: ch, status: deliveryStatus });
  }

  return { sent: true, idempotency_key: key, results };
}

module.exports = {
  ensureDefaultDltTemplates,
  assertNoPhiNotification,
  registerDeviceToken,
  sendSmsGateway,
  dispatchPatientNotification,
};
