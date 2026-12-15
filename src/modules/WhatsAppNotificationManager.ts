import { auth } from '../firebase';
import { resolveApiUrl } from '../utils/apiOrigin';
export interface WhatsAppNotificationItem {
  id: string;
  appName: string;
  packageName?: string;
  senderName: string;
  senderPhone: string;
  messages: string[];
  timestamp: string;
  receivedAt: number;
  unread: boolean;
}

const STORAGE_KEY = 'jarvis_all_apps_notifications_real_v8';
const LEGACY_KEYS = [
  'jarvis_whatsapp_notifications_v1',
  'jarvis_whatsapp_notifications_legacy_v1',
  'jarvis_whatsapp_real_notifications_v2',
  'jarvis_whatsapp_real_notifications_legacy_v2',
  'jarvis_whatsapp_notifications_v3',
  'jarvis_whatsapp_notifications_initialized_v3',
  'jarvis_whatsapp_real_only_v4',
  'jarvis_all_apps_notifications_real_v5',
  'jarvis_all_apps_notifications_v6',
  'jarvis_all_apps_notifications_init_v6',
  'jarvis_all_apps_notifications_v7',
  'jarvis_all_apps_notifications_init_v7',
];

const KNOWN_APP_MAP: { keywords: string[]; appName: string; pkg: string }[] = [
  { keywords: ['truecaller', 'true caller', 'ट्रूकॉलर', 'ट्रू कॉलर'], appName: 'Truecaller', pkg: 'com.truecaller' },
  { keywords: ['paytm', 'pay tm', 'पेटीएम'], appName: 'Paytm', pkg: 'net.one97.paytm' },
  { keywords: ['phonepe', 'phone pe', 'फोनपे', 'फ़ोनपे'], appName: 'PhonePe', pkg: 'com.phonepe.app' },
  { keywords: ['gpay', 'google pay', 'जीपे', 'गूगल पे'], appName: 'Google Pay', pkg: 'com.google.android.apps.nbu.paisa.user' },
  { keywords: ['whatsapp', 'whats app', 'व्हाट्सएप', 'वाट्सएप'], appName: 'WhatsApp', pkg: 'com.whatsapp' },
  { keywords: ['instagram', 'insta', 'इंस्टाग्राम', 'इंस्टा'], appName: 'Instagram', pkg: 'com.instagram.android' },
  { keywords: ['youtube', 'यूट्यूब'], appName: 'YouTube', pkg: 'com.google.android.youtube' },
  { keywords: ['gmail', 'जीमेल'], appName: 'Gmail', pkg: 'com.google.android.gm' },
  { keywords: ['sms', 'messages', 'मैसेज'], appName: 'Messages (SMS)', pkg: 'com.google.android.apps.messaging' },
  { keywords: ['telegram', 'टेलीग्राम'], appName: 'Telegram', pkg: 'org.telegram.messenger' },
  { keywords: ['snapchat', 'snap', 'स्नैपचैट'], appName: 'Snapchat', pkg: 'com.snapchat.android' },
  { keywords: ['flipkart', 'फ्लिपकार्ट'], appName: 'Flipkart', pkg: 'com.flipkart.android' },
  { keywords: ['amazon', 'अमेज़न'], appName: 'Amazon', pkg: 'in.amazon.mShop.android.shopping' },
  { keywords: ['facebook', 'फेसबुक'], appName: 'Facebook', pkg: 'com.facebook.katana' },
  { keywords: ['swiggy', 'स्विगी'], appName: 'Swiggy', pkg: 'in.swiggy.android' },
  { keywords: ['zomato', 'ज़ोमैटो'], appName: 'Zomato', pkg: 'com.application.zomato' },
];

class WhatsAppNotificationManager {
  private notifications: WhatsAppNotificationItem[] = [];
  private listeners: ((items: WhatsAppNotificationItem[]) => void)[] = [];
  private hasSyncedFromServer: boolean = false;

  constructor() {
    this.purgeLegacyKeys();
    this.loadFromStorage();
    this.setupAndroidNotificationBridge();
    this.syncFromCloudBridge();
  }

