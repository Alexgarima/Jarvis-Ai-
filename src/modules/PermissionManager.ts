import { AppPermission, AppPermissionKey } from '../types/jarvis';
import { soundEffects } from './SoundEffects';

export const INITIAL_PERMISSIONS: AppPermission[] = [
  {
    key: 'open_apps',
    title: 'Open Applications & Launch Intents',
    description: 'Allows JARVIS to launch installed packages like YouTube, WhatsApp, and Instagram.',
    icon: 'external-link',
    granted: true,
    requiredFor: ['Open YouTube', 'Open Instagram', 'Open WhatsApp', 'Open Chrome', 'Open Camera'],
  },
  {
    key: 'youtube_play',
    title: 'YouTube Video Search & Auto-Play',
    description: 'Permits searching keywords on YouTube and directly launching video playback streams.',
    icon: 'play-circle',
    granted: true,
    requiredFor: ['Search & Play BGMI videos', 'Play CarryMinati on YouTube', 'Music playback'],
  },
  {
    key: 'whatsapp_messaging',
    title: 'WhatsApp Contact Search & Message Dispatch',
    description: 'Enables querying contact list, typing message payloads, and opening chat conversations.',
    icon: 'message-square',
    granted: true,
    requiredFor: ['WhatsApp message to Contact', 'Send location or text to contacts'],
  },
  {
    key: 'instagram_follow_msg',
    title: 'Instagram Profile Search, Follow & DM',
    description: 'Enables locating user accounts, triggering the Follow button, and sending direct messages.',
    icon: 'user-plus',
    granted: true,
    requiredFor: ['Search @username', 'Follow Instagram profile', 'Send Instagram DM'],
  },
  {
    key: 'music_storage',
    title: 'Music & Audio Storage Access',
    description: 'Allows JARVIS to read your phone music storage, show your offline song list, and play MP3/audio tracks.',
    icon: 'music',
    granted: true,
    requiredFor: ['Read phone music storage', 'Show offline music list', 'Play local MP3 songs'],
  },
  {
    key: 'accessibility_service',
    title: 'Android Accessibility Service (Optional)',
    description:
      'Optional: Only needed for advanced on-screen UI automation (scrolling, clicking buttons, reading visible screen/WhatsApp text, YouTube player buttons). Opening apps, voice assistant, AI chat, calls, WhatsApp links, and alarms work WITHOUT it.',
    icon: 'shield-check',
    granted: false,
    requiredFor: [
      'Screen Scroll & Button Click',
      'Read Visible Screen / WhatsApp Chat',
      'YouTube In-Player UI Controls',
    ],
  },
  {
    key: 'microphone',
    title: 'Microphone & Speech Recognition',
    description: 'Allows voice commands in Hindi, English, and Hinglish via Web Speech / Android mic.',
    icon: 'mic',
    granted: true,
    requiredFor: ['Voice input', 'Continuous listening', 'Speech-to-text'],
  },
  {
    key: 'overlay_display',
    title: 'Display Over Other Apps (Floating HUD)',
    description: 'Permits JARVIS voice orb and command actions to run floating on top of third-party apps.',
    icon: 'layers',
    granted: false,
    requiredFor: ['Floating orb over YouTube', 'In-app automation assistant'],
  },
  {
    key: 'contacts_call',
    title: 'Contacts Directory Access',
    description: 'Allows JARVIS to search your phone contacts and resolve contact names before calling.',
    icon: 'phone',
    granted: true,
    requiredFor: ['Search Contacts', 'Identify Phone Numbers', 'Call Contact by Name'],
  },
  {
    key: 'call_phone',
    title: 'Direct Phone Calling (CALL_PHONE)',
    description: 'Allows JARVIS to request calling permission and connect voice calls via Android Phone or Dialer.',
    icon: 'phone-call',
    granted: false,
    requiredFor: ['Direct Voice Calls', 'Call Papa / Contacts', 'Emergency 112 SOS'],
  },
  {
    key: 'call_assistant',
    title: 'Incoming Call Detection & Answer Assistant',
    description: 'Allows JARVIS to see ringing caller ID and answer/decline calls ONLY when you give explicit permission.',
    icon: 'phone-call',
    granted: false,
    requiredFor: ['Incoming Call Alerts', 'Pick Up Call with Permission', 'AI Call Assistant'],
  },
  {
    key: 'gmail_access',
    title: 'Gmail / Email Assistant & Safety Analyzer',
    description: 'Permits checking new emails and scanning messages for phishing or suspicious links via Google OAuth.',
    icon: 'mail',
    granted: true,
    requiredFor: ['Check new Gmail messages', 'Read sender & subject', 'Email phishing/safety scan'],
  },
  {
    key: 'sms_read',
    title: 'Messages / SMS Reader Access',
    description: 'Allows reading incoming SMS messages on Android with explicit permission.',
    icon: 'message-circle',
    granted: true,
    requiredFor: ['Check new SMS messages', 'Identify SMS sender', 'Count today messages'],
  },
];

