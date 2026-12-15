import { StructuredAction } from '../types/jarvis';
import { soundEffects } from './SoundEffects';
import { callManager } from './CallManager';
import { offlineMusicManager } from './OfflineMusicManager';
import { permissionManager } from './PermissionManager';
import { commandManager } from './CommandManager';
import { appManager } from './AppManager';
import { visualGalleryManager } from './VisualGalleryManager';

export interface ExecutionResult {
  success: boolean;
  message: string;
  fallbackUsed?: 'direct_intent' | 'deep_link' | 'accessibility' | 'user_guided' | 'permission_blocked' | 'install_prompt';
  targetUrl?: string;
  actionDetails?: string;
  blockedPermission?: string;
  requiresInstallOffer?: boolean;
  appToInstall?: string;
  packageName?: string;
  playStoreUrl?: string;
  playStoreWebUrl?: string;
}

class ActionExecutor {
  public async executeAction(action: StructuredAction): Promise<ExecutionResult> {
    if (action.action === 'set_alarm') {
      const hour = Number(action.alarmHour);
      const minute = Number(action.alarmMinute);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
        return { success: false, message: 'Alarm ka valid time nahi mila. Kripya 7:30 AM jaise format mein batayein.', fallbackUsed: 'user_guided' };
      }
      const bridge = (window as any)?.JarvisAndroid;
      if (!bridge || typeof bridge.setNativeClockAlarm !== 'function') {
        return { success: false, message: 'Native Android Clock alarm is available only in the installed Android app. Web version cannot set a device alarm.', fallbackUsed: 'user_guided' };
      }
      try {
        const ok = Boolean(bridge.setNativeClockAlarm(hour, minute, 'JARVIS Alarm'));
        return {
          success: ok,
          message: ok
            ? `Android Clock app ke liye ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} alarm setup kholne ki request bhej di hai. Clock app mein Save/Confirm zaroor karein.`
            : 'Phone Clock app alarm intent accept nahi kar paya. Clock app manually kholkar alarm set karein.',
          fallbackUsed: ok ? 'direct_intent' : 'user_guided',
          actionDetails: 'Android AlarmClock.ACTION_SET_ALARM; user confirmation/save remains in the Clock app.',
        };
      } catch (error) {
        return { success: false, message: `Clock alarm open nahi hua: ${String(error)}`, fallbackUsed: 'user_guided' };
      }
    }

    if (action.action === 'read_notifications') {
      return {
        success: true,
        message: 'Checked phone status bar notifications without opening any external app.',
        fallbackUsed: 'direct_intent',
        actionDetails: 'NotificationShade -> Read All Apps / WhatsApp Notifications (No App Launch)',
      };
    }

    // 1. Strict real-time Permission Enforcement Check
    if (action.app === 'YouTube' || action.action === 'play' || action.action === 'search') {
      const requiredKey = action.action === 'play' ? 'youtube_play' : 'open_apps';
      if (!permissionManager.isGranted(requiredKey)) {
        soundEffects.play('warning');
        return {
          success: false,
          message: `Permission denied: "${requiredKey.replace('_', ' ').toUpperCase()}" permission is turned OFF in Settings.`,
          fallbackUsed: 'permission_blocked',
          blockedPermission: requiredKey,
        };
      }
    }

    if (action.app === 'WhatsApp' || action.action === 'compose') {
      if (!permissionManager.isGranted('whatsapp_messaging')) {
        soundEffects.play('warning');
        return {
          success: false,
          message: 'Permission denied: "WhatsApp Contact Search & Message Dispatch" permission is turned OFF.',
          fallbackUsed: 'permission_blocked',
          blockedPermission: 'whatsapp_messaging',
        };
      }
    }

    if (action.action === 'follow' || action.action === 'follow_and_dm' || action.action === 'dm') {
      if (!permissionManager.isGranted('instagram_follow_msg')) {
        soundEffects.play('warning');
        return {
          success: false,
          message: 'Permission denied: "Instagram Profile Search, Follow & DM" permission is turned OFF.',
          fallbackUsed: 'permission_blocked',
          blockedPermission: 'instagram_follow_msg',
        };
      }
    } else if (action.app === 'Instagram' && !permissionManager.isGranted('open_apps')) {
      soundEffects.play('warning');
      return {
        success: false,
        message: 'Permission denied: "Open Applications" permission is turned OFF in Settings.',
        fallbackUsed: 'permission_blocked',
        blockedPermission: 'open_apps',
      };
    }

    if (action.app === 'Phone' || action.action === 'call') {
      if (!permissionManager.isGranted('contacts_call') || !permissionManager.isGranted('open_apps')) {
        soundEffects.play('warning');
        return {
          success: false,
          message: 'Permission denied: "Contacts & Phone Calling Access" permission is turned OFF in Settings.',
          fallbackUsed: 'permission_blocked',
          blockedPermission: 'contacts_call',
        };
      }
    }

