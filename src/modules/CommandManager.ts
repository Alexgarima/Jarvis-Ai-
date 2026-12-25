// Gemini / maintainer note: deterministic Hindi/Hinglish command parser. Preserve existing normalization and action contracts; do not move local commands behind the online LLM.
import { StructuredAction } from '../types/jarvis';
import { appManager } from './AppManager';
import { callManager } from './CallManager';
import { intentClassifier } from './IntentClassifier';
import { universalActionEngine } from './UniversalActionEngine';
import { webSearchLinkManager } from './WebSearchLinkManager';
import { liveVoiceSessionManager } from './LiveVoiceSessionManager';

class CommandManager {
  private hasInstagramMention(input: string): boolean {
    return /(?:\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\b|इंस्टाग्राम|इंस्टा)/i.test(
      String(input || '')
    );
  }

  private normalizeHindiAndTypos(input: string): string {
    return String(input || '')
      .replace(/नोटिफिकेशंस|नोटिफिकेशन|नोटीफिकेशन|सूचना/g, ' notification ')
      .replace(/notifcations?|notifikasons?|notifictions?|notfications?|notif\b/gi, 'notification')
      .replace(/मैसेजेस|मैसेज|मेसेज|संदेश|सन्देश/g, ' message ')
      .replace(/व्हाट्सएप|वाट्सएप|व्हाट्सऐप|वॉट्सऐप/g, ' whatsapp ')
      .replace(/इंस्टाग्राम|इंस्टा/g, ' instagram ')
      .replace(/यूट्यूब|यू ट्यूब/g, ' youtube ')
      .replace(/ट्रूकॉलर|ट्रू कॉलर/g, ' truecaller ')
      .replace(/पेटीएम|पे टीएम/g, ' paytm ')
      .replace(/फोनपे|फ़ोनपे/g, ' phonepe ')
      .replace(/जीमेल/g, ' gmail ')
      .replace(/ईमेल्स|ईमेल|मेल्स|मेल/g, ' email ')
      .replace(/सुरक्षित|सेफ/g, ' safe ')
      .replace(/संदिग्ध|फिशिंग|फ्रॉड/g, ' suspicious ')
      .replace(/फ्री\s*फायर/g, ' free fire ')
      .replace(/प्ले\s*स्टोर/g, ' play store ')
      .replace(/कॉन्टैक्ट्स|कॉन्टैक्ट|कांटेक्ट्स|कांटेक्ट/g, ' contacts ')
      .replace(/एसएमएस/g, ' sms ')
      .replace(/फ़ोन|फोन/g, ' phone ')
      .replace(/कॉल/g, ' call ')
      .replace(/म्यूजिक|म्यूज़िक|गाना|सॉन्ग/g, ' music ')
      .replace(/बजाओ|चलाओ|प्ले|सुनाओ/g, ' play ')
      .replace(/खोलो|खोल|ओपन|चालू/g, ' open ')
      .replace(/किसका|किस का|किस-किस|किस किस|कौन सा|कौन-सा/g, ' kiska ')
      .replace(/कितने|कितना|कितनी/g, ' kitne ')
      .replace(/कोई/g, ' koi ')
      .replace(/नया|नये|नए/g, ' naya ')
      .replace(/आज/g, ' aaj ')
      .replace(/मेरे|मेरा|मेरी/g, ' mere ')
      .replace(/यह|ये|इस/g, ' ye ')
      .replace(/को/g, ' ko ')
      .replace(/करो|करें|कर/g, ' karo ')
      .replace(/आया|आए|आये|पड़ा|पड़े/g, ' aaya ')
      .replace(/पढ़ो|पढ़े|बताओ|दिखाओ|चेक|देखो/g, ' padho ')
      .replace(/सभी ऐप|सारे ऐप|ऑल ऐप्स|ऑल ऐप/g, ' all apps ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  public parseNaturalCommand(rawText: string): StructuredAction {
    const text = this.normalizeHindiAndTypos(rawText);
    const lower = text.toLowerCase();
    const rawLower = String(rawText || '').toLowerCase().trim();
    const liveContext = liveVoiceSessionManager.getContext();

    // 0. Live Voice Session Controls ("Jarvis Live Mode chalu/band karo", "Stop listening", "pause", "resume", "wapas JARVIS par aao")
    const liveCtrl = liveVoiceSessionManager.detectLiveModeControl(rawText);
    if (liveCtrl) {
      return {
        app: 'JARVIS',
        screen: 'LiveVoice',
        element: 'live_mode_control',
        text: rawText,
        action: 'live_mode_control',
        liveControlAction: liveCtrl,
        confirmationRequired: false,
      };
    }

    const hasExplicitLaunchOrMediaVerb =
      /\b(?:kholo|open|launch|chalu\s*karo|play|chalao|bajao|pause|roko|band\s+karo|badhao|pichhe|forward|rewind|comments|channel|latest|full\s*screen|fullscreen|scroll|click|dabao|padho|read|bhejo|likho|chat\s+karo)\b/i.test(
        rawLower
      );

    const isInfoQuestionNotControl =
      (/\b(?:kaise|kyun|kyu|kya\s+hota|tarika|tareeka|install\s+(?:kese|kaise|karna|karne|karu|karun)|download\s+(?:kese|kaise|karna|karne|karu)|how\s+to|how\s+does|why\s+is|why\s+do|what\s+is|explain|difference\s+between|short\s+answer|previously|last\s+question|python|javascript|typescript|java|c\+\+|html|css|sql|bash|script|code|program|algorithm|snippet|syntax)\b/i.test(
        rawLower
      ) &&
        !hasExplicitLaunchOrMediaVerb);

    // 0.00-YT. Real Active YouTube Player & Channel Voice Controls
    if (!isInfoQuestionNotControl && !rawLower.includes('whatsapp') && !rawLower.includes('instagram')) {
      // Explicit plain YouTube open ("Jarvis, YouTube kholo", "YouTube kholo", "Open YouTube")
      if (
        /^(?:hey\s+|ok\s+|hello\s+)?(?:jarvis[,:\s]*)?(?:youtube\s+(?:app\s+)?(?:ko\s+)?(?:kholo|open|khol\s*do|launch|chalu\s*karo)|(?:kholo|open|launch)\s+youtube)[.!]?$/i.test(
          rawLower
        )
      ) {
        return {
          app: 'YouTube',
          screen: 'Home',
          element: 'main_feed',
          text: '',
          action: 'youtube_control',
          youtubeControl: { subAction: 'open' },
          confirmationRequired: false,
          deepLink: 'https://youtube.com',
          androidIntent: 'vnd.youtube://',
          requiredPermission: 'open_apps',
        };
      }

      // YouTube close / exit
      if (/\b(?:youtube\s+(?:band|close|exit)\s*(?:karo|kardo)?|(?:band|close|exit)\s+youtube)\b/i.test(rawLower)) {
        return {
          app: 'YouTube',
          screen: 'Main',
          element: 'close_youtube',
          text: rawText,
          action: 'youtube_control',
          youtubeControl: { subAction: 'close' },
          confirmationRequired: false,
        };
      }

      // Fullscreen toggle ("Video full screen karo", "Full screen karo", "Exit fullscreen")
      if (
        /\b(?:full\s*screen|fullscreen)\b/i.test(rawLower) &&
        /\b(?:karo|kardo|kar|on|off|toggle|exit|band|mode)\b/i.test(rawLower)
      ) {
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'fullscreen_button',
          text: rawText,
          action: 'youtube_control',
          youtubeControl: { subAction: 'fullscreen' },
          confirmationRequired: false,
        };
      }

      // Seek forward / backward ("Aage 30 second badhao", "Pichhe 10 second karo", "Skip 20 seconds")
      const seekMatch = rawLower.match(
        /\b(?:(aage|forward|skip)|(pichhe|peeche|back|backward|rewind))\b[^0-9]*?(\d+)?\s*(?:seconds?|secs?|sec)?\b|\b(\d+)\s*(?:seconds?|secs?|sec)\s+(?:(aage|forward|badhao|skip)|(pichhe|peeche|back|backward|rewind|karo))\b/i
      );
      if (
        seekMatch &&
        (/\b(?:second|secs?|sec|aage\s+badhao|pichhe\s+karo|peeche\s+karo|forward|rewind|skip)\b/i.test(rawLower)) &&
        !/\btimer\b/i.test(rawLower)
      ) {
        const isBackward = Boolean(
          seekMatch[2] || seekMatch[6] || /\b(?:pichhe|peeche|rewind|backward|back)\b/i.test(rawLower)
        );
        const secVal = Number(seekMatch[3] || seekMatch[4] || (isBackward ? 10 : 30));
        const safeSeconds = Number.isFinite(secVal) && secVal > 0 ? Math.min(120, secVal) : isBackward ? 10 : 30;
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: isBackward ? 'seek_backward' : 'seek_forward',
          text: `${safeSeconds}`,
          action: 'youtube_control',
          youtubeControl: {
            subAction: isBackward ? 'seek_backward' : 'seek_forward',
            seekSeconds: safeSeconds,
          },
          confirmationRequired: false,
        };
      }

      // Comments open ("Comments kholo", "Comment section kholo", "Open comments")
      if (
        /\bcomments?\b/i.test(rawLower) &&
        /\b(?:kholo|open|dikhao|show|padho|read|karo)\b/i.test(rawLower)
      ) {
        return {
          app: 'YouTube',
          screen: 'Comments',
          element: 'comments_section',
          text: rawText,
          action: 'youtube_control',
          youtubeControl: { subAction: 'open_comments' },
          confirmationRequired: false,
        };
      }

      // Channel latest video ("Is channel ki latest video chalao", "Iski latest video chalao", "CarryMinati ki latest video chalao")
      if (
        /\b(?:latest|new|sabse\s*nayi|naya)\s+video\b/i.test(rawLower) &&
        /\b(?:chalao|play|chala|lagao|open|kholo|baja)\b/i.test(rawLower)
      ) {
        let namedChannel = '';
        const chMatch = rawText.match(
          /^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)?[,:\s]*(.+?)\s+(?:ka|ki|ke)\s+(?:channel\s+(?:ki|ka)\s+)?latest\s+video/i
        );
        if (chMatch && chMatch[1]) {
          const candidate = chMatch[1].replace(/\b(?:youtube\s+par|is\s+channel|iski|iska|uske|uski|unke|unki|his|her|this)\b/gi, '').trim();
          if (candidate && candidate.length > 1) {
            namedChannel = candidate;
          }
        }
        if (!namedChannel && /\b(?:iski|iska|is\s+channel|uski|uska)\b/i.test(rawLower) && liveContext.lastChannel) {
          namedChannel = liveContext.lastChannel;
        }
        return {
          app: 'YouTube',
          screen: 'ChannelVideos',
          element: 'latest_video',
          text: namedChannel || 'latest_video',
          action: 'youtube_control',
          youtubeControl: {
            subAction: 'play_latest_video',
            targetChannel: namedChannel || undefined,
          },
          confirmationRequired: false,
        };
      }

      // Open channel ("Is channel ko kholo" or "CarryMinati ka channel kholo")
      if (
        /\bchannel\b/i.test(rawLower) &&
        /\b(?:kholo|open|dikhao|show|jao)\b/i.test(rawLower) &&
        !/\b(?:banaye|kaise|monetiz|setting|delete|tv)\b/i.test(rawLower)
      ) {
        const isCurrentChannel = /\b(?:is|this|ye|yeh)\s+channel\b/i.test(rawLower);
        let channelName = '';
        if (!isCurrentChannel) {
          const nameMatch = rawText
            .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
            .match(/^(.+?)\s+(?:ka|ki|ke|ko)?\s*channel\b/i);
          if (nameMatch && nameMatch[1]) {
            channelName = nameMatch[1]
              .replace(/\b(?:youtube\s+par|youtube\s+mein|open|kholo|search|karke)\b/gi, '')
              .trim();
          }
          if (!channelName) {
            const afterOpen = rawText.match(/\bchannel\s+(?:kholo|open)\s+(.+)$/i);
            if (afterOpen && afterOpen[1]) channelName = afterOpen[1].trim();
          }
        }
        return {
          app: 'YouTube',
          screen: 'Channel',
          element: 'channel_header',
          text: channelName || 'current_channel',
          action: 'youtube_control',
          youtubeControl: {
            subAction: 'open_channel',
            targetChannel: channelName || undefined,
          },
          confirmationRequired: false,
        };
      }

