export interface WhatsAppNotificationItem {
  id: string;
  senderName: string;
  phoneNumber: string;
  message: string;
  timestamp: number;
  unreadCount: number;
  isRead: boolean;
}

const STORAGE_KEY = 'jarvis_whatsapp_real_notifications_legacy_v2';

const DEFAULT_WHATSAPP_NOTIFICATIONS: WhatsAppNotificationItem[] = [];

class NotificationManager {
  private notifications: WhatsAppNotificationItem[] = [];
  private listeners: ((items: WhatsAppNotificationItem[]) => void)[] = [];

  constructor() {
    this.loadFromStorage();
    this.setupAndroidBridgeListener();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') {
      this.notifications = [...DEFAULT_WHATSAPP_NOTIFICATIONS];
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.notifications = parsed;
          return;
        }
      }
    } catch {}
    this.notifications = [...DEFAULT_WHATSAPP_NOTIFICATIONS];
    this.saveToStorage();
  }

  private saveToStorage() {
    this.notify();
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications));
    } catch {}
  }

  private notify() {
    this.listeners.forEach((cb) => cb([...this.notifications]));
  }

  /**
   * Listens for real Android NotificationListenerService / WebView bridge events if running in native APK
   */
  private setupAndroidBridgeListener() {
    if (typeof window === 'undefined') return;

    window.addEventListener('jarvis-whatsapp-notification' as any, (event: any) => {
      const detail = event?.detail;
      if (detail && detail.senderName && detail.message) {
        this.addIncomingNotification(
          detail.senderName,
          detail.message,
          detail.phoneNumber || ''
        );
      }
    });
  }

  public subscribe(cb: (items: WhatsAppNotificationItem[]) => void) {
    this.listeners.push(cb);
    cb([...this.notifications]);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  public getUnreadNotifications(): WhatsAppNotificationItem[] {
    const unread = this.notifications.filter((n) => !n.isRead);
    return unread.length > 0 ? unread : this.notifications;
  }

  public addIncomingNotification(
    senderName: string,
    message: string,
    phoneNumber: string = ''
  ): WhatsAppNotificationItem {
    const existingIdx = this.notifications.findIndex(
      (n) => String(n?.senderName || '').toLowerCase() === String(senderName || '').toLowerCase()
    );

    if (existingIdx >= 0) {
      const updated: WhatsAppNotificationItem = {
        ...this.notifications[existingIdx],
        message,
        timestamp: Date.now(),
        unreadCount: (this.notifications[existingIdx].unreadCount || 1) + 1,
        isRead: false,
      };
      this.notifications.splice(existingIdx, 1);
      this.notifications.unshift(updated);
      this.saveToStorage();
      return updated;
    }

    const item: WhatsAppNotificationItem = {
      id: `wa-notif-${Date.now()}`,
      senderName,
      phoneNumber,
      message,
      timestamp: Date.now(),
      unreadCount: 1,
      isRead: false,
    };
    this.notifications.unshift(item);
    this.saveToStorage();
    return item;
  }

  /**
   * Detects whether a user command is asking to read WhatsApp notifications or list unread WhatsApp messages
   */
  public isWhatsAppNotificationOrUnreadQuery(rawPrompt: string): {
    matched: boolean;
    shouldOpenWhatsApp: boolean;
  } {
    const p = String(rawPrompt || '').toLowerCase().trim();

    const hasNotificationWord =
      p.includes('notification') ||
      p.includes('notifikation') ||
      p.includes('सूचना');

    const asksWhoMessaged =
      p.includes('kiska message') ||
      p.includes('kis ka message') ||
      p.includes('kiske message') ||
      p.includes('kis kis ke') ||
      p.includes('kis-kis ke') ||
      p.includes('kis kis ka') ||
      p.includes('kiska msg') ||
      p.includes('kis kis ke new message') ||
      p.includes('new message aaye') ||
      p.includes('naye message aaye') ||
      p.includes('unread message') ||
      p.includes('message aaya') ||
      p.includes('msg aaya') ||
      p.includes('message aaye') ||
      p.includes('msg aaye') ||
      p.includes('notification padho') ||
      p.includes('notification batao') ||
      p.includes('message padho') ||
      p.includes('who messaged') ||
      p.includes('new messages on whatsapp') ||
      p.includes('read whatsapp');

    const wantsToOpenWhatsApp =
      (p.includes('whatsapp') || p.includes('whatsaap')) &&
      (p.includes('open') ||
        p.includes('kholo') ||
        p.includes('khol') ||
        p.includes('kis kis') ||
        p.includes('new message'));

    if (hasNotificationWord || asksWhoMessaged) {
      return {
        matched: true,
        shouldOpenWhatsApp: wantsToOpenWhatsApp,
      };
    }

    return { matched: false, shouldOpenWhatsApp: false };
  }

  /**
   * Builds the spoken & display response for reading notifications or listing all unread WhatsApp senders
   */
  public buildNotificationResponse(shouldOpenWhatsApp: boolean): {
    spokenResponse: string;
    displayText: string;
    senderNames: string[];
  } {
    const unreadList = this.getUnreadNotifications();
    if (unreadList.length === 0) {
      return {
        spokenResponse: shouldOpenWhatsApp
          ? 'Thik hai Boss, maine WhatsApp open kar diya hai. Abhi koi naya unread message notification bar me nahi hai.'
          : 'Boss, abhi notification me WhatsApp ka koi unread message nahi hai.',
        displayText: shouldOpenWhatsApp
          ? '### 💬 WhatsApp Opened\n\nAbhi koi naya unread message notification bar me nahi hai.'
          : '### 🔔 WhatsApp Notification Reader\n\nAbhi koi naya unread message notification bar me nahi hai.',
        senderNames: [],
      };
    }
    const senderNames = unreadList.map((n) => n.senderName);
    const latest = unreadList[0];

    if (shouldOpenWhatsApp) {
      const namesJoined =
        senderNames.length > 1
          ? `${senderNames.slice(0, -1).join(', ')} aur ${senderNames[senderNames.length - 1]}`
          : senderNames[0] || 'Papa';

      const spokenDetails = unreadList
        .map((n, i) => `${i + 1}. ${n.senderName} ne likha hai, "${n.message}"`)
        .join('. ');

      const spokenResponse = `Thik hai Boss, maine WhatsApp open kar diya hai. Aapko WhatsApp par ${unreadList.length} logon ke new message aaye hain: ${namesJoined}. ${spokenDetails}`;

      const bulletLines = unreadList
        .map(
          (n, idx) =>
            `${idx + 1}. **${n.senderName}** (${n.unreadCount} new msg)\n   > *"${n.message}"*`
        )
        .join('\n\n');

      const displayText = `### 💬 WhatsApp Opened — Unread Messages (${unreadList.length} Contacts)\n\n**Jin logon ke new message aaye hain:** ${senderNames
        .map((name) => `**${name}**`)
        .join(', ')}\n\n${bulletLines}`;

      return {
        spokenResponse,
        displayText,
        senderNames,
      };
    }

    // Standard Notification Bar reading
    const namesJoined =
      senderNames.length > 1
        ? `${senderNames.slice(0, -1).join(', ')} aur ${senderNames[senderNames.length - 1]}`
        : latest.senderName;

    const spokenAll = unreadList
      .map((n) => `${n.senderName} ka message aaya hai: "${n.message}"`)
      .join('. Iske alawa, ');

    const spokenResponse = `Haan Boss, abhi notification me WhatsApp par ${namesJoined} ka message aaya hai. ${spokenAll}`;

    const bulletLines = unreadList
      .map(
        (n, idx) =>
          `${idx + 1}. 🔔 **${n.senderName}** · *${n.unreadCount} unread*\n   > "${n.message}"`
      )
      .join('\n\n');

    const displayText = `### 🔔 WhatsApp Notification Reader\n\n**Sender(s):** ${senderNames
      .map((s) => `**${s}**`)
      .join(', ')}\n\n${bulletLines}`;

    return {
      spokenResponse,
      displayText,
      senderNames,
    };
  }
}

export const notificationManager = new NotificationManager();