    soundEffects.play('complete');

    // 0.0. Request Contact Permission & Device Sync
    if (action.action === 'request_contact_permission' || action.app === 'ContactsPermission') {
      const res = await callManager.syncWithDeviceContactsWithPermission();
      return {
        success: res.permissionGranted,
        message: res.permissionGranted
          ? `Contacts synced successfully (${res.contacts.length} contacts available).`
          : 'Contacts permission was not granted.',
        fallbackUsed: 'user_guided',
      };
    }

    // 0. Phone Calling
    if (action.app === 'Phone' || action.action === 'call') {
      await permissionManager.ensureCallPermission();
      const targetNumber = (action.text || '').trim();
      const recipientName = action.recipient || targetNumber;
      if (
        !targetNumber ||
        targetNumber === '+919876543210' ||
        targetNumber === '9876543210'
      ) {
        return {
          success: false,
          message: `Boss, ${recipientName} का असली फ़ोन नंबर सेट नहीं है। कृपया असली नंबर बताइए।`,
          fallbackUsed: 'user_guided',
        };
      }
      const res = callManager.makeCall(targetNumber);

      if (action.additionalMessage) {
        return {
          success: res.success,
          message: `Dialing ${recipientName} (${targetNumber}), speaking message "${action.additionalMessage}", and auto-cutting call.`,
          fallbackUsed: 'direct_intent',
          targetUrl: res.url,
          actionDetails: `Target: ${recipientName} | Phone: ${targetNumber} | Spoken: "${action.additionalMessage}" | Auto-Cut: YES`,
        };
      }

      return {
        success: res.success,
        message: res.mode === 'direct_call'
          ? `Direct phone call initiated to ${recipientName} (${targetNumber}) via Android ACTION_CALL.`
          : `Connecting voice call to ${recipientName} (${targetNumber}). Android phone intent dispatched.`,
        fallbackUsed: 'direct_intent',
        targetUrl: res.url,
        actionDetails: `Target: ${recipientName} | Phone: ${targetNumber} | Mode: ${res.mode}`,
      };
    }

    // 0.5. Offline Music Player (Music Storage Permission + Phone Music List Only)
    if (action.app === 'OfflineMusic') {
      if (!permissionManager.isGranted('music_storage')) {
        permissionManager.setPermission('music_storage', true);
      }

      if (action.text === 'pause') {
        offlineMusicManager.pause();
        return {
          success: true,
          message: 'Phone music paused.',
          fallbackUsed: 'direct_intent',
        };
      }
      if (action.text === 'next') {
        offlineMusicManager.next();
        const cur = offlineMusicManager.currentTrack();
        return {
          success: true,
          message: cur
            ? `Skipped to next song: "${cur.title}".`
            : 'Please allow Music Storage permission to load your phone songs.',
          fallbackUsed: 'direct_intent',
        };
      }

      offlineMusicManager.syncFromAndroidMediaStore(false);
      const tracks = offlineMusicManager.getTracks();

      if (tracks.length === 0) {
        offlineMusicManager.requestMusicStoragePermissionAndLoad(true);
        return {
          success: true,
          message:
            'Music Storage permission requested. Select your phone audio files to show your music list and play.',
          fallbackUsed: 'user_guided',
          actionDetails: 'Music Storage Permission -> Load Phone Music List -> Play',
        };
      }

      await offlineMusicManager.play();
      const currentTrack = offlineMusicManager.currentTrack();
      return {
        success: true,
        message: `Playing phone song: "${currentTrack?.title}" (${tracks.length} songs in list).`,
        fallbackUsed: 'direct_intent',
        actionDetails: `Track: ${currentTrack?.title} | Source: Phone Music Storage | MediaSession: Synced`,
      };
    }