      // Pause / Play currently visible YouTube video ("Video pause karo", "Is video ko play karo")
      if (
        /\b(?:(?:is\s+|ye\s+)?video\s+(?:ko\s+)?pause\s*(?:karo|kardo)?|pause\s+(?:the\s+)?video|youtube\s+pause\s*(?:karo)?)\b/i.test(
          rawLower
        )
      ) {
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'pause_button',
          text: 'pause',
          action: 'youtube_control',
          youtubeControl: { subAction: 'pause' },
          confirmationRequired: false,
        };
      }

      if (
        /^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:is\s+|ye\s+|this\s+|current\s+)?video\s+(?:ko\s+)?(?:play|resume|chalao|chala\s*do)\s*(?:karo|kardo)?[.!]?$/i.test(
          rawLower
        ) ||
        /^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:play|resume)\s+(?:this\s+|the\s+)?video[.!]?$/i.test(rawLower)
      ) {
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'play_button',
          text: 'play',
          action: 'youtube_control',
          youtubeControl: { subAction: 'play' },
          confirmationRequired: false,
        };
      }
    }

    // 0.00-WA. Real WhatsApp Accessibility Control (Open Chat / Search Chats / Read Visible Messages / Safe Draft)
    if (!isInfoQuestionNotControl && !rawLower.includes('instagram') && !rawLower.includes('gmail')) {
      const mentionsWhatsApp = rawLower.includes('whatsapp') || liveContext.lastApp === 'WhatsApp';

      // "WhatsApp mein back jao" / "chat se back jao"
      if (
        (rawLower.includes('whatsapp') || liveContext.lastApp === 'WhatsApp') &&
        /\b(?:back\s+jao|peeche\s+jao|go\s+back|chat\s+band\s+karo|chat\s+se\s+bahar)\b/i.test(rawLower)
      ) {
        return {
          app: 'WhatsApp',
          screen: 'Chat',
          element: 'back_button',
          text: 'back',
          action: 'whatsapp_control',
          whatsappControl: { subAction: 'navigate_back' },
          confirmationRequired: false,
        };
      }

      // "Rahul ko chat karo", "Rahul ki chat kholo", "WhatsApp par Rahul ki chat kholo"
      const openChatMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(
          /^(?:whatsapp\s+(?:par|pe|mein|me)\s+)?([a-zA-Z\u0900-\u097F0-9.\s]{2,28}?)\s+(?:ko|ki|ka|ke)\s+(?:chat|whatsapp\s+chat)\s*(?:karo|kholo|open|khol\s*do|kar\s*do)?$/i
        ) ||
        rawText
          .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
          .match(/^(?:whatsapp\s+(?:par|pe|mein|me)\s+)?(?:open\s+chat\s+(?:with|for)?|chat\s+(?:with|karo))\s+([a-zA-Z\u0900-\u097F0-9.\s]{2,28})$/i);

      if (openChatMatch && openChatMatch[1]) {
        const contactName = openChatMatch[1].replace(/\b(?:whatsapp|chat|par|pe|mein|me)\b/gi, '').trim();
        if (contactName) {
          return {
            app: 'WhatsApp',
            screen: 'Conversation',
            element: 'chat_row',
            recipient: contactName,
            text: contactName,
            action: 'whatsapp_control',
            whatsappControl: {
              subAction: 'open_chat',
              contact: contactName,
            },
            confirmationRequired: false,
            requiredPermission: 'whatsapp_messaging',
          };
        }
      }

      // "WhatsApp mein Rahul search karo" / "chats mein Rahul search karo"
      const waSearchMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(/^(?:whatsapp|chats?)\s+(?:mein|me|par|pe)\s+(.+?)\s+(?:search|dhoondo|khojo|find)\s*(?:karo|kar)?$/i);
      if (waSearchMatch && waSearchMatch[1]) {
        const q = waSearchMatch[1].trim();
        return {
          app: 'WhatsApp',
          screen: 'SearchChats',
          element: 'search_chats',
          text: q,
          action: 'whatsapp_control',
          whatsappControl: {
            subAction: 'search_chats',
            query: q,
          },
          confirmationRequired: false,
        };
      }

      // Read visible messages inside currently open WhatsApp chat
      // ("WhatsApp messages padho", "chat ke messages padho", "visible messages padho", "saamne ke messages padho")
      if (
        (/\b(?:chat\s+ke\s+messages?|visible\s+messages?|saamne\s+(?:ke\s+)?messages?|whatsapp\s+(?:ke\s+)?messages?)\b/i.test(
          rawLower
        ) &&
          /\b(?:padho|read|batao|sunao|dikhao)\b/i.test(rawLower) &&
          !/\bnotification\b/i.test(rawLower)) ||
        (mentionsWhatsApp &&
          /\b(?:message\s+padho|messages\s+padho|read\s+messages|chat\s+padho)\b/i.test(rawLower) &&
          !/\bnotification\b/i.test(rawLower))
      ) {
        return {
          app: 'WhatsApp',
          screen: 'Conversation',
          element: 'message_list',
          text: 'read_visible_messages',
          action: 'whatsapp_control',
          whatsappControl: { subAction: 'read_visible_messages' },
          confirmationRequired: false,
        };
      }

      // Dictated WhatsApp Draft with Explicit Confirmation Safeguard:
      // e.g. "Usko message bhejo, main 10 minute mein aa raha hoon"
      // or "WhatsApp par Rahul ko message bhejo main 10 minute mein aa raha hoon"
      const pronounMsgMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(
          /^(?:ab\s+)?(usko|use|unhe|unko|him|her)\s+(?:whatsapp\s+(?:par|pe|mein|me)\s+)?(?:message|msg)\s+(?:bhejo|send(?:\s+karo)?|likho|type\s+karo|karo)\s*[,:\-]?\s*(.+)$/i
        );
      if (pronounMsgMatch && (liveContext.lastContact || liveContext.lastApp === 'WhatsApp')) {
        const contactName = liveContext.lastContact || '';
        const draftBody = pronounMsgMatch[2]
          .replace(/^(?:ki|that)\s+/i, '')
          .replace(/[.।]+$/, '')
          .trim();
        if (draftBody) {
          return {
            app: 'WhatsApp',
            screen: 'Conversation',
            element: 'message_input',
            recipient: contactName,
            text: draftBody,
            messagePayload: draftBody,
            action: 'whatsapp_control',
            whatsappControl: {
              subAction: 'draft_message',
              contact: contactName || undefined,
              messageText: draftBody,
              confirmedByUser: false,
            },
            confirmationRequired: true,
            confirmedByUser: false,
            requiredPermission: 'whatsapp_messaging',
          };
        }
      }

      // Explicit "[Name] ko WhatsApp par message bhejo: ..."
      const explicitWaMsgMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(
          /^(?:whatsapp\s+(?:par|pe|mein|me)\s+)?([a-zA-Z\u0900-\u097F0-9.\s]{2,26}?)\s+ko\s+(?:whatsapp\s+(?:par|pe|mein|me)\s+)?(?:message|msg)\s+(?:bhejo|send|likho|karo)\s*[,:\-]?\s*(.+)$/i
        );
      if (
        explicitWaMsgMatch &&
        (rawLower.includes('whatsapp') ||
          liveContext.lastApp === 'WhatsApp' ||
          /\b(?:bhejo|likho)\b/i.test(rawLower)) &&
        !/\b(?:text\s+message|sms|telegram|instagram|insta)\b/i.test(rawLower)
      ) {
        const contactName = explicitWaMsgMatch[1].replace(/\b(?:whatsapp|par|pe|mein|me)\b/gi, '').trim();
        const draftBody = explicitWaMsgMatch[2]
          .replace(/^(?:ki|that)\s+/i, '')
          .replace(/[.।]+$/, '')
          .trim();
        if (contactName && contactName.toLowerCase() !== 'whatsapp' && draftBody) {
          return {
            app: 'WhatsApp',
            screen: 'Conversation',
            element: 'message_input',
            recipient: contactName,
            text: draftBody,
            messagePayload: draftBody,
            action: 'whatsapp_control',
            whatsappControl: {
              subAction: 'draft_message',
              contact: contactName,
              messageText: draftBody,
              confirmedByUser: false,
            },
            confirmationRequired: true,
            confirmedByUser: false,
            requiredPermission: 'whatsapp_messaging',
          };
        }
      }
    }

    // 0.00-UI. Real Screen UI Controls via JarvisAccessibilityService
    if (!isInfoQuestionNotControl) {
      // Scroll / Swipe ("niche scroll karo", "scroll down", "upar scroll karo", "scroll up")
      if (
        /\b(?:scroll\s+(?:down|up|left|right)|(?:niche|neeche|down)\s+scroll|(?:upar|up)\s+scroll|swipe\s+(?:left|right|up|down)|thoda\s+(?:niche|neeche|upar)\s+(?:karo|jao))\b/i.test(
          rawLower
        )
      ) {
        const dir: 'down' | 'up' | 'left' | 'right' = /\b(?:upar|up)\b/i.test(rawLower)
          ? 'up'
          : /\bleft\b/i.test(rawLower)
          ? 'left'
          : /\bright\b/i.test(rawLower)
          ? 'right'
          : 'down';
        return {
          app: liveContext.lastApp || 'Android',
          screen: 'CurrentScreen',
          element: `scroll_${dir}`,
          text: dir,
          action: 'app_ui_control',
          accessibilityControl: { command: 'SCROLL', direction: dir },
          confirmationRequired: false,
        };
      }

      // Read visible screen text ("screen padho", "screen par kya likha hai", "read screen")
      if (
        /\b(?:read\s+(?:the\s+)?screen|screen\s+padho|screen\s+par\s+kya\s+(?:hai|likha)|saamne\s+kya\s+(?:hai|likha)|screen\s+read\s+karo)\b/i.test(
          rawLower
        )
      ) {
        return {
          app: liveContext.lastApp || 'Android',
          screen: 'CurrentScreen',
          element: 'screen_reader',
          text: 'read_screen',
          action: 'app_ui_control',
          accessibilityControl: { command: 'READ_SCREEN' },
          confirmationRequired: false,
        };
      }

      // Global Back / Home / Recents
      if (/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:back\s+jao|peeche\s+jao|pichhe\s+jao|go\s+back|back\s+karo)[.!]?$/i.test(rawLower)) {
        return {
          app: 'Android',
          screen: 'Navigation',
          element: 'global_back',
          text: 'back',
          action: 'app_ui_control',
          accessibilityControl: { command: 'GLOBAL_BACK' },
          confirmationRequired: false,
        };
      }
      if (/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:home\s+(?:par|pe)\s+jao|home\s+screen\s+(?:par\s+jao|kholo)|go\s+home)[.!]?$/i.test(rawLower)) {
        return {
          app: 'Android',
          screen: 'Navigation',
          element: 'global_home',
          text: 'home',
          action: 'app_ui_control',
          accessibilityControl: { command: 'GLOBAL_HOME' },
          confirmationRequired: false,
        };
      }
      if (/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:recent\s+apps?|recents?)\s*(?:kholo|dikhao|show|open)?[.!]?$/i.test(rawLower)) {
        return {
          app: 'Android',
          screen: 'Navigation',
          element: 'global_recents',
          text: 'recents',
          action: 'app_ui_control',
          accessibilityControl: { command: 'RECENTS' },
          confirmationRequired: false,
        };
      }

      // Dismiss unexpected ad/promo popup ("popup hatao", "ad skip karo", "skip ad")
      if (/\b(?:popup\s+hatao|dismiss\s+popup|ad\s+skip\s+karo|skip\s+ad|ad\s+hatao)\b/i.test(rawLower)) {
        return {
          app: 'Android',
          screen: 'PopupRecovery',
          element: 'dismiss_popup',
          text: 'dismiss',
          action: 'app_ui_control',
          accessibilityControl: { command: 'DISMISS_UNEXPECTED_POPUP' },
          confirmationRequired: false,
        };
      }

      // Click explicit UI button ("Subscribe par click karo", "click Subscribe", "Like button dabao")
      const clickBeforeMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(/^(.+?)\s+(?:button\s+)?(?:par\s+click\s+karo|ko\s+click\s+karo|par\s+tap\s+karo|dabao|click\s+karo)$/i);
      const clickAfterMatch = rawText
        .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|jarvis)[,:\s]*/i, '')
        .match(/^(?:click|tap)(?:\s+on)?\s+(.+)$/i);
      const clickTarget = (clickBeforeMatch?.[1] || clickAfterMatch?.[1] || '')
        .replace(/\b(?:button|par|pe|ko)\b/gi, '')
        .trim();
      if (
        clickTarget &&
        !/\b(?:photo|selfie|pic|picture)\b/i.test(clickTarget) &&
        !/\b(?:install|download|tarika|tareeka|banao|game|app|apk)\b/i.test(rawLower)
      ) {
        return {
          app: liveContext.lastApp || 'Android',
          screen: 'CurrentScreen',
          element: clickTarget,
          text: clickTarget,
          action: 'app_ui_control',
          accessibilityControl: { command: 'CLICK_TEXT', targetText: clickTarget },
          confirmationRequired: false,
        };
      }
    }

    // Default Digital Assistant setup command (Android RoleManager / Voice Input Settings)
    const asksDefaultAssistant =
      (/\b(?:default\s+(?:digital\s+)?assistant|digital\s+assistant|voice\s+assistant\s+setting|power\s+button\s+assistant)\b/i.test(lower) ||
        (/डिफॉल्ट|डिफ़ॉल्ट|असिस्टेंट/.test(rawText) && /(?:सेट|बनाओ|खोलो|करो|set|banao|karo|open|kholo)/i.test(lower))) &&
      /\b(?:set|banao|bana|karo|kholo|open|enable|change|badlo|lagao|make|activate)\b|बनाओ|सेट|खोलो/i.test(lower);
    if (asksDefaultAssistant) {
      return {
        app: 'JARVIS',
        screen: 'DefaultAssistant',
        element: 'default_assistant_btn',
        text: rawText,
        action: 'open_assistant_settings',
        confirmationRequired: false,
      };
    }

    // Incoming Call / AI Call Assistant commands
    const asksCallAssistant =
      /\b(?:call\s+assistant|incoming\s+call\s+assistant|call\s+screening|aane\s+wal[ei]\s+call)\b/i.test(lower) ||
      (/कॉल\s*असिस्टेंट|आने\s*वाली\s*कॉल/.test(rawText));
    if (asksCallAssistant) {
      return {
        app: 'JARVIS',
        screen: 'CallAssistant',
        element: 'call_assistant_modal',
        text: rawText,
        action: 'open_call_assistant',
        confirmationRequired: false,
      };
    }

    // Native Android Clock Timer: "5 minute ka timer lagao", "30 second timer set karo"
    const asksForTimer =
      /\btimer\b|टाइमर/i.test(lower) &&
      /\b(?:set|lagao|laga|start|banao|karo|chalu)\b|लगाओ|सेट|शुरू|चालू/i.test(lower);
    if (asksForTimer) {
      const durMatch = lower.match(/(\d+)\s*(hours?|hrs?|ghant[ae]?|minutes?|mins?|min|mints?|seconds?|secs?|sec)\b/i);
      if (durMatch) {
        const val = Number(durMatch[1]);
        const unit = durMatch[2].toLowerCase();
        const mult = unit.startsWith('h') || unit.startsWith('gh') ? 3600 : unit.startsWith('m') ? 60 : 1;
        const totalSec = Math.round(val * mult);
        if (totalSec > 0 && totalSec <= 86400) {
          return {
            app: 'Clock',
            screen: 'Timer',
            element: 'native_android_timer',
            text: rawText,
            timerSeconds: totalSec,
            action: 'set_timer',
            confirmationRequired: false,
          };
        }
      }
      return {
        app: 'JARVIS',
        screen: 'ClockTimer',
        element: 'need_duration',
        text: rawText,
        action: 'none',
        confirmationRequired: false,
      };
    }

    // Native Android Clock alarm: parse an explicit clock time and hand it to ACTION_SET_ALARM.
    const asksForAlarm = /(?:\b(?:alarm|alaram)\b|अलार्म)/i.test(lower) &&
      /(?:\b(?:set|lagao|laga|banao|karo|alarm)\b|लगाओ|लगाइए|सेट\s*करो|बनाओ)/i.test(lower);
    if (asksForAlarm) {
      const timeMatch = lower.match(/(?:subah|morning|shaam|sham|evening|raat|night|सुबह|शाम|रात)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|बजे)?/i);
      if (timeMatch && (timeMatch[2] || timeMatch[3] || /\b(?:baje|बजे|am|pm)\b/i.test(lower))) {
        let hour = Number(timeMatch[1]);
        const minute = Number(timeMatch[2] || 0);
        const meridiem = String(timeMatch[3] || '').toLowerCase();
        const isEvening = /(?:\b(?:shaam|sham|evening|raat|night)\b|शाम|रात)/i.test(lower);
        const isMorning = /(?:\b(?:subah|morning)\b|सुबह)/i.test(lower);
        if (hour >= 1 && hour <= 12 && !meridiem && !isEvening && !isMorning) {
          return { app: 'JARVIS', screen: 'ClockAlarm', element: 'need_am_pm', text: rawText, action: 'none', confirmationRequired: false };
        }
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
          return { app: 'JARVIS', screen: 'ClockAlarm', element: 'invalid_time', text: rawText, action: 'none', confirmationRequired: false };
        }
        if (meridiem === 'pm' && hour < 12) hour += 12;
        else if (meridiem === 'am' && hour === 12) hour = 0;
        else if (!meridiem && hour >= 1 && hour <= 12 && (isEvening || isMorning)) {
          if (isEvening && hour < 12) hour += 12;
          if (isMorning && hour === 12) hour = 0;
        }
        return {
          app: 'Clock', screen: 'Alarm', element: 'native_android_alarm',
          text: rawText, alarmHour: hour, alarmMinute: minute,
          action: 'set_alarm', confirmationRequired: false,
        };
      }
      return { app: 'JARVIS', screen: 'ClockAlarm', element: 'need_time', text: rawText, action: 'none', confirmationRequired: false };
    }

    // 0.00. Current Live Time & Date (Never opens Clock/Settings app!)
    // Examples: "time kya hua h", "kya time ho raha h", "time batao", "kitne baje hain", "aaj kya tarikh hai", "what time is it"
    const isLiveTimeOrDateQuery =
      (/\b(?:time|samay|waqt|baje|baj|ghadi|ghari)\b/i.test(lower) &&
        /\b(?:kya|kitne|kitna|batao|bata|bataiye|chal|ho\s*raha|hua|current|live|tell|show|dekh|dekho)\b/i.test(lower) &&
        !/\b(?:set|alarm|timer|reminder|lagao|kholo|open|chalu)\b/i.test(lower)) ||
      /^(?:kya\s+time|time\s+kya|abhi\s+kya\s+time|abhi\s+time\s+kya|time\s+batao|samay\s+batao|waqt\s+batao|kitne\s+baje|kitne\s+baj)/i.test(
        lower.trim()
      ) ||
      (/\b(?:tarikh|taarikh|tareekh|date|din|day|vaar|war|mahina|month)\b/i.test(lower) &&
        /\b(?:aaj|today|kya|konsa|kaunsa|konsi|kaunsi|batao|bata|current|tell)\b/i.test(lower) &&
        !/\b(?:history|birthday|reminder)\b/i.test(lower)) ||
      /^(?:aaj\s+kya\s+tarikh|aaj\s+konsa\s+din|today\s+date|aaj\s+ki\s+date)/i.test(lower.trim());

    if (isLiveTimeOrDateQuery) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
      return {
        app: 'JARVIS',
        screen: 'TimeHUD',
        element: 'live_clock',
        text: timeStr,
        action: 'none',
        confirmationRequired: false,
      };
    }

    // 0.00B. App UID Change & Management Command:
    // Examples: "app ke uid ko change karo", "uid badlo", "uid change karo", "change uid to @mohit"
    const isUidCommand =
      /\b(?:uid|user\s*id)\b/i.test(lower) &&
      /\b(?:change|badlo|badal|set|update|karo|edit|khol|open|nayi|naya|new)\b/i.test(lower);

    if (isUidCommand) {
      const match = rawText.match(/@([a-zA-Z0-9_-]+)/);
      return {
        app: 'JARVIS',
        screen: 'AccountProfile',
        element: 'uid_input',
        text: match ? `@${match[1]}` : 'open_account_modal',
        action: match ? 'set_uid' : 'open_account',
        confirmationRequired: false,
      };
    }

    // 0.0A. Gmail / Email Assistant & Email Safety Check:
    // Examples:
    // - "Jarvis मेरे emails check करो"
    // - "आज कोई नया Gmail आया है?"
    // - "किसका email आया?"
    // - "यह email safe है?"
    const hasEmailKeyword =
      lower.includes('gmail') ||
      lower.includes('email') ||
      lower.includes('emails') ||
      lower.includes('e-mail') ||
      lower.includes('mail');

    if (hasEmailKeyword) {
      const isSafetyCheck =
        lower.includes('safe') ||
        lower.includes('suspicious') ||
        lower.includes('phishing') ||
        lower.includes('fraud') ||
        lower.includes('scam') ||
        lower.includes('fake') ||
        lower.includes('real') ||
        lower.includes('verify');

      if (isSafetyCheck) {
        return {
          app: 'Gmail',
          screen: 'EmailSafetyAnalyzer',
          element: 'phishing_scanner',
          text: rawText,
          action: 'check_email_safety',
          confirmationRequired: false,
          requiredPermission: 'gmail_access',
        };
      }

      const isEmailCheckQuery =
        lower.includes('padho') ||
        lower.includes('check') ||
        lower.includes('aaya') ||
        lower.includes('aaye') ||
        lower.includes('kiska') ||
        lower.includes('kitne') ||
        lower.includes('naya') ||
        lower.includes('new') ||
        lower.includes('unread') ||
        lower.includes('aaj') ||
        lower.includes('mere') ||
        lower.includes('koi');

      const isJustOpenGmail =
        (lower.includes('open') || lower.includes('kholo')) && !isEmailCheckQuery;

      if (isJustOpenGmail) {
        return {
          app: 'Gmail',
          screen: 'Inbox',
          element: 'inbox_list',
          text: 'Gmail',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://mail.google.com',
          androidIntent: 'intent://#Intent;package=com.google.android.gm;end',
          requiredPermission: 'open_apps',
        };
      }

      if (isEmailCheckQuery) {
        return {
          app: 'Gmail',
          screen: 'InboxAssistant',
          element: 'gmail_oauth_reader',
          text: rawText,
          action: 'check_email',
          confirmationRequired: false,
          requiredPermission: 'gmail_access',
        };
      }
    }

    // 0.0B. Messages / SMS Reader & Open Messages App:
    // Examples:
    // - "Jarvis कोई नया message आया है?"
    // - "किसका message आया?"
    // - "आज कितने messages आए?"
    // - "Jarvis Messages खोलो"
    const isExplicitSmsOrMessage =
      (lower.includes('sms') ||
        lower.includes('messages') ||
        lower.includes('message') ||
        lower.includes('msg')) &&
      !lower.includes('whatsapp') &&
      !this.hasInstagramMention(lower) &&
      !lower.includes('notification') &&
      !lower.includes('all app') &&
      !lower.includes('sabhi app');

    if (isExplicitSmsOrMessage) {
      const isSendMsg =
        lower.includes('bhejo') ||
        lower.includes('send') ||
        lower.includes('likho') ||
        lower.includes('ko message') ||
        lower.includes('ko msg');

      const isReadSmsQuery =
        !isSendMsg &&
        (lower.includes('aaya') ||
          lower.includes('aaye') ||
          lower.includes('kiska') ||
          lower.includes('kitne') ||
          lower.includes('naya') ||
          lower.includes('new') ||
          lower.includes('aaj') ||
          lower.includes('koi') ||
          lower.includes('padho') ||
          lower.includes('check'));

      const isJustOpenMessages =
        !isSendMsg &&
        !isReadSmsQuery &&
        (lower.includes('open') || lower.includes('kholo'));

      if (isJustOpenMessages) {
        return {
          app: 'Messages',
          screen: 'Inbox',
          element: 'sms_list',
          text: 'Messages',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'sms:',
          androidIntent: 'sms:',
          requiredPermission: 'open_apps',
        };
      }

      if (isReadSmsQuery) {
        return {
          app: 'Messages',
          screen: 'SmsReader',
          element: 'sms_inbox_reader',
          text: rawText,
          action: 'read_messages',
          confirmationRequired: false,
          requiredPermission: 'sms_read',
        };
      }
    }

    // 0.0C. Universal Gallery Visual Search & Universal SMS/Telegram/In-App Actions (Part 3 Engine):
    // Check if the command is a Gallery visual search ("Gallery mein meri sunglasses wali photo dhoondo"),
    // an SMS/Telegram message or type command ("Rahul ko text message mein type karo ki kal aaunga", "Telegram par Rahul ko hello bhejo"),
    // or a universal in-app action ("Hotstar mein Hushal S2 chalao", "Spotify par Arijit Singh play karo").
    const preUniversal = universalActionEngine.parseUniversalCommand(rawText);
    if (
      preUniversal &&
      (preUniversal.action === 'visual_gallery_search' ||
        (preUniversal.action === 'universal_in_app' &&
          (preUniversal.universalIntent === 'TYPE_TEXT' ||
            preUniversal.universalIntent === 'SEND_MESSAGE' ||
            (preUniversal.app !== 'WhatsApp' &&
              preUniversal.app !== 'YouTube' &&
              preUniversal.app !== 'Instagram'))))
    ) {
      return preUniversal;
    }

    // 0.0. All-Apps & WhatsApp Notification Reader (TOP PRIORITY):
    // - "notification kis ka aaya h", "all apps notification batao", "kis kis app ka notification aaya h"
    // - "whatsapp par kiska notification aaya h", "kitne unread messages h" (WITHOUT opening WhatsApp!)
    // - "WhatsApp open karo or dekho ki kis kis ka message aaya h" (ONLY opens WhatsApp when 'whatsapp' + 'open/kholo/chalu' is explicitly requested)
    const isExplicitNotificationQuery =
      lower.includes('notification') ||
      lower.includes('notifications') ||
      lower.includes('status bar') ||
      ((lower.includes('kiska') ||
        lower.includes('kis ka') ||
        lower.includes('kis kis') ||
        lower.includes('kis-kis') ||
        lower.includes('kiskis') ||
        lower.includes('kiske') ||
        lower.includes('kis ke') ||
        lower.includes('kitne') ||
        lower.includes('kitna') ||
        lower.includes('kon kon') ||
        lower.includes('kaun kaun') ||
        lower.includes('konsa') ||
        lower.includes('kaunsa') ||
        lower.includes('unread') ||
        lower.includes('naya') ||
        lower.includes('naye') ||
        lower.includes('new') ||
        lower.includes('aaya') ||
        lower.includes('aaye') ||
        lower.includes('padho') ||
        lower.includes('check') ||
        lower.includes('dekho')) &&
        (lower.includes('message') ||
          lower.includes('msg') ||
          lower.includes('notification') ||
          lower.includes('all app') ||
          lower.includes('sabhi app')) &&
        !lower.includes('bhejo') &&
        !lower.includes('send') &&
        !lower.includes('likho'));

    if (isExplicitNotificationQuery) {
      const hasExplicitWhatsAppOpen =
        lower.includes('whatsapp') &&
        (lower.includes('open') || lower.includes('kholo') || lower.includes('chalu'));

      if (hasExplicitWhatsAppOpen) {
        return {
          app: 'WhatsApp',
          screen: 'UnreadChats',
          element: 'unread_conversations_list',
          text: 'open_and_read_unread',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://wa.me/status',
          androidIntent: 'https://wa.me/status',
          requiredPermission: 'whatsapp_messaging',
          multiStepSequence: [
            { step: 1, title: 'Open WhatsApp', description: 'Launch com.whatsapp messenger' },
            { step: 2, title: 'Scan Unread Chats', description: 'Inspect unread badges & notification queue' },
            { step: 3, title: 'Announce Sender Names', description: 'Speak contact names with new messages' },
          ],
        };
      }

      const mentionedApps: string[] = [];
      if (lower.includes('truecaller') || lower.includes('true caller')) mentionedApps.push('Truecaller');
      if (lower.includes('paytm') || lower.includes('pay tm')) mentionedApps.push('Paytm');
      if (lower.includes('phonepe') || lower.includes('phone pe')) mentionedApps.push('PhonePe');
      if (lower.includes('gpay') || lower.includes('google pay')) mentionedApps.push('Google Pay');
      if (lower.includes('whatsapp')) mentionedApps.push('WhatsApp');
      if (this.hasInstagramMention(lower)) mentionedApps.push('Instagram');
      if (lower.includes('youtube')) mentionedApps.push('YouTube');
      if (lower.includes('gmail')) mentionedApps.push('Gmail');

      const isAllApps =
        lower.includes('all app') ||
        lower.includes('sabhi app') ||
        lower.includes('saare app') ||
        lower.includes('sare app') ||
        lower.includes('har app') ||
        mentionedApps.length !== 1;

      const filterApp = isAllApps ? 'all' : mentionedApps[0];

      return {
        app: 'WhatsApp',
        screen: 'NotificationShade',
        element: 'all_apps_notification_reader',
        text: filterApp,
        action: 'read_notifications',
        confirmationRequired: false,
        multiStepSequence: [
          {
            step: 1,
            title: 'Read Phone Status Bar',
            description: `Check active notifications (${filterApp === 'all' ? 'All Apps' : filterApp}) without opening any app`,
          },
          {
            step: 2,
            title: 'Identify Apps & Senders',
            description: 'Extract app name, sender name, and unread count',
          },
          {
            step: 3,
            title: 'Announce Notifications',
            description: 'Speak notifications aloud inside Jarvis',
          },
        ],
      };
    }

    // 0. Phone Calling & Automated Call-Speak-Then-Cut:
    // Examples:
    // - "9876543210 is number par call karke bolo ki aaj mohit ghar hi rahega vo nhi aa sakta uski tabiyat kharab h ok thik h fir call cut ho jaye"
    // - "is number par call karke bolo ki aaj mohit ghar hi rahega vo nhi aa sakta uski tabiyat kharab h ok thik h fir call cut ho jaye"
    // - "Call Papa", "Call Office", "Papa ko phone lagao"
    const lowerWithoutTruecaller = lower.replace(/truecaller|true caller/g, '');
    if (
      lowerWithoutTruecaller.includes('call') ||
      lowerWithoutTruecaller.includes('phone') ||
      lowerWithoutTruecaller.includes('dial') ||
      lowerWithoutTruecaller.includes('milao')
    ) {
      const isSearchOrOpenPhoneApp =
        /\b(?:search|find|dhoondo|dhundo|khojo)\b/i.test(lower) ||
        (/\b(?:open|kholo)\b/i.test(lower) && !/\b(?:call|dial|lagao|milao)\b/i.test(lower));

      const isCallAction =
        !isSearchOrOpenPhoneApp &&
        (lower.startsWith('call ') ||
          /^\s*call\b/i.test(lower) ||
          /\b(?:jarvis|boss|please)\s+call\s+/i.test(lower) ||
          lower.includes('ko call') ||
          lower.includes('par call') ||
          lower.includes('pe call') ||
          lower.includes('me call') ||
          lower.includes('call karke') ||
          lower.includes('call krke') ||
          lower.includes('phone karke') ||
          lower.includes('call karo') ||
          lower.includes('call lagao') ||
          lower.includes('call lagana') ||
          lower.includes('call karna') ||
          lower.includes('phone lagao') ||
          lower.includes('phone lagana') ||
          lower.includes('phone karo') ||
          lower.includes('dial karo') ||
          lower.includes('number dial') ||
          lower.includes('number par') ||
          /\b(?:call|dial)\s+[0-9\+]/i.test(lower) ||
          intentClassifier.isPhoneCallQuery(lower, text));

      if (isCallAction) {
        // Extract real phone number using strict 10-digit / +91 pattern
        const extractedNum = intentClassifier.extractPhoneNumber(text);
        let recipient = '';
        let targetPhone = '';

        if (extractedNum) {
          targetPhone = extractedNum;
          recipient = targetPhone;
        } else {
          // Extract contact name if mentioned: "Jarvis Rahul को call करो", "Call Papa", "Office ko call karo"
          const cleanedForName = text
            .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const koMatch = cleanedForName.match(/([a-zA-Z\u0900-\u097F0-9]+(?:\s+[a-zA-Z\u0900-\u097F0-9]+)?)\s+(?:ko|par|pe)\s+(?:call|phone)/i);
          const afterCallMatch = cleanedForName.match(/(?:call|phone\s+lagao|dial)\s+([a-zA-Z\u0900-\u097F0-9]+(?:\s+[a-zA-Z\u0900-\u097F0-9]+)?)/i);
          const stopTargets = ['whatsapp', 'phone', 'number', 'is', 'us', 'iss', 'uss', 'karke', 'krke', 'karo', 'lagao', 'lagana', 'karna', 'kar', 'milana', 'milao', 'hai', 'tha', 'jarvis', 'boss', 'abhi', 'ek', 'kisi', 'kisiko'];
          if (koMatch && koMatch[1]) {
            const candidate = koMatch[1]
              .split(/\s+/)
              .filter((w) => !stopTargets.includes(w.toLowerCase()))
              .join(' ')
              .trim();
            if (candidate) recipient = candidate;
          }
          if (!recipient && afterCallMatch && afterCallMatch[1]) {
            const candidate = afterCallMatch[1]
              .split(/\s+/)
              .filter((w) => !stopTargets.includes(w.toLowerCase()))
              .join(' ')
              .trim();
            if (candidate) recipient = candidate;
          }

          // Lookup in CallManager contacts
          if (recipient) {
            const contact = callManager.findContact(recipient);
            if (contact) {
              targetPhone = contact.phoneNumber;
            }
          }
        }

        // Check if the user wants JARVIS to speak a specific message on the call and then cut the call
        let spokenCallMessage = '';
        const speakMatch = text.match(
          /(?:call\s+karke|call\s+krke|phone\s+karke|dial\s+karke|milakar|lagakar|call\s+lagao\s+aur|call\s+karo\s+aur)?\s*\b(?:bolo|bol\s+do|bolna|bol\s+dena|batao|bata\s+do|bata\s+dena|keh\s+do|kehna|kaho|say|tell)\b(?:\s+ki|\s+that|\s+them|\s+him|\s+her)?\s*[:\-]?\s*(.+)$/i
        );

        if (speakMatch && speakMatch[1]) {
          spokenCallMessage = speakMatch[1]
            .replace(
              /\s*(?:aur\s+|or\s+|and\s+)?(?:fir|phir|then|uske\s+baad|baad\s+me)?\s*(?:call|phone|fone)\s*(?:ko\s+)?(?:cut|kaat|kat|disconnect|end|band)\s*(?:ho\s+jaye|ho\s+jaaye|kar\s+do|kar\s+dena|karna|karein|ho\s+jana|kr\s+do|kr\s+dena|krna)?.*$/i,
              ''
            )
            .replace(
              /\s*(?:then\s+|fir\s+|phir\s+)?(?:hang\s*up|cut\s+the\s+call|end\s+the\s+call).*$/i,
              ''
            )
            .trim();

          if (spokenCallMessage) {
            spokenCallMessage =
              spokenCallMessage.charAt(0).toUpperCase() + spokenCallMessage.slice(1);
          }
        }

        const telUrl = targetPhone ? `tel:${targetPhone.replace(/[^0-9+]/g, '')}` : '';

        if (spokenCallMessage) {
          return {
            app: 'Phone',
            screen: 'AutoVoiceCallAndCut',
            element: 'call_speak_hangup_engine',
            text: targetPhone,
            recipient: recipient || 'Contact',
            additionalMessage: spokenCallMessage,
            action: 'call',
            confirmationRequired: true,
            deepLink: telUrl,
            androidIntent: targetPhone ? `tel:${targetPhone}` : undefined,
            requiredPermission: 'open_apps',
            multiStepSequence: [
              {
                step: 1,
                title: targetPhone ? `Dialing ${recipient} (${targetPhone})` : `Identifying Contact: ${recipient || 'Contact'}`,
                description: 'Initiate outbound telephony call & ringback',
              },
              {
                step: 2,
                title: 'Call Connected & Speaker ON',
                description: 'Route JARVIS neural voice stream to call audio',
              },
              {
                step: 3,
                title: 'Speak Automated Message',
                description: `"${spokenCallMessage}"`,
              },
              {
                step: 4,
                title: 'Auto Call Cut (Hangup)',
                description: 'Automatically disconnect call immediately after speaking',
              },
            ],
          };
        }

        return {
          app: 'Phone',
          screen: targetPhone ? 'Dialer' : 'Contacts',
          element: targetPhone ? 'call_button' : 'contact_lookup',
          text: targetPhone,
          recipient: recipient || 'Contact',
          action: 'call',
          confirmationRequired: true,
          deepLink: telUrl,
          androidIntent: targetPhone ? `tel:${targetPhone}` : undefined,
          requiredPermission: 'open_apps',
          multiStepSequence: targetPhone
            ? [
                { step: 1, title: 'Open Phone Dialer', description: 'Launch Android Telephony / Dialer Service' },
                { step: 2, title: `Target: ${recipient}`, description: `Fetch number: ${targetPhone}` },
                { step: 3, title: 'Confirm Outbound Call', description: `Security check before dialing ${targetPhone}` },
                { step: 4, title: 'Trigger Native Dial Intent', description: `Dispatch ${telUrl}` },
              ]
            : [
                { step: 1, title: 'Check Contact Number', description: 'Request missing phone number or contact' },
              ],
        };
      }
    }

    // 0.5. Offline Music vs YouTube Music & Song Playback
    // Keep bare generic local music commands ("offline music play karo", "music bajao", "gana sunao", "next song", "pause music") on OfflineMusic,
    // while routing specific artist/song/devotional/mood/follow-up YouTube music requests to real YouTube extraction with session context.
    const isExplicitLocalOrOfflineMusic =
      !rawLower.includes('youtube') &&
      (/\b(?:offline\s+(?:music|gana|gaana|song)|local\s+(?:song|music)|phone\s+(?:ke|ka|ki|me|mein)\s*(?:music|gana|gaana|songs?)|stop\s+music|pause\s+music|music\s+roko|music\s+band|gana\s+roko|gana\s+band|agla\s+gana)\b/i.test(
        rawLower
      ) ||
        /^(?:hey\s+|ok\s+|hello\s+)?(?:jarvis[,:\s]*)?(?:music\s+(?:bajao|sunao|chalao|chala|play)|(?:play|chalao|bajao|sunao)\s+(?:music|song|songs|gana|gaana)|gana\s+(?:sunao|chalao|chala|bajao|play)|gaana\s+(?:sunao|chalao|chala|bajao|play)|song\s+(?:play|chalao|bajao)|next\s+song|play\s+next\s+song)[.!?]*$/i.test(
          rawLower
        ));

    if (isExplicitLocalOrOfflineMusic) {
      const isNext = lower.includes('next') || lower.includes('agla');
      const isPause =
        lower.includes('stop') ||
        lower.includes('pause') ||
        lower.includes('roko') ||
        lower.includes('band');

      return {
        app: 'OfflineMusic',
        screen: 'AudioMatrix',
        element: 'play_pause_button',
        text: isNext ? 'next' : isPause ? 'pause' : 'play',
        action: 'play',
        confirmationRequired: false,
        multiStepSequence: [
          { step: 1, title: 'Initialize Offline Audio Engine', description: 'Zero-latency WAV + Local MP3 stream' },
          { step: 2, title: 'Activate MediaSession', description: 'Sync lockscreen & notification controls' },
          { step: 3, title: 'Start Music Playback', description: 'Playing offline track on phone speaker' },
        ],
      };
    }

    // 0.55. Natural Music / Song / Singer / Follow-up Commands (English + Hindi + Hinglish)
    // Examples:
    // - "Play Arijit Singh songs."
    // - "Play Jubin Nautiyal songs."
    // - "Play Hanuman Chalisa."
    // - "Play a romantic song."
    // - "Arijit Singh ka song chalao"
    // - "Play another song." / "Ab doosra song chalao"
    // - "Play a song by a different singer." / "Kisi aur singer ka gana chalao"
    const isMusicInformationalQuestion =
      (/\b(?:what\s+is|who\s+sang|which\s+(?:is|song)|tell\s+me\s+about|how\s+does|kaise|kyun|kyu|kaun|kaunsa|meaning|lyrics)\b/i.test(
        rawLower
      ) ||
        /\?\s*$/.test(rawLower)) &&
      !/\b(?:play|chalao|chalana|bajao|sunao|lagao|laga\s+do)\b/i.test(rawLower);

    const hasExplicitPlaybackVerb = /\b(?:play|chalao|chalana|bajao|sunao|lagao|laga\s*do)\b/i.test(rawLower);
    const isFollowUpAnotherSong =
      hasExplicitPlaybackVerb &&
      /\b(?:another\s+(?:song|track|music)|doosra\s+(?:song|gana|gaana)|dusra\s+(?:song|gana|gaana)|aur\s+(?:ek\s+)?(?:song|gana|gaana)|next\s+(?:hindi\s+)?song)\b/i.test(
        rawLower
      );
    const isFollowUpDifferentSinger =
      hasExplicitPlaybackVerb &&
      /\b(?:different\s+(?:singer|artist)|another\s+(?:singer|artist)|kisi\s+(?:aur|doosre|dusre)\s+singer|alag\s+singer|change\s+(?:the\s+)?singer|naya\s+singer)\b/i.test(
        rawLower
      );

    if (
      !isMusicInformationalQuestion &&
      !rawLower.includes('whatsapp') &&
      !rawLower.includes('instagram') &&
      !rawLower.includes('morphe') &&
      !rawLower.includes('revanced') &&
      !rawLower.includes('newpipe') &&
      !rawLower.includes('vanced') &&
      (isFollowUpDifferentSinger ||
        isFollowUpAnotherSong ||
        (hasExplicitPlaybackVerb &&
          /\b(?:songs?|music|gana|gaana|bhajan|chalisa|aarti|qawwali|ghazal|rap|mashup|lofi|lo-fi|romantic|sad|party|punjabi|hindi|bollywood|arijit|jubin|atif|shreya|neha|armaan|sonu|honey|badshah|diljit|sidhu|kk|udit|kumar\s+sanu|kishore|lata|asha|hanuman)\b/i.test(
            rawLower
          )))
    ) {
      if (isFollowUpDifferentSinger) {
        const prevSinger = (liveContext.lastSinger || '').trim();
        const fallbackQuery = prevSinger
          ? `best Bollywood Hindi songs without ${prevSinger}`
          : 'popular Hindi hit songs';
        const searchQuery = prevSinger
          ? 'top trending Hindi Bollywood hit songs'
          : fallbackQuery;
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'first_video_thumbnail',
          text: searchQuery,
          targetQuery: searchQuery,
          targetPerson: prevSinger ? `!different_from:${prevSinger}` : undefined,
          action: 'play',
          confirmationRequired: false,
          deepLink: `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
          androidIntent: `vnd.youtube://results?q=${encodeURIComponent(searchQuery)}`,
          requiredPermission: 'youtube_play',
          youtubeControl: {
            subAction: 'play_query',
            query: searchQuery,
            targetSinger: prevSinger ? `!different_from:${prevSinger}` : undefined,
            excludeIds: liveContext.playedVideoIds || [],
          },
        };
      }

      if (isFollowUpAnotherSong) {
        const baseQuery =
          (liveContext.lastSinger ? `${liveContext.lastSinger} hit song` : '') ||
          liveContext.lastVideoQuery ||
          'trending Hindi songs';
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'first_video_thumbnail',
          text: baseQuery,
          targetQuery: baseQuery,
          targetPerson: liveContext.lastSinger || undefined,
          action: 'play',
          confirmationRequired: false,
          deepLink: `https://www.youtube.com/results?search_query=${encodeURIComponent(baseQuery)}`,
          androidIntent: `vnd.youtube://results?q=${encodeURIComponent(baseQuery)}`,
          requiredPermission: 'youtube_play',
          youtubeControl: {
            subAction: 'play_query',
            query: baseQuery,
            targetSinger: liveContext.lastSinger || undefined,
            excludeIds: liveContext.playedVideoIds || [],
          },
        };
      }

      const extractedMusicQuery = this.extractYouTubeQuery(rawText);
      if (extractedMusicQuery) {
        const detectedSinger = this.extractArtistFromMusicQuery(extractedMusicQuery);
        return {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'first_video_thumbnail',
          text: extractedMusicQuery,
          targetQuery: extractedMusicQuery,
          targetPerson: detectedSinger || undefined,
          action: 'play',
          confirmationRequired: false,
          deepLink: `https://www.youtube.com/results?search_query=${encodeURIComponent(extractedMusicQuery)}`,
          androidIntent: `vnd.youtube://results?q=${encodeURIComponent(extractedMusicQuery)}`,
          requiredPermission: 'youtube_play',
          youtubeControl: {
            subAction: 'play_query',
            query: extractedMusicQuery,
            targetSinger: detectedSinger || undefined,
            excludeIds: liveContext.playedVideoIds || [],
          },
        };
      }
    }

    // 0.8. Standby / Lockscreen HUD: "Lock screen", "Standby mode", "Phone lock karo"
    if (
      lower.includes('lock screen') ||
      lower.includes('lockscreen') ||
      lower.includes('standby') ||
      lower.includes('phone lock') ||
      lower.includes('screen lock')
    ) {
      return {
        app: 'JARVIS',
        screen: 'StandbyHUD',
        element: 'oled_clock',
        text: 'toggle_standby',
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    // 0.9. Check Universal Action Engine for any remaining universal in-app commands
    if (preUniversal) {
      return preUniversal;
    }

    // 0.95. Custom Player / Modded YouTube Variants (YouTube Morphe, YouTube ReVanced, NewPipe, Vanced)
    // Examples:
    // - "mere Youtube Morphe app Arijit Singh ka song play karo"
    // - "Youtube Morphe app me Arijit Singh ka song play karo"
    // - "Youtube Morphe par song chalao"
    // - "Youtube Morphe kholo"
    const isCustomYouTubeVariant =
      lower.includes('morphe') ||
      lower.includes('revanced') ||
      lower.includes('newpipe') ||
      lower.includes('vanced');

    if (isCustomYouTubeVariant) {
      const targetAppName = lower.includes('morphe')
        ? 'YouTube Morphe'
        : lower.includes('revanced')
        ? 'YouTube ReVanced'
        : lower.includes('newpipe')
        ? 'NewPipe'
        : 'YouTube ReVanced';

      const isPlay =
        lower.includes('play') ||
        lower.includes('chalao') ||
        lower.includes('chalana') ||
        lower.includes('bajao') ||
        lower.includes('sunao') ||
        lower.includes('lagao') ||
        lower.includes('song') ||
        lower.includes('gana') ||
        lower.includes('music') ||
        lower.includes('video');

      const cleanedQuery = text
        .replace(
          /\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss|please|mera|mere|apna|apne)\b/gi,
          ' '
        )
        .replace(
          /\b(?:youtube\s+morphe|youtube\s+revanced|youtube\s+vanced|youtube\s+music|morphe|revanced|vanced|newpipe|youtube)\b/gi,
          ' '
        )
        .replace(/\b(?:app|application|mein|me|par|pe|in|on|ko|ke|ki|ka)\b/gi, ' ')
        .replace(
          /\b(?:play|chalao|chalana|bajao|sunao|lagao|laga|karo|kar|do|gana|song|music|video)\b/gi,
          ' '
        )
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const known = appManager.findAppByName(targetAppName);
      const qEnc = encodeURIComponent(cleanedQuery || 'trending songs');

      if (isPlay) {
        return {
          app: targetAppName,
          screen: 'InAppMediaPlayer',
          element: 'content_play_action',
          text: cleanedQuery || targetAppName,
          targetQuery: cleanedQuery || targetAppName,
          action: 'universal_in_app',
          universalIntent: 'PLAY_CONTENT',
          autoPlay: true,
          targetAppPackage: known?.packageName || 'app.morphe.android.youtube',
          deepLink: known?.playDeepLinkTemplate
            ? known.playDeepLinkTemplate.replaceAll('{query}', qEnc)
            : `intent://results?q=${qEnc}#Intent;package=${known?.packageName || 'app.morphe.android.youtube'};action=android.media.action.MEDIA_PLAY_FROM_SEARCH;S.query=${qEnc};end`,
          androidIntent: `intent://results?q=${qEnc}#Intent;package=${known?.packageName || 'app.morphe.android.youtube'};action=android.media.action.MEDIA_PLAY_FROM_SEARCH;S.query=${qEnc};end`,
          confirmationRequired: false,
          requiredPermission: 'open_apps',
          multiStepSequence: [
            {
              step: 1,
              title: `Locate ${targetAppName}`,
              description: 'Inspect installed player package on Android device',
            },
            {
              step: 2,
              title: `Search "${cleanedQuery}"`,
              description: `Dispatch media search intent to ${targetAppName}`,
            },
            {
              step: 3,
              title: 'Auto-Play Content',
              description: `Trigger playback in ${targetAppName}`,
            },
          ],
        };
      }

      const openIntent =
        known?.deepLinkScheme ||
        `intent://#Intent;package=${known?.packageName || 'app.morphe.android.youtube'};end`;

      return {
        app: targetAppName,
        screen: 'Main',
        element: 'app_launcher',
        text: targetAppName,
        action: 'open',
        confirmationRequired: false,
        deepLink: openIntent,
        androidIntent: openIntent,
        requiredPermission: 'open_apps',
      };
    }

    const isInformationalSocialQuestion =
      /\b(?:kaise|kyun|kya|kahan|kab|how|why|what|where|when|tell\s+me\s+about|explain|tips|trick|setting|settings|privacy|request|requests|monetiz\w*|earn|paise|channel\s*banaye|password|recover|hacked|ban)\b/i.test(
        lower
      ) &&
      !/\b(?:kholo|khol\s+do|open|launch|follow\s+karo|follow\s+kar|play\s+karo|play|chalao|bajao|dm\s+bhejo|message\s+bhejo)\b/i.test(
        lower
      );

    // 1. YouTube: Open vs Search vs Search & Play First Video (Only for standard official YouTube)
    const isImplicitYouTubeVideoPlay =
      !isInformationalSocialQuestion &&
      !lower.includes('whatsapp') &&
      !this.hasInstagramMention(lower) &&
      !lower.includes('call') &&
      !lower.includes('phone') &&
      /\b(?:pahla|pehla|pahli|pehli|first|1st|top|latest|new|naya)(?:\s+wala|\s+wali)?\s+video\s+(?:play|chalao|chalana|bajao|laga)/i.test(
        lower
      );

    if ((!isInformationalSocialQuestion && lower.includes('youtube')) || isImplicitYouTubeVideoPlay) {
      const isPlay =
        isImplicitYouTubeVideoPlay ||
        /\b(?:play|chalao|chalana|bajao|sunao|lagao|laga\s*do|pahla\s+video|pehla\s+video|first\s+video|1st\s+video)\b/i.test(
          lower
        );

      const cleanedQuery = this.extractYouTubeQuery(rawText);

      const isSearch =
        isPlay ||
        Boolean(cleanedQuery) ||
        lower.includes('search') ||
        lower.includes('dhoondo') ||
        lower.includes('bgmi') ||
        lower.includes('video') ||
        lower.includes('carryminati') ||
        lower.includes('jonathan');

      if (isSearch && cleanedQuery) {
        const query = cleanedQuery;
        const { intent } = appManager.buildActionIntent('youtube', 'search', query);

        const videoPlayDeepLink = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
        const isPureSearchWithoutPlay =
          !isPlay && /\b(?:search|dhoondo|dhundo|khojo|find)\b/i.test(lower);

        if (isPureSearchWithoutPlay) {
          return {
            app: 'YouTube',
            screen: 'Search',
            element: 'search_query_box',
            text: query,
            targetQuery: query,
            action: 'youtube_control',
            youtubeControl: {
              subAction: 'search',
              query,
            },
            confirmationRequired: false,
            deepLink: videoPlayDeepLink,
            androidIntent: intent,
            requiredPermission: 'open_apps',
          };
        }

        return {
          app: 'YouTube',
          screen: isPlay ? 'VideoPlayer' : 'Search',
          element: isPlay ? 'first_video_thumbnail' : 'search_query_box',
          text: query,
          action: isPlay ? 'play' : 'search',
          confirmationRequired: false,
          deepLink: videoPlayDeepLink,
          androidIntent: isPlay
            ? `vnd.youtube://results?q=${encodeURIComponent(query)}`
            : intent,
          requiredPermission: isPlay ? 'youtube_play' : 'open_apps',
          multiStepSequence: isPlay
            ? [
                { step: 1, title: 'Open YouTube', description: 'Launch com.google.android.youtube' },
                { step: 2, title: 'Search Query', description: `Search "${query}" on YouTube` },
                { step: 3, title: 'Resolve 1st Video', description: `Locate top video for "${query}"` },
                { step: 4, title: 'Click 1st Video', description: 'Select first video result automatically' },
                { step: 5, title: 'Auto-Play Video', description: 'Start direct video playback stream' },
              ]
            : undefined,
        };
      }

      return {
        app: 'YouTube',
        screen: 'Home',
        element: 'main_feed',
        text: '',
        action: 'youtube_control',
        youtubeControl: { subAction: 'open' },
        confirmationRequired: false,
        deepLink: 'https://youtube.com',
        androidIntent: 'vnd.youtube://',
        requiredPermission: 'open_apps',
      };
    }

    // 2. Instagram: Search (exact query -> show results, no profile guessing), Open Profile, Follow, and DM Message
    const isImplicitInstagramFollow =
      !isInformationalSocialQuestion &&
      !lower.includes('youtube') &&
      !lower.includes('whatsapp') &&
      (lower.includes('follow karo') ||
        lower.includes('follow kar') ||
        lower.includes('search karke follow') ||
        lower.includes('unfollow'));

    if (
      (!isInformationalSocialQuestion && this.hasInstagramMention(lower)) ||
      isImplicitInstagramFollow
    ) {
      const userMatch = rawText.match(/@([a-zA-Z0-9._]+)/);
      const isFollow =
        isImplicitInstagramFollow ||
        /\b(?:follow|unfollow)\b/i.test(lower);

      const isMessage =
        /\b(?:message\s+(?:karo|bhejo|likho|send)|msg\s+(?:karo|bhejo|likho|send)|dm\s+(?:karo|bhejo|likho|send)|(?:karo|bhejo|likho)\s+(?:dm|message|msg))\b/i.test(
          lower
        );

      const hasExplicitProfileWord =
        /\b(?:profile|account|id)\b/i.test(lower) ||
        /\b(?:प्रोफाइल|अकाउंट|आईडी)\b/i.test(rawText);

      const hasSearchOrFindWord =
        /\b(?:search|dhoondo|dhundo|dhoondh|khojo|find)\b/i.test(lower) ||
        /\b(?:सर्च|ढूंढो|ढूँढो|खोजो)\b/i.test(rawText);

      const hasOpenWord =
        /\b(?:open|kholo|khol|chalu|launch|show|dikhao)\b/i.test(lower) ||
        /\b(?:खोलो|खोल|ओपन|दिखाओ)\b/i.test(rawText);

      const cleanedQuery = this.extractInstagramQuery(rawText);

      // Pure Open Instagram App ("Instagram open karo", "Open Instagram", "Instagram kholo")
      if (!cleanedQuery && !userMatch && !isFollow && !isMessage) {
        return {
          app: 'Instagram',
          screen: 'Feed',
          element: 'feed_container',
          text: '',
          action: 'open',
          universalIntent: 'OPEN_APP',
          confirmationRequired: false,
          deepLink: 'https://www.instagram.com/',
          androidIntent: 'instagram://app',
          requiredPermission: 'open_apps',
        };
      }

      if (cleanedQuery || userMatch) {
        const exactSearchText = userMatch ? `@${userMatch[1]}` : cleanedQuery;

        // Check if there is a message payload to send
        let dmMessage = '';
        const msgPart = rawText.match(/(?:message|msg|dm|likho|bhejo)\s*[:\-]?\s*(.*)/i);
        if (msgPart && msgPart[1].trim()) {
          dmMessage = msgPart[1].replace(/\b(?:bhejo|likho|karo|bhej\s+do)\b/gi, '').trim();
        }
        if (!dmMessage && isMessage) {
          dmMessage = 'Hello';
        }

        // CASE 2A: Follow + DM or Follow or DM (Requires targeting a profile)
        if (isFollow || isMessage) {
          const resolved = this.resolveInstagramProfileClient(exactSearchText);
          const username = resolved.username || exactSearchText.replace(/^@/, '').replace(/\s+/g, '');
          const targetQuery = resolved.fullName || exactSearchText;
          const deepLink = resolved.isExact && username
            ? `https://www.instagram.com/${username}/`
            : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(exactSearchText)}`;
          const androidIntent = resolved.isExact && username
            ? `instagram://user?username=${username}`
            : `instagram://search?q=${encodeURIComponent(exactSearchText)}`;

          if (isFollow && isMessage) {
            return {
              app: 'Instagram',
              screen: 'UserProfile',
              element: 'action_bar_follow_and_dm',
              text: targetQuery,
              targetQuery: exactSearchText,
              recipient: username ? `@${username}` : exactSearchText,
              additionalMessage: dmMessage,
              action: 'follow_and_dm',
              confirmationRequired: false,
              deepLink,
              androidIntent,
              requiredPermission: 'instagram_follow_msg',
              multiStepSequence: [
                { step: 1, title: 'Open Instagram', description: 'Launch com.instagram.android' },
                { step: 2, title: `Locate ${targetQuery}`, description: `Open ${targetQuery} profile` },
                { step: 3, title: 'Click Follow Button', description: 'Inject click on id/profile_header_follow_button' },
                { step: 4, title: `Send DM: "${dmMessage}"`, description: 'Open Message chat and send text' },
              ],
            };
          }

          if (isFollow) {
            return {
              app: 'Instagram',
              screen: 'UserProfile',
              element: 'profile_header_follow_button',
              text: targetQuery,
              targetQuery: exactSearchText,
              recipient: username ? `@${username}` : exactSearchText,
              action: 'follow',
              confirmationRequired: false,
              deepLink,
              androidIntent,
              requiredPermission: 'instagram_follow_msg',
              multiStepSequence: [
                { step: 1, title: 'Open Instagram', description: 'Launch com.instagram.android' },
                { step: 2, title: `Locate ${targetQuery}`, description: `Open ${targetQuery} profile` },
                { step: 3, title: 'Auto-Click Follow', description: 'Automatically follow account on Instagram' },
              ],
            };
          }

          return {
            app: 'Instagram',
            screen: 'DirectMessage',
            element: 'dm_composer',
            text: dmMessage,
            targetQuery: exactSearchText,
            recipient: username ? `@${username}` : exactSearchText,
            additionalMessage: dmMessage,
            action: 'dm',
            confirmationRequired: false,
            deepLink,
            androidIntent,
            requiredPermission: 'instagram_follow_msg',
            multiStepSequence: [
              { step: 1, title: 'Open Instagram', description: 'Launch com.instagram.android' },
              { step: 2, title: `Locate ${targetQuery}`, description: `Open ${targetQuery} profile` },
              { step: 3, title: `Send DM: "${dmMessage}"`, description: 'Open Message chat and enter text' },
            ],
          };
        }

        // CASE 2B: Explicit Open Profile ("Akshay Kumar ki Instagram profile kholo", "Open X profile on Instagram", "Instagram par @handle kholo")
        const isExplicitOpenProfile =
          (hasExplicitProfileWord && (hasOpenWord || !hasSearchOrFindWord)) ||
          (Boolean(userMatch) && hasOpenWord && !hasSearchOrFindWord);

        if (isExplicitOpenProfile) {
          const resolved = this.resolveInstagramProfileClient(exactSearchText);
          const hasVerifiedHandle = resolved.isExact && Boolean(resolved.username);
          const cleanName = exactSearchText.replace(/^@/, '');
          const deepLink = hasVerifiedHandle
            ? `https://www.instagram.com/${resolved.username}/`
            : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(cleanName)}`;
          const androidIntent = hasVerifiedHandle
            ? `instagram://user?username=${resolved.username}`
            : `instagram://search?q=${encodeURIComponent(cleanName)}`;

          return {
            app: 'Instagram',
            screen: 'UserProfile',
            element: 'profile_header',
            text: cleanName,
            targetQuery: cleanName,
            targetAppPackage: 'com.instagram.android',
            recipient: hasVerifiedHandle ? `@${resolved.username}` : undefined,
            action: 'open_profile',
            universalIntent: 'OPEN_PROFILE',
            confirmationRequired: false,
            deepLink,
            androidIntent,
            requiredPermission: 'open_apps',
            multiStepSequence: [
              { step: 1, title: 'Open Instagram', description: 'Launch com.instagram.android' },
              { step: 2, title: `Open Profile: "${cleanName}"`, description: `Navigate to ${cleanName} profile` },
            ],
          };
        }

        // CASE 2C: Instagram Search / Find ("Instagram par Akshay Kumar ko search karo", "Search X on Instagram", "Find X on Instagram")
        // STRICT REQUIREMENT:
        // 1. Open Instagram
        // 2. Open Instagram's search interface
        // 3. Search for the exact text/name provided by the user
        // 4. Show the search results
        // 5. Do NOT automatically choose or open a specific profile
        // 6. Do NOT guess an Instagram username
        const exactQuery = exactSearchText.replace(/^@/, '').trim();
        const searchDeepLink = `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(exactQuery)}`;

        return {
          app: 'Instagram',
          screen: 'Search',
          element: 'search_query_box',
          text: exactQuery,
          targetQuery: exactQuery,
          targetAppPackage: 'com.instagram.android',
          action: 'search',
          universalIntent: 'SEARCH_IN_APP',
          confirmationRequired: false,
          deepLink: searchDeepLink,
          androidIntent: `instagram://search?q=${encodeURIComponent(exactQuery)}`,
          requiredPermission: 'open_apps',
          multiStepSequence: [
            { step: 1, title: 'Open Instagram', description: 'Launch com.instagram.android' },
            { step: 2, title: 'Open Search Interface', description: 'Open Instagram Search tab & input bar' },
            { step: 3, title: `Search "${exactQuery}"`, description: `Enter exact text "${exactQuery}" without guessing username` },
            { step: 4, title: 'Show Search Results', description: 'Display search results for user selection (no auto-open)' },
          ],
        };
      }

      return {
        app: 'Instagram',
        screen: 'Feed',
        element: 'feed_container',
        text: '',
        action: 'open',
        universalIntent: 'OPEN_APP',
        confirmationRequired: false,
        deepLink: 'https://www.instagram.com/',
        androidIntent: 'instagram://app',
        requiredPermission: 'open_apps',
      };
    }

    // 3. WhatsApp: Read Notifications / Open & Check Unread Messages / Search Contact & Send Message
    // Never hijack informational questions ("error message", "instagram message request", "birthday message likho")
    const isNonWhatsappMsgQuestion =
      this.hasInstagramMention(lower) ||
      /\b(?:gmail|email|error|warning|alert|birthday|shayari|status|caption|essay|speech|template|backup|recover|restore|delete|ban|unban|hack|setting|settings|privacy|meaning|kya\s*hota)\b/i.test(
        lower
      ) ||
      (/\b(?:kaise|kyun|kyu|what|how|why)\b/i.test(lower) &&
        !/\b(?:bhejo|send|likho|compose|kholo|open|padho|read|check|aaya|aaye|unread)\b/i.test(lower));

    const isActionableWhatsappOrMsg =
      !isNonWhatsappMsgQuestion &&
      (lower.includes('whatsapp') ||
        lower.includes('notification') ||
        (/\b(?:message|msg)\b/i.test(lower) &&
          (/\b(?:bhejo|send|likho|compose|ko\s+message|ko\s+msg|unread|new\s+message|naye\s+message|naya\s+message|new\s+msg|padho|read)\b/i.test(
            lower
          ) ||
            /\b(?:kiska|kis\s+ka|kis\s+kis|kiskis).*(?:aaya|aaye)\b/i.test(lower))));

    if (isActionableWhatsappOrMsg) {
      const hasOpenKeyword = lower.includes('open') || lower.includes('kholo') || lower.includes('chalu');
      const hasIncomingQueryKeyword =
        lower.includes('notification') ||
        lower.includes('kiska') ||
        lower.includes('kis kis') ||
        lower.includes('kis-kis') ||
        lower.includes('kiskis') ||
        lower.includes('aaya') ||
        lower.includes('aaye') ||
        lower.includes('dekho') ||
        lower.includes('check') ||
        lower.includes('padho') ||
        lower.includes('padhe') ||
        lower.includes('padh') ||
        lower.includes('read') ||
        lower.includes('new message') ||
        lower.includes('naye message') ||
        lower.includes('naya message') ||
        lower.includes('new msg') ||
        lower.includes('unread') ||
        (lower.includes('batao') && (lower.includes('message') || lower.includes('msg') || lower.includes('notification')));

      // Case 3A: "WhatsApp open karo or dekho ki kis kis ka message aaya h"
      if (hasOpenKeyword && hasIncomingQueryKeyword) {
        return {
          app: 'WhatsApp',
          screen: 'UnreadChats',
          element: 'unread_conversations_list',
          text: 'open_and_read_unread',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://wa.me/status',
          androidIntent: 'https://wa.me/status',
          requiredPermission: 'whatsapp_messaging',
          multiStepSequence: [
            { step: 1, title: 'Open WhatsApp', description: 'Launch com.whatsapp messenger' },
            { step: 2, title: 'Scan Unread Chats', description: 'Inspect unread badges & notification queue' },
            { step: 3, title: 'Announce Sender Names', description: 'Speak all contact names with new messages' },
          ],
        };
      }

      // Case 3B: "Abhi notification me whatsapp par kiska message aaya h or notification ko padhe" (WITHOUT opening WhatsApp)
      if (hasIncomingQueryKeyword) {
        const filterApp = lower.includes('whatsapp') ? 'WhatsApp' : 'all';
        return {
          app: 'WhatsApp',
          screen: 'NotificationShade',
          element: 'all_apps_notification_reader',
          text: filterApp,
          action: 'read_notifications',
          confirmationRequired: false,
          multiStepSequence: [
            { step: 1, title: 'Access Notification Shade', description: 'Query active status bar notifications without opening app' },
            { step: 2, title: 'Identify Senders', description: 'Extract app and contact names from notification headers' },
            { step: 3, title: 'Read Notification Content', description: 'Speak sender names and message text aloud' },
          ],
        };
      }

      // Case 3C: "WhatsApp open karo" / "WhatsApp kholo" or any WhatsApp command without a send keyword
      const isEnglishMessageCommand =
        /^(?:(?:hey\s+|ok\s+|hello\s+)?jarvis\s+)?(?:send\s+(?:a\s+)?(?:whatsapp\s+)?(?:message|msg)\s+to|message|msg)\s+([a-zA-Z0-9]+)/i.test(
          text.trim()
        );
      const hasSendKeyword =
        isEnglishMessageCommand ||
        lower.includes('bhejo') ||
        lower.includes('send') ||
        lower.includes('likho') ||
        lower.includes('karo:') ||
        lower.includes('ko message') ||
        lower.includes('ko msg');

      if ((hasOpenKeyword || lower.includes('whatsapp')) && !hasSendKeyword) {
        return {
          app: 'WhatsApp',
          screen: 'Conversations',
          element: 'chat_list',
          text: '',
          action: 'whatsapp_control',
          whatsappControl: { subAction: 'open' },
          confirmationRequired: false,
          deepLink: 'https://wa.me/status',
          androidIntent: 'https://wa.me/status',
          requiredPermission: 'open_apps',
        };
      }

      // Case 3D: Compose & Send a WhatsApp Message
      if (lower.includes('whatsapp') || hasSendKeyword) {
        let recipient = 'Boss';
        const koMatch = text.match(/([a-zA-Z0-9]+(?:\s+[a-zA-Z0-9]+)?)\s+ko\s+(?:whatsapp\s+(?:par|pe|me|mein)\s+)?(?:message|msg|likho|bhejo)/i);
        const toMatch = text.match(/(?:to|contact)\s+([a-zA-Z0-9]+(?:\s+[a-zA-Z0-9]+)?)/i);
        const directMsgMatch = text.trim().match(/^(?:(?:hey\s+|ok\s+|hello\s+)?jarvis\s+)?(?:message|msg)\s+([a-zA-Z0-9]+)(?:\s+(.+))?$/i);
        if (koMatch && koMatch[1] && String(koMatch[1]).toLowerCase() !== 'whatsapp') {
          recipient = koMatch[1].replace(/\b(?:jarvis|whatsapp|par|pe|me|mein)\b/gi, '').trim() || 'Boss';
        } else if (toMatch && toMatch[1]) {
          recipient = toMatch[1].trim();
        } else if (directMsgMatch && directMsgMatch[1]) {
          recipient = directMsgMatch[1].trim();
        }

        let message = 'Main 10 minute me aa raha hoon';
        const colonMatch = text.match(/[:\-]\s*(.*)$/);
        const msgKeywords = text.match(/(?:message|msg|likho|bhejo|saying|text)\s*[:\-]?\s*(.*)/i);
        if (directMsgMatch && directMsgMatch[1]) {
          message = directMsgMatch[2]?.trim() || 'Hello';
        } else if (colonMatch && colonMatch[1].trim()) {
          message = colonMatch[1].trim();
        } else if (msgKeywords && msgKeywords[1].trim()) {
          message = msgKeywords[1].replace(/bhejo|likho|karo/gi, '').trim();
        }

        const { intent, deepLink } = appManager.buildActionIntent('whatsapp', 'compose', message);

        return {
          app: 'WhatsApp',
          screen: 'Compose',
          element: 'chat_input_field',
          text: message,
          recipient: recipient,
          action: 'compose',
          confirmationRequired: false,
          deepLink,
          androidIntent: intent,
          requiredPermission: 'whatsapp_messaging',
          multiStepSequence: [
            { step: 1, title: 'Open WhatsApp', description: 'Launch com.whatsapp messenger' },
            { step: 2, title: `Search Contact: "${recipient}"`, description: 'Locate contact in conversation list' },
            { step: 3, title: 'Open Conversation', description: 'Focus encrypted message entry field' },
            { step: 4, title: `Type Message: "${message}"`, description: 'Inject text buffer into chat' },
            { step: 5, title: 'Confirm & Send', description: 'User confirmed transmission' },
          ],
        };
      }
    }

    // 3.8. Web Search, Price/Ticket Comparison & Direct Source Links (Sections 26–31):
    // When the user says "check", "search", "compare", "find", "look up", "sabse sasta", etc.,
    // perform the search using web/search/API capabilities WITHOUT automatically launching the Android app.
    if (
      webSearchLinkManager.isWebSearchOrComparisonCommand(rawText) ||
      webSearchLinkManager.isWebSearchOrComparisonCommand(text)
    ) {
      const cleanSubj = webSearchLinkManager.extractCleanSearchSubject(rawText || text);
      const initialLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(rawText || text);
      return {
        app: 'JARVIS',
        screen: 'WebSearchCompare',
        element: 'direct_source_links',
        text: cleanSubj,
        targetQuery: rawText || text,
        action: 'web_search_compare',
        confirmationRequired: false,
        sourceLinks: initialLinks,
        recommendedOption: initialLinks.find((l) => l.isRecommended) || initialLinks[0],
      };
    }

    // 4. Chrome / Google Search (Exclude shopping / product comparison queries)
    const isShoppingOrProductQuery =
      /\b(?:shoes?|sneakers?|slippers?|watch|smartwatch|socks?|t-?shirt|shirt|shirts|jeans|pants|kurta|clothes|kapde|phone|mobile|vivo|samsung|realme|oppo|apple|iphone|poco|iqoo|motorola|laptop|earphones?|earbuds?|headphones?|charger|cover|case|perfume|product)\b/i.test(
        lower
      ) ||
      /\b(?:price|rate|cost|rupaye|kharid|buy|sasta|sasti|cheapest|offer|deal|discount|online)\b/i.test(
        lower
      );

    if (
      !isShoppingOrProductQuery &&
      (lower.includes('chrome') || lower.includes('google') || lower.includes('search karo'))
    ) {
      const isExplicitOpenChrome =
        (lower.includes('chrome') || lower.includes('browser')) &&
        /\b(?:open\s+karo|kholo|chalu\s+karo|launch)\b/i.test(lower) &&
        !lower.includes('search');

      let query = text
        .replace(/jarvis/gi, '')
        .replace(/chrome|google/gi, '')
        .replace(/kholo\s+aur/gi, '')
        .replace(/kholo|open/gi, '')
        .replace(/search\s+karo|search|dhoondo/gi, '')
        .replace(/par|pe|me|mein/gi, '')
        .trim();

      // If user asks to search something on Google/Chrome (e.g. "Jarvis Chrome mein Rajasthan weather search karo"),
      // Section 27 & 31: Search web & provide direct source links without forcibly launching Chrome app, unless user explicitly says "Chrome app kholo"
      if (!isExplicitOpenChrome && query && !intentClassifier.isShoppingQuery(query) && !intentClassifier.isShoppingQuery(text)) {
        const initialLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(query);
        return {
          app: 'JARVIS',
          screen: 'WebSearchCompare',
          element: 'direct_source_links',
          text: query,
          targetQuery: text,
          action: 'web_search_compare',
          confirmationRequired: false,
          sourceLinks: initialLinks,
          recommendedOption: initialLinks.find((l) => l.isRecommended) || initialLinks[0],
        };
      }

      if (!query) query = 'Google';
      const { intent, deepLink } = appManager.buildActionIntent('chrome', 'open');

      return {
        app: 'Chrome',
        screen: 'Main',
        element: 'omnibox_url_bar',
        text: query,
        action: 'open',
        confirmationRequired: false,
        deepLink,
        androidIntent: intent,
        requiredPermission: 'open_apps',
      };
    }

    // 5. System commands & Phone Controls (Flashlight, Volume, Brightness, Bluetooth, Wi-Fi, Location)
    if (
      /\b(?:flashlight|flash\s*light|torch|टॉर्च|फ्लैशलाइट)\b/i.test(lower) ||
      (/\b(?:flash)\b/i.test(lower) && /\b(?:on|off|chalu|band|jala|bujha)\b/i.test(lower))
    ) {
      const turnOff = /\b(?:off|band|bujha|disable|रोको|बंद)\b/i.test(lower);
      return {
        app: 'Settings',
        screen: 'FlashlightControl',
        element: 'flashlight',
        text: turnOff ? 'off' : 'on',
        targetQuery: rawText || text,
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    const isCodingOrConceptualPrompt =
      (/\b(?:python|javascript|typescript|java|c\+\+|html|css|sql|bash|script|code|program|function|algorithm|snippet|syntax|tutorial|example|difference\s+between|explain|short\s+answer|summary|meaning|definition|what\s+is|why\s+is|how\s+(?:does|to)|previously|last\s+question|pichla\s+sawaal|quantum|artificial\s+intelligence|install|banao|bnao|bnado|bna\s*do|bana\s*do|build|create|fps|performance)\b/i.test(
        lower
      ) && !/\b(?:open|kholo|khol\s+do|launch|chalu\s*karo)\b/i.test(lower)) ||
      /\b(?:app|tool|widget|feature|game)\s+(?:banao|bnao|bnado|bna\s*do|bana\s*do|build|create|install)\b/i.test(lower);

    if (
      !isCodingOrConceptualPrompt &&
      (/\b(?:volume|awaaz|awaz|आवाज़|आवाज|वॉल्यूम)\b/i.test(lower) ||
        (/\b(?:mute|unmute|silent)\b/i.test(lower) && !lower.includes('notification')))
    ) {
      let volDir = 'up';
      if (/\b(?:mute|silent|chup)\b/i.test(lower)) {
        volDir = 'mute';
      } else if (/\b(?:unmute)\b/i.test(lower)) {
        volDir = 'unmute';
      } else if (/\b(?:full|max|100|पूरा|फुल)\b/i.test(lower)) {
        volDir = 'max';
      } else if (/\b(?:down|kam|dheere|low|decrease|घटाओ|कम)\b/i.test(lower)) {
        volDir = 'down';
      }
      return {
        app: 'Settings',
        screen: 'VolumeControl',
        element: 'volume',
        text: volDir,
        targetQuery: rawText || text,
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    if (!isCodingOrConceptualPrompt && /\b(?:brightness|ब्राइटनेस|रोशनी|screen\s+light)\b/i.test(lower)) {
      return {
        app: 'Settings',
        screen: 'DisplaySettings',
        element: 'brightness',
        text: rawText || text,
        targetQuery: 'brightness',
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    if (!isCodingOrConceptualPrompt && /\b(?:bluetooth|ब्लूटूथ)\b/i.test(lower)) {
      return {
        app: 'Settings',
        screen: 'BluetoothSettings',
        element: 'bluetooth',
        text: rawText || text,
        targetQuery: 'bluetooth',
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    if (!isCodingOrConceptualPrompt && /\b(?:wifi|wi-fi|वाईफाई|वाई-फाई|hotspot)\b/i.test(lower)) {
      return {
        app: 'Settings',
        screen: 'WifiSettings',
        element: 'wifi',
        text: rawText || text,
        targetQuery: 'wifi',
        action: 'toggle_setting',
        confirmationRequired: false,
      };
    }

    if (
      !isCodingOrConceptualPrompt &&
      (lower.includes('camera') ||
        lower.includes('selfie') ||
        (lower.includes('photo') &&
          (lower.includes('khicho') || lower.includes('click') || lower.includes('take'))))
    ) {
      return {
        app: 'Camera',
        screen: 'Viewfinder',
        element: 'shutter_button',
        text: '',
        action: 'open',
        confirmationRequired: false,
        requiredPermission: 'open_apps',
      };
    }

    if (
      !isCodingOrConceptualPrompt &&
      (lower.includes('calculator') || lower.includes('hisaab'))
    ) {
      return {
        app: 'Calculator',
        screen: 'Keypad',
        element: 'display',
        text: '',
        action: 'open',
        confirmationRequired: false,
        deepLink: 'https://www.google.com/search?q=calculator',
        requiredPermission: 'open_apps',
      };
    }

    const hasExplicitSettingsTrigger =
      /\b(?:open|kholo|khol\s+do|launch|chalu|dikhao|show)\b/i.test(lower) ||
      /^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]*)?(?:android\s+|phone\s+)?settings?[.!]?$/i.test(lower.trim());

    if (!isCodingOrConceptualPrompt && lower.includes('setting') && hasExplicitSettingsTrigger) {
      return {
        app: 'Settings',
        screen: 'System',
        element: 'preferences_list',
        text: '',
        action: 'open',
        confirmationRequired: false,
        requiredPermission: 'open_apps',
      };
    }

    // 6. Contacts Open or Contact Search (READ_CONTACT):
    if (!isCodingOrConceptualPrompt && (lower.includes('contacts') || lower.includes('contact'))) {
      const isOpenContacts =
        (lower.includes('open') || lower.includes('kholo')) &&
        !lower.includes('search') &&
        !lower.includes('dhoondo') &&
        !lower.includes('number');
      if (isOpenContacts) {
        return {
          app: 'Contacts',
          screen: 'ContactList',
          element: 'contacts_list',
          text: 'Contacts',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://contacts.google.com',
          androidIntent: 'content://contacts/people/',
          requiredPermission: 'open_apps',
        };
      }
      const contactQuery = text
        .replace(/\b(?:jarvis|contacts|contact|me|mein|par|ka|ki|ke|number|phone|kya|hai|h|padho|batao|search|dhoondo|karo|open)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        app: 'Contacts',
        screen: 'ContactSearch',
        element: 'contact_lookup',
        text: contactQuery,
        recipient: contactQuery || 'All Contacts',
        action: 'read_contact',
        confirmationRequired: false,
        requiredPermission: 'contacts_call',
      };
    }

    // 6.5. Explicit "Open X profile" / "X ki profile kholo" (when Instagram wasn't explicitly matched above)
    const isExplicitGenericProfileOpen =
      /\b(?:profile|account)\b/i.test(lower) &&
      /\b(?:open|kholo|khol|show|dikhao)\b/i.test(lower) &&
      !/\b(?:search|find|dhoondo|dhundo|khojo)\b/i.test(lower);

    if (isExplicitGenericProfileOpen) {
      const profileTarget = text
        .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss|please)\b/gi, ' ')
        .replace(/\b(?:open|kholo|khol|show|dikhao|karo|kar|do|ki|ka|ke|ko|profile|account|id|on|in|par|pe|mein|me)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (profileTarget) {
        const resolved = this.resolveInstagramProfileClient(profileTarget);
        const hasVerifiedHandle = resolved.isExact && Boolean(resolved.username);
        const deepLink = hasVerifiedHandle
          ? `https://www.instagram.com/${resolved.username}/`
          : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(profileTarget)}`;
        return {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_header',
          text: profileTarget,
          targetQuery: profileTarget,
          targetAppPackage: 'com.instagram.android',
          recipient: hasVerifiedHandle ? `@${resolved.username}` : undefined,
          action: 'open_profile',
          universalIntent: 'OPEN_PROFILE',
          confirmationRequired: false,
          deepLink,
          androidIntent: hasVerifiedHandle
            ? `instagram://user?username=${resolved.username}`
            : `instagram://search?q=${encodeURIComponent(profileTarget)}`,
          requiredPermission: 'open_apps',
        };
      }
    }

    // 6.8. Generic "search X" or "find X" (Must remain distinct from "open X", "open X profile", "call X", "message X")
    const isGenericSearchOrFind =
      /\b(?:search|find|dhoondo|dhundo|khojo)\b/i.test(lower) &&
      !/\b(?:call|phone|dial|message|msg|sms)\b/i.test(lower);

    if (isGenericSearchOrFind) {
      // Check intent: NEVER intercept general QA, travel planning, packing lists, weather, or local places
      const intent = intentClassifier.classifyIntent(text);
      const isInformational =
        intent.type === 'shopping' ||
        intent.type === 'general_qa' ||
        intent.type === 'packing_list' ||
        intent.type === 'travel_planning' ||
        intent.type === 'weather' ||
        intent.type === 'local_places' ||
        intent.type === 'conversation';

      if (!isInformational) {
        const cleanSubj = webSearchLinkManager.extractCleanSearchSubject(text);
        const initialLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(text);
        return {
          app: 'JARVIS',
          screen: 'WebSearchCompare',
          element: 'direct_source_links',
          text: cleanSubj || text,
          targetQuery: text,
          action: 'web_search_compare',
          confirmationRequired: false,
          sourceLinks: initialLinks,
          recommendedOption: initialLinks.find((l) => l.isRecommended) || initialLinks[0],
        };
      }
    }

    // 7. Natural Language All-Apps Launch (OPEN_APP):
    // Examples:
    // - "Jarvis Free Fire खोलो"
    // - "Jarvis Play Store खोलो"
    // - "Jarvis Gmail खोलो"
    // - "Jarvis Messages खोलो"
    // - "Jarvis Contacts खोलो"
    // - "Jarvis [Any App] खोलो"
    const hasAppBuildOrInstallIntent =
      /\b(?:banao|bnao|bnado|bna\s*do|bana\s*do|bana\s*de|bna\s*de|build|create|code|install\s+(?:kese|kaise|karna|karne|karu|karun)|tarika|tareeka|kaise\s+install|kese\s+install|download\s+(?:kese|kaise|karna|karu)|apk\s*(?:banao|banaye|convert)|fps\s+increase|battery\s+performance)\b/i.test(
        lower
      );

    const hasOpenIntent =
      !hasAppBuildOrInstallIntent &&
      /\b(?:open|kholo|chalu\s+karo|launch)\b/i.test(lower) &&
      !/\b(?:search|find|dhoondo|dhundo|khojo|profile|account|call|message|msg)\b/i.test(lower) &&
      !lower.includes('lock') &&
      !lower.includes('standby');

    if (hasOpenIntent) {
      const extractedAppName = text
        .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss|please|plz|abhi|mera|mere|apna)\b/gi, ' ')
        .replace(/\b(?:app|application|ko|open|kholo|chalu|launch|karo|kar|do|de)\b/gi, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const appWordCount = extractedAppName ? extractedAppName.split(/\s+/).length : 0;
      if (extractedAppName && appWordCount <= 4) {
        const known = appManager.findAppByName(extractedAppName);
        if (known) {
          const { intent, deepLink } = appManager.buildActionIntent(known.id, 'open');
          return {
            app: known.name,
            screen: 'Main',
            element: 'app_launcher',
            text: known.name,
            action: 'open',
            confirmationRequired: false,
            deepLink: known.webFallback || deepLink,
            androidIntent: intent,
            requiredPermission: 'open_apps',
          };
        }

        // Unknown / arbitrary installed app name requested by user
        return {
          app: extractedAppName,
          screen: 'Main',
          element: 'app_launcher',
          text: extractedAppName,
          action: 'open',
          confirmationRequired: false,
          requiredPermission: 'open_apps',
        };
      }
    }

    return {
      app: 'JARVIS',
      screen: 'HUD',
      element: 'ai_orb',
      text: text,
      action: 'none',
      confirmationRequired: false,
    };
  }

  public extractArtistFromMusicQuery(query: string): string {
    const clean = String(query || '')
      .replace(/\b(?:songs?|music|track|tracks|gana|gaana|gaane|video|videos|hits?|latest|new|best|top|jukebox|audio)\b/gi, ' ')
      .replace(/\b(?:ka|ki|ke|by|from|official)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return '';
    // Mood / devotional titles are not singer names
    if (/^(?:romantic|sad|party|lofi|lo-fi|hindi|bollywood|punjabi|bhakti|hanuman chalisa|chalisa|aarti|gym|workout)$/i.test(clean)) {
      return '';
    }
    return clean;
  }

  public extractYouTubeQuery(rawText: string): string {
    const raw = String(rawText || '').trim();

    // Check if user specifically requested music/song from the popular band "AUR"
    const isAurArtist =
      /\b(?:aur\s+ka|aur\s+ke|aur\s+ki|aur\s+band|aur\s+music)\b/i.test(raw) ||
      (/\baur\b/i.test(raw) && /\b(?:song|gana|music|track|album)\b/i.test(raw) && !/\b(?:kisi\s+aur|ek\s+aur|aur\s+(?:koi|batao|sunao))\b/i.test(raw));

    if (isAurArtist) {
      const wantsNew = /\b(?:new|naya|latest|top|pahla|pehla|first|1st)\b/i.test(raw);
      return wantsNew ? 'AUR new song' : 'AUR song';
    }

    const wantsSongContext = /\b(?:songs?|gana|gaana|gaane|music|bhajan)\b/i.test(raw);

    let q = raw
      .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|please|plz)\b/gi, ' ')
      .replace(/\b(?:youtube\s+open\s+karo|youtube\s+kholo|open\s+youtube|youtube\s+par|youtube\s+pe|youtube\s+me|youtube\s+mein|on\s+youtube|in\s+youtube|youtube)\b/gi, ' ')
      .replace(/\b(?:search\s+karke|search\s+karo|search\s+kar|dhoondh\s+ke|dhoondo|search)\b/gi, ' ')
      .replace(
        /\b(?:ka|ki|ke)?\s*(?:pahla|pehla|pahli|pehli|first|1st|top)\s*(?:videos?)\b/gi,
        ' '
      )
      .replace(/\b(?:play\s+karo|play\s+kar|play|chalao|chalana|bajao|sunao|laga\s+do|lagao|open\s+karo|kholo|khol\s+do|listen\s+to)\b/gi, ' ')
      .replace(/\b(?:ka\s+video|ki\s+video|ke\s+video|videos?)\b/gi, ' ')
      .replace(/\bgameing\b/gi, 'gaming')
      .replace(/^\s*(?:a|an|the|koi|ek)\s+/i, '')
      .replace(/\b(?:by|from)\s+/gi, ' ')
      .replace(/^[\s,.:;!?'"\-]+|[\s,.:;!?'"\-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Clean Hindi possessive connectors ("Arijit Singh ka song" -> "Arijit Singh song")
    q = q
      .replace(/\b(ka|ki|ke)\s+(songs?|gana|gaana|gaane|music)\b/gi, '$2')
      .replace(/\s+/g, ' ')
      .trim();

    // Strip leading/trailing connector words repeatedly (e.g., "or", "and", "karo", "par", "ka")
    let prev = '';
    while (q && q !== prev) {
      prev = q;
      q = q
        .replace(
          /^(?:[,.:;!?\-\s]+|(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|mein|ka|ki|ke|ko|karo|kar|se|to|abhi|please|plz|a|an|the)\b\s*)/i,
          ''
        )
        .replace(
          /(?:[,.:;!?\-\s]+|\s*\b(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|mein|ka|ki|ke|ko|karo|kar|se|pahla|pehla|first|1st|play|chalao|open|kholo))$/i,
          ''
        )
        .trim();
    }

    if (wantsSongContext && q && !/\b(?:songs?|gana|gaana|gaane|music|bhajan|chalisa|aarti)\b/i.test(q)) {
      q = `${q} song`;
    }

    return /[\p{L}\p{N}]/u.test(q) ? q : '';
  }

  public extractInstagramQuery(rawText: string): string {
    const input = String(rawText || '').trim();
    const atMatch = input.match(/@([a-zA-Z0-9._]{2,30})/);
    if (atMatch && atMatch[1]) {
      return atMatch[1];
    }

    let q = input;
    const jeseMatch = q.match(/\b(?:jese|jaise|like)\s+(?:ki\s+)?(.+)$/i);
    if (jeseMatch && jeseMatch[1]) {
      q = jeseMatch[1];
    }

    q = q.replace(/\b(?:aur|or|and)?\s*(?:message|msg|dm|likho|bhejo)\s*[:\-]?\s*.*$/i, ' ');

    const beforeActionMatch = q.match(
      /^(.+?)\s+\b(?:ko|ki|ka|ke)\s+(?:(?:instagram|insta|ig)\s*(?:par|pe|me|mein)?\s*)?(?:search|follow|unfollow|profile|id|account|open|kholo|dhoondo|dhundo|khojo|find)\b/i
    );
    if (beforeActionMatch && beforeActionMatch[1]) {
      q = beforeActionMatch[1];
    }

    q = q
      .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis)\b/gi, ' ')
      .replace(
        /\b(?:on|in|at|for|par|pe|me|mai|mein)?\s*\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\s*(?:open\s+karo|kholo|par|pe|me|mai|mein|on|in)?\b/gi,
        ' '
      )
      .replace(
        /\b(?:mene|maine|kisi\s+ka\s+naam\s+dala|naam\s+dala|kisi\s+ko|usko|unko|use)\b/gi,
        ' '
      )
      .replace(
        /\b(?:search\s+karke|search\s+karo|search\s+kar|search\s+for|dhoondh\s+ke|dhoondo|dhundo|dhoondh|khojo|find\s+karo|find|search|सर्च|ढूंढो|ढूँढो|खोजो)\b/gi,
        ' '
      )
      .replace(
        /\b(?:follow\s+bhi\s+kare|follow\s+bhi\s+karo|follow\s+karke|follow\s+kar\s+do|follow\s+karo|follow\s+kar|follow|unfollow)\b/gi,
        ' '
      )
      .replace(
        /\b(?:open\s+karne\s+ke\s+sath\s+sath|open\s+karke|open\s+karo|open\s+kar|kholo|khol\s+do|open|खोलो|खोल|ओपन)\b/gi,
        ' '
      )
      .replace(/\b(?:ki\s+profile|ka\s+profile|profile|account|id|प्रोफाइल|अकाउंट|आईडी)\b/gi, ' ')
      .replace(/\bgameing\b/gi, 'gaming')
      .replace(/\s+/g, ' ')
      .trim();

    let prev = '';
    while (q && q !== prev) {
      prev = q;
      q = q
        .replace(
          /^(?:or|aur|and|phir|fir|usme|us\s+par|waha|par|pe|me|mai|mein|on|in|for|ka|ki|ke|ko|karo|kar|se|to|abhi|please|plz|jese|jaise)\b\s*/i,
          ''
        )
        .replace(
          /\s*\b(?:or|aur|and|phir|fir|usme|us\s+par|waha|par|pe|me|mai|mein|on|in|for|ka|ki|ke|ko|karo|kar|se|follow|search|find|dhoondo|dhundo|khojo|open|kholo|profile|account|id)$/i,
          ''
        )
        .trim();
    }

    return q;
  }

  public resolveInstagramProfileClient(rawQuery: string): {
    username: string;
    fullName: string;
    query: string;
    isExact: boolean;
  } {
    const trimmedRaw = String(rawQuery || '').trim();
    const explicitAt = trimmedRaw.match(/^@([a-zA-Z0-9._]{2,30})$/);
    if (explicitAt && explicitAt[1]) {
      return {
        username: explicitAt[1],
        fullName: `@${explicitAt[1]}`,
        query: explicitAt[1],
        isExact: true,
      };
    }

    const cleanQ = this.extractInstagramQuery(rawQuery) || trimmedRaw;
    const lowerQ = cleanQ.toLowerCase();

    const curated: Array<{ keywords: string[]; username: string; fullName: string }> = [
      {
        keywords: ['jonathan gaming', 'jonathan', 'ig_jonathangaming', 'jonathangaming'],
        username: 'ig_jonathangaming',
        fullName: 'Jonathan Gaming',
      },
      {
        keywords: ['mortal', 'soul mortal', 'ig_mortal', 'naman mathur'],
        username: 'ig_mortal',
        fullName: 'Mortal',
      },
      {
        keywords: ['scout', 'scoutop', 'tanmay singh'],
        username: 'scoutop',
        fullName: 'Sc0utOP',
      },
      {
        keywords: ['carryminati', 'carry minati', 'ajey nagar'],
        username: 'carryminati',
        fullName: 'CarryMinati',
      },
      {
        keywords: ['payal gaming', 'payalgaming', 'payalgamingg', 'payal dhare'],
        username: 'payalgamingg',
        fullName: 'Payal Gaming',
      },
      {
        keywords: ['techno gamerz', 'technogamerz', 'ujjwal', 'ujjwalgamer'],
        username: 'ujjwalgamer',
        fullName: 'Techno Gamerz',
      },
      {
        keywords: ['total gaming', 'totalgaming', 'ajjubhai'],
        username: 'totalgaming_official',
        fullName: 'Total Gaming',
      },
      {
        keywords: ['faroff', 'faroff gaming', 'faroff_gg'],
        username: 'faroff_gg',
        fullName: 'Faroff',
      },
      {
        keywords: ['kronten', 'kronten gaming', 'krontengaming'],
        username: 'krontengaming',
        fullName: 'Kronten Gaming',
      },
      {
        keywords: ['dynamo', 'dynamo gaming', 'dynamogaming'],
        username: 'dynamo__gaming',
        fullName: 'Dynamo Gaming',
      },
      {
        keywords: ['goblin', 'soul goblin', 'ig_goblin'],
        username: 'ig_goblin_',
        fullName: 'Goblin',
      },
      {
        keywords: ['snax', 'snax gaming', 'snaxgaming'],
        username: 'snaxgaming',
        fullName: 'Snax Gaming',
      },
      {
        keywords: ['zgod', 'ig_zgod', 'godl zgod'],
        username: 'ig_zgod',
        fullName: 'Zgod',
      },
      {
        keywords: ['clutchgod', 'ig_clutchgod'],
        username: 'ig_clutchgod',
        fullName: 'ClutchGod',
      },
      {
        keywords: ['kaashvi', 'kaash plays', 'kaashplays'],
        username: 'kaashplays',
        fullName: 'Kaashvi',
      },
      {
        keywords: ['elvish yadav', 'elvish', 'elvish_yadav'],
        username: 'elvish_yadav',
        fullName: 'Elvish Yadav',
      },
      {
        keywords: ['fukra insaan', 'fukrainsaan', 'abhishek malhan'],
        username: 'fukra_insaan',
        fullName: 'Fukra Insaan',
      },
      {
        keywords: ['triggered insaan', 'triggeredinsaan', 'nischay malhan'],
        username: 'triggeredinsaan',
        fullName: 'Triggered Insaan',
      },
      {
        keywords: ['dhruv rathee', 'dhruvrathee'],
        username: 'dhruvrathee',
        fullName: 'Dhruv Rathee',
      },
      {
        keywords: ['virat kohli', 'virat', 'kohli'],
        username: 'virat.kohli',
        fullName: 'Virat Kohli',
      },
      {
        keywords: ['rohit sharma', 'hitman'],
        username: 'rohitsharma45',
        fullName: 'Rohit Sharma',
      },
      {
        keywords: ['ms dhoni', 'dhoni', 'mahi', 'mahi7781'],
        username: 'mahi7781',
        fullName: 'MS Dhoni',
      },
      {
        keywords: ['hardik pandya', 'hardik'],
        username: 'hardikpandya93',
        fullName: 'Hardik Pandya',
      },
      {
        keywords: ['narendra modi', 'pm modi', 'modi'],
        username: 'narendramodi',
        fullName: 'Narendra Modi',
      },
      {
        keywords: ['salman khan', 'beingsalmankhan'],
        username: 'beingsalmankhan',
        fullName: 'Salman Khan',
      },
      {
        keywords: ['akshay kumar', 'akshaykumar'],
        username: 'akshaykumar',
        fullName: 'Akshay Kumar',
      },
      {
        keywords: ['shah rukh khan', 'srk', 'iamsrk'],
        username: 'iamsrk',
        fullName: 'Shah Rukh Khan',
      },
      {
        keywords: ['cristiano ronaldo', 'ronaldo', 'cristiano', 'cr7'],
        username: 'cristiano',
        fullName: 'Cristiano Ronaldo',
      },
      {
        keywords: ['lionel messi', 'messi', 'leomessi'],
        username: 'leomessi',
        fullName: 'Leo Messi',
      },
      {
        keywords: ['mrbeast', 'mr beast'],
        username: 'mrbeast',
        fullName: 'MrBeast',
      },
      {
        keywords: ['ishowspeed', 'speed'],
        username: 'ishowspeed',
        fullName: 'IShowSpeed',
      },
    ];

    const matched = curated.find((item) =>
      item.keywords.some((kw) => lowerQ === kw || lowerQ.includes(kw))
    );
    if (matched) {
      return {
        username: matched.username,
        fullName: matched.fullName,
        query: cleanQ,
        isExact: true,
      };
    }

    const isExplicitHandle =
      /^[a-zA-Z0-9._]{3,30}$/.test(cleanQ) && (cleanQ.includes('_') || cleanQ.includes('.'));

    if (isExplicitHandle) {
      const explicitHandle = cleanQ.replace(/^@/, '');
      return {
        username: explicitHandle,
        fullName: explicitHandle,
        query: cleanQ,
        isExact: true,
      };
    }

    // Never guess or concatenate a username when multiple profiles may exist
    return {
      username: '',
      fullName: cleanQ,
      query: cleanQ,
      isExact: false,
    };
  }

  public isConfirmationResponse(text: string): { confirmed: boolean; detected: boolean } {
    const clean = String(text || '').toLowerCase().trim();
    const yesTerms = [
      'yes',
      'yeah',
      'yep',
      'haan',
      'ha',
      'bhej do',
      'send it',
      'proceed',
      'continue',
      'sure',
      'kar do',
      'theek hai',
      'thik hai',
      'ok',
      'ok boss',
      'thik h boss',
      'thik hai boss',
      'theek hai boss',
      'ji boss',
      'yes boss',
      'follow kar do',
      'install',
      'install karo',
      'haan install karo',
      'yes install',
      'ha install karo',
      'play store kholo',
      'open play store',
      'kar lo',
    ];
    const noTerms = [
      'no',
      'nah',
      'cancel',
      'mat bhejo',
      'stop',
      'ruko',
      'rehne do',
      'dont',
      "don't",
      'mat karo',
      'no boss',
      'nahi',
      'install mat karo',
      'mat install karo',
      'nahi karna',
      'cancel karo',
    ];

    for (const term of yesTerms) {
      if (clean === term || clean.startsWith(term + ' ') || clean.endsWith(' ' + term)) {
        return { confirmed: true, detected: true };
      }
    }

    for (const term of noTerms) {
      if (clean === term || clean.startsWith(term + ' ') || clean.endsWith(' ' + term)) {
        return { confirmed: false, detected: true };
      }
    }

    return { confirmed: false, detected: false };
  }
}

export const commandManager = new CommandManager();
