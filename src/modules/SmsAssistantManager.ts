import { permissionManager } from './PermissionManager';
import { whatsAppNotificationManager } from './WhatsAppNotificationManager';

export interface SmsMessageItem {
  id: string;
  sender: string;
  body: string;
  timestamp: number;
  unread: boolean;
  source: 'android_sms_inbox' | 'android_notification';
}

class SmsAssistantManager {
  public async getRecentSmsMessages(limit = 15): Promise<{
    supportedAndPermitted: boolean;
    messages: SmsMessageItem[];
    statusMessage?: string;
  }> {
    if (!permissionManager.isGranted('sms_read')) {
      return {
        supportedAndPermitted: false,
        messages: [],
        statusMessage:
          'Boss, Messages / SMS permission JARVIS Settings में बंद है। बिना आपकी अनुमति के मैं आपके private messages एक्सेस नहीं करता। कृपया Permission Control से SMS Reader Access ON करें।',
      };
    }

    // 1. Check Native Android SMS Inbox via explicit READ_SMS permission
    const permResult = await permissionManager.ensureSmsPermission();
    if (permResult.isNativeAndroid) {
      if (!permResult.granted) {
        return {
          supportedAndPermitted: false,
          messages: [],
          statusMessage:
            permResult.message ||
            'Boss, आपके SMS पढ़ने के लिए Android SMS Permission आवश्यक है। कृपया Permission Allow करें।',
        };
      }

      if (typeof window !== 'undefined') {
        const w = window as any;
        if (w.JarvisAndroid && typeof w.JarvisAndroid.getRecentSmsJson === 'function') {
          try {
            const raw = w.JarvisAndroid.getRecentSmsJson(limit);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                const items: SmsMessageItem[] = parsed.map((m: any, idx: number) => ({
                  id: String(m.id || `sms_${idx}`),
                  sender: String(m.sender || 'Unknown'),
                  body: String(m.body || ''),
                  timestamp: Number(m.timestamp || Date.now()),
                  unread: Boolean(m.unread),
                  source: 'android_sms_inbox',
                }));
                return {
                  supportedAndPermitted: true,
                  messages: items,
                };
              }
            }
          } catch {}
        }
      }
    }

    // 2. Check if Android Notification Listener has active SMS notifications
    const allNotifs = whatsAppNotificationManager.getAllNotifications();
    const smsNotifs = allNotifs.filter(
      (n) =>
        (n.packageName || '').includes('messaging') ||
        (n.packageName || '').includes('mms') ||
        n.appName.toLowerCase().includes('messages') ||
        n.appName.toLowerCase().includes('sms')
    );

    if (smsNotifs.length > 0) {
      const items: SmsMessageItem[] = smsNotifs.map((n, idx) => ({
        id: `sms_notif_${n.id || idx}`,
        sender: n.senderName,
        body: n.messages.join(' — '),
        timestamp: n.receivedAt || Date.now(),
        unread: n.unread,
        source: 'android_notification',
      }));
      return {
        supportedAndPermitted: true,
        messages: items,
      };
    }

    // 3. If running in Web browser (not Android APK) or no SMS access
    return {
      supportedAndPermitted: false,
      messages: [],
      statusMessage:
        'Boss, SMS/Messages केवल Android APK पर आपकी explicit SMS या Notification permission के साथ पढ़े जा सकते हैं। वर्तमान ब्राउज़र या बिना Android SMS अनुमति के निजी SMS एक्सेस करना संभव नहीं है।',
    };
  }
}

export const smsAssistantManager = new SmsAssistantManager();