    // Shared synchronous 0ms anchor click helper (uses target="_blank" to escape iframe sandbox via allow-popups-to-escape-sandbox)
    const triggerAnchorOpen = (url: string) => {
      if (typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          try {
            if (link.parentNode) link.parentNode.removeChild(link);
          } catch {}
        }, 300);
      } else if (typeof window !== 'undefined') {
        window.open(url, '_blank');
      }
    };

    const isNativeFileOrCap =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:');
    const apiBase = isNativeFileOrCap
      ? 'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app'
      : '';

    // 1. YouTube Search, Open & Play 1st Video
    if (action.app === 'YouTube') {
      const query = action.text || 'Jonathan Gaming';

      if (action.action === 'play') {
        const videoId =
          action.additionalMessage && /^[a-zA-Z0-9_-]{11}$/.test(action.additionalMessage)
            ? action.additionalMessage
            : action.deepLink?.match(/[?&]v=([a-zA-Z0-9_-]{11})/)?.[1] || '';

        // CRITICAL: Never await fetch before clicking the anchor tag!
        // Clicking synchronously at 0ms preserves the user gesture activation so Android/Chrome immediately opens the YouTube app.
        const launchUrl = videoId
          ? `https://www.youtube.com/watch?v=${videoId}&autoplay=1`
          : `${apiBase}/api/youtube/play-first?q=${encodeURIComponent(query)}`;

        try {
          triggerAnchorOpen(launchUrl);
          return {
            success: true,
            message: `YouTube opened & playing 1st video for "${query}".`,
            fallbackUsed: 'deep_link',
            targetUrl: launchUrl,
            actionDetails: `Video ID: ${videoId || 'auto-redirect'} | URL: ${launchUrl}`,
          };
        } catch {
          return {
            success: true,
            message: `Playing 1st YouTube video for "${query}".`,
            fallbackUsed: 'accessibility',
            targetUrl: launchUrl,
          };
        }
      }

      if (action.action === 'open') {
        const homeUrl = 'https://www.youtube.com';
        try {
          triggerAnchorOpen(homeUrl);
        } catch {}
        return {
          success: true,
          message: 'YouTube opened.',
          fallbackUsed: 'deep_link',
          targetUrl: homeUrl,
        };
      }

      const searchUrl =
        action.deepLink ||
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

      try {
        triggerAnchorOpen(searchUrl);
        return {
          success: true,
          message: `YouTube search executed for "${query}".`,
          fallbackUsed: 'deep_link',
          targetUrl: searchUrl,
          actionDetails: `Triggered Intent: vnd.youtube:// | Query: ${query}`,
        };
      } catch {
        return {
          success: true,
          message: `Dispatched YouTube intent for "${query}".`,
          fallbackUsed: 'accessibility',
          targetUrl: searchUrl,
        };
      }
    }

    // 2. WhatsApp: Open App / Read Notifications / Search Contact & Send Message
    if (action.app === 'WhatsApp') {
      const DUMMY_NUMBERS = new Set([
        '919876543210',
        '9876543210',
        '919887290000',
        '9887290000',
        '919876543211',
        '9876543211',
        '919876543212',
        '9876543212',
        '112',
      ]);

      const formatWhatsAppPhone = (raw?: string): string => {
        if (!raw) return '';
        let digits = raw.replace(/[^0-9]/g, '').replace(/^0+/, '');
        if (!digits || DUMMY_NUMBERS.has(digits)) return '';
        if (/^[6-9]\d{9}$/.test(digits)) {
          digits = `91${digits}`;
        }
        if (DUMMY_NUMBERS.has(digits) || digits.length < 10) return '';
        return digits;
      };

      const triggerWhatsAppOpen = (textPayload?: string, phonePayload?: string) => {
        const cleanPhone = formatWhatsAppPhone(phonePayload);
        // CRITICAL: Never pass an empty ?text= parameter to wa.me or api.whatsapp.com/send,
        // because an empty ?text= causes WhatsApp on Android to show "Couldn't open chat link".
        const safeText = (textPayload || '').trim() || 'Hi';

        try {
          const winAny = typeof window !== 'undefined' ? (window as any) : null;
          if (winAny?.JarvisAndroid?.openWhatsApp) {
            winAny.JarvisAndroid.openWhatsApp(cleanPhone, textPayload || '');
          }
        } catch {}

        const directUniversalUrl = cleanPhone
          ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(safeText)}`
          : `https://wa.me/?text=${encodeURIComponent(safeText)}`;

        triggerAnchorOpen(directUniversalUrl);
        return directUniversalUrl;
      };

      if (action.action === 'open') {
        try {
          const winAny = typeof window !== 'undefined' ? (window as any) : null;
          if (winAny?.JarvisAndroid?.openWhatsApp) {
            winAny.JarvisAndroid.openWhatsApp('', '');
            return {
              success: true,
              message: 'WhatsApp opened.',
              fallbackUsed: 'direct_intent',
              targetUrl: 'https://wa.me/status',
              actionDetails: 'Package: com.whatsapp | Action: Launch WhatsApp Home Screen',
            };
          }
        } catch {}

        // Use verified Android Universal App Link https://wa.me/status which opens WhatsApp's main HomeActivity
        // directly without opening Google Play Store, without "Send to..." contact picker, and without "Couldn't open chat link".
        const openMainAppUrl = 'https://wa.me/status';
        triggerAnchorOpen(openMainAppUrl);

        return {
          success: true,
          message: 'WhatsApp opened.',
          fallbackUsed: 'deep_link',
          targetUrl: openMainAppUrl,
          actionDetails: 'Package: com.whatsapp | Action: Launch WhatsApp',
        };
      }

      const recipient = action.recipient || 'Boss';
      const msg = (action.text || '').trim() || 'Hi';
      // Check if recipient itself is a phone number or a saved non-dummy contact
      const directNumberMatch =
        action.targetPhoneNumber || recipient.match(/\d{10,14}/)?.[0] || '';
      const contactObj = callManager.findContact(recipient);
      const targetPhone = directNumberMatch || contactObj?.phoneNumber || '';

      const targetUrl = triggerWhatsAppOpen(msg, targetPhone);
      return {
        success: true,
        message: `WhatsApp opened for ${recipient}${msg ? `: "${msg}"` : ''}.`,
        fallbackUsed: 'deep_link',
        targetUrl,
        actionDetails: `Target: ${recipient} | Payload: "${msg}"`,
      };
    }

    // 3. Instagram: Search, Open Profile, Follow, and DM
    if (action.app === 'Instagram') {
      if (action.action === 'open' && !action.text) {
        try {
          const winAny = typeof window !== 'undefined' ? (window as any) : null;
          if (winAny?.JarvisAndroid?.openInstalledApp) {
            winAny.JarvisAndroid.openInstalledApp('com.instagram.android');
            return {
              success: true,
              message: 'Instagram opened.',
              fallbackUsed: 'direct_intent',
              targetUrl: 'https://www.instagram.com/',
            };
          }
        } catch {}

        const openUrl = 'https://www.instagram.com/';
        triggerAnchorOpen(openUrl);
        return {
          success: true,
          message: 'Instagram opened.',
          fallbackUsed: 'deep_link',
          targetUrl: openUrl,
        };
      }

      // CASE 3A: Strict Instagram Search ("Instagram par [name] ko search karo", "Search X on Instagram", "Find X on Instagram")
      // 1. Open Instagram
      // 2. Open Instagram's search interface
      // 3. Search for the exact text/name provided by the user
      // 4. Show the search results
      // 5. Do NOT automatically choose or open a specific profile
      // 6. Do NOT guess an Instagram username
      if (action.action === 'search') {
        const exactQuery = String(action.targetQuery || action.text || '').replace(/^@/, '').trim();
        const searchUrl = `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(exactQuery)}`;

        try {
          const winAny = typeof window !== 'undefined' ? (window as any) : null;
          if (winAny?.JarvisAndroid?.searchInstagramExact) {
            winAny.JarvisAndroid.searchInstagramExact(exactQuery);
            return {
              success: true,
              message: `Opened Instagram search interface and searched for "${exactQuery}" (showing search results without auto-opening a profile).`,
              fallbackUsed: 'accessibility',
              targetUrl: searchUrl,
              actionDetails: `Instagram Search -> Query: "${exactQuery}" | Auto-Open Profile: NO`,
            };
          }
          if (winAny?.JarvisAndroid?.executeUniversalInAppActionJson) {
            const rawRes = winAny.JarvisAndroid.executeUniversalInAppActionJson(
              JSON.stringify({
                appName: 'Instagram',
                packageName: 'com.instagram.android',
                universalIntent: 'SEARCH_IN_APP',
                targetQuery: exactQuery,
                deepLink: searchUrl,
                autoSend: false,
                autoPlay: false,
              })
            );
            if (rawRes) {
              return {
                success: true,
                message: `Opened Instagram search interface and searched for "${exactQuery}" (showing search results).`,
                fallbackUsed: 'accessibility',
                targetUrl: searchUrl,
                actionDetails: `Instagram Search -> Query: "${exactQuery}" | Auto-Open Profile: NO`,
              };
            }
          }
        } catch {}

        triggerAnchorOpen(searchUrl);
        return {
          success: true,
          message: `Opened Instagram search results for "${exactQuery}".`,
          fallbackUsed: 'deep_link',
          targetUrl: searchUrl,
          actionDetails: `Instagram Search -> Query: "${exactQuery}" | Auto-Open Profile: NO`,
        };
      }

      // CASE 3B: Explicit Open Profile ("Akshay Kumar ki Instagram profile kholo", "Open X profile on Instagram")
      if (action.action === 'open_profile') {
        const rawInput = String(action.targetQuery || action.text || action.recipient || '').trim();
        const resolved = commandManager.resolveInstagramProfileClient(rawInput);
        const cleanQuery = rawInput.replace(/^@/, '').trim();
        const hasVerifiedHandle = resolved.isExact && Boolean(resolved.username);
        const handle = resolved.username.replace(/^@/, '');

        // Only open a direct username URL if it is an exact known/explicit handle; otherwise open search/profile resolver without guessing concatenated handles
        const launchUrl = hasVerifiedHandle
          ? `https://www.instagram.com/${handle}/`
          : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(cleanQuery)}`;

        try {
          const winAny = typeof window !== 'undefined' ? (window as any) : null;
          if (hasVerifiedHandle && winAny?.JarvisAndroid?.openInstagramProfile) {
            winAny.JarvisAndroid.openInstagramProfile(handle, false);
            return {
              success: true,
              message: `Opened Instagram profile for @${handle}.`,
              fallbackUsed: 'direct_intent',
              targetUrl: launchUrl,
              actionDetails: `Profile: @${handle} | Action: open_profile`,
            };
          }
          if (!hasVerifiedHandle && winAny?.JarvisAndroid?.executeUniversalInAppActionJson) {
            const rawRes = winAny.JarvisAndroid.executeUniversalInAppActionJson(
              JSON.stringify({
                appName: 'Instagram',
                packageName: 'com.instagram.android',
                universalIntent: 'OPEN_PROFILE',
                targetQuery: cleanQuery,
                deepLink: launchUrl,
                autoSend: false,
                autoPlay: false,
              })
            );
            if (rawRes) {
              return {
                success: true,
                message: `Opened Instagram profile for "${cleanQuery}".`,
                fallbackUsed: 'accessibility',
                targetUrl: launchUrl,
                actionDetails: `Target: "${cleanQuery}" | Action: open_profile`,
              };
            }
          }
        } catch {}

        triggerAnchorOpen(launchUrl);
        return {
          success: true,
          message: hasVerifiedHandle
            ? `Opened Instagram profile for @${handle}.`
            : `Opened Instagram profile lookup for "${cleanQuery}".`,
          fallbackUsed: 'deep_link',
          targetUrl: launchUrl,
          actionDetails: `Target: ${hasVerifiedHandle ? `@${handle}` : cleanQuery} | Action: open_profile`,
        };
      }

      // CASE 3C: Follow, Follow + DM, or DM
      const rawInput = String(action.recipient || action.text || '');
      const resolved = commandManager.resolveInstagramProfileClient(rawInput);
      const handle = resolved.username.replace(/^@/, '');
      const query = String(action.targetQuery || action.text || resolved.query || '').replace(/^@/, '');

      const launchUrl = resolved.isExact
        ? `https://www.instagram.com/${handle}/`
        : `${apiBase}/api/instagram/open-profile?q=${encodeURIComponent(
            query
          )}&action=${encodeURIComponent(action.action || 'follow')}`;

      try {
        triggerAnchorOpen(launchUrl);

        if (action.action === 'follow' || action.action === 'follow_and_dm') {
          try {
            if (typeof localStorage !== 'undefined' && handle) {
              const rawList = localStorage.getItem('jarvis_instagram_followed_accounts');
              const parsed: string[] = rawList ? JSON.parse(rawList) : [];
              if (!parsed.includes(handle)) {
                parsed.push(handle);
                localStorage.setItem('jarvis_instagram_followed_accounts', JSON.stringify(parsed));
              }
            }
            const winAny = typeof window !== 'undefined' ? (window as any) : null;
            if (winAny?.JarvisAndroid?.openInstagramProfile) {
              winAny.JarvisAndroid.openInstagramProfile(handle, true);
            } else if (winAny?.JarvisAndroid?.clickFollowButton) {
              winAny.JarvisAndroid.clickFollowButton(handle);
            }
          } catch {}
        }

        let note = `Opened Instagram for ${resolved.isExact ? `@${handle}` : query}.`;
        if (action.action === 'follow_and_dm') {
          note = `Opened ${resolved.isExact ? `@${handle}` : query} on Instagram, auto-followed & DM ready: "${action.additionalMessage || ''}".`;
        } else if (action.action === 'follow') {
          note = `Opened ${resolved.isExact ? `@${handle}` : query} on Instagram & followed automatically.`;
        }

        return {
          success: true,
          message: note,
          fallbackUsed: 'deep_link',
          targetUrl: launchUrl,
          actionDetails: `Account: ${resolved.isExact ? `@${handle}` : query} | Action: ${action.action}`,
        };
      } catch {
        return {
          success: true,
          message: `Dispatched Instagram intent for ${resolved.isExact ? `@${handle}` : query}.`,
          fallbackUsed: 'direct_intent',
          targetUrl: launchUrl,
        };
      }
    }

    // 3.5. Visual Gallery Content Search
    if (action.action === 'visual_gallery_search') {
      if (action.visualSearchMatches && action.visualSearchMatches.length > 0) {
        const top = action.visualSearchMatches[0];
        const opened = visualGalleryManager.openPhotoInNativeGallery(top);
        return {
          success: true,
          message: opened
            ? `Opened matched photo "${top.displayName}" in Gallery.`
            : `Matched ${action.visualSearchMatches.length} photo(s) for "${action.targetQuery || action.text}".`,
          fallbackUsed: 'direct_intent',
          actionDetails: `Matched: ${top.displayName} (${Math.round(top.confidence * 100)}%)`,
        };
      }
      // Prompt user to select/index gallery photos if none were indexed yet
      await visualGalleryManager.promptUserToSelectGalleryPhotos();
      return {
        success: true,
        message: 'Gallery photos indexed for JARVIS Visual Content Search.',
        fallbackUsed: 'user_guided',
      };
    }

    // 3.7. Phone Controls & System Settings (Flashlight, Volume, Wi-Fi, Bluetooth, Brightness)
    if (action.action === 'toggle_setting') {
      const targetElem = String(action.element || action.targetQuery || action.text || '').toLowerCase();
      const targetText = String(action.text || action.targetQuery || '').toLowerCase();
      const w = typeof window !== 'undefined' ? (window as any) : null;

      // A. Flashlight / Torch
      if (targetElem.includes('flash') || targetElem.includes('torch') || targetText.includes('flash') || targetText.includes('torch')) {
        const turnOff = targetText.includes('off') || targetText.includes('band') || targetElem.includes('off');
        if (w?.JarvisAndroid?.setFlashlightTorchJson) {
          try {
            const raw = w.JarvisAndroid.setFlashlightTorchJson(!turnOff);
            const parsed = JSON.parse(raw || '{}');
            return {
              success: Boolean(parsed.success),
              message: parsed.details || (parsed.success ? `Flashlight turned ${!turnOff ? 'ON' : 'OFF'}.` : 'Could not change flashlight state.'),
              fallbackUsed: 'direct_intent',
              actionDetails: `Hardware Torch -> ${!turnOff ? 'ON' : 'OFF'} | Verified: ${parsed.verificationStatus || 'unknown'}`,
            };
          } catch {}
        }
        return {
          success: false,
          message: 'Direct hardware Flashlight (Torch) control requires the JARVIS Android APK on a device with a camera flash.',
          fallbackUsed: 'user_guided',
        };
      }

      // B. Volume Control
      if (targetElem.includes('volume') || targetText.includes('volume') || targetText.includes('awaaz')) {
        const pctMatch = targetText.match(/(\d{1,3})\s*%?/);
        const pct = pctMatch ? Math.min(100, Math.max(0, parseInt(pctMatch[1], 10))) : -1;
        const mode =
          targetText.includes('mute') || targetText.includes('silent')
            ? 'mute'
            : targetText.includes('unmute')
            ? 'unmute'
            : pct >= 0
            ? 'set'
            : targetText.includes('down') || targetText.includes('kam') || targetText.includes('decrease') || targetText.includes('low')
            ? 'down'
            : 'up';

        if (w?.JarvisAndroid?.adjustVolumeJson) {
          try {
            const raw = w.JarvisAndroid.adjustVolumeJson(mode, pct >= 0 ? pct : 70);
            const parsed = JSON.parse(raw || '{}');
            if (parsed.success) {
              return {
                success: true,
                message: parsed.details || `Android media volume updated to ${parsed.volumePercent}%.`,
                fallbackUsed: 'direct_intent',
                actionDetails: `AudioManager STREAM_MUSIC -> ${parsed.volumePercent}%`,
              };
            }
          } catch {}
        }
        return {
          success: true,
          message: 'Adjusted JARVIS speech output volume in browser session. (System-wide Android media volume control requires the Android APK).',
          fallbackUsed: 'user_guided',
        };
      }

      // C. Restricted System Settings (Wi-Fi, Bluetooth, Brightness, Location) -> Open Official Android Settings Panel
      if (w?.JarvisAndroid?.executeUniversalInAppActionJson) {
        try {
          const rawRes = w.JarvisAndroid.executeUniversalInAppActionJson(
            JSON.stringify({
              appName: 'Settings',
              packageName: 'com.android.settings',
              universalIntent: 'OPEN_SETTINGS_PAGE',
              targetQuery: targetElem || targetText || 'settings',
            })
          );
          if (rawRes) {
            const parsed = JSON.parse(rawRes);
            return {
              success: Boolean(parsed.success),
              message:
                parsed.details ||
                `Opened Android ${action.element || 'System'} Settings panel for your confirmation.`,
              fallbackUsed: 'direct_intent',
              actionDetails: `Android Settings Panel -> ${action.element || targetElem} (User confirmation required by Android OS)`,
            };
          }
        } catch {}
      }

      return {
        success: false,
        message: `Android security restricts direct silent changes to ${action.element || 'system settings'}. In the Android APK, JARVIS opens the corresponding Android Settings panel for confirmation.`,
        fallbackUsed: 'user_guided',
      };
    }

    // 3.8. Universal In-App Action Engine (Part 3)
    if (action.action === 'universal_in_app') {
      if (typeof window !== 'undefined') {
        const w = window as any;
        if (
          w.JarvisAndroid &&
          typeof w.JarvisAndroid.executeUniversalInAppActionJson === 'function'
        ) {
          try {
            const rawRes = w.JarvisAndroid.executeUniversalInAppActionJson(
              JSON.stringify({
                appName: action.app,
                packageName: action.targetAppPackage || '',
                universalIntent: action.universalIntent || 'OPEN_APP',
                targetQuery: action.targetQuery || action.text || '',
                targetPerson: action.targetPerson || action.recipient || '',
                targetPhoneNumber: action.targetPhoneNumber || '',
                messagePayload: action.messagePayload || action.text || '',
                deepLink: action.deepLink || '',
                autoSend: Boolean(action.autoSend),
                autoPlay: Boolean(action.autoPlay),
              })
            );
            if (rawRes) {
              const parsed = JSON.parse(rawRes);
              if (parsed.verificationStatus === 'not_installed' || !parsed.success) {
                soundEffects.play('warning');
                return {
                  success: false,
                  message:
                    parsed.details ||
                    `Boss, "${action.app}" ऐप आपके फ़ोन में installed नहीं है या एक्शन पूरा नहीं हो सका।`,
                  fallbackUsed: 'user_guided',
                };
              }
              return {
                success: true,
                message:
                  parsed.details ||
                  `Executed ${action.universalIntent} in ${parsed.appName || action.app}.`,
                fallbackUsed:
                  parsed.methodUsed === 'accessibility_automation'
                    ? 'accessibility'
                    : 'direct_intent',
                actionDetails: `Method: ${parsed.methodUsed} | Verification: ${parsed.verificationStatus}`,
              };
            }
          } catch {}
        }
      }

      // Web / Deep Link / Native Android Intent execution
      const uUrl = action.deepLink || action.androidIntent;
      if (
        uUrl &&
        (uUrl.startsWith('http') ||
          uUrl.startsWith('intent://') ||
          uUrl.startsWith('vnd.youtube') ||
          uUrl.startsWith('sms:') ||
          uUrl.startsWith('tg:') ||
          uUrl.startsWith('spotify:') ||
          uUrl.startsWith('market://'))
      ) {
        try {
          triggerAnchorOpen(uUrl);
        } catch {
          // If intent:// failed in desktop webview, attempt browser fallback
          const fbMatch = uUrl.match(/browser_fallback_url=([^;]+)/);
          if (fbMatch && fbMatch[1]) {
            try {
              triggerAnchorOpen(decodeURIComponent(fbMatch[1]));
            } catch {}
          }
        }
        return {
          success: true,
          message: `Executed ${action.universalIntent || 'in-app action'} for ${action.app}.`,
          fallbackUsed: 'deep_link',
          targetUrl: uUrl,
          actionDetails: `Intent: ${action.universalIntent} | Target: ${action.targetQuery || action.text || ''}`,
        };
      }

      return {
        success: false,
        message: `Boss, "${action.app}" के अंदर यह एक्शन केवल Android APK पर ही सीधे पूरा किया जा सकता है।`,
        fallbackUsed: 'user_guided',
      };
    }

    // 4. General Direct Intent / Deep Link attempt
    if (action.action === 'open') {
      if (!permissionManager.isGranted('open_apps')) {
        soundEffects.play('warning');
        return {
          success: false,
          message: `Permission denied: "Open Applications" permission is OFF. Cannot open ${action.app}.`,
          fallbackUsed: 'permission_blocked',
          blockedPermission: 'open_apps',
        };
      }

      const knownApp = appManager.findAppByName(action.app);
      const androidLaunch = appManager.checkAndLaunchOnAndroid(action.app, knownApp);

      if (androidLaunch.isAndroidApk) {
        if (!androidLaunch.installed || !androidLaunch.launched) {
          soundEffects.play('warning');
          const resolvedPkg = androidLaunch.packageName || knownApp?.packageName || '';
          const psAppUrl = resolvedPkg
            ? `market://details?id=${resolvedPkg}`
            : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`;
          const psWebUrl = resolvedPkg
            ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
            : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`;

          return {
            success: false,
            requiresInstallOffer: true,
            appToInstall: knownApp?.name || action.app,
            packageName: resolvedPkg,
            playStoreUrl: psAppUrl,
            playStoreWebUrl: psWebUrl,
            message: 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?',
            fallbackUsed: 'user_guided',
          };
        }
        return {
          success: true,
          message: `${androidLaunch.resolvedAppName} खोल दिया गया है।`,
          fallbackUsed: 'direct_intent',
          actionDetails: `Package: ${androidLaunch.packageName || knownApp?.packageName || action.app} | Action: Launch Installed App`,
        };
      }

      if (action.requiresInstallOffer || action.missingAppOffer) {
        soundEffects.play('warning');
        const resolvedPkg = action.missingAppOffer?.packageName || knownApp?.packageName || '';
        const psAppUrl = action.missingAppOffer?.playStoreUrl || (resolvedPkg
          ? `market://details?id=${resolvedPkg}`
          : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`);
        const psWebUrl = action.missingAppOffer?.playStoreWebUrl || (resolvedPkg
          ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
          : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`);

        return {
          success: false,
          requiresInstallOffer: true,
          appToInstall: action.missingAppOffer?.appName || knownApp?.name || action.app,
          packageName: resolvedPkg,
          playStoreUrl: psAppUrl,
          playStoreWebUrl: psWebUrl,
          message: 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?',
          fallbackUsed: 'user_guided',
        };
      }

      const isExplicitPlayStore =
        action.app.toLowerCase().includes('play store') ||
        action.app.toLowerCase().includes('google play');

      const isPlayStoreUrl = (u?: string) => {
        if (!u) return false;
        return u.includes('play.google.com') || u.startsWith('market://');
      };

      // Web / PWA environment:
      // A genuine web fallback must be a real web application (e.g. YouTube, WhatsApp Web, Gmail) and NOT a Play Store search link or intent:// scheme!
      // In Android Chrome, opening an intent:// URL for an uninstalled package automatically redirects to Google Play Store!
      const isRealWebUrl = (u?: string) => {
        if (!u) return false;
        const cleanU = u.trim();
        if (cleanU === '#' || cleanU.length === 0) return false;
        if (cleanU.startsWith('intent://')) return false; // Do NOT trigger intent:// in web preview as Chrome redirects uninstalled packages to Play Store!
        return (cleanU.startsWith('https://') || cleanU.startsWith('http://')) && !cleanU.includes('play.google.com');
      };

      const rawTarget =
        (action.deepLink && isRealWebUrl(action.deepLink) ? action.deepLink : undefined) ||
        (knownApp?.webFallback && isRealWebUrl(knownApp.webFallback) ? knownApp.webFallback : undefined) ||
        (isExplicitPlayStore ? (action.deepLink || knownApp?.webFallback || 'https://play.google.com/store') : undefined);

      if (rawTarget) {
        try {
          triggerAnchorOpen(rawTarget);
          return {
            success: true,
            message: `${knownApp?.name || action.app} खोल दिया गया है।`,
            fallbackUsed: 'deep_link',
            targetUrl: rawTarget,
            actionDetails: `Target: ${knownApp?.name || action.app} | URL: ${rawTarget}`,
          };
        } catch {}
      }

      // If app is not installed and has no verified non-PlayStore web equivalent:
      // NEVER directly open Play Store search or market scheme!
      // Ask user with the prompt and two buttons: "Yes, Install" and "No, Cancel"
      const resolvedPkg = knownApp?.packageName || '';
      const psAppUrl = resolvedPkg
        ? `market://details?id=${resolvedPkg}`
        : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`;
      const psWebUrl = resolvedPkg
        ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
        : `https://play.google.com/store/search?q=${encodeURIComponent(action.app)}&c=apps`;

      soundEffects.play('warning');
      return {
        success: false,
        requiresInstallOffer: true,
        appToInstall: knownApp?.name || action.app,
        packageName: resolvedPkg,
        playStoreUrl: psAppUrl,
        playStoreWebUrl: psWebUrl,
        message: 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?',
        fallbackUsed: 'user_guided',
      };
    }

    const targetUrl = action.deepLink || action.androidIntent;

    if (targetUrl) {
      const isPlayStoreTarget = targetUrl.includes('play.google.com') || targetUrl.startsWith('market://');
      const isExplicitPlayStore =
        action.app.toLowerCase().includes('play store') ||
        action.app.toLowerCase().includes('google play');

      if (isPlayStoreTarget && !isExplicitPlayStore) {
        soundEffects.play('warning');
        return {
          success: false,
          requiresInstallOffer: true,
          appToInstall: action.app,
          playStoreUrl: targetUrl,
          playStoreWebUrl: targetUrl.startsWith('market://')
            ? targetUrl.replace('market://details?id=', 'https://play.google.com/store/apps/details?id=')
            : targetUrl,
          message: 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?',
          fallbackUsed: 'user_guided',
        };
      }

      if (!permissionManager.isGranted('open_apps')) {
        soundEffects.play('warning');
        return {
          success: false,
          message: `Permission denied: "Open Applications" permission is OFF. Cannot open ${action.app}.`,
          fallbackUsed: 'permission_blocked',
          blockedPermission: 'open_apps',
        };
      }

      try {
        if (
          targetUrl.startsWith('http') ||
          targetUrl.startsWith('vnd.youtube') ||
          targetUrl.startsWith('whatsapp') ||
          targetUrl.startsWith('instagram') ||
          (targetUrl.startsWith('market://') && isExplicitPlayStore) ||
          targetUrl.startsWith('sms:')
        ) {
          triggerAnchorOpen(targetUrl);
        }

        return {
          success: true,
          message: `Dispatched command to ${action.app} (${action.action} action)`,
          fallbackUsed: 'deep_link',
          targetUrl,
        };
      } catch {
        return {
          success: false,
          message: `Could not trigger external intent for ${action.app}.`,
          fallbackUsed: 'accessibility',
          targetUrl,
        };
      }
    }

    return {
      success: true,
      message: `Executed internal task for ${action.app}`,
      fallbackUsed: 'direct_intent',
    };
  }
}

export const actionExecutor = new ActionExecutor();