  private purgeLegacyKeys() {
    if (typeof window === 'undefined') return;
    try {
      for (const key of LEGACY_KEYS) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  }

  private normalizeItem(raw: any, index: number): WhatsAppNotificationItem {
    const appName =
      typeof raw?.appName === 'string' && raw.appName.trim()
        ? raw.appName.trim()
        : typeof raw?.app === 'string' && raw.app.trim()
        ? raw.app.trim()
        : 'App';

    const packageName =
      typeof raw?.packageName === 'string' && raw.packageName.trim()
        ? raw.packageName.trim()
        : '';

    const senderName =
      typeof raw?.senderName === 'string' && raw.senderName.trim()
        ? raw.senderName.trim()
        : typeof raw?.sender === 'string' && raw.sender.trim()
        ? raw.sender.trim()
        : typeof raw?.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : appName;

    const senderPhone =
      typeof raw?.senderPhone === 'string' && raw.senderPhone.trim()
        ? raw.senderPhone.trim()
        : typeof raw?.phoneNumber === 'string' && raw.phoneNumber.trim()
        ? raw.phoneNumber.trim()
        : '';

    const messages: string[] =
      Array.isArray(raw?.messages) && raw.messages.length > 0
        ? raw.messages.map((m: any) => String(m || '').trim()).filter(Boolean)
        : typeof raw?.message === 'string' && raw.message.trim()
        ? [raw.message.trim()]
        : typeof raw?.text === 'string' && raw.text.trim()
        ? [raw.text.trim()]
        : [`${appName} notification`];

    if (messages.length === 0) {
      messages.push(`${appName} notification`);
    }

    const timestamp =
      typeof raw?.timestamp === 'string' && raw.timestamp.trim()
        ? raw.timestamp.trim()
        : 'Live Status Bar';

    const receivedAt = typeof raw?.receivedAt === 'number' ? raw.receivedAt : Date.now();
    const unread =
      typeof raw?.unread === 'boolean'
        ? raw.unread
        : typeof raw?.isRead === 'boolean'
        ? !raw.isRead
        : true;

    return {
      id: typeof raw?.id === 'string' && raw.id ? raw.id : `notif-${Date.now()}-${index}`,
      appName,
      packageName,
      senderName,
      senderPhone,
      messages,
      timestamp,
      receivedAt,
      unread,
    };
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') {
      this.notifications = [];
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.notifications = parsed
            .filter((item) => item && typeof item === 'object')
            .map((item, idx) => this.normalizeItem(item, idx));
          return;
        }
      }
      this.notifications = [];
    } catch {
      this.notifications = [];
    }
  }

  private saveToStorage() {
    this.notify();
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications));
    } catch {
      // Ignore storage errors
    }
  }

  private notify() {
    const copy = [...this.notifications];
    this.listeners.forEach((cb) => cb(copy));
  }

  public subscribe(cb: (items: WhatsAppNotificationItem[]) => void): () => void {
    this.listeners.push(cb);
    cb([...this.notifications]);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  public isAndroidBridgeAvailable(): boolean {
    if (typeof window === 'undefined') return false;
    const winAny = window as any;
    return Boolean(
      winAny.JarvisAndroid || winAny.AndroidNotificationBridge || winAny.JarvisBridge
    );
  }

  public isNotificationAccessGranted(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const winAny = window as any;
      if (typeof winAny.JarvisAndroid?.isNotificationAccessGranted === 'function') {
        return Boolean(winAny.JarvisAndroid.isNotificationAccessGranted());
      }
    } catch {}
    return false;
  }

  public openNotificationAccessSettings() {
    if (typeof window === 'undefined') return;
    try {
      const winAny = window as any;
      if (typeof winAny.JarvisAndroid?.openNotificationAccessSettings === 'function') {
        winAny.JarvisAndroid.openNotificationAccessSettings();
        return;
      }
      if (typeof winAny.JarvisAndroid?.openAppSettings === 'function') {
        winAny.JarvisAndroid.openAppSettings();
        return;
      }
    } catch {}
  }

  private hasNotificationsChanged(
    prevList: WhatsAppNotificationItem[],
    nextList: WhatsAppNotificationItem[]
  ): boolean {
    if (prevList.length !== nextList.length) return true;
    for (let i = 0; i < prevList.length; i++) {
      const a = prevList[i];
      const b = nextList[i];
      if (
        a.appName !== b.appName ||
        a.senderName !== b.senderName ||
        a.unread !== b.unread ||
        a.messages.length !== b.messages.length ||
        a.messages[a.messages.length - 1] !== b.messages[b.messages.length - 1]
      ) {
        return true;
      }
    }
    return false;
  }

  public syncFromAndroidBridge(notifyListeners: boolean = true) {
    if (typeof window === 'undefined') return;
    try {
      const winAny = window as any;
      const bridge =
        winAny.JarvisAndroid || winAny.AndroidNotificationBridge || winAny.JarvisBridge;
      if (!bridge) return;

      const accessGranted =
        typeof bridge.isNotificationAccessGranted === 'function'
          ? Boolean(bridge.isNotificationAccessGranted())
          : true;

      const rawJson =
        typeof bridge.getAllAppNotifications === 'function'
          ? bridge.getAllAppNotifications()
          : typeof bridge.getWhatsAppNotifications === 'function'
          ? bridge.getWhatsAppNotifications()
          : null;

      if (rawJson !== null && rawJson !== undefined) {
        const items = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
        if (Array.isArray(items)) {
          const normalized = items
            .filter((it: any) => it && (it.senderName || it.sender || it.title || it.appName))
            .map((it: any, idx: number) => this.normalizeItem(it, idx));

          // Always reflect the true live status bar state when notification access is granted,
          // but only notify/save when the notification list actually changed to avoid React render loops
          if (accessGranted || normalized.length > 0) {
            const changed = this.hasNotificationsChanged(this.notifications, normalized);
            this.notifications = normalized;
            if (changed) {
              if (notifyListeners) {
                this.saveToStorage();
              } else {
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications));
                } catch {}
              }
            }
          }
        }
      }
    } catch {
      // Bridge not present in standard browser
    }
  }

  public async syncFromCloudBridge(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch(resolveApiUrl('/api/notifications/active'), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.notifications) && data.syncedAt > 0) {
        this.hasSyncedFromServer = true;
        const normalized = data.notifications
          .filter((it: any) => it && (it.senderName || it.sender || it.title || it.appName))
          .map((it: any, idx: number) => this.normalizeItem(it, idx));
        this.notifications = normalized;
        this.saveToStorage();
      }
    } catch {
      // Ignore network errors
    }
  }

  /**
   * If user explicitly states which notifications are currently in their phone
   * (e.g., "Mere phone me abhi 2 notification aaye hue h Truecaller or Paytm ka"),
   * sync those exact apps cleanly and push to server.
   */
  public syncNotificationsFromUserStatement(rawText: string) {
    const lower = String(rawText || '').toLowerCase();
    const isReportingActiveNotifs =
      (lower.includes('aaye hue') ||
        lower.includes('aaya hua') ||
        lower.includes('aaye h') ||
        lower.includes('pda h') ||
        lower.includes('pade h') ||
        lower.includes('aaya h ')) &&
      lower.includes('notification') &&
      !lower.includes('kiska') &&
      !lower.includes('kis ka') &&
      !lower.includes('kis kis') &&
      !lower.includes('kaun');

    if (!isReportingActiveNotifs) return;

    const matchedApps: { appName: string; pkg: string }[] = [];
    for (const entry of KNOWN_APP_MAP) {
      if (entry.keywords.some((kw) => lower.includes(kw))) {
        matchedApps.push({ appName: entry.appName, pkg: entry.pkg });
      }
    }

    if (matchedApps.length > 0) {
      this.notifications = matchedApps.map((m, idx) => ({
        id: `notif-user-sync-${Date.now()}-${idx}`,
        appName: m.appName,
        packageName: m.pkg,
        senderName: m.appName,
        senderPhone: '',
        messages: [`${m.appName} active notification`],
        timestamp: 'Live Status Bar',
        receivedAt: Date.now(),
        unread: true,
      }));
      this.saveToStorage();
      this.pushToServerSync();
    }
  }

  private pushToServerSync() {
    if (typeof window === 'undefined') return;
    const user = auth.currentUser;
    if (!user) return;
    user
      .getIdToken()
      .then((token) => {
        if (!token) return;
        return fetch(resolveApiUrl('/api/notifications/sync'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            notifications: this.notifications,
            source: 'client_sync',
          }),
        });
      })
      .catch(() => {});
  }

  private setupAndroidNotificationBridge() {
    if (typeof window === 'undefined') return;

    window.addEventListener('jarvis-whatsapp-sync', () => {
      this.syncFromAndroidBridge();
    });

    window.addEventListener('jarvis-notifications-sync', () => {
      this.syncFromAndroidBridge();
    });

    window.addEventListener('jarvis-native-resume', () => {
      this.syncFromAndroidBridge();
    });

    window.addEventListener('jarvis_whatsapp_notification', ((event: CustomEvent) => {
      const detail = event.detail;
      if (detail && (detail.sender || detail.senderName) && (detail.text || detail.message)) {
        this.addNotification(
          detail.sender || detail.senderName,
          detail.text || detail.message,
          detail.phone || '',
          detail.appName || 'WhatsApp'
        );
      }
    }) as EventListener);

    window.addEventListener('jarvis-whatsapp-notification', ((event: CustomEvent) => {
      const detail = event.detail;
      if (detail && (detail.senderName || detail.sender) && (detail.message || detail.text)) {
        this.addNotification(
          detail.senderName || detail.sender,
          detail.message || detail.text,
          detail.phoneNumber || detail.phone || '',
          detail.appName || 'WhatsApp'
        );
      }
    }) as EventListener);

    window.addEventListener('jarvis-app-notification', ((event: CustomEvent) => {
      const detail = event.detail;
      if (detail && (detail.senderName || detail.sender || detail.title || detail.appName)) {
        this.addNotification(
          detail.senderName || detail.sender || detail.title || detail.appName || 'App',
          detail.message || detail.text || 'Active notification',
          detail.phoneNumber || detail.phone || '',
          detail.appName || detail.app || 'App'
        );
      }
    }) as EventListener);

    this.syncFromAndroidBridge(false);
  }

  public getAllNotifications(): WhatsAppNotificationItem[] {
    this.syncFromAndroidBridge(false);
    return [...this.notifications];
  }

  public getUnreadNotifications(filterApp?: string): WhatsAppNotificationItem[] {
    this.syncFromAndroidBridge(false);
    const unread = this.notifications.filter((n) => n.unread);
    if (!filterApp || filterApp.toLowerCase() === 'all') {
      return unread;
    }
    const target = filterApp.toLowerCase();
    return unread.filter(
      (n) =>
        (n.appName || '').toLowerCase().includes(target) ||
        (n.senderName || '').toLowerCase().includes(target)
    );
  }

  public addNotification(
    senderName: string,
    messageText: string,
    senderPhone: string = '',
    appName: string = 'App'
  ) {
    const cleanApp = String(appName || 'App').trim() || 'App';
    const cleanName = String(senderName || '').trim() || cleanApp;
    const cleanMsg = String(messageText || '').trim() || `${cleanApp} notification`;

    const existing = this.notifications.find(
      (n) =>
        String(n?.appName || '').toLowerCase() === cleanApp.toLowerCase() &&
        String(n?.senderName || '').toLowerCase() === cleanName.toLowerCase()
    );

    if (existing) {
      if (!existing.messages.includes(cleanMsg)) {
        existing.messages.push(cleanMsg);
      }
      existing.timestamp = 'Live Status Bar';
      existing.receivedAt = Date.now();
      existing.unread = true;
    } else {
      this.notifications.unshift({
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        appName: cleanApp,
        senderName: cleanName,
        senderPhone: senderPhone || '',
        messages: [cleanMsg],
        timestamp: 'Live Status Bar',
        receivedAt: Date.now(),
        unread: true,
      });
    }

    this.saveToStorage();
    this.pushToServerSync();
  }

  public removeNotification(id: string) {
    this.notifications = this.notifications.filter((n) => n.id !== id);
    this.saveToStorage();
    this.pushToServerSync();
  }

  public markAsRead(id: string) {
    this.notifications = this.notifications.map((n) =>
      n.id === id ? { ...n, unread: false } : n
    );
    this.saveToStorage();
    this.pushToServerSync();
  }

  public clearAllNotifications() {
    this.notifications = [];
    this.saveToStorage();
    this.pushToServerSync();
  }

  public isBridgeOrCloudConnected(): boolean {
    return (
      (this.isAndroidBridgeAvailable() && this.isNotificationAccessGranted()) ||
      this.hasSyncedFromServer
    );
  }

  /**
   * Spoken + Display response when user asks to check/read notifications WITHOUT opening any app:
   * Supports ALL installed apps on the phone (Truecaller, Paytm, PhonePe, GPay, WhatsApp, Instagram, YouTube, SMS, Gmail, etc.)
   */
  public buildNotificationReadResponse(
    userName: string = 'Mohit',
    filterApp?: string
  ): {
    spokenResponse: string;
    displayText: string;
    senderNames: string[];
  } {
    const items = this.getUnreadNotifications(filterApp);
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
    const isSpecificApp = Boolean(filterApp && filterApp.toLowerCase() !== 'all');

    // If running inside Android APK and Notification Access permission is turned OFF
    if (this.isAndroidBridgeAvailable() && !this.isNotificationAccessGranted() && items.length === 0) {
      return {
        spokenResponse: `${bossTitle}, abhi phone ki Notification Access permission OFF hai. Niche Enable Notification Access button dabakar JARVIS ko ON kar dijiye taaki main sabhi apps ke real notifications padh sakun.`,
        displayText: `### 🔔 Notification Access Permission Required\n\n- **Status:** Android Notification Listener permission abhi **OFF** hai.\n- **Action:** Niche **Enable Notification Access** button dabayein aur list me **JARVIS** ko **Allow (ON)** karein taaki phone ke sabhi apps ke real notifications read ho sakein, ${bossTitle}.`,
        senderNames: [],
      };
    }

    if (items.length === 0) {
      const allUnread = this.getUnreadNotifications('all');
      if (isSpecificApp && allUnread.length > 0) {
        // User asked about a specific app (e.g. WhatsApp), it has 0, but OTHER apps have active notifications!
        const otherApps = Array.from(new Set(allUnread.map((i) => i.appName || 'App'))).join(', ');
        return {
          spokenResponse: `${bossTitle}, abhi ${filterApp} ka koi unread notification nahi hai, lekin aapke phone me ${otherApps} ke ${allUnread.length} notification aaye hue hain.`,
          displayText: `### 🔔 ${filterApp} Notifications (0 Unread)\n\nAbhi **${filterApp}** par koi unread notification nahi hai, lekin aapke phone me **${otherApps}** ke **${allUnread.length}** active notifications hain, ${bossTitle}.`,
          senderNames: allUnread.map((i) => `${i.appName || 'App'}: ${i.senderName || 'Notification'}`),
        };
      }

      const targetText = isSpecificApp ? `${filterApp} ka` : 'kisi bhi app ka';
      return {
        spokenResponse: `${bossTitle}, abhi aapke phone ke notification bar me ${targetText} koi unread notification nahi hai.`,
        displayText: `### 🔔 All-Apps Live Notification Reader\n\n- **Active Unread Notifications:** \`0\`\n- **Status:** Abhi ${targetText} koi unread notification nahi hai, ${bossTitle}.`,
        senderNames: [],
      };
    }

    const totalMessagesCount = items.reduce(
      (sum, i) => sum + (Array.isArray(i.messages) ? i.messages.length : 1),
      0
    );
    const distinctApps = Array.from(new Set(items.map((i) => i.appName || i.senderName || 'App')));
    const appsJoined =
      distinctApps.length === 1
        ? distinctApps[0]
        : `${distinctApps.slice(0, -1).join(', ')} aur ${distinctApps[distinctApps.length - 1]}`;
    const senderNames = items.map((i) => `${i.appName || 'App'}: ${i.senderName || 'Notification'}`);

    const spokenParts = items.map((item, idx) => {
      const msgArr = Array.isArray(item.messages) ? item.messages : [];
      const latestMsg = String(msgArr[msgArr.length - 1] || '');
      const appTag = String(item.appName || 'App');
      const senderTag = String(item.senderName || appTag);
      const orderWord =
        idx === 0 ? 'Pehla' : idx === 1 ? 'Doosra' : idx === 2 ? 'Teesra' : `Notification ${idx + 1}`;
      const isGenericMsg =
        latestMsg.toLowerCase() === `${appTag.toLowerCase()} notification` ||
        latestMsg.toLowerCase() === `${appTag.toLowerCase()} active notification` ||
        latestMsg.toLowerCase() === appTag.toLowerCase() ||
        latestMsg.toLowerCase().includes('status bar');

      if (senderTag.toLowerCase() === appTag.toLowerCase()) {
        return isGenericMsg
          ? `${orderWord} notification ${appTag} ka hai`
          : `${orderWord} notification ${appTag} ka hai: "${latestMsg}"`;
      }
      return isGenericMsg
        ? `${orderWord} notification ${appTag} par ${senderTag} ka hai`
        : `${orderWord} notification ${appTag} par ${senderTag} ka hai: "${latestMsg}"`;
    });

    const spokenResponse = `Haan ${bossTitle}, abhi aapke phone me कुल ${totalMessagesCount} notification aaye hue hain (${appsJoined} ka). ${spokenParts.join(
      ', aur '
    )}.`;

    const markdownList = items
      .map(
        (item, idx) =>
          `${idx + 1}. **[${item.appName}]** **${item.senderName}** — **${
            item.messages.length
          } Unread** _(${item.timestamp})_:\n   > "${item.messages.join('"\n   > "')}"`
      )
      .join('\n\n');

    const displayText = `### 🔔 All-Apps Active Notifications (${totalMessagesCount} Notifications: ${appsJoined})\n\n**Apps:** ${distinctApps
      .map((a) => `\`${a}\``)
      .join(', ')}\n\n${markdownList}`;

    return {
      spokenResponse,
      displayText,
      senderNames,
    };
  }

  /**
   * Spoken + Display response ONLY when user explicitly says "WhatsApp open karo or dekho ki kis kis ka message aaya h"
   */
  public buildOpenWhatsAppAndListUnreadResponse(userName: string = 'Mohit'): {
    spokenResponse: string;
    displayText: string;
    senderNames: string[];
  } {
    const items = this.getUnreadNotifications('WhatsApp');
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    if (items.length === 0) {
      return {
        spokenResponse: `Ok ${bossTitle}, maine aapka WhatsApp open kar diya hai. Abhi WhatsApp ka koi unread notification status bar me nahi hai, aap sidhe WhatsApp screen par chats dekh sakte hain.`,
        displayText: `### 💬 WhatsApp Opened\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.`,
        senderNames: [],
      };
    }

    const totalMessagesCount = items.reduce((sum, i) => sum + i.messages.length, 0);
    const senderNames = items.map((i) => i.senderName);
    const namesJoined =
      senderNames.length === 1
        ? senderNames[0]
        : `${senderNames.slice(0, -1).join(', ')} aur ${senderNames[senderNames.length - 1]}`;

    const spokenDetails = items
      .map((item, idx) => {
        const latestMsg = item.messages[item.messages.length - 1];
        const countText =
          item.messages.length > 1 ? `${item.messages.length} unread messages` : `1 unread message`;
        const orderWord =
          idx === 0 ? 'Pehla' : idx === 1 ? 'Doosra' : idx === 2 ? 'Teesra' : `Agla`;
        return `${orderWord} ${item.senderName} (${countText}): "${latestMsg}"`;
      })
      .join('. ');

    const spokenResponse = `Ok ${bossTitle}, maine aapka WhatsApp open kar diya hai. Abhi WhatsApp par ${items.length} contacts (${namesJoined}) ke kul ${totalMessagesCount} unread messages aaye hain. ${spokenDetails}.`;

    const markdownList = items
      .map(
        (item, idx) =>
          `${idx + 1}. **${item.senderName}** — **${item.messages.length} Unread** _(${item.timestamp})_\n   > "${item.messages.join(
            '"\n   > "'
          )}"`
      )
      .join('\n\n');

    const displayText = `### 💬 WhatsApp Opened & Unread Messages (${totalMessagesCount} Unread from ${items.length} Contacts)\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.\n\n**Jin-jin ka message aaya hai:** ${senderNames
      .map((n) => `\`${n}\``)
      .join(', ')}\n\n${markdownList}`;

    return {
      spokenResponse,
      displayText,
      senderNames,
    };
  }
}

export const whatsAppNotificationManager = new WhatsAppNotificationManager();
