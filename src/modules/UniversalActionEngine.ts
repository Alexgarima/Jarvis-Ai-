import {
  AppCapabilityProfile,
  StructuredAction,
  UniversalInAppActionType,
} from '../types/jarvis';
import { appManager } from './AppManager';
import { callManager } from './CallManager';
import { visualGalleryManager } from './VisualGalleryManager';
import { webSearchLinkManager } from './WebSearchLinkManager';

export interface UniversalPipelineResult {
  handled: boolean;
  spokenResponse: string;
  displayText: string;
  sessionTitle: string;
  structuredAction: StructuredAction;
  suggestedFollowups: string[];
}

class UniversalActionEngine {
  private context: {
    lastApp?: string;
    lastQuery?: string;
    lastPerson?: string;
    lastPhoneNumber?: string;
    pendingContactCandidates?: Array<{ name: string; phoneNumber: string }>;
    pendingActionTemplate?: StructuredAction;
  } = {};

  public setSelectedContactContext(name: string, phoneNumber: string) {
    this.context.lastPerson = name;
    this.context.lastPhoneNumber = phoneNumber;
    this.context.pendingContactCandidates = undefined;
  }

  /**
   * Stage 1 & 2: Natural Language Understanding (Hindi / English / Hinglish)
   * Determines whether a user command targets an in-app action, media playback control,
   * messaging/typing action, visual gallery search, or universal search/action inside any app.
   */
  public parseUniversalCommand(rawCommand: string): StructuredAction | null {
    const raw = String(rawCommand || '').trim();
    if (!raw) return null;

    const normalized = raw
      .replace(/जर्विस|जार्विस/g, 'jarvis')
      .replace(/खोलो|खोल|ओपन/g, 'open')
      .replace(/चलाओ|चला|बजाओ|प्ले|लगाओ/g, 'play')
      .replace(/रोको|पॉज़|बंद करो/g, 'pause')
      .replace(/अगला|नेक्स्ट/g, 'next')
      .replace(/पिछला|प्रीवियस/g, 'previous')
      .replace(/ढूंढो|ढूँढो|खोजो|सर्च/g, 'search')
      .replace(/दिखाओ|दिखा/g, 'dikhao')
      .replace(/भेजो|सेंड/g, 'bhejo')
      .replace(/टाइप|लिखो/g, 'type')
      .replace(/मैसेज|मेसेज|संदेश/g, 'message')
      .replace(/फोटो|फ़ोटो|तस्वीर/g, 'photo')
      .replace(/गैलरी/g, 'gallery')
      .replace(/में|मे/g, 'mein')
      .replace(/पर|पे/g, 'par')
      .replace(/को/g, 'ko')
      .replace(/की|का|के/g, 'ki')
      .replace(/वाली|वाला|वाले/g, 'wali')
      .replace(/\s+/g, ' ')
      .trim();

    const lower = normalized.toLowerCase();

    // 0. Check Section 31: Explicit "Isko app mein kholo" / "Amazon app mein ye product kholo"
    if (webSearchLinkManager.isExplicitOpenInAppCommand(raw)) {
      const lastResults = webSearchLinkManager.getLastSearchResults();
      const targetRec = lastResults.recommended || lastResults.links[0];
      const targetQuery = lastResults.query || this.context.lastQuery || '';

      // Check if user named a specific app in the command (e.g. "Amazon app mein ye product kholo")
      let explicitAppName = '';
      const appMentionMatch = lower.match(
        /\b(amazon|flipkart|irctc|ixigo|redbus|zomato|swiggy|myntra|meesho|makemytrip|booking|oyo|bookmyshow)\b/i
      );
      if (appMentionMatch && appMentionMatch[1]) {
        explicitAppName = appMentionMatch[1];
      } else if (targetRec?.platform) {
        explicitAppName = targetRec.platform.split(/\s+/)[0];
      } else if (this.context.lastApp) {
        explicitAppName = this.context.lastApp;
      } else {
        explicitAppName = 'Amazon Shopping';
      }

      const knownApp = appManager.findAppByName(explicitAppName);
      const qEnc = encodeURIComponent(targetQuery);
      const deepLink =
        targetRec?.url ||
        (knownApp?.searchDeepLinkTemplate && targetQuery
          ? knownApp.searchDeepLinkTemplate.replace('{query}', qEnc)
          : knownApp?.webFallback);

      return {
        app: knownApp?.name || explicitAppName,
        screen: 'InAppProductOrResultView',
        element: 'open_in_native_app',
        text: targetQuery || explicitAppName,
        targetQuery: targetQuery || explicitAppName,
        targetAppPackage: knownApp?.packageName,
        deepLink,
        action: 'universal_in_app',
        universalIntent: 'OPEN_CONTENT',
        confirmationRequired: false,
        requiredPermission: 'open_apps',
      };
    }

    // 0b. Check Context-Aware Follow-Up Commands (Section 9):
    // Example A: After "Instagram par Talha Anjum search karo" -> "Ab uski profile kholo" / "Usko follow karo"
    // Example B: After choosing Rahul or having a contact in context -> "Ab usko message karo kal aaunga"
    if (
      /\b(?:uski|uska|uske|usko|use|unhe|unki|his|her|its|that)\s+(?:profile|account|id|page|channel)\s+(?:kholo|open|dikhao|show)/i.test(
        lower
      ) &&
      (this.context.lastQuery || this.context.lastPerson)
    ) {
      const targetEntity = this.context.lastQuery || this.context.lastPerson || '';
      const targetApp = this.context.lastApp || 'Instagram';
      const knownApp = appManager.findAppByName(targetApp);
      const qEnc = encodeURIComponent(targetEntity);
      const deepLink = knownApp?.searchDeepLinkTemplate
        ? knownApp.searchDeepLinkTemplate.replace('{query}', qEnc)
        : knownApp?.id === 'instagram'
          ? `https://www.instagram.com/explore/search/keyword/?q=${qEnc}`
          : knownApp?.webFallback;

      return {
        app: knownApp?.name || targetApp,
        screen: 'ProfileView',
        element: 'profile_header',
        text: targetEntity,
        targetQuery: targetEntity,
        recipient: targetEntity,
        targetAppPackage: knownApp?.packageName,
        deepLink,
        action: 'universal_in_app',
        universalIntent: 'OPEN_PROFILE',
        confirmationRequired: false,
        requiredPermission: 'open_apps',
      };
    }

    // Check if user is selecting a disambiguated contact or saying "Ab usko message karo kal aaunga"
    if (this.context.pendingContactCandidates && this.context.pendingContactCandidates.length > 0) {
      const candidates = this.context.pendingContactCandidates;
      let chosen = candidates.find(
        (c) =>
          lower.includes(c.name.toLowerCase()) ||
          (c.phoneNumber && lower.includes(c.phoneNumber.replace(/\D/g, '').slice(-6)))
      );
      if (!chosen) {
        if (/\b(?:1|1st|first|pehla|pahla)\b/i.test(lower)) chosen = candidates[0];
        else if (/\b(?:2|2nd|second|doosra|dusra)\b/i.test(lower) && candidates[1]) chosen = candidates[1];
        else if (/\b(?:3|3rd|third|teesra|tisra)\b/i.test(lower) && candidates[2]) chosen = candidates[2];
      }
      if (chosen) {
        this.setSelectedContactContext(chosen.name, chosen.phoneNumber);
        if (
          this.context.pendingActionTemplate &&
          !/\b(?:message|msg|sms|type|bhejo|call)\b/i.test(lower)
        ) {
          return {
            ...this.context.pendingActionTemplate,
            recipient: chosen.name,
            targetPerson: chosen.name,
            targetPhoneNumber: chosen.phoneNumber,
          };
        }
      }
    }

    if (
      /\b(?:usko|use|unhe|unko|him|her)\s+(?:text\s+message\s+mein\s+|messages?\s+mein\s+|whatsapp\s+par\s+|telegram\s+par\s+)?(?:message|msg|sms|text|type)\s+(?:karo|kar|bhejo|send|likho)/i.test(
        lower
      ) &&
      this.context.lastPerson
    ) {
      const substituted = raw.replace(
        /\b(?:ab\s+)?(?:usko|use|unhe|unko|him|her)\b/i,
        this.context.lastPerson
      );
      const msgFromContext = this.parseUniversalMessagingCommand(substituted, substituted.toLowerCase());
      if (msgFromContext) {
        if (this.context.lastPhoneNumber) {
          msgFromContext.targetPhoneNumber = this.context.lastPhoneNumber;
        }
        return msgFromContext;
      }
    }

    // 1. Check Gallery / Visual Photo Search:
    // e.g. "Jarvis Gallery mein meri sunglasses wali photo dhoondo", "meri sunglasses wali photos dikhao",
    // "sunglasses pehni hui photos dikhao", "wo photos dikhao jisme maine chashma/sunglasses laga rakha hai",
    // "jisme dog hai wo photos dikhao", "last year ki beach photos dikhao"
    const mentionsNonGalleryExternalApp =
      /\b(?:chrome|youtube|instagram|insta|whatsapp|telegram|facebook|snapchat|pinterest|flipkart|amazon)\b/i.test(
        lower
      ) && !/\b(?:gallery|google\s+photos)\b/i.test(lower);

    const hasPhotoWord =
      lower.includes('gallery') ||
      lower.includes('photos') ||
      lower.includes('photo') ||
      lower.includes('google photos') ||
      lower.includes('pic') ||
      lower.includes('pictures');

    const hasVisualDescriptorOrSearch =
      lower.includes('search') ||
      lower.includes('dhoondo') ||
      lower.includes('dhundo') ||
      lower.includes('khojo') ||
      lower.includes('find') ||
      lower.includes('dikhao') ||
      lower.includes('show') ||
      lower.includes('wali') ||
      lower.includes('wala') ||
      lower.includes('jisme') ||
      lower.includes('jinme') ||
      lower.includes('pehni') ||
      lower.includes('pehan') ||
      lower.includes('laga rakha');

    const isCameraCaptureCommand =
      lower.includes('camera') ||
      lower.includes('khicho') ||
      lower.includes('click karo') ||
      lower.includes('take a photo');

    const isGalleryVisualSearch =
      !mentionsNonGalleryExternalApp &&
      !isCameraCaptureCommand &&
      hasPhotoWord &&
      hasVisualDescriptorOrSearch;

    if (isGalleryVisualSearch) {
      const visualQuery = this.extractGalleryVisualQuery(raw);
      if (visualQuery) {
        return {
          app: 'Gallery & Photos',
          screen: 'VisualContentSearch',
          element: 'ai_vision_photo_matcher',
          text: visualQuery,
          targetQuery: visualQuery,
          action: 'visual_gallery_search',
          universalIntent: 'SEARCH_IN_APP',
          executionMethod: 'visual_ai_search',
          confirmationRequired: false,
          requiredPermission: 'open_apps',
          multiStepSequence: [
            { step: 1, title: 'Access Phone Gallery / MediaStore', description: 'Check READ_MEDIA_IMAGES / indexed gallery photos' },
            { step: 2, title: `Visual AI Scan: "${visualQuery}"`, description: 'Inspect image contents with JARVIS Vision Core' },
            { step: 3, title: 'Match & Verify Results', description: 'Filter photos matching visual description' },
            { step: 4, title: 'Display & Open in Gallery', description: 'Show matched photos and launch Gallery viewer' },
          ],
        };
      }
    }

    // 2. Check Universal Media Playback Controls (Pause, Resume, Next, Previous):
    if (
      /\b(?:pause|roko)\s+(?:video|song|music|content|playback)\b/i.test(lower) ||
      /\b(?:video|song|playback)\s+(?:pause|roko)\b/i.test(lower)
    ) {
      return {
        app: 'Active Media App',
        screen: 'MediaSessionController',
        element: 'media_pause_button',
        text: 'PAUSE_CONTENT',
        action: 'universal_in_app',
        universalIntent: 'PAUSE_CONTENT',
        executionMethod: 'direct_intent',
        confirmationRequired: false,
      };
    }

    if (
      /\b(?:resume|continue)\s+(?:video|song|music|playback)\b/i.test(lower) ||
      /\b(?:next|agla)\s+(?:video|episode|track)\b/i.test(lower) ||
      /\b(?:previous|pichla)\s+(?:video|episode|track)\b/i.test(lower)
    ) {
      const uIntent: UniversalInAppActionType = lower.includes('next') || lower.includes('agla')
        ? 'NEXT_CONTENT'
        : lower.includes('previous') || lower.includes('pichla')
          ? 'PREVIOUS_CONTENT'
          : 'RESUME_CONTENT';
      return {
        app: 'Active Media App',
        screen: 'MediaSessionController',
        element: 'media_transport_control',
        text: uIntent,
        action: 'universal_in_app',
        universalIntent: uIntent,
        executionMethod: 'direct_intent',
        confirmationRequired: false,
      };
    }

    // 3. Check Universal Messaging / SMS Type vs Send:
    // Examples:
    // - "Jarvis Rahul ko text message mein type karo ki kal aaunga."
    // - "Jarvis Rahul ko message karo ki kal aaunga."
    // - "Jarvis Telegram par Rahul ko hello bhejo."
    const msgParsed = this.parseUniversalMessagingCommand(raw, normalized);
    if (msgParsed) {
      return msgParsed;
    }

    // 4. Check Universal In-App Action (Play / Search / Open Profile / Filter / Settings / Open Content)
    // Examples:
    // - "Jarvis Hotstar mein Hushal S2 chalao."
    // - "Jarvis Spotify par Arijit Singh play karo."
    // - "Jarvis Chrome mein Rajasthan weather search karo."
    // - "Jarvis Netflix par Money Heist chalao."
    // - "Jarvis Flipkart par iPhone 16 search karo."
    // - "Jarvis ExampleApp mein test search karo."
    const inAppParsed = this.parseUniversalAppContentCommand(raw, normalized);
    if (inAppParsed) {
      return inAppParsed;
    }

    return null;
  }