type PermissionChangeListener = (key: AppPermissionKey, granted: boolean) => void;

class PermissionManager {
  private permissions: Map<AppPermissionKey, boolean> = new Map();
  private listeners: Set<PermissionChangeListener> = new Set();

  constructor() {
    INITIAL_PERMISSIONS.forEach((p) => {
      this.permissions.set(p.key, p.granted);
    });
    this.loadFromStorage();
    this.setupAndroidResumeSync();
  }

  private setupAndroidResumeSync() {
    if (typeof window === 'undefined') return;
    const syncNativeState = (event?: Event) => {
      try {
        const w = window as any;
        const detail = (event as CustomEvent)?.detail;
        if (detail && typeof detail === 'object') {
          if (typeof detail.microphone === 'boolean') {
            this.permissions.set('microphone', detail.microphone);
          }
          if (typeof detail.contacts_call === 'boolean') {
            this.permissions.set('contacts_call', detail.contacts_call);
          }
          if (typeof detail.call_phone === 'boolean') {
            this.permissions.set('call_phone', detail.call_phone);
          }
          if (typeof detail.sms_read === 'boolean') {
            this.permissions.set('sms_read', detail.sms_read);
          }
          if (typeof detail.music_storage === 'boolean') {
            this.permissions.set('music_storage', detail.music_storage);
          }
          if (typeof detail.overlay_display === 'boolean') {
            this.permissions.set('overlay_display', detail.overlay_display);
          }
          if (typeof detail.accessibility_service === 'boolean') {
            this.permissions.set('accessibility_service', detail.accessibility_service);
          }
          if (typeof detail.call_assistant === 'boolean') {
            this.permissions.set('call_assistant', detail.call_assistant);
          }
          this.saveToStorage();
        } else if (w.JarvisAndroid) {
          if (typeof w.JarvisAndroid.hasMicrophonePermission === 'function') {
            this.permissions.set('microphone', Boolean(w.JarvisAndroid.hasMicrophonePermission()));
          }
          if (typeof w.JarvisAndroid.hasContactsPermission === 'function') {
            this.permissions.set('contacts_call', Boolean(w.JarvisAndroid.hasContactsPermission()));
          }
          if (typeof w.JarvisAndroid.hasCallPermission === 'function') {
            this.permissions.set('call_phone', Boolean(w.JarvisAndroid.hasCallPermission()));
          }
          if (typeof w.JarvisAndroid.hasSmsPermission === 'function') {
            this.permissions.set('sms_read', Boolean(w.JarvisAndroid.hasSmsPermission()));
          }
          if (typeof w.JarvisAndroid.hasMusicStoragePermission === 'function') {
            this.permissions.set('music_storage', Boolean(w.JarvisAndroid.hasMusicStoragePermission()));
          }
          if (typeof w.JarvisAndroid.hasOverlayPermission === 'function') {
            this.permissions.set('overlay_display', Boolean(w.JarvisAndroid.hasOverlayPermission()));
          }
          if (typeof w.JarvisAndroid.isAccessibilityServiceEnabled === 'function') {
            this.permissions.set('accessibility_service', Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled()));
          }
          if (
            typeof w.JarvisAndroid.hasPhoneStatePermission === 'function' &&
            typeof w.JarvisAndroid.hasAnswerCallsPermission === 'function'
          ) {
            this.permissions.set(
              'call_assistant',
              Boolean(
                w.JarvisAndroid.hasPhoneStatePermission() &&
                  w.JarvisAndroid.hasAnswerCallsPermission()
              )
            );
          }
          this.saveToStorage();
        }
        // Notify listeners of current state on resume
        this.permissions.forEach((val, key) => {
          this.notifyListeners(key, val);
        });
      } catch {}
    };

    window.addEventListener('jarvis-native-resume', syncNativeState);
    window.addEventListener('pageshow', () => syncNativeState());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        syncNativeState();
      }
    });
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const stored = localStorage.getItem('jarvis_permissions_v2');
      if (stored) {
        const parsed = JSON.parse(stored);
        Object.keys(parsed).forEach((k) => {
          this.permissions.set(k as AppPermissionKey, Boolean(parsed[k]));
        });
      }
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.isAccessibilityServiceEnabled === 'function') {
        this.permissions.set(
          'accessibility_service',
          Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled())
        );
      } else {
        // AccessibilityService is strictly Android-native and optional; never assume granted on Web/PWA
        this.permissions.set('accessibility_service', false);
      }
    } catch {}
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      const obj: Record<string, boolean> = {};
      this.permissions.forEach((val, key) => {
        obj[key] = val;
      });
      localStorage.setItem('jarvis_permissions_v2', JSON.stringify(obj));
    } catch {}
  }

  public isGranted(key: AppPermissionKey): boolean {
    return this.permissions.get(key) ?? false;
  }

  public setPermission(key: AppPermissionKey, granted: boolean, silent: boolean = false) {
    const prev = this.permissions.get(key);
    this.permissions.set(key, granted);
    this.saveToStorage();
    if (!silent && prev !== granted) {
      if (granted) {
        soundEffects.play('confirm');
      } else {
        soundEffects.play('click');
      }
    }
    this.notifyListeners(key, granted);
  }

  public subscribe(listener: PermissionChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(key: AppPermissionKey, granted: boolean) {
    this.listeners.forEach((fn) => {
      try {
        fn(key, granted);
      } catch (err) {
        console.error('Error notifying permission listener:', err);
      }
    });
  }

  public getAll(): AppPermission[] {
    return INITIAL_PERMISSIONS.map((p) => ({
      ...p,
      granted: this.permissions.get(p.key) ?? p.granted,
    }));
  }

  public getPermissionsMap(): Record<AppPermissionKey, boolean> {
    const obj: any = {};
    INITIAL_PERMISSIONS.forEach((p) => {
      obj[p.key] = this.permissions.get(p.key) ?? p.granted;
    });
    return obj;
  }

  public hasExplainedPermission(featureKey: string): boolean {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(`jarvis_perm_explained_${featureKey}`) === '1';
    } catch {
      return false;
    }
  }

  public markPermissionExplained(featureKey: string): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(`jarvis_perm_explained_${featureKey}`, '1');
    } catch {}
  }

  public hasNativeMicrophonePermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasMicrophonePermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasMicrophonePermission());
        } catch {}
      }
    }
    return this.isGranted('microphone');
  }

  public async ensureMicrophonePermission(): Promise<{
    granted: boolean;
    message?: string;
  }> {
    if (typeof window === 'undefined') {
      return { granted: false, message: 'Microphone environment unavailable.' };
    }

    const w = window as any;
    // 1. Check Android Native Bridge first if inside APK
    if (w.JarvisAndroid && typeof w.JarvisAndroid.hasMicrophonePermission === 'function') {
      try {
        const alreadyGranted = Boolean(w.JarvisAndroid.hasMicrophonePermission());
        if (!alreadyGranted && typeof w.JarvisAndroid.requestMicrophonePermission === 'function') {
          const grantedNative = await new Promise<boolean>((resolve) => {
            let resolved = false;
            const prevCallback = w.onJarvisPermissionResult;
            const timeout = setTimeout(() => {
              if (!resolved) {
                resolved = true;
                w.onJarvisPermissionResult = prevCallback;
                resolve(Boolean(w.JarvisAndroid.hasMicrophonePermission()));
              }
            }, 8000);

            w.onJarvisPermissionResult = (perm: string, granted: boolean) => {
              if (typeof prevCallback === 'function') {
                try {
                  prevCallback(perm, granted);
                } catch {}
              }
              if (perm === 'RECORD_AUDIO' && !resolved) {
                resolved = true;
                clearTimeout(timeout);
                w.onJarvisPermissionResult = prevCallback;
                resolve(Boolean(granted));
              }
            };

            try {
              w.JarvisAndroid.requestMicrophonePermission();
            } catch {
              clearTimeout(timeout);
              resolve(false);
            }
          });

          if (!grantedNative) {
            this.setPermission('microphone', false, true);
            return {
              granted: false,
              message:
                'Microphone permission denied. JARVIS को आपकी आवाज़ सुनने के लिए Microphone permission की आवश्यकता है। कृपया App Settings में जाकर Microphone Allow करें।',
            };
          }
        }
        this.setPermission('microphone', true, true);
        return { granted: true };
      } catch (e) {
        console.warn('Native mic permission check failed:', e);
      }
    }

    // 2. Standard Web / WebView getUserMedia request
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        this.setPermission('microphone', true, true);
        return { granted: true };
      } catch (err: any) {
        const errName = String(err?.name || '');
        console.warn('getUserMedia check result:', errName, err?.message);
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          // If Web Speech API is present, Chrome can still prompt natively on speechRecognition.start()
          const hasSpeechRec = Boolean(
            (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
          );
          if (hasSpeechRec) {
            this.setPermission('microphone', true, true);
            return { granted: true };
          }
          this.setPermission('microphone', false, true);
          return {
            granted: false,
            message:
              'Microphone permission denied. कृपया ब्राउज़र के address bar में lock (🔒) icon पर tap करके Microphone Allow करें।',
          };
        }
        if (errName === 'NotFoundError') {
          return {
            granted: false,
            message: 'कोई माइक्रोफ़ोन डिवाइस नहीं मिला (Microphone hardware unavailable)।',
          };
        }
      }
    }

    // 3. Fallback for Web Speech API in Chrome/Android WebView
    this.setPermission('microphone', true);
    return { granted: true };
  }

  public startWakeForegroundService(wakeWord: string = 'Jarvis'): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.startWakeForegroundService === 'function') {
        try {
          return Boolean(w.JarvisAndroid.startWakeForegroundService(wakeWord));
        } catch {}
      }
    }
    return false;
  }

  public pauseWakeForegroundService(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.pauseWakeForegroundService === 'function') {
        try {
          w.JarvisAndroid.pauseWakeForegroundService();
          return true;
        } catch {}
      }
    }
    return false;
  }

  public resumeWakeForegroundService(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.resumeWakeForegroundService === 'function') {
        try {
          w.JarvisAndroid.resumeWakeForegroundService();
          return true;
        } catch {}
      }
    }
    return false;
  }

  public stopWakeForegroundService(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.stopWakeForegroundService === 'function') {
        try {
          return Boolean(w.JarvisAndroid.stopWakeForegroundService());
        } catch {}
      }
    }
    return false;
  }

  public setWakeFloatingOrbEnabled(enabled: boolean): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.setWakeFloatingOrbEnabled === 'function') {
        try {
          w.JarvisAndroid.setWakeFloatingOrbEnabled(Boolean(enabled));
        } catch {}
      }
    }
  }

  public isWakeFloatingOrbEnabled(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.isWakeFloatingOrbEnabled === 'function') {
        try {
          return Boolean(w.JarvisAndroid.isWakeFloatingOrbEnabled());
        } catch {}
      }
    }
    return true;
  }

  public setBackgroundLiveListeningEnabled(enabled: boolean): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.setBackgroundLiveListeningEnabled === 'function') {
        try {
          w.JarvisAndroid.setBackgroundLiveListeningEnabled(Boolean(enabled));
        } catch {}
      }
    }
  }

  public isBackgroundLiveListeningEnabled(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.isBackgroundLiveListeningEnabled === 'function') {
        try {
          return Boolean(w.JarvisAndroid.isBackgroundLiveListeningEnabled());
        } catch {}
      }
    }
    return true;
  }

  public hasOverlayPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasOverlayPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasOverlayPermission());
        } catch {}
      }
    }
    return this.isGranted('overlay_display');
  }

  public openOverlaySettings(): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.openOverlaySettings === 'function') {
        try {
          w.JarvisAndroid.openOverlaySettings();
          return;
        } catch {}
      }
    }
    this.openNativeAppSettings();
  }

  public hasNativeAccessibilityPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.isAccessibilityServiceEnabled === 'function') {
        try {
          const enabled = Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled());
          this.permissions.set('accessibility_service', enabled);
          return enabled;
        } catch {}
      }
    }
    return false;
  }

  public openAccessibilitySettings(): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.openAccessibilitySettings === 'function') {
        try {
          w.JarvisAndroid.openAccessibilitySettings();
          return;
        } catch {}
      }
    }
    this.openNativeAppSettings();
  }

  public hasBatteryOptimizationExemption(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.isIgnoringBatteryOptimizations === 'function') {
        try {
          return Boolean(w.JarvisAndroid.isIgnoringBatteryOptimizations());
        } catch {}
      }
    }
    return false;
  }

  public requestBatteryOptimizationExemption(): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.requestIgnoreBatteryOptimization === 'function') {
        try {
          w.JarvisAndroid.requestIgnoreBatteryOptimization();
          return;
        } catch {}
      }
    }
    this.openNativeAppSettings();
  }

  public openNativeAppSettings(): void {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.openAppPermissionSettings === 'function') {
        try {
          w.JarvisAndroid.openAppPermissionSettings();
          return;
        } catch {}
      }
      if (w.JarvisAndroid && typeof w.JarvisAndroid.openAppSettings === 'function') {
        try {
          w.JarvisAndroid.openAppSettings();
        } catch {}
      }
    }
  }

  public hasNativeContactsPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasContactsPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasContactsPermission());
        } catch {}
      }
    }
    return this.isGranted('contacts_call');
  }

  public async ensureContactsPermission(): Promise<{ granted: boolean; message?: string }> {
    if (!this.isGranted('contacts_call')) {
      return {
        granted: false,
        message:
          'Boss, Contacts & Calling permission JARVIS Settings में बंद है। कृपया Permission Control से Contacts & Phone Calling को ON करें।',
      };
    }
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasContactsPermission === 'function') {
        try {
          if (Boolean(w.JarvisAndroid.hasContactsPermission())) {
            return { granted: true };
          }
          if (typeof w.JarvisAndroid.requestContactsPermission === 'function') {
            const grantedNative = await new Promise<boolean>((resolve) => {
              let resolved = false;
              const prevCallback = w.onJarvisPermissionResult;
              const timeout = setTimeout(() => {
                if (!resolved) {
                  resolved = true;
                  w.onJarvisPermissionResult = prevCallback;
                  resolve(Boolean(w.JarvisAndroid.hasContactsPermission()));
                }
              }, 8000);

              w.onJarvisPermissionResult = (perm: string, granted: boolean) => {
                if (typeof prevCallback === 'function') {
                  try {
                    prevCallback(perm, granted);
                  } catch {}
                }
                if (perm === 'READ_CONTACTS' && !resolved) {
                  resolved = true;
                  clearTimeout(timeout);
                  w.onJarvisPermissionResult = prevCallback;
                  resolve(Boolean(granted));
                }
              };

              try {
                w.JarvisAndroid.requestContactsPermission();
              } catch {
                clearTimeout(timeout);
                resolve(false);
              }
            });

            if (!grantedNative) {
              return {
                granted: false,
                message:
                  'Boss, Contacts access की अनुमति नहीं मिली। कृपया Android Permission dialog में Contacts Allow करें ताकि मैं आपके contacts खोज सकूँ।',
              };
            }
          }
        } catch {}
      }
    }
    return { granted: true };
  }

  private waitForNativePermissionEvent(
    permName: string,
    triggerRequest: () => void,
    fallbackCheck: () => boolean
  ): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      let resolved = false;
      const cleanup = () => {
        window.removeEventListener('jarvis-permission-result', onPermEvent as EventListener);
      };
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve(fallbackCheck());
        }
      }, 10000);

      const onPermEvent = (ev: CustomEvent<{ permission?: string; granted?: boolean }>) => {
        const perm = ev?.detail?.permission;
        if (perm === permName && !resolved) {
          resolved = true;
          clearTimeout(timeout);
          cleanup();
          resolve(Boolean(ev?.detail?.granted));
        }
      };

      window.addEventListener('jarvis-permission-result', onPermEvent as EventListener);
      try {
        triggerRequest();
      } catch {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          cleanup();
          resolve(false);
        }
      }
    });
  }

  public async ensureCallPermission(): Promise<{
    granted: boolean;
    isNativeAndroid?: boolean;
    webNeedsConfirm?: boolean;
    message?: string;
  }> {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasCallPermission === 'function') {
        try {
          if (Boolean(w.JarvisAndroid.hasCallPermission())) {
            this.setPermission('call_phone', true);
            return { granted: true, isNativeAndroid: true };
          }
          const requestMethod =
            typeof w.JarvisAndroid.requestCallAndContactsPermissions === 'function'
              ? () => w.JarvisAndroid.requestCallAndContactsPermissions()
              : typeof w.JarvisAndroid.requestCallPermission === 'function'
              ? () => w.JarvisAndroid.requestCallPermission()
              : null;

          if (requestMethod) {
            const grantedNative = await this.waitForNativePermissionEvent(
              'CALL_PHONE',
              requestMethod,
              () => Boolean(w.JarvisAndroid.hasCallPermission())
            );
            this.setPermission('call_phone', grantedNative);
            if (typeof w.JarvisAndroid.hasContactsPermission === 'function') {
              this.setPermission('contacts_call', Boolean(w.JarvisAndroid.hasContactsPermission()));
            }
            if (!grantedNative) {
              return {
                granted: false,
                isNativeAndroid: true,
                message:
                  'Boss, Phone Call permission (CALL_PHONE) abhi allow nahi hai. Kripya Android Permission dialog mein Allow karein ya App Settings se Phone permission ON karein.',
              };
            }
            return { granted: true, isNativeAndroid: true };
          }
        } catch {}
      }
    }

    // Web / PWA: require explicit user confirmation toggle for calling
    if (!this.isGranted('call_phone')) {
      return {
        granted: false,
        isNativeAndroid: false,
        webNeedsConfirm: true,
        message:
          'Boss, Call Permission abhi Allow nahi hai. Kripya Call Permission modal mein "Allow Call Permission" par tap karein (Web browser me Dialer confirm hoga, aur Android APK me CALL_PHONE OS dialog khulega).',
      };
    }
    return { granted: true, isNativeAndroid: false };
  }

  public hasPhoneStatePermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasPhoneStatePermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasPhoneStatePermission());
        } catch {}
      }
    }
    return this.isGranted('call_assistant');
  }

  public hasAnswerCallsPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasAnswerCallsPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasAnswerCallsPermission());
        } catch {}
      }
    }
    return this.isGranted('call_assistant');
  }

  public hasCallLogPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasCallLogPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasCallLogPermission());
        } catch {}
      }
    }
    return false;
  }

  public async ensureCallAssistantPermissions(): Promise<{
    granted: boolean;
    canDetect: boolean;
    canAnswer: boolean;
    isNativeAndroid: boolean;
    message?: string;
  }> {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.requestCallAssistantPermissions === 'function') {
        try {
          const alreadyDetect = Boolean(w.JarvisAndroid.hasPhoneStatePermission?.());
          const alreadyAnswer = Boolean(w.JarvisAndroid.hasAnswerCallsPermission?.());
          if (alreadyDetect && alreadyAnswer) {
            this.setPermission('call_assistant', true);
            return { granted: true, canDetect: true, canAnswer: true, isNativeAndroid: true };
          }
          const grantedNative = await this.waitForNativePermissionEvent(
            'CALL_ASSISTANT',
            () => w.JarvisAndroid.requestCallAssistantPermissions(),
            () =>
              Boolean(
                w.JarvisAndroid.hasPhoneStatePermission?.() &&
                  w.JarvisAndroid.hasAnswerCallsPermission?.()
              )
          );
          const canDetect = Boolean(w.JarvisAndroid.hasPhoneStatePermission?.());
          const canAnswer = Boolean(w.JarvisAndroid.hasAnswerCallsPermission?.());
          this.setPermission('call_assistant', grantedNative);
          if (typeof w.JarvisAndroid.hasContactsPermission === 'function') {
            this.setPermission('contacts_call', Boolean(w.JarvisAndroid.hasContactsPermission()));
          }
          if (!grantedNative) {
            return {
              granted: false,
              canDetect,
              canAnswer,
              isNativeAndroid: true,
              message:
                'Boss, Incoming Call detect karne aur aapki permission se uthane ke liye Android Phone State aur Answer Phone Calls permissions zaroori hain.',
            };
          }
          return { granted: true, canDetect, canAnswer, isNativeAndroid: true };
        } catch {}
      }
    }

    const localAllowed = this.isGranted('call_assistant');
    return {
      granted: localAllowed,
      canDetect: false,
      canAnswer: false,
      isNativeAndroid: false,
      message:
        'Browser/PWA tabs real cellular incoming calls detect ya answer nahi kar sakte. Yeh feature rebuilt Android APK mein kaam karta hai.',
    };
  }

  public async ensureSmsPermission(): Promise<{ granted: boolean; isNativeAndroid: boolean; message?: string }> {
    if (!this.isGranted('sms_read')) {
      return {
        granted: false,
        isNativeAndroid: false,
        message:
          'Boss, Messages / SMS permission JARVIS Settings में बंद है। कृपया Permission Control से SMS Reader Access ON करें।',
      };
    }
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasSmsPermission === 'function') {
        try {
          if (Boolean(w.JarvisAndroid.hasSmsPermission())) {
            return { granted: true, isNativeAndroid: true };
          }
          if (typeof w.JarvisAndroid.requestSmsPermission === 'function') {
            const grantedNative = await new Promise<boolean>((resolve) => {
              let resolved = false;
              const prevCallback = w.onJarvisPermissionResult;
              const timeout = setTimeout(() => {
                if (!resolved) {
                  resolved = true;
                  w.onJarvisPermissionResult = prevCallback;
                  resolve(Boolean(w.JarvisAndroid.hasSmsPermission()));
                }
              }, 8000);

              w.onJarvisPermissionResult = (perm: string, granted: boolean) => {
                if (typeof prevCallback === 'function') {
                  try {
                    prevCallback(perm, granted);
                  } catch {}
                }
                if (perm === 'READ_SMS' && !resolved) {
                  resolved = true;
                  clearTimeout(timeout);
                  w.onJarvisPermissionResult = prevCallback;
                  resolve(Boolean(granted));
                }
              };

              try {
                w.JarvisAndroid.requestSmsPermission();
              } catch {
                clearTimeout(timeout);
                resolve(false);
              }
            });

            if (!grantedNative) {
              return {
                granted: false,
                isNativeAndroid: true,
                message:
                  'Boss, SMS पढ़ने के लिए Android SMS Permission आवश्यक है। आपने permission deny कर दी है या Android ने restricted कर रखा है। कृपया App Settings से SMS permission Allow करें।',
              };
            }
            return { granted: true, isNativeAndroid: true };
          }
        } catch {}
      }
    }
    return { granted: false, isNativeAndroid: false };
  }
}

export const permissionManager = new PermissionManager();