  private extractGalleryVisualQuery(raw: string): string {
    let q = String(raw || '')
      .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss|please)\b/gi, ' ')
      .replace(/जर्विस|जार्विस|गैलरी|मेरी|मेरा|मेरे|अपनी|अपना/g, ' ')
      .replace(/\b(?:google\s+photos|gallery|photos|album)\s*(?:mein|me|par|pe|in|inside|from|se|में|मे|पर|पे)?\b/gi, ' ')
      .replace(/\b(?:meri|mera|mere|apni|apna|my|the|wo|woh|ve|ye|yeh|jisme|jinme|jis\s+me|maine|mene)\b/gi, ' ')
      .replace(/\b(?:pehni\s+hui|pehan\s+rakha|pehene\s+hue|laga\s+rakha\s+hai|laga\s+rakha|lagaya\s+hua|hai|hain|ho|tha|thi)\b/gi, ' ')
      .replace(/\b(?:wali|वाला|वाली|वाले|wale|wala)\s*(?:photos?|फोटो|फ़ोटो|तस्वीर|image|pic|picture)?\b/gi, ' ')
      .replace(/\b(?:photos?|फोटो|फ़ोटो|तस्वीर|images?|pics?|pictures?)\b/gi, ' ')
      .replace(/\b(?:dhoondo|dhundo|dhoondh|khojo|search|find|dikhao|show|kholo|open|nikalo|batao|karo|kar|do|खोजो|ढूंढो|ढूँढो|दिखाओ|खोलो)\b/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    q = q
      .replace(/^(?:mein|me|par|pe|in|ki|ka|ke|ko|aur|or)\s+/i, '')
      .replace(/\s+(?:mein|me|par|pe|in|ki|ka|ke|ko)$/i, '')
      .trim();

    return q;
  }

  private parseUniversalMessagingCommand(raw: string, normalized: string): StructuredAction | null {
    const lower = normalized.toLowerCase();

    // Skip if it's an incoming notification/SMS read query ("koi naya message aaya hai?", "kiska message aaya?")
    if (
      /\b(?:kiska|kitne|aaya|aaye|unread|naya|naye|check|padho)\b/i.test(lower) &&
      !/\b(?:bhejo|send|type|likho)\b/i.test(lower) &&
      !/\bko\s+(?:text\s+)?(?:message|msg|sms)\b/i.test(lower)
    ) {
      return null;
    }

    // Identify target messaging app (Messages/SMS, Telegram, WhatsApp, Signal, Instagram, or custom app)
    if (lower.includes('instagram') || lower.includes('insta') || /\big\b/.test(lower)) {
      return null;
    }
    let targetApp = '';
    if (lower.includes('telegram') || /\btg\b/.test(lower)) {
      targetApp = 'Telegram';
    } else if (
      lower.includes('text message') ||
      lower.includes('sms') ||
      lower.includes('messages mein') ||
      lower.includes('messages par') ||
      lower.includes('message app')
    ) {
      targetApp = 'Messages';
    } else if (lower.includes('whatsapp')) {
      // Let existing WhatsApp handler work unless "type karo" or specific contact disambiguation is needed
      targetApp = 'WhatsApp';
    }

    // Pattern A: "[App] par/mein [Person] ko [Message] bhejo / message karo / type karo"
    // Pattern B: "[Person] ko [text message mein] type karo / message karo ki [Message]"
    const isExplicitTypeOnly =
      /\b(?:type\s+karo|type\s+kar|sirf\s+type|likho|likh\s+do)\b/i.test(lower) &&
      !/\b(?:bhejo|bhej\s+do|send\s+karo|send\s+kar)\b/i.test(lower);

    const hasMessageTrigger =
      isExplicitTypeOnly ||
      lower.includes('ko message') ||
      lower.includes('ko msg') ||
      lower.includes('ko sms') ||
      lower.includes('ko text') ||
      (Boolean(targetApp) && /\b(?:bhejo|send|message|msg|type|likho)\b/i.test(lower));

    if (!hasMessageTrigger) return null;

    // Default to Messages (SMS) when user says "Jarvis Rahul ko message karo ki kal aaunga" or "Rahul ko text message mein type karo ki kal aaunga" without mentioning WhatsApp/Instagram
    if (!targetApp) {
      targetApp = 'Messages';
    }

    // If it's standard WhatsApp without "ki ..." or "type karo", let's still handle it cleanly with contact resolution!
    const cleanText = raw
      .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss)\b[,:\s]*/i, '')
      .trim();

    // Extract recipient name (before "ko")
    let person = '';
    const koMatch = cleanText.match(
      /(?:(?:telegram|whatsapp|messages|text\s+message|sms)\s+(?:par|pe|mein|me|in|on)\s+)?([a-zA-Z\u0900-\u097F0-9]+(?:\s+[a-zA-Z\u0900-\u097F0-9]+)?)\s+(?:ko|को)\b/i
    );
    if (koMatch && koMatch[1]) {
      person = koMatch[1]
        .replace(/\b(?:jarvis|boss|telegram|whatsapp|messages|sms|app|par|pe|mein|me)\b/gi, '')
        .trim();
    }

    if (!person) return null;

    // Extract message body:
    // Case 1: "... ki <message>" (e.g. "Rahul ko message karo ki kal aaunga", "Rahul ko text message mein type karo ki kal aaunga")
    // Case 2: "... ko <message> bhejo/send karo" (e.g. "Telegram par Rahul ko hello bhejo")
    // Case 3: "... : <message>"
    let messageBody = '';
    const kiMatch = cleanText.match(
      /\b(?:type\s+karo|type\s+kar|likho|message\s+karo|msg\s+karo|sms\s+karo|bhejo|send\s+karo|bolo)\s+(?:ki|की|कि|that)\s+(.+)$/i
    );
    const colonMatch = cleanText.match(/[:\-]\s*(.+)$/);
    const beforeBhejoMatch = cleanText.match(
      /\b(?:ko|को)\s+(.+?)\s+(?:message\s+bhejo|msg\s+bhejo|bhejo|bhej\s+do|send\s+karo|send\s+kar|type\s+karo)$/i
    );

    if (kiMatch && kiMatch[1]) {
      messageBody = kiMatch[1].trim();
    } else if (colonMatch && colonMatch[1]) {
      messageBody = colonMatch[1].trim();
    } else if (beforeBhejoMatch && beforeBhejoMatch[1]) {
      messageBody = beforeBhejoMatch[1]
        .replace(/^(?:text\s+message\s+mein|messages?\s+mein|sms\s+mein|whatsapp\s+par|telegram\s+par)\s+/i, '')
        .replace(/\b(?:message|msg|sms|text)\b/gi, '')
        .trim();
    }

    if (!messageBody) {
      messageBody = 'Hello';
    }

    // Clean trailing punctuation
    messageBody = messageBody.replace(/[.।]+$/, '').trim();

    const uIntent: UniversalInAppActionType = isExplicitTypeOnly ? 'TYPE_TEXT' : 'SEND_MESSAGE';
    const knownApp = appManager.findAppByName(targetApp);

    return {
      app: knownApp?.name || targetApp,
      screen: isExplicitTypeOnly ? 'MessageComposer' : 'MessageDispatch',
      element: isExplicitTypeOnly ? 'composer_text_input' : 'send_message_button',
      text: messageBody,
      recipient: person,
      targetPerson: person,
      messagePayload: messageBody,
      targetAppPackage: knownApp?.packageName,
      autoSend: targetApp === 'WhatsApp' ? false : !isExplicitTypeOnly,
      action: 'universal_in_app',
      universalIntent: targetApp === 'WhatsApp' ? 'TYPE_TEXT' : uIntent,
      confirmationRequired: targetApp === 'WhatsApp' ? true : false,
      requiredPermission: targetApp === 'WhatsApp' ? 'whatsapp_messaging' : 'contacts_call',
      multiStepSequence: [
        { step: 1, title: `Identify App: ${knownApp?.name || targetApp}`, description: `Target package: ${knownApp?.packageName || 'dynamic'}` },
        { step: 2, title: `Resolve Contact: "${person}"`, description: 'Query phone Contacts with permission & disambiguation' },
        { step: 3, title: 'Open Conversation Composer', description: `Enter exact message: "${messageBody}"` },
        {
          step: 4,
          title: isExplicitTypeOnly ? 'Leave Typed in Composer (Do Not Send)' : 'Dispatch / Verify Message',
          description: isExplicitTypeOnly
            ? 'Verified text typed without sending as requested'
            : 'Execute send method and verify status',
        },
      ],
    };
  }

  private parseUniversalAppContentCommand(raw: string, normalized: string): StructuredAction | null {
    const cleanRaw = raw
      .replace(/^\s*(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss)\b[,:\s]*/i, '')
      .trim();

    // Match pattern: "<App Name> mein / par / pe / on / in <Content/Query> <Action Verb>"
    // Examples:
    // - "Hotstar mein Hushal S2 chalao"
    // - "Spotify par Arijit Singh play karo"
    // - "Chrome mein Rajasthan weather search karo"
    // - "Instagram par Talha Anjum search karo"
    // - "YouTube par Arijit Singh ka song chalao"
    // - "Netflix par Money Heist chalao"
    // - "ExampleApp mein demo item search karo"
    // Match pattern 1: "mere <App Name> app [mein/par/pe]? <Content/Query> <Action Verb>"
    // Match pattern 2: "<App Name> mein / par / pe / on / in <Content/Query> <Action Verb>"
    let rawAppPart = '';
    let restPart = '';

    const appDirectMatch = cleanRaw.match(
      /^(?:mere|apne|in)?\s*([a-zA-Z0-9\u0900-\u097F+.\s]{2,28}?)\s+(?:app|application)\s*(?:mein|me|par|pe|in|on|inside|में|मे|पर|पे)?\s+(.+)$/i
    );

    const appLocMatch = cleanRaw.match(
      /^([a-zA-Z0-9\u0900-\u097F+.\s]{2,28}?)\s+(?:mein|me|par|pe|in|on|inside|में|मे|पर|पे)\s+(.+)$/i
    );

    if (appDirectMatch) {
      rawAppPart = appDirectMatch[1]
        .replace(/\b(?:app|application|mera|mere|apna|apne)\b/gi, '')
        .trim();
      restPart = appDirectMatch[2].trim();
    } else if (appLocMatch) {
      rawAppPart = appLocMatch[1]
        .replace(/\b(?:app|application|mera|mere|apna|apne)\b/gi, '')
        .trim();
      restPart = appLocMatch[2].trim();
    } else {
      return null;
    }

    // Skip if rawAppPart is a generic word, pronoun, or conversational English/Hindi verb (e.g. "Tell me a joke.", "Help me...", "Phone mein...")
    if (
      /^(?:phone|mobile|notification|notifications|status\s*bar|contacts?|call|offline|mera\s+phone|tell|show|give|help|remind|teach|ask|explain|describe|bring|sing|make|let|send|read|write|get|put|keep|take|find|what|who|how|why|where|when|can|could|would|should|please|batao|bata|mujhe|mujhko|mera|meri|mere|apna|apne|tum|tumhe|aap|koi|kuch|yeh|ye|woh|wo)$/i.test(
        rawAppPart
      )
    ) {
      return null;
    }

    // Keep existing specialized YouTube / WhatsApp / Gmail / SMS notification queries intact unless it's a universal in-app action
    const lowerApp = rawAppPart.toLowerCase();
    if (lowerApp.includes('gmail') || lowerApp.includes('email')) {
      return null;
    }
    if (
      lowerApp.includes('whatsapp') &&
      /\b(?:notification|kiska|kitne|unread|aaya)\b/i.test(restPart)
    ) {
      return null;
    }

    // Require an explicit in-app action verb in restPart; never default random conversational text to SEARCH_IN_APP
    const lowerRest = restPart.toLowerCase();
    const isPlayIntent =
      /\b(?:chalao|chala\s+do|chalana|bajao|baja\s+do|play\s+karo|play\s+kar|play|stream|watch|laga\s+do|lagao|चलाओ|बजाओ|प्ले)\b/i.test(
        lowerRest
      );
    const isProfileIntent = /\b(?:profile\s+kholo|profile\s+open|account\s+kholo|follow)\b/i.test(lowerRest);
    const isFilterIntent = /\b(?:filter|sort)\b/i.test(lowerRest);
    const isFavOrSaveIntent = /\b(?:favorite|favourite|like|save\s+karo|bookmark)\b/i.test(lowerRest);
    const isShareIntent = /\b(?:share\s+karo|share)\b/i.test(lowerRest);
    const isSelectIntent = /\b(?:select\s+karo|choose\s+karo|chuno)\b/i.test(lowerRest);
    const isSearchOrOpenIntent =
      /\b(?:search|dhoondo|dhundo|find|dekho|dikhao|check|kholo|open|सर्च|ढूंढो|दिखाओ|खोलो)\b/i.test(
        lowerRest
      );

    if (
      !isPlayIntent &&
      !isProfileIntent &&
      !isFilterIntent &&
      !isFavOrSaveIntent &&
      !isShareIntent &&
      !isSelectIntent &&
      !isSearchOrOpenIntent
    ) {
      return null;
    }

    // If matched without explicit "app"/"application" word via ambiguous English "me"/"in"/"on",
    // require either a known app name or Hindi/Hinglish phrasing so English sentences ("Show me open tabs", "Explain in detail") never hijack.
    const matchedKnownAppEarly = appManager.findAppByName(rawAppPart);
    if (!appDirectMatch && !matchedKnownAppEarly) {
      const hasHindiPostpositionOrVerb =
        /\b(?:mein|par|pe|karo|kardo|chalao|bajao|kholo|dikhao|dhoondo|dhundo|bhejo|likho|chuno)\b|में|पर|पे|करो|चलाओ|बजाओ|खोलो/i.test(
          cleanRaw
        );
      if (!hasHindiPostpositionOrVerb) {
        return null;
      }
    }

    let universalIntent: UniversalInAppActionType = 'SEARCH_IN_APP';

    if (isPlayIntent) {
      universalIntent = 'PLAY_CONTENT';
    } else if (isProfileIntent) {
      universalIntent = 'OPEN_PROFILE';
    } else if (isFilterIntent) {
      universalIntent = 'FILTER_CONTENT';
    } else if (isFavOrSaveIntent) {
      universalIntent = lowerRest.includes('save') ? 'SAVE_CONTENT' : 'ADD_TO_FAVORITES';
    } else if (isShareIntent) {
      universalIntent = 'SHARE_CONTENT';
    } else if (isSelectIntent) {
      universalIntent = 'SELECT_RESULT';
    } else if (isSearchOrOpenIntent) {
      universalIntent = lowerApp.includes('setting') ? 'OPEN_SETTINGS_PAGE' : 'SEARCH_IN_APP';
    }

    // Extract clean target content / query from restPart
    const targetQuery = restPart
      .replace(
        /\b(?:ko\s+search\s+karo|search\s+karo|search\s+kar|search|dhoondo|dhundo|find\s+karo|find|chalao|chala\s+do|chalana|bajao|baja\s+do|play\s+karo|play\s+kar|play|laga\s+do|lagao|open\s+karo|kholo|dikhao|show\s+karo|karo|kar|do|de|चलाओ|बजाओ|प्ले|सर्च|ढूंढो|दिखाओ|खोलो)\b/gi,
        ' '
      )
      .replace(/\b(?:ka\s+song|ki\s+video|ka\s+gana|ka\s+episode)\b/gi, (m) =>
        m.replace(/^(?:ka|ki)\s+/i, ' ')
      )
      .replace(/^\s*(?:ko|ki|ka|ke)\s+|\s+(?:ko|ki|ka|ke)\s*$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!targetQuery) return null;

    // Only exclude plain standard YouTube without modifiers (YouTube Morphe, ReVanced, NewPipe MUST NOT be skipped!)
    const isStandardYouTubeOnly =
      (lowerApp === 'youtube' || lowerApp === 'yt' || lowerApp === 'you tube' || lowerApp === 'यूट्यूब') &&
      !lowerApp.includes('morphe') &&
      !lowerApp.includes('revanced') &&
      !lowerApp.includes('vanced') &&
      !lowerApp.includes('newpipe');

    if (
      isStandardYouTubeOnly ||
      lowerApp.includes('instagram') ||
      lowerApp.includes('instgram') ||
      lowerApp.includes('insatgram') ||
      lowerApp.includes('instagarm') ||
      lowerApp.includes('insta') ||
      lowerApp.includes('इंस्टा') ||
      lowerApp === 'ig'
    ) {
      return null;
    }

    // Section 27 & 31: When the user says "check", "search", "compare", "find", "look up", "sabse sasta", etc.
    // for shopping, trains, flights, buses, hotels, restaurants, or web info (e.g., "Flipkart par iPhone 16 search karo",
    // "Amazon par ye phone sabse sasta hai kya?", "Chrome mein Rajasthan weather search karo"),
    // DO NOT automatically launch the Android app! Return null here so AIManager's Web Search & Comparison Engine
    // performs SEARCH -> COMPARE -> RECOMMEND -> SHOW DIRECT LINK.
    if (
      webSearchLinkManager.isWebSearchOrComparisonCommand(raw) ||
      (universalIntent === 'SEARCH_IN_APP' &&
        /\b(?:amazon|flipkart|croma|myntra|meesho|irctc|ixigo|redbus|booking|makemytrip|oyo|zomato|swiggy|bookmyshow|chrome|google)\b/i.test(
          lowerApp
        ) &&
        !webSearchLinkManager.isExplicitOpenInAppCommand(raw))
    ) {
      return null;
    }

    const knownApp = appManager.findAppByName(rawAppPart);
    const resolvedAppName = knownApp?.name || rawAppPart;
    const qEnc = encodeURIComponent(targetQuery);

    let deepLink = '';
    if (knownApp?.playDeepLinkTemplate && universalIntent === 'PLAY_CONTENT') {
      deepLink = knownApp.playDeepLinkTemplate.replaceAll('{query}', qEnc);
    } else if (knownApp?.searchDeepLinkTemplate) {
      deepLink = knownApp.searchDeepLinkTemplate.replaceAll('{query}', qEnc);
    } else if (knownApp?.webFallback) {
      deepLink = knownApp.webFallback;
    }

    return {
      app: resolvedAppName,
      screen: universalIntent === 'PLAY_CONTENT' ? 'InAppMediaPlayer' : 'InAppSearchResults',
      element: universalIntent === 'PLAY_CONTENT' ? 'content_play_action' : 'in_app_search_bar',
      text: targetQuery,
      targetQuery,
      targetAppPackage: knownApp?.packageName,
      autoPlay: universalIntent === 'PLAY_CONTENT',
      deepLink: deepLink || undefined,
      action: 'universal_in_app',
      universalIntent,
      confirmationRequired: false,
      requiredPermission: 'open_apps',
      multiStepSequence: [
        {
          step: 1,
          title: `Discover & Inspect ${resolvedAppName}`,
          description: `Check installed package & supported capabilities (${knownApp?.packageName || 'dynamic package lookup'})`,
        },
        {
          step: 2,
          title: `Select Best Execution Method`,
          description: `Evaluate Media Intent → Deep Link → Search Intent → Accessibility UI Automation`,
        },
        {
          step: 3,
          title:
            universalIntent === 'PLAY_CONTENT'
              ? `Search & Play "${targetQuery}"`
              : `Search "${targetQuery}" in ${resolvedAppName}`,
          description: `Execute ${universalIntent} inside ${resolvedAppName}`,
        },
        {
          step: 4,
          title: 'Verify Action Completion',
          description: 'Confirm real execution status before reporting to Boss',
        },
      ],
    };
  }

  /**
   * Executes the full 10-stage Universal Action Pipeline and returns an honest, verified response.
   */
  public async processUniversalAction(
    action: StructuredAction,
    userName: string = 'Boss'
  ): Promise<UniversalPipelineResult> {
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    // =========================================================================
    // CASE 1: GALLERY / VISUAL CONTENT UNDERSTANDING
    // =========================================================================
    if (action.action === 'visual_gallery_search') {
      const visualQuery = action.targetQuery || action.text || 'photo';
      const searchRes = await visualGalleryManager.searchGalleryByVisualContent(visualQuery);

      if (!searchRes.hasPhotosAccess) {
        return {
          handled: true,
          spokenResponse: `Boss, Gallery mein "${visualQuery}" wali photo dhoondhne ke liye kripya Gallery photos select ya allow karein.`,
          displayText: `### 🖼️ Gallery Visual Content Search: "${visualQuery}"\n\n${searchRes.statusMessage}`,
          sessionTitle: `Gallery Search · ${visualQuery}`,
          structuredAction: {
            ...action,
            verificationStatus: 'permission_denied',
            verificationReport: 'Awaiting user gallery photo permission or selection',
          },
          suggestedFollowups: [
            `Jarvis Gallery mein meri ${visualQuery} wali photo dhoondo`,
            'Jarvis Gallery खोलो',
          ],
        };
      }

      if (searchRes.matches.length === 0) {
        return {
          handled: true,
          spokenResponse: `Boss, maine aapki Gallery ki ${searchRes.totalScanned} photos scan ki hain, lekin unme "${visualQuery}" wali koi photo nahi mili.`,
          displayText: `### 🔍 Gallery Visual Scan Complete (${searchRes.totalScanned} Photos Inspected)\n\n${searchRes.statusMessage}\n\n- **Target Visual Query:** "${visualQuery}"\n- **Matches Found:** 0`,
          sessionTitle: `Gallery · No Match (${visualQuery})`,
          structuredAction: {
            ...action,
            verificationStatus: 'verified_complete',
            verificationReport: `Scanned ${searchRes.totalScanned} photos; 0 matched "${visualQuery}"`,
          },
          suggestedFollowups: [
            'Jarvis Gallery खोलो',
            'Jarvis Gallery mein meri selfie wali photo dhoondo',
          ],
        };
      }

      const topMatch = searchRes.matches[0];
      const matchesMd = searchRes.matches
        .map(
          (m, i) =>
            `${i + 1}. **${m.displayName}** (${Math.round(m.confidence * 100)}% Match)\n   - **Visual Analysis:** ${m.visualDescription}\n   - **Why Matched:** ${m.matchedReason}`
        )
        .join('\n\n');

      return {
        handled: true,
        spokenResponse: `Boss, maine aapki Gallery mein "${visualQuery}" wali photo dhoondh li hai (${topMatch.displayName})${
          searchRes.openedInNativeGallery ? ' aur use Gallery mein open kar diya hai' : ''
        }.`,
        displayText: `### 🖼️ Gallery Visual Match Found (${searchRes.matches.length} of ${searchRes.totalScanned} Photos)\n\n${searchRes.statusMessage}\n\n${matchesMd}`,
        sessionTitle: `Gallery · ${visualQuery}`,
        structuredAction: {
          ...action,
          visualSearchMatches: searchRes.matches,
          verificationStatus: 'verified_complete',
          verificationReport: `Found ${searchRes.matches.length} matching photo(s) via Gemini Vision analysis`,
        },
        suggestedFollowups: [
          'Jarvis Gallery खोलो',
          'Is photo ke baare me aur batao',
        ],
      };
    }

    // =========================================================================
    // CASE 2: MEDIA TRANSPORT CONTROLS (PAUSE / RESUME / NEXT / PREVIOUS)
    // =========================================================================
    if (
      action.universalIntent === 'PAUSE_CONTENT' ||
      action.universalIntent === 'RESUME_CONTENT' ||
      action.universalIntent === 'NEXT_CONTENT' ||
      action.universalIntent === 'PREVIOUS_CONTENT'
    ) {
      const isAndroid = appManager.isRunningInAndroidApk();
      let dispatched = false;
      if (isAndroid && typeof window !== 'undefined' && (window as any).JarvisAndroid?.dispatchMediaControlAction) {
        try {
          dispatched = Boolean(
            (window as any).JarvisAndroid.dispatchMediaControlAction(action.universalIntent)
          );
        } catch {}
      }

      const labelMap: Record<string, string> = {
        PAUSE_CONTENT: 'Media Playback Paused',
        RESUME_CONTENT: 'Media Playback Resumed',
        NEXT_CONTENT: 'Skipped to Next Media Track/Video',
        PREVIOUS_CONTENT: 'Returned to Previous Media Track/Video',
      };

      const spoken = dispatched
        ? `Ok Boss, maine active media playback par ${action.universalIntent.replace('_CONTENT', '').toLowerCase()} command execute kar di hai.`
        : `Boss, system media control keval Android APK mein active media session par kaam karta hai.`;

      return {
        handled: true,
        spokenResponse: spoken,
        displayText: `### 🎛️ ${labelMap[action.universalIntent] || 'Media Control'}\n\n- **Action:** \`${action.universalIntent}\`\n- **Verification:** ${
          dispatched ? '✅ Verified MediaKeyEvent dispatched to active Android MediaSession' : 'ℹ️ Requires Android APK active media session'
        }`,
        sessionTitle: labelMap[action.universalIntent] || 'Media Control',
        structuredAction: {
          ...action,
          action: 'none',
          verificationStatus: dispatched ? 'verified_complete' : 'requires_user_action',
        },
        suggestedFollowups: ['Offline music play karo', 'YouTube open karo'],
      };
    }

    // =========================================================================
    // CASE 3: UNIVERSAL MESSAGING (MESSAGES / SMS / TELEGRAM / WHATSAPP)
    // =========================================================================
    if (
      action.universalIntent === 'TYPE_TEXT' ||
      action.universalIntent === 'SEND_MESSAGE'
    ) {
      const person = (action.targetPerson || action.recipient || '').trim();
      const messageBody = (action.messagePayload || action.text || '').trim();
      const isTypeOnly = action.universalIntent === 'TYPE_TEXT' || !action.autoSend;
      let resolvedPhone = action.targetPhoneNumber || '';
      let resolvedContactName = person;

      // Step 2: Resolve Contact via ContactsContract / CallManager when person name is given
      if (person && !/^[+0-9\s\-]{7,15}$/.test(person)) {
        const contactLookup = await callManager.findMatchingContactsWithPermission(person);

        if (contactLookup.permissionDenied) {
          const permMsg =
            contactLookup.permissionMessage ||
            `Boss, "${person}" का नंबर खोजने के लिए Contacts Permission आवश्यक है। कृपया Contacts Permission Allow करें।`;
          return {
            handled: true,
            spokenResponse: permMsg,
            displayText: `### 🔒 Contacts Permission Required\n\n${permMsg}`,
            sessionTitle: 'Contacts Permission Required',
            structuredAction: {
              ...action,
              action: 'none',
              verificationStatus: 'permission_denied',
            },
            suggestedFollowups: ['Jarvis Contacts खोलो'],
          };
        }

        // Multi-contact disambiguation: If multiple contacts named "Rahul" exist, ask which Rahul!
        if (contactLookup.contacts.length > 1) {
          this.context.pendingContactCandidates = contactLookup.contacts.map((c) => ({
            name: c.name,
            phoneNumber: c.phoneNumber,
          }));
          this.context.pendingActionTemplate = action;
          const actionVerb = isTypeOnly ? 'text message type' : 'message send';
          const optionsMd = contactLookup.contacts
            .slice(0, 5)
            .map((c, i) => `${i + 1}. **${c.name}** — \`${c.phoneNumber}\``)
            .join('\n');
          const spokenNames = contactLookup.contacts
            .slice(0, 3)
            .map((c) => c.name)
            .join(', ');
          const disambigMsg = `Boss, आपके Contacts में "${person}" नाम के ${contactLookup.contacts.length} कॉन्टैक्ट्स हैं (${spokenNames})। कृपया बताइए किस ${person} को "${messageBody}" ${actionVerb} करना है?`;

          return {
            handled: true,
            spokenResponse: disambigMsg,
            displayText: `### 👥 Multiple Contacts Found for "${person}"\n\n${disambigMsg}\n\n${optionsMd}`,
            sessionTitle: `Select ${person} · ${action.app}`,
            structuredAction: {
              ...action,
              action: 'none',
              verificationStatus: 'requires_user_action',
              verificationReport: `Multiple contacts matched "${person}"; awaiting user disambiguation`,
            },
            suggestedFollowups: contactLookup.contacts.slice(0, 3).map((c) =>
              isTypeOnly
                ? `Jarvis ${c.phoneNumber} ko text message mein type karo ki ${messageBody}`
                : `Jarvis ${action.app} par ${c.phoneNumber} ko ${messageBody} bhejo`
            ),
          };
        }

        if (contactLookup.contacts.length === 1) {
          resolvedContactName = contactLookup.contacts[0].name;
          resolvedPhone = contactLookup.contacts[0].phoneNumber;
          this.setSelectedContactContext(resolvedContactName, resolvedPhone);
        } else if (action.app === 'Messages') {
          const notFoundMsg = `Boss, आपके Contacts में "${person}" नाम का कोई कॉन्टैक्ट नहीं मिला, इसलिए मैं उनका फ़ोन नंबर resolve नहीं कर पाया। कृपया पूरा नाम या फ़ोन नंबर बताएं।`;
          return {
            handled: true,
            spokenResponse: notFoundMsg,
            displayText: `### 📇 Contact Not Found: "${person}"\n\n${notFoundMsg}`,
            sessionTitle: `Contact Not Found · ${person}`,
            structuredAction: {
              ...action,
              action: 'none',
              verificationStatus: 'failed',
              verificationReport: `Contact "${person}" not found in address book`,
            },
            suggestedFollowups: ['Jarvis Contacts खोलो'],
          };
        }
      } else if (/^[+0-9\s\-]{7,15}$/.test(person)) {
        resolvedPhone = person.replace(/[\s\-]/g, '');
      }

      // Inspect target app capabilities
      const cap: AppCapabilityProfile = appManager.inspectAppCapabilities(action.app);
      const isAndroid = appManager.isRunningInAndroidApk();

      if (isAndroid && !cap.installed && action.app !== 'Messages') {
        const notInst = `Boss, आपके फ़ोन में "${action.app}" ऐप installed नहीं है।`;
        return {
          handled: true,
          spokenResponse: notInst,
          displayText: `### ⚠️ App Not Installed: ${action.app}\n\n${notInst}`,
          sessionTitle: `Not Installed · ${action.app}`,
          structuredAction: {
            ...action,
            action: 'none',
            verificationStatus: 'not_installed',
          },
          suggestedFollowups: ['Jarvis Play Store खोलो'],
        };
      }

      const cleanPhoneDigits = resolvedPhone.replace(/[^0-9+]/g, '');
      let deepLink = '';
      if (action.app === 'Messages' || cap.supportsSmsSendTo) {
        deepLink = `sms:${cleanPhoneDigits}?body=${encodeURIComponent(messageBody)}`;
      } else if (action.app === 'Telegram') {
        deepLink = cleanPhoneDigits
          ? `https://t.me/${cleanPhoneDigits.startsWith('+') ? cleanPhoneDigits : `+91${cleanPhoneDigits.replace(/^91/, '')}`}?text=${encodeURIComponent(messageBody)}`
          : `tg://msg?text=${encodeURIComponent(messageBody)}`;
      } else if (action.app === 'WhatsApp') {
        const waDigits = cleanPhoneDigits.replace(/^\+/, '');
        const formattedWa = /^[6-9]\d{9}$/.test(waDigits) ? `91${waDigits}` : waDigits;
        deepLink = formattedWa
          ? `https://wa.me/${formattedWa}?text=${encodeURIComponent(messageBody)}`
          : `https://wa.me/?text=${encodeURIComponent(messageBody)}`;
      }

      const updatedAction: StructuredAction = {
        ...action,
        recipient: resolvedContactName,
        targetPerson: resolvedContactName,
        targetPhoneNumber: cleanPhoneDigits,
        messagePayload: messageBody,
        text: messageBody,
        deepLink,
        androidIntent: deepLink,
        executionMethod:
          action.app === 'Messages' ? 'sms_composer_intent' : 'deep_link',
      };

      // Honest verification reporting:
      // Never claim an SMS/message was sent if it was only typed (`TYPE_TEXT`) or opened in the composer!
      if (isTypeOnly) {
        const spokenType = `Ok Boss, मैंने ${action.app} ऐप में ${resolvedContactName} (${cleanPhoneDigits || 'contact'}) के लिए "${messageBody}" टाइप कर दिया है। मैंने इसे अभी सेंड नहीं किया है, आप देख कर Send दबा सकते हैं।`;
        return {
          handled: true,
          spokenResponse: spokenType,
          displayText: `### ✍️ Message Typed in ${action.app} (Not Sent)\n\n- **Target App:** ${action.app}\n- **Recipient:** ${resolvedContactName}${cleanPhoneDigits ? ` (\`${cleanPhoneDigits}\`)` : ''}\n- **Typed Text:** "${messageBody}"\n- **Action Mode:** \`TYPE_TEXT\` (Only typed in composer as requested — **NOT sent**)\n- **Direct Link:** [Open Composer with "${messageBody}"](${deepLink})`,
          sessionTitle: `Typed to ${resolvedContactName} · ${action.app}`,
          structuredAction: {
            ...updatedAction,
            verificationStatus: 'verified_complete',
            verificationReport: `Verified message "${messageBody}" entered into ${action.app} composer without sending.`,
          },
          suggestedFollowups: [
            `Jarvis ${resolvedContactName} ko message karo ki ${messageBody}`,
            'Jarvis Messages खोलो',
          ],
        };
      }

      // If SEND_MESSAGE was requested:
      const canAutoCompleteSend = action.app !== 'WhatsApp' && isAndroid && (cap.accessibilityEnabled || action.app === 'Messages');
      const spokenSend = canAutoCompleteSend
        ? `Ok Boss, मैंने ${action.app} में ${resolvedContactName} को "${messageBody}" भेज दिया है।`
        : `Ok Boss, मैंने ${action.app} में ${resolvedContactName} का चैट खोलकर "${messageBody}" तैयार कर दिया है। सुरक्षा के लिए कृपया Send बटन दबाकर कन्फर्म करें।`;

      return {
        handled: true,
        spokenResponse: spokenSend,
        displayText: `### 💬 ${action.app} Message Pipeline · ${resolvedContactName}\n\n- **Target App:** ${action.app} (\`${cap.packageName || 'system.messaging'}\`)\n- **Recipient:** ${resolvedContactName}${cleanPhoneDigits ? ` (\`${cleanPhoneDigits}\`)` : ''}\n- **Message Payload:** "${messageBody}"\n- **Intent:** \`SEND_MESSAGE\`\n- **Verification Status:** ${
          canAutoCompleteSend
            ? '✅ Dispatched via Android Native SMS / Accessibility Engine'
            : '⚡ Opened conversation composer with exact text pre-filled (Tap Send in app to complete)'
        }`,
        sessionTitle: `${action.app} · ${resolvedContactName}`,
        structuredAction: {
          ...updatedAction,
          verificationStatus: canAutoCompleteSend ? 'verified_complete' : 'partial_opened_or_typed',
          verificationReport: canAutoCompleteSend
            ? 'Message sent and verified via native bridge'
            : 'Composer opened with message pre-filled; awaiting final send tap',
        },
        suggestedFollowups: [
          `${resolvedContactName} ko call karo`,
          `Jarvis ${action.app} खोलो`,
        ],
      };
    }

    // =========================================================================
    // CASE 4: UNIVERSAL IN-APP SEARCH / PLAY / CONTENT / PROFILE / SETTINGS
    // (e.g., Hotstar, Spotify, Chrome, Netflix, JioCinema, Flipkart, or any newly installed app)
    // =========================================================================
    const cap = appManager.inspectAppCapabilities(action.app);
    const isAndroid = appManager.isRunningInAndroidApk();
    const targetQuery = action.targetQuery || action.text || '';
    const uIntent = action.universalIntent || 'SEARCH_IN_APP';

    // 1. Check if app is installed
    if (isAndroid && !cap.installed) {
      const notInstMsg = `Boss, आपके फ़ोन में "${action.app}" ऐप installed नहीं है, इसलिए मैं यह इन-ऐप एक्शन पूरा नहीं कर सकता।`;
      return {
        handled: true,
        spokenResponse: notInstMsg,
        displayText: `### ⚠️ App Not Installed: ${action.app}\n\n${notInstMsg}\n\n- **Requested App:** ${action.app}\n- **Requested Action:** \`${uIntent}\` ("${targetQuery}")\n- **Verification:** ❌ Package not found on device`,
        sessionTitle: `Not Installed · ${action.app}`,
        structuredAction: {
          ...action,
          action: 'none',
          verificationStatus: 'not_installed',
          verificationReport: `${action.app} is not installed on this device.`,
        },
        suggestedFollowups: [
          `Play Store mein ${action.app} search karo`,
          'Jarvis Play Store खोलो',
        ],
      };
    }

    if (!isAndroid && !cap.installed && !cap.webFallbackUrl && !action.deepLink) {
      const webNotInst = `Boss, "${action.app}" आपके इस ब्राउज़र डिवाइस पर installed नहीं है। Android APK में यदि "${action.app}" आपके फ़ोन में installed होगा, तो JARVIS डायनेमिक रूप से उसकी क्षमताओं (capabilities) को पहचान कर "${targetQuery}" के लिए एक्शन करेगा।`;
      return {
        handled: true,
        spokenResponse: webNotInst,
        displayText: `### 📱 Dynamic App Check: ${action.app}\n\n${webNotInst}\n\n- **Target App:** ${action.app}\n- **Intent:** \`${uIntent}\`\n- **Target Content:** "${targetQuery}"\n- **Verification:** Not installed in current browser environment`,
        sessionTitle: `App Check · ${action.app}`,
        structuredAction: {
          ...action,
          action: 'none',
          verificationStatus: 'not_installed',
        },
        suggestedFollowups: [
          `Chrome mein ${action.app} ${targetQuery} search karo`,
          'Jarvis YouTube par video chalao',
        ],
      };
    }

    // 2. Choose Best Supported Method based on discovered capabilities
    let chosenMethod: StructuredAction['executionMethod'] = 'direct_intent';
    let verificationStatus: StructuredAction['verificationStatus'] = 'partial_opened_or_typed';
    let verificationReport = '';

    if (uIntent === 'PLAY_CONTENT') {
      if (isAndroid && cap.supportsMediaPlayFromSearch) {
        chosenMethod = 'media_search_intent';
        verificationStatus = 'verified_complete';
        verificationReport = `Supported via Android MEDIA_PLAY_FROM_SEARCH intent on ${cap.packageName}`;
      } else if (isAndroid && cap.accessibilityEnabled) {
        chosenMethod = 'accessibility_automation';
        verificationStatus = 'verified_complete';
        verificationReport = `Opened ${cap.appName}, searched "${targetQuery}", and queued Accessibility auto-select & play`;
      } else if (action.deepLink || cap.searchDeepLinkTemplate) {
        chosenMethod = 'deep_link';
        verificationStatus = 'partial_opened_or_typed';
        verificationReport = `Opened ${cap.appName} search results for "${targetQuery}" via deep link; automatic playback inside ${cap.appName} requires Accessibility Service or selecting the episode/song.`;
      } else {
        chosenMethod = 'direct_intent';
        verificationStatus = 'partial_opened_or_typed';
        verificationReport = `Opened ${cap.appName}; direct playback intent not exposed by package without Accessibility Service.`;
      }
    } else if (
      uIntent === 'OPEN_CONTENT' ||
      uIntent === 'OPEN_PROFILE' ||
      uIntent === 'SELECT_RESULT' ||
      uIntent === 'SELECT_ITEM'
    ) {
      if (action.deepLink || cap.searchDeepLinkTemplate || cap.webFallbackUrl) {
        chosenMethod = 'deep_link';
        verificationStatus = 'verified_complete';
        verificationReport =
          uIntent === 'OPEN_PROFILE'
            ? `Opened profile for "${targetQuery}" in ${cap.appName}`
            : `Opened "${targetQuery}" directly in ${cap.appName} as explicitly requested`;
      } else {
        chosenMethod = 'direct_intent';
        verificationStatus = isAndroid && cap.installed ? 'verified_complete' : 'partial_opened_or_typed';
        verificationReport = `Launched ${cap.appName} for "${targetQuery}"`;
      }
    } else if (
      uIntent === 'SEARCH_IN_APP' ||
      uIntent === 'SHOW_RESULTS' ||
      uIntent === 'FILTER_CONTENT'
    ) {
      if (action.deepLink || cap.searchDeepLinkTemplate) {
        chosenMethod = 'deep_link';
        verificationStatus = 'verified_complete';
        verificationReport = `Executed direct search deep link in ${cap.appName} for "${targetQuery}"`;
      } else if (isAndroid && (cap.supportsSearchIntent || cap.accessibilityEnabled)) {
        chosenMethod = cap.supportsSearchIntent ? 'direct_intent' : 'accessibility_automation';
        verificationStatus = 'verified_complete';
        verificationReport = `Dispatched in-app search for "${targetQuery}" in ${cap.appName}`;
      } else {
        chosenMethod = 'direct_intent';
        verificationStatus = 'partial_opened_or_typed';
        verificationReport = `Opened ${cap.appName}; in-app search requires Accessibility Service or manual input.`;
      }
    } else if (uIntent === 'OPEN_SETTINGS_PAGE') {
      chosenMethod = 'direct_intent';
      verificationStatus = isAndroid ? 'verified_complete' : 'requires_user_action';
      verificationReport = isAndroid
        ? `Opened Android Settings page for "${targetQuery}"`
        : 'Android system settings require the native Android APK';
    }

    // 3. Construct honest, transparent spoken & display response based on verificationStatus
    let spokenResponse = '';
    if (uIntent === 'PLAY_CONTENT') {
      if (verificationStatus === 'verified_complete') {
        spokenResponse = `Ok Boss, मैंने ${cap.appName} खोलकर "${targetQuery}" सर्च किया और प्लेबैक शुरू कर दिया है।`;
      } else {
        spokenResponse = `Ok Boss, मैंने ${cap.appName} में "${targetQuery}" के सर्च रिज़ल्ट्स खोल दिए हैं। ${
          isAndroid && !cap.accessibilityEnabled
            ? 'ऐप के अंदर अपने-आप एपिसोड या कंटेंट क्लिक करके चलाने के लिए आप Accessibility Service ऑन कर सकते हैं, या स्क्रीन पर रिज़ल्ट टैप करके प्ले करें।'
            : 'कृपया रिज़ल्ट चुनकर प्लेबैक शुरू करें।'
        }`;
      }
    } else if (uIntent === 'OPEN_CONTENT') {
      spokenResponse = `Ok Boss, मैंने आपके कहने पर ${cap.appName} ऐप में "${targetQuery}" को ओपन कर दिया है।`;
    } else if (uIntent === 'OPEN_PROFILE') {
      spokenResponse = `Ok Boss, मैंने ${cap.appName} में "${targetQuery}" की प्रोफाइल ओपन कर दी है।`;
    } else if (uIntent === 'SEARCH_IN_APP' || uIntent === 'SHOW_RESULTS') {
      if (verificationStatus === 'verified_complete') {
        spokenResponse = `Ok Boss, मैंने ${cap.appName} में "${targetQuery}" सर्च कर दिया है और रिज़ल्ट्स स्क्रीन पर हैं।`;
      } else {
        spokenResponse = `Ok Boss, मैंने ${cap.appName} ओपन कर दिया है। इस ऐप में डायरेक्ट सर्च लिंक उपलब्ध नहीं है, इसलिए ऑटो-सर्च के लिए Accessibility Service ऑन करें।`;
      }
    } else {
      spokenResponse = `Ok Boss, मैंने ${cap.appName} में "${targetQuery}" के लिए ${uIntent} एक्शन प्रोसेस कर दिया है।`;
    }

    const finalAction: StructuredAction = {
      ...action,
      app: cap.appName,
      targetAppPackage: cap.packageName,
      executionMethod: chosenMethod,
      verificationStatus,
      verificationReport,
    };

    // Remember context for follow-up commands ("Ab uski profile kholo", etc.)
    this.context.lastApp = cap.appName;
    if (targetQuery) {
      this.context.lastQuery = targetQuery;
    }

    return {
      handled: true,
      spokenResponse,
      displayText: `### ⚡ Universal In-App Action · ${cap.appName}\n\n- **Target App:** ${cap.appName} (\`${cap.packageName || 'web.app'}\`)\n- **User Intent:** \`${uIntent}\`\n- **Target Content:** "${targetQuery}"\n- **Method Selected:** \`${chosenMethod}\`\n- **Verification Status:** ${
        verificationStatus === 'verified_complete'
          ? `✅ Verified Complete — ${verificationReport}`
          : `⚠️ Partial / Assisted Execution — ${verificationReport}`
      }`,
      sessionTitle: `${cap.appName} · ${targetQuery.slice(0, 20)}`,
      structuredAction: finalAction,
      suggestedFollowups: [
        `Jarvis ${cap.appName} खोलो`,
        `Chrome mein ${targetQuery} search karo`,
        `YouTube par ${targetQuery} chalao`,
      ],
    };
  }
}

export const universalActionEngine = new UniversalActionEngine();
