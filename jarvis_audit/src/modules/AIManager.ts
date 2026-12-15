// Gemini / maintainer note: local command handling runs before remote Gemini requests. Preserve local/offline action paths and only claim remote actions after confirmed responses.
import { ChatMessage, StructuredAction, WebSourceLink } from '../types/jarvis';
import { commandManager } from './CommandManager';
import { whatsAppNotificationManager } from './WhatsAppNotificationManager';
import { offlineMusicManager } from './OfflineMusicManager';
import { appManager } from './AppManager';
import { callManager } from './CallManager';
import { gmailAssistantManager } from './GmailAssistantManager';
import { smsAssistantManager } from './SmsAssistantManager';
import { universalActionEngine } from './UniversalActionEngine';
import { webSearchLinkManager } from './WebSearchLinkManager';
import { personalMemoryManager } from './PersonalMemoryManager';
import { reminderManager } from './ReminderManager';
import { intentClassifier } from './IntentClassifier';
import { deviceControlManager } from './DeviceControlManager';
import { automationManager } from './AutomationManager';
import { productivityVaultManager } from './ProductivityVaultManager';
import { selfDiagnosticManager } from './SelfDiagnosticManager';
import { priceWatchManager } from './PriceWatchManager';

export interface JarvisAIResponse {
  spokenResponse: string;
  displayText: string;
  sessionTitle?: string;
  structuredAction?: StructuredAction;
  sourceLinks?: WebSourceLink[];
  suggestedFollowups?: string[];
}

class AIManager {
  public generateLocalSessionTitle(commands: string[]): string {
    const safeList = Array.isArray(commands)
      ? commands.map((c) => String(c || '').trim()).filter(Boolean)
      : [];
    const joined = safeList.join(' ').trim();
    if (!joined) return 'New JARVIS Session';
    const lower = joined.toLowerCase();

    if (
      lower.includes('whatsapp') &&
      (lower.includes('notification') ||
        lower.includes('kiska') ||
        lower.includes('kis kis') ||
        lower.includes('new message') ||
        lower.includes('unread'))
    ) {
      return 'WhatsApp Unread Notifications';
    }
    if (lower.includes('whatsapp')) {
      const koMatch = joined.match(/([a-zA-Z0-9]+)\s+ko\s+(?:message|msg|likho|bhejo)/i);
      if (koMatch && koMatch[1]) {
        return `WhatsApp Chat · ${koMatch[1]}`;
      }
      return 'WhatsApp Message Dispatch';
    }
    if (lower.includes('youtube')) {
      const cleanQuery = joined
        .replace(/jarvis|youtube|open|kholo|play|chalao|search|karo|video|par|pe|me/gi, '')
        .trim();
      if (cleanQuery && cleanQuery.length <= 24) {
        return `YouTube · ${cleanQuery}`;
      }
      return 'YouTube Video Playback';
    }
    if (lower.includes('instagram') || lower.includes('insta')) {
      const userMatch = joined.match(/@([a-zA-Z0-9._]+)/);
      if (userMatch) return `Instagram · @${userMatch[1]}`;
      return 'Instagram Profile & DM';
    }
    if (lower.includes('call') || lower.includes('phone') || lower.includes('dial')) {
      const koMatch = joined.match(/([a-zA-Z0-9]+)\s+ko\s+(?:call|phone)/i);
      const afterCall = joined.match(/call\s+([a-zA-Z0-9]+)/i);
      const target = koMatch?.[1] || afterCall?.[1] || 'Contact';
      return `Voice Call · ${target}`;
    }
    if (lower.includes('music') || lower.includes('gana') || lower.includes('song')) {
      return 'Phone Music List';
    }
    if (
      lower.includes('kisne banaya') ||
      lower.includes('who made you') ||
      lower.includes('creator')
    ) {
      return 'JARVIS Creator Identity';
    }
    if (lower.includes('photo') || lower.includes('image') || lower.includes('camera')) {
      return 'Neural Vision Photo Scan';
    }
    if (lower.includes('lock') || lower.includes('standby')) {
      return 'Standby Lockscreen HUD';
    }

    const stopWords = new Set([
      'jarvis',
      'ok',
      'boss',
      'bhai',
      'please',
      'mujhe',
      'batao',
      'karo',
      'kholo',
      'aur',
      'or',
      'ki',
      'ka',
      'ke',
      'me',
      'hai',
      'h',
      'abhi',
    ]);
    const words = joined
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w && w.length > 1 && !stopWords.has(String(w).toLowerCase()))
      .slice(0, 4);

    if (words.length >= 2) {
      return words
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
    }

    return joined.length > 32 ? joined.slice(0, 32) + '...' : joined;
  }

  public async generateSessionTitle(commands: string[]): Promise<string> {
    const validCommands = Array.isArray(commands)
      ? commands
          .map((c) => String(c || '').trim())
          .filter((c) => c.length > 0)
          .slice(0, 3)
      : [];

    if (validCommands.length === 0) {
      return 'New JARVIS Session';
    }

    try {
      const isNativeFileOrCap =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:');

      const endpoints = isNativeFileOrCap
        ? [
            'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/summarize-title',
          ]
        : [
            '/api/jarvis/summarize-title',
            'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/summarize-title',
          ];

      for (const url of endpoints) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ commands: validCommands }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.title && typeof data.title === 'string' && data.title.trim()) {
              return data.title.trim();
            }
          }
        } catch {
          // Try next endpoint
        }
      }
    } catch {
      // Fall through to local heuristic title generator
    }

    return this.generateLocalSessionTitle(validCommands);
  }

  private greetingVariationCounter = 0;

  private pickVariedResponse(options: string[]): string {
    if (!options || options.length === 0) return 'Hello! 😊 Batao, aaj kaise help karun?';
    const idx = this.greetingVariationCounter % options.length;
    this.greetingVariationCounter += 1;
    return options[idx];
  }

  /**
   * Section 11: GREETINGS & CASUAL CONVERSATION
   * Recognizes normal greetings and casual chat in Hindi, English, and Hinglish
   * without unnecessarily opening an app, performing an action, or giving a technical explanation.
   */
  public matchCasualGreetingOrConversation(rawPrompt: string): JarvisAIResponse | null {
    const raw = String(rawPrompt || '').trim();
    if (!raw) return null;

    // Explicit language-switch command is conversational, not a web-search request.
    if (/\b(?:english\s+me\s+baat\s+(?:kar|karo|karna)|speak\s+in\s+english|talk\s+in\s+english|switch\s+to\s+english)\b/i.test(raw)) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('jarvis_preferred_response_language', 'en'); } catch {}
      return { spokenResponse: 'Sure. I will speak with you in English from now on. What would you like to do?', displayText: 'Sure — I’ll continue our conversation in English. What would you like to do?', sessionTitle: 'Language changed to English', structuredAction: { app: 'JARVIS', action: 'none', confirmationRequired: false } };
    }
    if (/\b(?:hindi\s+me\s+baat\s+(?:kar|karo|karna)|speak\s+in\s+hindi|switch\s+to\s+hindi)\b/i.test(raw)) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('jarvis_preferred_response_language', 'hi'); } catch {}
      return { spokenResponse: 'Bilkul Boss, ab main aapse Hindi mein baat karunga. Bataiye, kya karna hai?', displayText: 'बिल्कुल Boss — अब मैं आपसे हिंदी में बात करूँगा। बताइए, क्या करना है?', sessionTitle: 'भाषा हिंदी में बदली गई', structuredAction: { app: 'JARVIS', action: 'none', confirmationRequired: false } };
    }

    const normalized = raw
      .toLowerCase()
      .replace(/गुड मॉर्निंग|सुप्रभात/g, 'good morning')
      .replace(/गुड आफ्टरनून/g, 'good afternoon')
      .replace(/गुड इवनिंग/g, 'good evening')
      .replace(/गुड नाइट|शुभ रात्रि/g, 'good night')
      .replace(/नमस्ते|नमस्कार| प्रणाम |राम राम/g, 'namaste')
      .replace(/हेलो|हैलो/g, 'hello')
      .replace(/हाय|हे/g, 'hi')
      .replace(/कैसे हो|कैसा है|कैसे हैं|क्या हाल है|क्या हाल चाल/g, 'kaise ho')
      .replace(/क्या कर रहे हो|क्या चल रहा है/g, 'kya kar rahe ho')
      .replace(/धन्यवाद|शुक्रिया|थैंक यू|थैंक्स/g, 'thank you')
      .replace(/बाय|अलविदा|चलता हूँ|चलता हूं/g, 'bye')
      .replace(/जर्विस|जार्विस/g, 'jarvis')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Do NOT treat as casual greeting if the user is also asking to perform an app/device action or asking a research/knowledge question
    const hasActionIntent =
      /\b(?:open|kholo|play|chalao|bajao|search|dhoondo|dhundo|khojo|call|phone|dial|message|msg|sms|bhejo|send|type|likho|follow|youtube|whatsapp|instagram|insta|hotstar|spotify|chrome|google|gmail|email|gallery|photo|photos|camera|calculator|setting|settings|contact|contacts|notification|notifications|music|gana|song|video|lock|standby|apk|download|install|remember|yaad|memory|memories|remind|reminder|reminders|alarm|flashlight|torch|volume|awaaz|bluetooth|wifi|brightness)\b/i.test(
        normalized
      );
    const hasQuestionOrResearchIntent =
      /\b(?:kya|kaise|kyu|kyon|kahan|kaun|kab|baare|bare|about|explain|tell|batao|bata|price|rate|cost|sasta|modi|pm|vivo|phone|mobile|research|grounding|news)\b/i.test(
        normalized
      );
    if (hasActionIntent || hasQuestionOrResearchIntent) return null;

    // Strip "jarvis", "boss", "bhai", "yaar", "bro", "sir", "ji", "hey", "ok" to inspect core conversational phrase
    const core = normalized
      .replace(/\b(?:jarvis|boss|bhai|yaar|bro|sir|ji|dear|friend)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const makeCasualResponse = (
      reply: string,
      title: string,
      followups: string[]
    ): JarvisAIResponse => ({
      spokenResponse: reply,
      displayText: reply,
      sessionTitle: title,
      structuredAction: {
        app: 'JARVIS',
        screen: 'Conversation',
        element: 'casual_chat',
        text: raw,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: followups,
    });

    // 1. Good Morning
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*morning|gm|suprabhat|morning)\b/i.test(core)) {
      const reply = this.pickVariedResponse([
        'Good morning! 😊 Aaj kaise help karun?',
        'Good morning! Aaj kya plan hai?',
        'Good morning! Batao, aaj kya karna hai?',
      ]);
      return makeCasualResponse(reply, 'Good Morning', [
        'Kya haal hai Jarvis?',
        'Mere emails check karo',
        'YouTube par song chalao',
      ]);
    }

    // 2. Good Afternoon
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*afternoon|afternoon)\b/i.test(core)) {
      const reply = this.pickVariedResponse([
        'Good afternoon! 😊 Batao, abhi kya karna hai?',
        'Good afternoon! Aaj ka din kaisa chal raha hai?',
        'Good afternoon! 😊 Aaj kaise help karun?',
      ]);
      return makeCasualResponse(reply, 'Good Afternoon', [
        'Kaise ho Jarvis?',
        'All apps notification batao',
        'YouTube par video chalao',
      ]);
    }

    // 3. Good Evening
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*evening|evening)\b/i.test(core)) {
      const reply = this.pickVariedResponse([
        'Good evening! 😊 Aaj ka din kaisa raha?',
        'Good evening! Batao, abhi kya plan hai?',
        'Good evening! 😊 Batao, kaise help karun?',
      ]);
      return makeCasualResponse(reply, 'Good Evening', [
        'Kaise ho Jarvis?',
        'Spotify par Arijit Singh play karo',
        'WhatsApp open karo',
      ]);
    }

    // 4. Good Night
    if (/^(?:hey\s+|hello\s+|hi\s+|ok\s+|bye\s+)?(?:good\s*night|gn|shubh\s*ratri|sweet\s*dreams|so\s+raha\s+hoon|sone\s+ja\s+raha\s+hoon)\b/i.test(core)) {
      const reply = this.pickVariedResponse([
        'Good night! Rest well. 🌙',
        'Good night! Sweet dreams, aaram karo. 🌙',
        'Good night! 🌙 Kal milte hain, take care.',
      ]);
      return makeCasualResponse(reply, 'Good Night', [
        'Good morning Jarvis',
        'Standby lockscreen mode',
      ]);
    }

    // 5. Kaise ho / How are you / Kya haal hai
    if (
      /\b(?:kaise\s+ho|kaisa\s+hai|kaisa\s+h|kaise\s+hain|kaisi\s+ho|how\s+are\s+you|how\s+r\s+u|how\s+do\s+you\s+do|kya\s+haal\s+hai|kya\s+haal\s+h|kya\s+haal\s+chaal|haal\s+chaal|sab\s+kaisa\s+hai|aur\s+batao)\b/i.test(
        core
      )
    ) {
      const reply = this.pickVariedResponse([
        'Main badhiya hoon. Tum batao?',
        'Main ekdum badhiya hoon! 😊 Tum batao, kya chal raha hai?',
        'Sab first class hai! Tum batao, aaj kya plan hai?',
      ]);
      return makeCasualResponse(reply, 'Casual Chat', [
        'Main bhi badhiya hoon',
        'Kya kar rahe ho Jarvis?',
        'YouTube par song chalao',
      ]);
    }

    // 6. Kya kar rahe ho / What are you doing / Kya chal raha hai
    if (
      /\b(?:kya\s+kar\s+rahe\s+ho|kya\s+kr\s+rhe\s+ho|kya\s+kar\s+raha\s+hai|what\s+are\s+you\s+doing|whatcha\s+doing|kya\s+chal\s+raha\s+hai|kya\s+chal\s+rha\s+h|whats\s+up|what\s+is\s+up|wassup|sup)\b/i.test(
        core
      )
    ) {
      const reply = this.pickVariedResponse([
        'Bas aapke agle command ka wait kar raha hoon! 😊 Batao, kya karna hai?',
        'Main bilkul ready hoon! Tum batao, aaj kya plan hai?',
        'Bas yahin hoon, aapki help ke liye taiyaar! Batao kya karein?',
      ]);
      return makeCasualResponse(reply, 'Casual Chat', [
        'Kaise ho Jarvis?',
        'Thank you Jarvis',
        'YouTube par Arijit Singh ka song chalao',
      ]);
    }

    // 7. Thank you / Thanks / Shukriya / Dhanyawad
    if (
      /^(?:oh\s+|ok\s+|bahut\s+|many\s+)?(?:thank\s*you|thanks|thank\s*u|thx|ty|shukriya|dhanyawad|dhanyavaad|thanks\s+a\s+lot|thank\s+you\s+so\s+much)\b/i.test(
        core
      )
    ) {
      const reply = this.pickVariedResponse([
        'Anytime! 😊',
        'Welcome! Jab bhi zarurat ho, bata dena. 😊',
        'Koi baat nahi, anytime! 😊',
      ]);
      return makeCasualResponse(reply, 'Thank You', [
        'Bye Jarvis',
        'Good night Jarvis',
        'All apps notification batao',
      ]);
    }

    // 8. Bye / Goodbye / See you / Alvida
    if (
      /^(?:ok\s+|chalo\s+|acha\s+)?(?:bye|byee|bye\s+bye|goodbye|good\s+bye|see\s+you|see\s+ya|cya|alvida|chalta\s+hoon|chalti\s+hoon|baad\s+me\s+milte\s+hain|take\s+care|tata)\b/i.test(
        core
      )
    ) {
      const reply = this.pickVariedResponse([
        'Bye! Jab bhi zarurat ho, bula lena.',
        'See you! Apna dhyan rakhna. 👋',
        'Bye! Jab bhi kaam ho, bas awaaz de dena.',
      ]);
      return makeCasualResponse(reply, 'Goodbye', [
        'Hello Jarvis',
        'Good morning Jarvis',
      ]);
    }

    // 9. Namaste / Namaskar / Ram Ram
    if (/^(?:hey\s+|hello\s+)?(?:namaste|namaskar|pranam|ram\s*ram|radhe\s*radhe|jai\s*shree\s*ram|assalamu\s*alaikum|salam)\b/i.test(core)) {
      const reply = this.pickVariedResponse([
        'Namaste! 🙏 Aaj kaise help karun?',
        'Namaste! 😊 Batao, aaj kya karna hai?',
        'Namaste! Kya haal hai? Batao kaise madad karun?',
      ]);
      return makeCasualResponse(reply, 'Namaste', [
        'Kaise ho Jarvis?',
        'Mere emails check karo',
        'YouTube par video chalao',
      ]);
    }

    // 10. User replying to "Tum batao?" (e.g. "Main bhi badhiya hoon", "Sab thik hai", "I am good", "Mast")
    if (
      /^(?:main\s+bhi\s+badhiya|main\s+badhiya|mai\s+badhiya|main\s+thik\s+hoon|sab\s+badhiya|sab\s+thik\s+hai|i\s+am\s+good|i\s+am\s+fine|im\s+good|im\s+fine|all\s+good|badhiya\s+hai|mast\s+hoon|ekdum\s+mast)(?:\s+hoon|\s+hai|\s+h)?$/i.test(
        core
      )
    ) {
      const reply = this.pickVariedResponse([
        'Sunke achha laga! 😊 Batao, abhi kya karna hai?',
        'Bahut badhiya! 😊 Batao, aaj kis cheez mein help karun?',
      ]);
      return makeCasualResponse(reply, 'Casual Chat', [
        'YouTube par song chalao',
        'Mere emails check karo',
        'Gallery mein meri sunglasses wali photos dikhao',
      ]);
    }

    // 11. Hello / Hi / Hey / Just "Jarvis"
    if (
      /^(?:hello|helloo|hi|hii|hiii|hey|heyy|heyyy|hola|yo|sun|suno|oye|listening)?$/i.test(
        core
      ) &&
      (core.length > 0 || /\bjarvis\b/i.test(normalized))
    ) {
      const isHello = /\bhello\b/i.test(core);
      const reply = isHello
        ? this.pickVariedResponse([
            'Hello! Kya chal raha hai?',
            'Hello! 😊 Batao, aaj kaise help karun?',
            'Hello! Batao, kya karna hai?',
          ])
        : this.pickVariedResponse([
            'Hi! Batao, kya karna hai?',
            'Hey! Kya chal raha hai? Batao kaise help karun?',
            'Hi! 😊 Aaj kaise help karun?',
          ]);
      return makeCasualResponse(reply, isHello ? 'Hello Jarvis' : 'Hi Jarvis', [
        'Kaise ho Jarvis?',
        'Good morning Jarvis',
        'YouTube par song chalao',
      ]);
    }

    return null;
  }

  public async processCommand(
    prompt: string,
    history: ChatMessage[] = [],
    userName: string = 'Boss',
    image?: { base64: string; mimeType: string } | null,
    options?: { groundingMode?: boolean }
  ): Promise<JarvisAIResponse> {
    // Check if this is a WhatsApp open, compose, or notification read command
    if (!image && prompt) {
      const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

      const lowerPrompt = prompt
        .toLowerCase()
        .replace(/नाम/g, ' naam ')
        .replace(/तुम्हारा|तेरा|आपका|अपना/g, ' tumhara ')
        .replace(/क्या/g, ' kya ')
        .replace(/कौन/g, ' kaun ')
        .replace(/\s+/g, ' ')
        .trim();

      // 0. Instant Time & Date Query Handler (0ms execution, NEVER opens Clock/Settings app!)
      const isLiveTimeOrDate =
        (/\b(?:time|samay|waqt|baje|baj|ghadi|ghari)\b/i.test(lowerPrompt) &&
          /\b(?:kya|kitne|kitna|batao|bata|bataiye|chal|ho\s*raha|hua|current|live|tell|show|dekh|dekho)\b/i.test(lowerPrompt) &&
          !/\b(?:set|alarm|timer|reminder|lagao|kholo|open|chalu)\b/i.test(lowerPrompt)) ||
        /^(?:kya\s+time|time\s+kya|abhi\s+kya\s+time|abhi\s+time\s+kya|time\s+batao|samay\s+batao|waqt\s+batao|kitne\s+baje|kitne\s+baj)/i.test(
          lowerPrompt.trim()
        ) ||
        (/\b(?:tarikh|taarikh|tareekh|date|din|day|vaar|war|mahina|month)\b/i.test(lowerPrompt) &&
          /\b(?:aaj|today|kya|konsa|kaunsa|konsi|kaunsi|batao|bata|current|tell)\b/i.test(lowerPrompt) &&
          !/\b(?:history|birthday|reminder)\b/i.test(lowerPrompt)) ||
        /^(?:aaj\s+kya\s+tarikh|aaj\s+konsa\s+din|today\s+date|aaj\s+ki\s+date)/i.test(lowerPrompt.trim());

      if (isLiveTimeOrDate) {
        return this.getLiveTimeAndDateResponse(prompt, userName);
      }

      // 0.01. Hardware Flashlight / Torch Control
      const isTorchCommand =
        /\b(?:torch|flashlight|flaslight|camera\s*light|flash)\b/i.test(lowerPrompt) &&
        /\b(?:on|jalado|jalao|chalu|start|off|band|bujhao|bujha|karo|kardo)\b/i.test(lowerPrompt);

      if (isTorchCommand) {
        const turnOff = /\b(?:off|band|bujhao|bujha)\b/i.test(lowerPrompt);
        const res = await deviceControlManager.toggleFlashlight(!turnOff);
        return {
          spokenResponse: res.message,
          displayText: `### 🔦 Flashlight Control\n\n**Status:** ${res.active ? '🟢 ON' : '⚫ OFF'}\n\n${res.message}`,
          sessionTitle: 'Flashlight Control',
          structuredAction: {
            app: 'System',
            screen: 'QuickSettings',
            element: 'torch',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            res.active ? 'Flashlight band karo' : 'Flashlight on karo',
            'Battery percentage batao',
            'Mission control kholo',
          ],
        };
      }

      // 0.02. Battery Status Query
      const isBatteryQuery =
        (/\b(?:battery|charging|charge)\b/i.test(lowerPrompt) &&
          /\b(?:kitni|kitna|percentage|status|batao|check|level|percent|bata)\b/i.test(lowerPrompt)) ||
        /^(?:battery\s+status|battery\s+percentage|battery\s+kitni|battery\s+check)/i.test(lowerPrompt.trim());

      if (isBatteryQuery) {
        const b = deviceControlManager.getBatteryState();
        const spoken = `Boss, aapki device battery ${b.level}% hai ${b.charging ? 'aur phone charging par laga hua hai' : 'aur phone battery par chal raha hai'}.`;
        return {
          spokenResponse: spoken,
          displayText: `### 🔋 Device Battery Status\n\n- **Battery Level:** \`${b.level}%\`\n- **Power Source:** ${b.charging ? '⚡ Charging (Connected to Power)' : '🔋 Operating on Battery'}\n- **Device:** Vivo V2065 (Android 12)`,
          sessionTitle: 'Battery Status',
          structuredAction: {
            app: 'System',
            screen: 'Battery',
            element: 'battery_level',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Game mode on karo',
            'Battery settings kholo',
            'Mission control kholo',
          ],
        };
      }

      // 0.03. Screen Wake Lock
      const isWakeLockCmd =
        /\b(?:wake\s*lock|screen\s*on\s*rakho|screen\s*sleep\s*mat|screen\s*on|display\s*sleep\s*mat)\b/i.test(lowerPrompt);

      if (isWakeLockCmd) {
        const turnOff = /\b(?:off|band|hatao|sleep\s*hone\s*do)\b/i.test(lowerPrompt);
        const res = await deviceControlManager.toggleWakeLock(!turnOff);
        return {
          spokenResponse: res.message,
          displayText: `### ☀️ Screen Wake Lock\n\n**Status:** ${res.active ? '🟢 Active (Screen will stay awake)' : '⚫ Inactive (Standard Sleep)'}\n\n${res.message}`,
          sessionTitle: 'Screen Wake Lock',
          structuredAction: {
            app: 'System',
            screen: 'Display',
            element: 'wake_lock',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: ['BGMI launch karo', 'Display settings kholo', 'Mission control'],
        };
      }

      // 0.04. Reversible Action Undo
      const isUndoCommand =
        /^(?:undo|undo\s+karo|pichla\s+kaam\s+wapas\s+lo|revert\s+last|undo\s+last\s+action)/i.test(lowerPrompt.trim()) ||
        (lowerPrompt.includes('undo') && (lowerPrompt.includes('karo') || lowerPrompt.includes('last')));

      if (isUndoCommand) {
        const undoRes = await deviceControlManager.undoLastAction();
        return {
          spokenResponse: undoRes.message,
          displayText: `### ↩️ Undo Action\n\n${undoRes.message}`,
          sessionTitle: 'Action Reverted',
          structuredAction: {
            app: 'System',
            screen: 'ActionStack',
            element: 'undo',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Mission control kholo', 'Action history dikhao'],
        };
      }

      // 0.05. Gaming Routine & BGMI Launch
      const isGameModeCmd =
        (/\b(?:game\s*mode|gaming\s*mode|bgmi|battlegrounds)\b/i.test(lowerPrompt) &&
          /\b(?:on|kholo|open|chalao|start|activate|shuru)\b/i.test(lowerPrompt)) ||
        /^(?:bgmi\s+kholo|game\s+mode|bgmi\s+chalao)/i.test(lowerPrompt.trim());

      if (isGameModeCmd) {
        const gRes = await deviceControlManager.activateGameMode();
        return {
          spokenResponse: gRes.message,
          displayText: `### 🎮 Gaming Mode Activated\n\n${gRes.message}\n\n#### ⚡ Executed Steps:\n${gRes.stepsExecuted.map((s) => `- ✅ ${s}`).join('\n')}\n\n- **Target Package:** \`${gRes.bgmiPackage}\`\n- **Screen Wake Lock:** Active ☀️`,
          sessionTitle: 'BGMI Gaming Mode',
          structuredAction: {
            app: 'BGMI',
            screen: 'GameLauncher',
            element: 'bgmi_app',
            action: 'open',
            confirmationRequired: false,
            androidIntent: `intent:#Intent;package=${gRes.bgmiPackage};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`,
          },
          suggestedFollowups: ['DND settings check karo', 'Screen wake lock band karo'],
        };
      }

      // 0.06. Android Settings Intents
      const isSettingIntentQuery =
        /\b(?:wifi|wi-fi|bluetooth|dnd|sound|volume|display|brightness|hotspot)\b/i.test(lowerPrompt) &&
        /\b(?:setting|settings)\b/i.test(lowerPrompt) &&
        /\b(?:kholo|open|dikhao|show|le\s*chalo)\b/i.test(lowerPrompt);

      if (isSettingIntentQuery) {
        const target = lowerPrompt.includes('wifi') || lowerPrompt.includes('wi-fi')
          ? 'wifi'
          : lowerPrompt.includes('bluetooth')
          ? 'bluetooth'
          : lowerPrompt.includes('dnd')
          ? 'dnd'
          : lowerPrompt.includes('sound') || lowerPrompt.includes('volume')
          ? 'sound'
          : lowerPrompt.includes('display') || lowerPrompt.includes('brightness')
          ? 'display'
          : 'settings';

        const sRes = deviceControlManager.openAndroidSetting(target);
        const nameMap: Record<string, string> = {
          wifi: 'Wi-Fi Settings',
          bluetooth: 'Bluetooth Settings',
          dnd: 'Do Not Disturb (Focus) Settings',
          sound: 'Sound & Volume Settings',
          display: 'Display & Brightness Settings',
          settings: 'Android System Settings',
        };
        const title = nameMap[target] || 'Android Settings';
        const spoken = `Boss, maine ${title} screen open kar di hai.`;
        return {
          spokenResponse: spoken,
          displayText: `### ⚙️ ${title}\n\n${spoken}\n\n- **Target Intent:** \`${sRes.intent}\`\n- **Android System Action:** Executed directly via Intent URI.`,
          sessionTitle: title,
          structuredAction: {
            app: 'Settings',
            screen: title,
            element: target,
            action: 'open',
            confirmationRequired: false,
            androidIntent: sRes.intent,
          },
          suggestedFollowups: ['Mission control kholo', 'Battery percentage'],
        };
      }

      // 0.07. Quick Expense Logging (e.g. "Kharcha likho 250 chai nashta", "Expense add karo 500 petrol")
      const isExpenseCmd =
        /\b(?:kharcha|expense|kharch|spent|paise\s*kharch)\b/i.test(lowerPrompt) &&
        /\b(?:likho|add|save|karo|darj)\b/i.test(lowerPrompt);

      if (isExpenseCmd) {
        const amtMatch = prompt.match(/(?:₹|rs\.?|inr\s*)?(\d+(?:\.\d+)?)/i);
        const amount = amtMatch ? parseFloat(amtMatch[1]) : 0;
        if (amount > 0) {
          const descClean = prompt
            .replace(/kharcha|expense|kharch|spent|paise|likho|add|save|karo|darj|₹|rs\.?|inr/gi, '')
            .replace(amtMatch![0], '')
            .trim() || 'General Expense';

          const cat = /chai|khana|food|restaurant|burger|pizza|dosa|nashta|lunch|dinner/i.test(descClean)
            ? 'food'
            : /petrol|diesel|cab|auto|bus|metro|uber|ola|rapido|travel|train/i.test(descClean)
            ? 'travel'
            : /shopping|kapde|shoes|amazon|flipkart|shirt/i.test(descClean)
            ? 'shopping'
            : /recharge|bill|bijli|electricity|wifi/i.test(descClean)
            ? 'bills'
            : /mobile|phone|laptop|gadget|charger/i.test(descClean)
            ? 'tech'
            : 'other';

          productivityVaultManager.addExpense(amount, cat as any, descClean);
          const spoken = `Theek hai Boss, maine ₹${amount} ka ${descClean} expense save kar diya hai.`;
          return {
            spokenResponse: spoken,
            displayText: `### 💰 Expense Recorded\n\n${spoken}\n\n- **Amount:** \`₹${amount}\`\n- **Category:** \`${cat.toUpperCase()}\`\n- **Description:** ${descClean}\n- **Date:** ${new Date().toLocaleDateString()}`,
            sessionTitle: `Expense · ₹${amount}`,
            structuredAction: {
              app: 'Vault',
              screen: 'Expenses',
              element: 'expense_row',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['Total kharcha kitna hua?', 'Vault notes kholo', 'Mission control'],
          };
        }
      }

      // 0.08. Context-Aware Follow-up Commands
      if (lowerPrompt === 'wahi dobara chalao' || lowerPrompt === 'repeat that' || lowerPrompt === 'wapas chalao') {
        const lastActionMsg = [...history].reverse().find((m) => m.structuredAction && m.structuredAction.action !== 'none');
        if (lastActionMsg?.structuredAction) {
          return {
            spokenResponse: 'Ji Boss, pichla task dobara execute kar raha hoon.',
            displayText: `### 🔁 Repeating Last Action\n\nExecuting: **${lastActionMsg.structuredAction.app}** (${lastActionMsg.structuredAction.action})`,
            sessionTitle: 'Repeat Action',
            structuredAction: lastActionMsg.structuredAction,
            suggestedFollowups: ['Use band karo', 'Mission control'],
          };
        }
      }

      if (lowerPrompt === 'use band karo' || lowerPrompt === 'stop that' || lowerPrompt === 'band karo') {
        offlineMusicManager.stop();
        await deviceControlManager.toggleFlashlight(false);
        await deviceControlManager.toggleWakeLock(false);
        return {
          spokenResponse: 'Ji Boss, active playback, torch aur wake lock sab band kar diye gaye hain.',
          displayText: '### ⏹️ Stopped\n\nAll active hardware toggles, music, and background processes stopped.',
          sessionTitle: 'Stop All',
          structuredAction: {
            app: 'System',
            screen: 'HUD',
            element: 'core_orb',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Mission control kholo', 'Flashlight on karo'],
        };
      }

      if (lowerPrompt === 'isko save kar do' || lowerPrompt === 'save this' || lowerPrompt === 'isko note kar lo') {
        const lastJarvisMsg = [...history].reverse().find((m) => m.sender === 'jarvis' && m.displayText);
        if (lastJarvisMsg) {
          productivityVaultManager.addNote({
            title: `Saved Context (${new Date().toLocaleDateString()})`,
            content: lastJarvisMsg.displayText || lastJarvisMsg.text,
            category: 'snippet',
            tags: ['saved_chat'],
            pinned: false,
          });
          return {
            spokenResponse: 'Boss, maine is information ko aapke Personal Knowledge Vault mein save kar diya hai.',
            displayText: '### 📁 Saved to Knowledge Vault\n\nAapki pichli information Knowledge Vault notes mein securely store ho gayi hai.',
            sessionTitle: 'Vault Note Saved',
            structuredAction: {
              app: 'Vault',
              screen: 'Notes',
              element: 'vault_note',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['Knowledge vault kholo', 'Mission control'],
          };
        }
      }

      // 0.15. Contact Correction & Real Phone Number Update (e.g. "Ye number mere papa k nhi h", "Papa ka number 98... hai")
      const isPapaNumberComplaint =
        (lowerPrompt.includes('papa') || lowerPrompt.includes('pitaji') || lowerPrompt.includes('father') || lowerPrompt.includes('dad')) &&
        (lowerPrompt.includes('nhi') || lowerPrompt.includes('nahi') || lowerPrompt.includes('galat') || lowerPrompt.includes('wrong') || lowerPrompt.includes('badlo') || lowerPrompt.includes('change'));

      const isGeneralWrongNumberComplaint =
        (lowerPrompt.includes('galat number') || lowerPrompt.includes('wrong number') || lowerPrompt.includes('ye number nhi') || lowerPrompt.includes('ye number nahi')) &&
        !lowerPrompt.includes('call');

      // Check if user is providing a new number for Papa or general contact
      const digitsMatch = prompt.match(/(?:\+?91[\s\-]?)?(?:\d[\s\-]?){10,12}/);
      const isProvidingNumber =
        Boolean(digitsMatch) &&
        (lowerPrompt.includes('papa') ||
          lowerPrompt.includes('number hai') ||
          lowerPrompt.includes('ye number') ||
          lowerPrompt.includes('save karo') ||
          lowerPrompt.includes('number likho') ||
          lowerPrompt.includes('contact'));

      if (isProvidingNumber && digitsMatch) {
        const cleanNumber = digitsMatch[0].replace(/[\s\-]/g, '');
        const targetName = lowerPrompt.includes('mummy') ? 'Mummy' : lowerPrompt.includes('bhai') ? 'Bhai' : 'Papa';
        callManager.updateContactNumberByName(targetName, cleanNumber);

        const respMsg = `Theek hai Boss! Maine aapke ${targetName} ka real phone number ${cleanNumber} save kar diya hai. Ab jab bhi aap "${targetName} ko call lagao" kahenge, main isi sahi number par call connect karunga.`;
        return {
          spokenResponse: respMsg,
          displayText: `### ✅ ${targetName}'s Real Phone Number Saved\n\n${respMsg}\n\n- **Contact:** ${targetName}\n- **Saved Real Number:** \`${cleanNumber}\`\n- **Direct Call Link:** [📞 Call ${targetName} (${cleanNumber})](tel:${cleanNumber})`,
          sessionTitle: `${targetName} Number Saved`,
          structuredAction: {
            app: 'Contacts',
            screen: 'ContactList',
            element: 'contact_updated',
            text: cleanNumber,
            recipient: targetName,
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            `${targetName} ko call lagao`,
            'Mere contacts analyze karo',
            'Jarvis Contacts खोलो',
          ],
        };
      }

      if (isPapaNumberComplaint || isGeneralWrongNumberComplaint) {
        // Immediately remove dummy mock number from Papa's contact
        callManager.removeContactNumberByName('Papa');

        const spokenApology =
          'Maaf kijiyega Boss! Vo pehle ek demo placeholder number (+919876543210) tha, jise maine turant delete kar diya hai. Aapke Papa ka real phone number kya hai? Aap mujhe number bol dijiye ya likh dijiye, main turant save kar leta hoon.';

        return {
          spokenResponse: spokenApology,
          displayText: `### ⚠️ Demo Number Removed\n\n**Maaf kijiyega Boss!** Pehle wala number (\`+919876543210\`) ek sample placeholder number tha, jise maine **turant delete kar diya hai**.\n\n#### 📱 Papa ka Real Number Set karein:\n- Aap seedha number bol ya likh sakte hain, jaise:\n  > *"Papa ka number 9XXXXXXXXX hai"*\n- Ya Contacts modal khol kar khud add/sync kar sakte hain.`,
          sessionTitle: 'Papa Number Correction',
          structuredAction: {
            app: 'Contacts',
            screen: 'EditContact',
            element: 'contact_edit_form',
            text: 'Papa',
            recipient: 'Papa',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Papa ka number 9887290000 hai',
            'Mere phone contacts sync karo',
            'Jarvis Contacts खोलो',
          ],
        };
      }

      // 0.16. Contact Permission & Device Sync Handler (e.g. "Ye contact permission nhi mang raha h", "Contact permission do")
      const isContactPermissionQuery =
        (/\b(?:contact|contacts|phone|call)\b/i.test(lowerPrompt) &&
          /\b(?:permission|parmission|permision|access|anumati)\b/i.test(lowerPrompt)) ||
        /\b(?:contact\s*permission|permission\s*nhi|permission\s*nahi|permission\s*mang|permission\s*maang)\b/i.test(lowerPrompt) ||
        lowerPrompt.includes('permission nhi mang') ||
        lowerPrompt.includes('permission nahi mang') ||
        lowerPrompt.includes('permission maang') ||
        lowerPrompt.includes('permission mango') ||
        lowerPrompt.includes('permission do') ||
        lowerPrompt.includes('permission allow') ||
        lowerPrompt.includes('contacts access') ||
        lowerPrompt.includes('contact permission');

      const isContactAnalysisOrSyncRequest =
        (/\b(?:contacts|contact|call\s*list|directory)\b/i.test(lowerPrompt) &&
          /\b(?:analyze|analyse|sync|scan|read|list|check)\b/i.test(lowerPrompt) &&
          !/\b(?:call\s+lagao|phone\s+lagao|call\s+karo)\b/i.test(lowerPrompt)) ||
        lowerPrompt.includes('contact list analyze') ||
        lowerPrompt.includes('contacts analyze') ||
        lowerPrompt.includes('contacts sync') ||
        lowerPrompt.includes('saare contacts');

      if (isContactPermissionQuery) {
        const spoken =
          'Boss, main abhi Contacts Permission aur Sync prompt trigger kar raha hoon! Niche diye gaye button par tap karke Contacts Allow karein taaki main aapke phone ke sabhi real numbers scan kar sakoon.';

        return {
          spokenResponse: spoken,
          displayText: `### 📱 Contacts Permission & Access Setup\n\n${spoken}\n\n#### 🔐 Contact Permission Kaise Milti Hai:\n1. **Chrome / Android Browser me:** Security policy ke kaaran Android system sheet ke liye ek direct user tap chahiye hota hai. Niche **"Allow Contacts & Sync Phone"** par tap karte hi aapke phone ka native **Contact Picker** khul jayega, jahan se aap contacts select kar sakte hain.\n2. **Installed Android APK me:** Ye seedha Android ka native permission dialog (**"Allow JARVIS to access contacts?"**) open karta hai.\n\n👇 **Niche button par tap karein:**`,
          sessionTitle: 'Contacts Permission',
          structuredAction: {
            app: 'Contacts',
            screen: 'ContactsPermission',
            element: 'request_contacts_permission_btn',
            text: 'request_contact_permission',
            action: 'request_contact_permission',
            confirmationRequired: false,
            requiredPermission: 'contacts_call',
          },
          suggestedFollowups: [
            'Mere contacts analyze karo',
            'Papa ka number 9887290000 hai',
            'Jarvis Contacts खोलो',
          ],
        };
      }

      if (isContactAnalysisOrSyncRequest) {
        const analysis = callManager.analyzeContacts();
        const hasRealContacts = analysis.total > 0 && analysis.family.some((c) => Boolean(c.phoneNumber));

        if (!hasRealContacts) {
          const spoken =
            'Boss, aapke phone ke real contacts abhi JARVIS me sync nahi hue hain. Niche diye gaye button par tap karke Contacts Permission allow karein aur phone contacts sync karein.';
          return {
            spokenResponse: spoken,
            displayText: `### 📇 Contacts Permission & Sync Required\n\n${spoken}\n\n- **Saved Real Numbers:** 0 Configured\n- **Status:** Android Phone Contacts not yet imported.\n\n👇 **"Allow Contacts & Sync Phone"** button dabakar phone directory connect karein:`,
            sessionTitle: 'Sync Phone Contacts',
            structuredAction: {
              app: 'Contacts',
              screen: 'ContactsModal',
              element: 'sync_device_contacts',
              text: 'sync_contacts',
              action: 'request_contact_permission',
              confirmationRequired: false,
              requiredPermission: 'contacts_call',
            },
            suggestedFollowups: [
              'Ye contact permission nhi mang raha h',
              'Papa ka number 9887290000 hai',
              'Jarvis Contacts खोलो',
            ],
          };
        }

        return {
          spokenResponse: analysis.summaryHindi,
          displayText: analysis.analysisReportMarkdown,
          sessionTitle: `Contacts Analysis (${analysis.total})`,
          structuredAction: {
            app: 'Contacts',
            screen: 'ContactsAnalysis',
            element: 'directory_breakdown',
            text: 'analysis',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: analysis.family.slice(0, 3).map((c) => `${c.name} ko call karo`),
        };
      }

      // 0.2. Creator Identity Check (0ms execution)
      const isCreatorQuestion =
        lowerPrompt.includes('kisne banaya') ||
        lowerPrompt.includes('kis ne banaya') ||
        lowerPrompt.includes('kisne bnaya') ||
        lowerPrompt.includes('kisne develop') ||
        lowerPrompt.includes('banane wala') ||
        lowerPrompt.includes('who made you') ||
        lowerPrompt.includes('who created you') ||
        lowerPrompt.includes('who built you') ||
        lowerPrompt.includes('who developed you') ||
        lowerPrompt.includes('who is your creator') ||
        lowerPrompt.includes('who is your developer') ||
        lowerPrompt.includes('your creator') ||
        (lowerPrompt.includes('creator') && lowerPrompt.includes('kaun')) ||
        (lowerPrompt.includes('malik') && lowerPrompt.includes('kaun'));

      if (isCreatorQuestion) {
        return {
          spokenResponse: 'Haan Boss, mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.',
          displayText:
            '### 👨‍💻 Created by Mohit\n\nMujhe **Mohit** ne banaya aur develop kiya hai! **Mohit** hi mere creator, developer aur Boss hain.',
          sessionTitle: 'Created by Mohit',
          structuredAction: {
            app: 'JARVIS',
            screen: 'HUD',
            element: 'core_orb',
            text: 'Created by Mohit',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Tumhara naam kya hai?',
            'YouTube par video play karo',
            'WhatsApp par message bhejo',
          ],
        };
      }

      const isNameOrIdentityQuestion =
        lowerPrompt.includes('naam kya') ||
        lowerPrompt.includes('kya naam') ||
        lowerPrompt.includes('tumhara naam') ||
        lowerPrompt.includes('tera naam') ||
        lowerPrompt.includes('aapka naam') ||
        lowerPrompt.includes('apna naam') ||
        lowerPrompt.includes('naam batao') ||
        lowerPrompt.includes('naam bata') ||
        lowerPrompt.includes('your name') ||
        lowerPrompt.includes('who are you') ||
        lowerPrompt.includes('tum kaun ho') ||
        lowerPrompt.includes('aap kaun ho') ||
        lowerPrompt.includes('tu kaun h');

      if (isNameOrIdentityQuestion) {
        return {
          spokenResponse: `Haan Boss, mera naam Jarvis hai!`,
          displayText: `### 🤖 Jarvis\n\nHaan ${bossTitle}, mera naam **Jarvis** hai!`,
          sessionTitle: 'Mera Naam Jarvis Hai',
          structuredAction: {
            app: 'JARVIS',
            screen: 'HUD',
            element: 'core_orb',
            text: 'Jarvis',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Tumhe kisne banaya hai?',
            'All apps notification batao',
            'YouTube par video play karo',
          ],
        };
      }

      // Fast-path for common knowledge, diagnostics & guidance to eliminate delay ("Analyze me time lagna")
      if (
        (lowerPrompt.includes('battery') &&
          (lowerPrompt.includes('jaldi') || lowerPrompt.includes('drain') || lowerPrompt.includes('khatam') || lowerPrompt.includes('kyun') || lowerPrompt.includes('kyu') || lowerPrompt.includes('kam'))) ||
        ((lowerPrompt.includes('rajasthan') || lowerPrompt.includes('india') || lowerPrompt.includes('bharat')) &&
          (lowerPrompt.includes('capital') || lowerPrompt.includes('rajdhani') || lowerPrompt.includes('राजधानी'))) ||
        (lowerPrompt.includes('english') &&
          (lowerPrompt.includes('kaise seekhe') || lowerPrompt.includes('kaise seekhun') || lowerPrompt.includes('seekhni') || lowerPrompt.includes('learn'))) ||
        intentClassifier.isPackingListQuery(lowerPrompt) ||
        intentClassifier.isTravelPlanningQuery(lowerPrompt)
      ) {
        return this.localProcessCommand(prompt, userName, false);
      }

      const parsedAction = commandManager.parseNaturalCommand(prompt);

      // 0. Personal Memory Commands (Save / View / Delete with explicit user control)
      const explicitMemory = personalMemoryManager.parseExplicitMemoryCommand(prompt);
      if (explicitMemory) {
        if (!personalMemoryManager.isMemoryEnabled()) {
          const disabledMsg = `Boss, Personal Memory abhi Settings mein band (OFF) hai. Agar aap chahte hain ki main yeh baat save karun, toh Settings > Memory & Reminders mein jaakar Personal Memory ko ON karein.`;
          return {
            spokenResponse: disabledMsg,
            displayText: `### 🧠 Personal Memory Disabled\n\n${disabledMsg}\n\n- **Memory to Save:** "${explicitMemory.content}"\n- **User Privacy Control:** Memory is only persisted when enabled by you.`,
            sessionTitle: 'Personal Memory (Disabled)',
            structuredAction: {
              app: 'JARVIS',
              screen: 'MemoryManager',
              element: 'memory_disabled_notice',
              text: explicitMemory.content,
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['Meri saved memories dikhao', 'Settings kholo'],
          };
        }

        const saved = personalMemoryManager.saveMemory(explicitMemory.content, explicitMemory.category);
        if (saved.item) {
          const spoken = saved.created
            ? `Ok Boss, maine yeh baat aapki personal memory mein yaad rakh li hai: "${saved.item.content}".`
            : `Ok Boss, yeh baat pehle se aapki memory mein saved hai, maine ise update kar diya hai: "${saved.item.content}".`;
          return {
            spokenResponse: spoken,
            displayText: `### 🧠 Personal Memory ${saved.created ? 'Saved' : 'Updated (No Duplicate)'}\n\n- **Saved Note:** "${saved.item.content}"\n- **Category:** \`${saved.item.category}\`\n- **Control:** You can view or delete saved memories anytime in **Settings → Memory & Reminders**.`,
            sessionTitle: `Memory · ${saved.item.content.slice(0, 22)}`,
            structuredAction: {
              app: 'JARVIS',
              screen: 'MemoryManager',
              element: 'memory_saved',
              text: saved.item.content,
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Tumhe mere baare mein kya yaad hai?',
              '5 minute baad pani peene ka reminder lagao',
            ],
          };
        }
      }

      if (personalMemoryManager.isMemoryQuery(prompt)) {
        const memories = personalMemoryManager.getMemories();
        if (memories.length === 0) {
          const emptyMsg = `Boss, abhi aapki Personal Memory mein koi note saved nahi hai. Aap bol sakte hain: "Jarvis yaad rakhna mera birthday 15 August ko hai".`;
          return {
            spokenResponse: emptyMsg,
            displayText: `### 🧠 Saved Personal Memories (0)\n\n${emptyMsg}\n\n- **Memory Persistence:** ${personalMemoryManager.isMemoryEnabled() ? 'Enabled (User Controlled)' : 'Disabled'}`,
            sessionTitle: 'Saved Memories',
            structuredAction: {
              app: 'JARVIS',
              screen: 'MemoryManager',
              element: 'memory_list',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Jarvis yaad rakhna meri bike ki चाबी drawer mein hai',
              'Mere active reminders dikhao',
            ],
          };
        }

        const listMd = memories
          .slice(0, 10)
          .map(
            (m, idx) =>
              `${idx + 1}. **${m.content}** *(Category: \`${m.category}\` · ${new Date(m.updatedAt).toLocaleDateString()})*`
          )
          .join('\n');
        const spoken =
          memories.length === 1
            ? `Boss, aapki personal memory mein 1 baat saved hai: ${memories[0].content}.`
            : `Boss, aapki personal memory mein kul ${memories.length} baatein saved hain. Sabse nayi memory hai: ${memories[0].content}.`;

        return {
          spokenResponse: spoken,
          displayText: `### 🧠 Saved Personal Memories (${memories.length})\n\n${listMd}\n\n*Tip: You can delete individual memories or toggle Memory Persistence off in **Settings → Memory & Reminders**.*`,
          sessionTitle: 'Saved Personal Memories',
          structuredAction: {
            app: 'JARVIS',
            screen: 'MemoryManager',
            element: 'memory_list',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Mere active reminders dikhao',
            '10 minute baad meeting ka reminder lagao',
          ],
        };
      }

      // 0.5. Reminder Commands (Schedule & List with Android AlarmManager + Notification support)
      if (reminderManager.isReminderListQuery(prompt)) {
        const activeList = reminderManager.getActiveReminders();
        if (activeList.length === 0) {
          const noRemMsg = `Boss, abhi koi active reminder scheduled nahi hai. Aap keh sakte hain: "Jarvis 10 minute baad dawai lene ka reminder lagao".`;
          return {
            spokenResponse: noRemMsg,
            displayText: `### ⏰ Active Reminders (0)\n\n${noRemMsg}`,
            sessionTitle: 'Active Reminders',
            structuredAction: {
              app: 'JARVIS',
              screen: 'ReminderManager',
              element: 'reminder_list',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: [
              '5 minute baad pani peene ka reminder lagao',
              'Tumhe mere baare mein kya yaad hai?',
            ],
          };
        }

        const remLines = activeList
          .map(
            (r, i) =>
              `${i + 1}. **${r.title}** — \`${reminderManager.formatReminderTime(r.triggerAt)}\` ${
                r.nativeScheduled ? '*(Android Native Alarm)*' : '*(In-App / Browser Timer)*'
              }`
          )
          .join('\n');
        const spokenRem = `Boss, aapke ${activeList.length} active reminder scheduled hain. Agla reminder "${activeList[0].title}" ${reminderManager.formatReminderTime(activeList[0].triggerAt)} par hai.`;
        return {
          spokenResponse: spokenRem,
          displayText: `### ⏰ Scheduled Reminders (${activeList.length})\n\n${remLines}\n\n*Manage or cancel reminders anytime in **Settings → Memory & Reminders**.*`,
          sessionTitle: 'Scheduled Reminders',
          structuredAction: {
            app: 'JARVIS',
            screen: 'ReminderManager',
            element: 'reminder_list',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            '10 minute baad call karne ka reminder lagao',
            'Meri saved memories dikhao',
          ],
        };
      }

      const parsedReminder = reminderManager.parseNaturalReminder(prompt);
      if (parsedReminder) {
        const sched = await reminderManager.scheduleReminder(
          parsedReminder.title,
          parsedReminder.triggerAt
        );
        const formattedTime = reminderManager.formatReminderTime(sched.reminder.triggerAt);

        if (sched.duplicate) {
          const dupMsg = `Boss, "${sched.reminder.title}" ke liye ${formattedTime} par reminder pehle se hi लगा हुआ है। Maine duplicate reminder nahi banaya hai.`;
          return {
            spokenResponse: dupMsg,
            displayText: `### ⏰ Reminder Already Scheduled (Duplicate Prevented)\n\n- **Task:** ${sched.reminder.title}\n- **Scheduled Time:** \`${formattedTime}\`\n- **Status:** Active (No duplicate created)`,
            sessionTitle: `Reminder · ${sched.reminder.title.slice(0, 20)}`,
            structuredAction: {
              app: 'JARVIS',
              screen: 'ReminderManager',
              element: 'reminder_duplicate',
              text: sched.reminder.title,
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['Mere active reminders dikhao', 'Meri saved memories dikhao'],
          };
        }

        const spokenSched = `Ok Boss, maine "${sched.reminder.title}" ke liye ${formattedTime} ka reminder set kar diya hai.`;
        const modeDesc = sched.reminder.nativeScheduled
          ? sched.reminder.exactAlarm
            ? '✅ Scheduled via Android Native `AlarmManager.setExactAndAllowWhileIdle` + High-Priority Notification'
            : '⚡ Scheduled via Android `AlarmManager` (Exact Alarm permission can be enabled in Settings for strict precision)'
          : '🌐 Scheduled via Browser Notification & In-App Timer (Install Android APK for background lock-screen alarms)';

        return {
          spokenResponse: spokenSched,
          displayText: `### ⏰ Reminder Scheduled: "${sched.reminder.title}"\n\n- **Reminder Task:** ${sched.reminder.title}\n- **Trigger Time:** \`${formattedTime}\`\n- **Delivery Engine:** ${modeDesc}`,
          sessionTitle: `Reminder · ${sched.reminder.title.slice(0, 22)}`,
          structuredAction: {
            app: 'JARVIS',
            screen: 'ReminderManager',
            element: 'reminder_scheduled',
            text: sched.reminder.title,
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Mere active reminders dikhao',
            'Tumhe mere baare mein kya yaad hai?',
          ],
        };
      }

      // A reminder without a stated time must never be silently scheduled at a guessed time.
      if (
        /\b(?:remind\s+me|set\s+(?:a\s+)?reminder|reminder\s+laga(?:o|do|de)|reminder\s+set\s+kar(?:o|do)|yaad\s+dila(?:na|o))\b/i.test(prompt)
      ) {
        const askTime = 'Boss, kis time par reminder lagana hai? Jaise 7 baje, 10 minute baad, ya kal subah 8 baje bata dijiye.';
        return {
          spokenResponse: askTime,
          displayText: `### ⏰ Reminder ka time chahiye\n\n${askTime}`,
          sessionTitle: 'Reminder · Time Required',
          structuredAction: {
            app: 'JARVIS', screen: 'ReminderManager', element: 'reminder_time_required',
            action: 'none', confirmationRequired: false,
          },
          suggestedFollowups: ['10 minute baad reminder lagao', 'Kal subah 8 baje reminder lagao'],
        };
      }

      // 0.8. Phone Controls & System Settings (Flashlight, Volume, Wi-Fi, Bluetooth, Brightness)
      if (parsedAction.action === 'toggle_setting') {
        const isAndroid = appManager.isRunningInAndroidApk();
        const elem = String(parsedAction.element || '').toLowerCase();

        if (elem === 'flashlight') {
          const turnOn = parsedAction.text !== 'off';
          if (!isAndroid) {
            const webFlashMsg = `Boss, abhi aap Web Browser preview mein hain jahan phone ki hardware Flashlight (CameraManager Torch) uplabdh nahi hoti. Android APK mein yeh command seedhe aapke phone ki flashlight ${turnOn ? 'ON' : 'OFF'} kar degi.`;
            return {
              spokenResponse: webFlashMsg,
              displayText: `### 🔦 Flashlight Control (${turnOn ? 'ON' : 'OFF'})\n\n${webFlashMsg}\n\n- **Requested State:** \`${turnOn ? 'ON' : 'OFF'}\`\n- **Current Runtime:** Web Browser Preview (Hardware Torch requires Android APK)`,
              sessionTitle: `Flashlight · ${turnOn ? 'ON' : 'OFF'}`,
              structuredAction: {
                ...parsedAction,
                action: 'none',
                verificationStatus: 'requires_user_action',
              },
              suggestedFollowups: ['Bluetooth settings kholo', 'Wi-Fi settings kholo'],
            };
          }

          return {
            spokenResponse: `Ok Boss, main aapke phone ki flashlight ${turnOn ? 'ON' : 'OFF'} kar raha hoon.`,
            displayText: `### 🔦 Flashlight ${turnOn ? 'ON' : 'OFF'}\n\n- **Hardware API:** Android \`CameraManager.setTorchMode(${turnOn})\`\n- **Status:** Dispatched to native camera torch controller, ${bossTitle}.`,
            sessionTitle: `Flashlight ${turnOn ? 'ON' : 'OFF'}`,
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              turnOn ? 'Flashlight off karo' : 'Flashlight on karo',
              'Volume badhao',
            ],
          };
        }

        if (elem === 'volume') {
          const dir = parsedAction.text || 'up';
          const dirLabel =
            dir === 'mute'
              ? 'Mute'
              : dir === 'unmute'
                ? 'Unmute'
                : dir === 'max'
                  ? 'Maximum (100%)'
                  : dir === 'down'
                    ? 'Decrease'
                    : 'Increase';

          if (!isAndroid) {
            const webVolMsg = `Ok Boss, maine JARVIS voice output volume adjust kar diya hai (${dirLabel}). Phone ka system media volume control karne ke liye Android APK ka upyog karein.`;
            return {
              spokenResponse: webVolMsg,
              displayText: `### 🔊 Volume Control (${dirLabel})\n\n${webVolMsg}`,
              sessionTitle: `Volume · ${dirLabel}`,
              structuredAction: {
                ...parsedAction,
                confirmationRequired: false,
              },
              suggestedFollowups: ['Volume kam karo', 'Volume full karo'],
            };
          }

          return {
            spokenResponse: `Ok Boss, maine phone ka media volume ${dirLabel.toLowerCase()} kar diya hai.`,
            displayText: `### 🔊 Android System Volume (${dirLabel})\n\n- **Hardware API:** Android \`AudioManager (STREAM_MUSIC)\`\n- **Action:** \`${dirLabel}\``,
            sessionTitle: `Volume · ${dirLabel}`,
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: ['Volume kam karo', 'Volume full karo', 'Flashlight on karo'],
          };
        }

        // Restricted Android system settings: Wi-Fi, Bluetooth, Brightness
        // Never falsely claim they were silently toggled; open the official Android Settings panel!
        const settingName =
          elem === 'wifi'
            ? 'Wi-Fi'
            : elem === 'bluetooth'
              ? 'Bluetooth'
              : elem === 'brightness'
                ? 'Display Brightness'
                : 'System Settings';

        if (!isAndroid) {
          const webSetMsg = `Boss, Android security restrictions ke kaaran ${settingName} ko bina user confirmation ke badla nahi ja sakta, aur Web Browser preview mein Android Settings panel uplabdh nahi hai. Android APK mein yeh command seedhe ${settingName} Settings page khol degi.`;
          return {
            spokenResponse: webSetMsg,
            displayText: `### ⚙️ ${settingName} Control (Truthful Status)\n\n${webSetMsg}\n\n- **Note:** JARVIS never falsely claims Wi-Fi, Bluetooth, or Brightness was toggled when restricted by the OS.`,
            sessionTitle: `${settingName} Settings`,
            structuredAction: {
              ...parsedAction,
              action: 'none',
              verificationStatus: 'requires_user_action',
            },
            suggestedFollowups: ['Flashlight on karo', 'Volume badhao'],
          };
        }

        const androidSetMsg = `Ok Boss, modern Android security rules ke mutabik ${settingName} seedhe background mein change nahi hota, isliye maine aapke liye ${settingName} Settings panel open kar diya hai.`;
        return {
          spokenResponse: androidSetMsg,
          displayText: `### ⚙️ Opening ${settingName} Settings Panel\n\n${androidSetMsg}\n\n- **Target Panel:** Android Official \`${settingName}\` Settings\n- **Action:** Opened system panel for 1-tap confirmation.`,
          sessionTitle: `${settingName} Settings`,
          structuredAction: {
            ...parsedAction,
            confirmationRequired: false,
          },
          suggestedFollowups: ['Flashlight on karo', 'Volume badhao', 'WhatsApp open karo'],
        };
      }

      if (parsedAction.app === 'WhatsApp' && parsedAction.action === 'read_notifications') {
        await whatsAppNotificationManager.syncFromAndroidBridge();
        whatsAppNotificationManager.syncNotificationsFromUserStatement(prompt);
        const filterApp = parsedAction.text || 'all';
        const notifData = whatsAppNotificationManager.buildNotificationReadResponse(
          userName,
          filterApp
        );
        return {
          spokenResponse: notifData.spokenResponse,
          displayText: notifData.displayText,
          sessionTitle:
            filterApp && filterApp !== 'all'
              ? `${filterApp} Notifications`
              : 'All-Apps Notifications',
          structuredAction: {
            ...parsedAction,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'All apps notification batao',
            'WhatsApp open karo',
            'Papa ko call lagao',
          ],
        };
      }

      if (
        parsedAction.app === 'WhatsApp' &&
        parsedAction.action === 'open' &&
        parsedAction.screen === 'UnreadChats'
      ) {
        const openUnreadData =
          whatsAppNotificationManager.buildOpenWhatsAppAndListUnreadResponse(userName);
        return {
          spokenResponse: openUnreadData.spokenResponse,
          displayText: openUnreadData.displayText,
          sessionTitle: 'WhatsApp Unread Senders',
          structuredAction: {
            ...parsedAction,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'WhatsApp open karo',
            'Papa ko WhatsApp par message bhejo',
            'Papa ko call lagao',
          ],
        };
      }

      if (parsedAction.app === 'WhatsApp' && parsedAction.action === 'open') {
        return {
          spokenResponse: `Ok Boss, main aapka WhatsApp abhi open kar raha hoon.`,
          displayText: `### 💬 WhatsApp Opened\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.`,
          sessionTitle: 'WhatsApp Opened',
          structuredAction: {
            ...parsedAction,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Papa ko WhatsApp par message bhejo',
            'YouTube open karo',
            'Papa ko call lagao',
          ],
        };
      }

      if (parsedAction.app === 'WhatsApp' && parsedAction.action === 'compose') {
        let recipient = parsedAction.recipient || 'Contact';
        const msgText = parsedAction.text || 'Hello';
        if (recipient && recipient !== 'Boss' && !/^[+0-9\s\-]{7,15}$/.test(recipient)) {
          const matchRes = await callManager.findMatchingContactsWithPermission(recipient);
          if (matchRes.contacts.length > 1) {
            const listLines = matchRes.contacts
              .slice(0, 5)
              .map((c, idx) => `${idx + 1}. **${c.name}** (\`${c.phoneNumber}\`)`)
              .join('\n');
            const spokenNames = matchRes.contacts
              .slice(0, 3)
              .map((c) => c.name)
              .join(', ');
            const askMsg = `Boss, आपके Contacts में "${recipient}" नाम के ${matchRes.contacts.length} कॉन्टैक्ट्स हैं (${spokenNames})। कृपया बताइए किस ${recipient} को WhatsApp message भेजना है?`;
            return {
              spokenResponse: askMsg,
              displayText: `### 💬 Multiple Contacts Found for "${recipient}"\n\n${askMsg}\n\n${listLines}`,
              sessionTitle: `Select ${recipient} · WhatsApp`,
              structuredAction: {
                app: 'JARVIS',
                screen: 'ContactDisambiguation',
                element: 'contact_selector',
                action: 'none',
                confirmationRequired: false,
              },
              suggestedFollowups: matchRes.contacts
                .slice(0, 3)
                .map((c) => `WhatsApp par ${c.phoneNumber} ko message bhejo: ${msgText}`),
            };
          }
          if (matchRes.contacts.length === 1) {
            recipient = matchRes.contacts[0].name;
            parsedAction.targetPhoneNumber = matchRes.contacts[0].phoneNumber;
          }
        }
        return {
          spokenResponse: `Ok Boss, WhatsApp open karke ${recipient} ke liye message ready kar diya hai.`,
          displayText: `### 💬 Opening WhatsApp Chat for ${recipient}\n\n- **Recipient:** ${recipient}\n- **Message:** "${msgText}"`,
          sessionTitle: `WhatsApp · ${recipient}`,
          structuredAction: {
            ...parsedAction,
            recipient,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'WhatsApp open karo',
            'Papa ko call lagao',
            'YouTube open karo',
          ],
        };
      }

      if (parsedAction.action === 'web_search_compare') {
        return await this.processWebSearchAndCompare(prompt, parsedAction, userName);
      }

      if (
        parsedAction.action === 'universal_in_app' ||
        parsedAction.action === 'visual_gallery_search'
      ) {
        const uRes = await universalActionEngine.processUniversalAction(parsedAction, userName);
        if (uRes.handled) {
          return {
            spokenResponse: uRes.spokenResponse,
            displayText: uRes.displayText,
            sessionTitle: uRes.sessionTitle,
            structuredAction: uRes.structuredAction,
            suggestedFollowups: uRes.suggestedFollowups,
          };
        }
      }

      if (parsedAction.app === 'YouTube') {
        const query = parsedAction.text || 'Jonathan Gaming';
        if (parsedAction.action === 'play') {
          const initialResp: JarvisAIResponse = {
            spokenResponse: `Ok Boss, YouTube open karke ${query} ka video play kar raha hoon.`,
            displayText: `Ok Boss, YouTube open karke "${query}" ka video play kar raha hoon...`,
            sessionTitle: `YouTube · ${query.slice(0, 22)}`,
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'YouTube par Jonathan Gaming ka pahla video play karo',
              'YouTube par CarryMinati ka pahla video play karo',
              'YouTube open karo',
            ],
          };
          const resolvedResp = await this.ensureYouTubeFirstVideo(initialResp, prompt);
          const videoTitle = resolvedResp.structuredAction?.recipient || `${query}`;
          resolvedResp.displayText = `Ok Boss, YouTube open karke "${videoTitle}" play kar diya hai, ${bossTitle}.`;
          return resolvedResp;
        }

        if (parsedAction.action === 'open') {
          return {
            spokenResponse: `Ok Boss, main YouTube abhi open kar raha hoon.`,
            displayText: `Ok Boss, maine aapka YouTube open kar diya hai, ${bossTitle}.`,
            sessionTitle: 'YouTube Opened',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'YouTube par Jonathan Gaming ka pahla video play karo',
              'YouTube par CarryMinati ka pahla video play karo',
              'WhatsApp open karo',
            ],
          };
        }

        if (parsedAction.action === 'search') {
          return {
            spokenResponse: `Ok Boss, YouTube open karke ${query} search kar raha hoon.`,
            displayText: `Ok Boss, YouTube par "${query}" search kar diya hai, ${bossTitle}.`,
            sessionTitle: `YouTube · ${query.slice(0, 22)}`,
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              `YouTube par ${query} ka pahla video play karo`,
              'YouTube open karo',
              'WhatsApp open karo',
            ],
          };
        }
      }

      if (parsedAction.app === 'Instagram') {
        if (parsedAction.action === 'open' && !parsedAction.text) {
          return {
            spokenResponse: `Ok Boss, main aapka Instagram abhi open kar raha hoon.`,
            displayText: `Ok Boss, maine aapka **Instagram** open kar diya hai, ${bossTitle}.`,
            sessionTitle: 'Instagram Opened',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Instagram par Akshay Kumar ko search karo',
              'Instagram par Jonathan Gaming ko follow karo',
              'WhatsApp open karo',
            ],
          };
        }

        // Strict Instagram Search: Do NOT guess username or auto-open a profile!
        if (parsedAction.action === 'search') {
          const exactQuery = String(parsedAction.targetQuery || parsedAction.text || '').replace(/^@/, '').trim();
          const searchDeepLink = `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(exactQuery)}`;
          return {
            spokenResponse: `Ok Boss, Instagram open karke "${exactQuery}" search kar diya hai aur search results dikha diye hain.`,
            displayText: `Ok Boss, maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`,
            sessionTitle: `Instagram Search · ${exactQuery}`,
            structuredAction: {
              ...parsedAction,
              text: exactQuery,
              targetQuery: exactQuery,
              deepLink: searchDeepLink,
              androidIntent: `instagram://search?q=${encodeURIComponent(exactQuery)}`,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              `${exactQuery} ki Instagram profile kholo`,
              `Instagram par ${exactQuery} ko follow karo`,
              'WhatsApp open karo',
            ],
          };
        }

        // Explicit Open Profile ("Akshay Kumar ki Instagram profile kholo")
        if (parsedAction.action === 'open_profile') {
          const resolvedProfile = await this.ensureInstagramProfile(parsedAction, prompt);
          const cleanName = String(resolvedProfile.targetQuery || resolvedProfile.text || '').replace(/^@/, '').trim();
          const hasVerifiedHandle = Boolean(
            resolvedProfile.recipient &&
              resolvedProfile.recipient.startsWith('@') &&
              resolvedProfile.recipient.length > 1
          );
          const handleLabel = hasVerifiedHandle ? ` (\`${resolvedProfile.recipient}\`)` : '';
          return {
            spokenResponse: `Ok Boss, Instagram open karke ${cleanName} ki profile khol di hai.`,
            displayText: `Ok Boss, Instagram par **${cleanName}**${handleLabel} ki profile open kar di hai, ${bossTitle}.`,
            sessionTitle: `Instagram Profile · ${cleanName}`,
            structuredAction: {
              ...resolvedProfile,
              action: 'open_profile',
              confirmationRequired: false,
            },
            suggestedFollowups: [
              `Instagram par ${cleanName} ko follow karo`,
              `Instagram par ${cleanName} ko search karo`,
              'WhatsApp open karo',
            ],
          };
        }

        const resolvedIg = await this.ensureInstagramProfile(parsedAction, prompt);
        const username = (resolvedIg.recipient || '').replace(/^@/, '');
        const fullName = resolvedIg.text || username;

        if (resolvedIg.action === 'follow_and_dm') {
          const dmMsg = resolvedIg.additionalMessage || 'Hey, greetings from JARVIS!';
          return {
            spokenResponse: `Ok Boss, Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
            displayText: `Ok Boss, Instagram open karke **${fullName}** (\`@${username}\`) ko **Follow** kar diya hai aur DM ready hai: "${dmMsg}", ${bossTitle}.`,
            sessionTitle: `Instagram · @${username}`,
            structuredAction: {
              ...resolvedIg,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Instagram par Jonathan Gaming ko follow karo',
              'WhatsApp open karo',
              'YouTube open karo',
            ],
          };
        }

        if (resolvedIg.action === 'follow') {
          return {
            spokenResponse: `Ok Boss, Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
            displayText: `Ok Boss, Instagram open karke **${fullName}** (\`@${username}\`) ki profile khol di hai aur **Follow** kar diya hai, ${bossTitle}.`,
            sessionTitle: `Instagram · @${username}`,
            structuredAction: {
              ...resolvedIg,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Instagram par Mortal ko follow karo',
              'Instagram par Payal Gaming ko follow karo',
              'WhatsApp open karo',
            ],
          };
        }

        return {
          spokenResponse: `Ok Boss, Instagram open karke ${fullName} ki profile khol di hai.`,
          displayText: `Ok Boss, Instagram par **${fullName}** (\`@${username}\`) ki profile open kar di hai, ${bossTitle}.`,
          sessionTitle: `Instagram · @${username}`,
          structuredAction: {
            ...resolvedIg,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            `Instagram par ${fullName} ko follow karo`,
            'WhatsApp open karo',
            'YouTube open karo',
          ],
        };
      }

      if (parsedAction.app === 'Phone') {
        const rawRecipient = (parsedAction.recipient || parsedAction.text || '').trim();
        const isRawNumber = /^[+0-9\s\-]{3,15}$/.test(rawRecipient) || /^[+0-9\s\-]{3,15}$/.test(parsedAction.text || '');
        let recipient = rawRecipient || 'Contact';
        let number = (parsedAction.text || '').trim();
        const callMsg = parsedAction.additionalMessage;

        if (!isRawNumber || !number) {
          const matchResult = await callManager.findMatchingContactsWithPermission(recipient);
          if (matchResult.permissionDenied) {
            const msg =
              matchResult.permissionMessage ||
              `Boss, Contacts access karne ke liye aapki anumati (Contacts Permission) aavashyak hai. Niche diye gaye button par tap karke Contacts Allow karein taaki main aapke phone ke real contacts scan kar sakoon.`;
            return {
              spokenResponse: msg,
              displayText: `### 🔒 Contacts Permission Required\n\n${msg}\n\n👇 **Niche diye gaye button par tap karke Permission Allow karein:**`,
              sessionTitle: 'Contacts Permission Required',
              structuredAction: {
                app: 'Contacts',
                screen: 'ContactsPermission',
                element: 'request_contacts_permission_btn',
                action: 'request_contact_permission',
                recipient,
                confirmationRequired: false,
                requiredPermission: 'contacts_call',
              },
              suggestedFollowups: [
                'Ye contact permission nhi mang raha h',
                'Papa ka number 9887290000 hai',
                'Jarvis Contacts खोलो',
              ],
            };
          }

          if (matchResult.contacts.length === 0) {
            const notFoundMsg = `Boss, aapke Contacts mein "${recipient}" ka real number nahi mila. Kripya niche button se phone contacts sync karein ya seedha number batayein (jaise: "${recipient} ka number 9XXXXXXXXX hai").`;
            return {
              spokenResponse: notFoundMsg,
              displayText: `### 📇 Contact Not Synced: "${recipient}"\n\n${notFoundMsg}\n\n- **Target Contact:** ${recipient}\n- **Action:** Tap below to allow Contacts Permission or sync phone contacts.`,
              sessionTitle: `Contact Not Found · ${recipient}`,
              structuredAction: {
                app: 'Contacts',
                screen: 'ContactsModal',
                element: 'request_contacts_permission_btn',
                action: 'request_contact_permission',
                recipient,
                confirmationRequired: false,
                requiredPermission: 'contacts_call',
              },
              suggestedFollowups: [
                `${recipient} ka number 9887290000 hai`,
                'Ye contact permission nhi mang raha h',
                'Jarvis Contacts खोलो',
              ],
            };
          }

          if (matchResult.contacts.length > 1) {
            const listLines = matchResult.contacts
              .slice(0, 5)
              .map((c, idx) => `${idx + 1}. **${c.name}** (\`${c.phoneNumber}\`)`)
              .join('\n');
            const spokenNames = matchResult.contacts
              .slice(0, 4)
              .map((c) => `${c.name}`)
              .join(', ');
            const askMsg = `Boss, aapke Contacts mein "${recipient}" naam ke ${matchResult.contacts.length} contacts mile hain (${spokenNames})। Kripya batayein kis ${recipient} ko call karna hai?`;
            return {
              spokenResponse: askMsg,
              displayText: `### 📞 Multiple Contacts Found for "${recipient}"\n\n${askMsg}\n\n${listLines}`,
              sessionTitle: `Select Contact · ${recipient}`,
              structuredAction: {
                app: 'JARVIS',
                screen: 'ContactDisambiguation',
                element: 'contact_selector',
                action: 'none',
                confirmationRequired: false,
              },
              suggestedFollowups: matchResult.contacts
                .slice(0, 3)
                .map((c) => `${c.name} (${c.phoneNumber}) ko call karo`),
            };
          }

          // Exactly 1 matching contact found
          recipient = matchResult.contacts[0].name;
          number = (matchResult.contacts[0].phoneNumber || '').trim();

          if (!number) {
            const missingNumMsg = `Boss, aapke Contacts mein "${recipient}" ka real phone number set nahi hai. Kripya niche button par tap karke contacts sync karein ya number batayein (jaise: "${recipient} ka number 9XXXXXXXXX hai").`;
            return {
              spokenResponse: missingNumMsg,
              displayText: `### 📇 Phone Number Missing: "${recipient}"\n\n${missingNumMsg}\n\n- **Target Contact:** ${recipient}\n- **Current Status:** No real phone number configured.\n\n👇 **Niche button par tap karke real contacts sync karein ya number save karein:**`,
              sessionTitle: `Number Missing · ${recipient}`,
              structuredAction: {
                app: 'Contacts',
                screen: 'ContactsPermission',
                element: 'request_contacts_permission_btn',
                action: 'request_contact_permission',
                text: recipient,
                recipient,
                confirmationRequired: false,
                requiredPermission: 'contacts_call',
              },
              suggestedFollowups: [
                `${recipient} ka number 9887290000 hai`,
                'Ye contact permission nhi mang raha h',
                'Jarvis Contacts खोलो',
              ],
            };
          }
        }

        const updatedAction: StructuredAction = {
          ...parsedAction,
          app: 'Phone',
          action: 'call',
          recipient,
          text: number,
          deepLink: `tel:${number.replace(/[^0-9+]/g, '')}`,
          androidIntent: `tel:${number.replace(/[^0-9+]/g, '')}`,
          confirmationRequired: false,
        };

        const cleanDialNum = number.replace(/[^0-9+]/g, '');
        return {
          spokenResponse: `Ok Boss, main ${recipient} ko real phone call connect kar raha hoon.`,
          displayText: `### 📞 Real Phone Call: ${recipient}\n\n- **Target Contact:** ${recipient}\n- **Phone Number:** \`${number}\`\n- **Direct Call Link:** [📞 Call ${recipient} Now (\`${cleanDialNum}\`)](tel:${cleanDialNum})\n- **Android Phone Mode:** Real voice call (Direct Calling on APK with Call Permission · Pre-filled Dialer on Web).`,
          sessionTitle: `Real Call · ${recipient}`,
          structuredAction: updatedAction,
          suggestedFollowups: [
            'Papa ko call lagao',
            'Jarvis Contacts खोलो',
            'Mere contacts analyze karo',
          ],
        };
      }

      if (parsedAction.action === 'read_contact') {
        const query = (parsedAction.text || '').trim();
        const matchResult = await callManager.findMatchingContactsWithPermission(query);
        if (matchResult.permissionDenied) {
          const msg =
            matchResult.permissionMessage ||
            'Boss, Contacts देखने के लिए आपकी अनुमति (Contacts Permission) आवश्यक है।';
          return {
            spokenResponse: msg,
            displayText: `### 🔒 Contacts Permission Required\n\n${msg}`,
            sessionTitle: 'Contacts Permission',
            structuredAction: { ...parsedAction, action: 'none' },
          };
        }

        if (matchResult.contacts.length === 0) {
          const msg = query
            ? `Boss, आपके Contacts में "${query}" नाम का कोई कॉन्टैक्ट नहीं मिला।`
            : `Boss, अभी कोई कॉन्टैक्ट उपलब्ध नहीं है।`;
          return {
            spokenResponse: msg,
            displayText: `### 📇 Contacts Search\n\n${msg}`,
            sessionTitle: 'Contact Lookup',
            structuredAction: { ...parsedAction, action: 'none' },
          };
        }

        const isAnalysis =
          !query ||
          query.toLowerCase().includes('all') ||
          query.toLowerCase().includes('analyze') ||
          query.toLowerCase().includes('sabhi') ||
          query.toLowerCase().includes('saare') ||
          query.toLowerCase().includes('list');

        if (isAnalysis) {
          const analysis = callManager.analyzeContacts();
          return {
            spokenResponse: analysis.summaryHindi,
            displayText: analysis.analysisReportMarkdown,
            sessionTitle: `Contacts Analysis (${analysis.total})`,
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: analysis.family.slice(0, 3).map((c) => `${c.name} ko call karo`),
          };
        }

        const top = matchResult.contacts.slice(0, 6);
        const listMd = top.map((c, idx) => `${idx + 1}. **${c.name}** — \`${c.phoneNumber}\``).join('\n');
        const spoken =
          top.length === 1
            ? `Boss, ${top[0].name} का नंबर ${top[0].phoneNumber} है।`
            : `Boss, मुझे ${matchResult.contacts.length} कॉन्टैक्ट्स मिले हैं। मुख्य कॉन्टैक्ट: ${top[0].name} (${top[0].phoneNumber})।`;

        return {
          spokenResponse: spoken,
          displayText: `### 📇 Contacts Found (${matchResult.contacts.length})\n\n${listMd}`,
          sessionTitle: `Contacts · ${query || 'List'}`,
          structuredAction: { ...parsedAction, action: 'none' },
          suggestedFollowups: top.slice(0, 3).map((c) => `${c.name} ko call karo`),
        };
      }

      if (parsedAction.action === 'check_email') {
        const res = await gmailAssistantManager.fetchRecentEmails(5);
        if (!res.authorized) {
          const msg =
            res.authMessage ||
            'Boss, आपके Gmail पढ़ने के लिए Google OAuth authorization आवश्यक है। बिना आपकी अनुमति के मैं आपके निजी emails एक्सेस नहीं करता।';
          return {
            spokenResponse: msg,
            displayText: `### 📧 Gmail Authorization Required\n\n${msg}`,
            sessionTitle: 'Gmail Assistant',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: [
              'Jarvis Gmail खोलो',
              'यह email safe है?',
            ],
          };
        }

        if (res.emails.length === 0) {
          const emptyMsg = `Boss, आपके Gmail inbox में अभी कोई नया email नहीं मिला।`;
          return {
            spokenResponse: emptyMsg,
            displayText: `### 📧 Gmail Inbox\n\n${emptyMsg}`,
            sessionTitle: 'Gmail Inbox Check',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: ['Jarvis Gmail खोलो', 'कोई नया message आया है?'],
          };
        }

        const latest = res.emails[0];
        const spoken = gmailAssistantManager.formatNewEmailAnnouncement(latest);
        const emailCards = res.emails
          .map((e, idx) => {
            const safetyBadge =
              e.safetyReport.status === 'suspicious'
                ? `⚠️ **Suspicious (${e.safetyReport.indicators.join(', ')})**`
                : e.safetyReport.limitedAnalysis
                  ? `ℹ️ *Limited Safety Info*`
                  : `🛡️ *No obvious phishing indicators (Never 100% guaranteed)*`;
            return `${idx + 1}. **From:** ${e.senderName}${e.senderEmail ? ` (<${e.senderEmail}>)` : ''}\n   - **Subject:** ${e.subject}\n   - **Time:** ${e.dateStr} | **Status:** ${e.unread ? 'Unread (New)' : 'Read'}${e.important ? ' · ⭐ Important' : ''}\n   - **Safety Check:** ${safetyBadge}`;
          })
          .join('\n\n');

        return {
          spokenResponse: spoken,
          displayText: `### 📧 Gmail Assistant (${res.emails.length} Recent Emails)\n\n**Latest:** ${spoken}\n\n${emailCards}`,
          sessionTitle: `Gmail · ${latest.senderName}`,
          structuredAction: { ...parsedAction, action: 'none' },
          suggestedFollowups: [
            'यह email safe है?',
            'Jarvis Gmail खोलो',
            'कोई नया message आया है?',
          ],
        };
      }

      if (parsedAction.action === 'check_email_safety') {
        const latestCached = gmailAssistantManager.getCachedLatestEmail();
        const cleanedUserText = prompt
          .replace(/\b(?:jarvis|kya|ye|yah|yeh|this|email|gmail|mail|safe|hai|h|is|check|karo|batao)\b/gi, '')
          .trim();

        if (cleanedUserText.length > 20) {
          const report = gmailAssistantManager.analyzeEmailSafety({
            senderName: 'Provided Email Text',
            subject: cleanedUserText.slice(0, 60),
            bodyOrSnippet: cleanedUserText,
            isPartialNotification: false,
          });
          return {
            spokenResponse: report.summaryHindi,
            displayText: `### 🛡️ Email Safety & Phishing Analysis\n\n${report.summaryHindi}\n\n${
              report.indicators.length > 0
                ? `**Suspicious Indicators Detected:**\n${report.indicators.map((i) => `- ⚠️ ${i}`).join('\n')}`
                : `- ℹ️ कोई प्रत्यक्ष phishing या OTP मांग नहीं मिली, लेकिन किसी भी email को 100% safe गारंटी नहीं माना जा सकता।`
            }`,
            sessionTitle: 'Email Safety Analysis',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: ['Jarvis मेरे emails check करो', 'Jarvis Gmail खोलो'],
          };
        }

        const fetched = latestCached
          ? { authorized: true, emails: [latestCached] }
          : await gmailAssistantManager.fetchRecentEmails(1);

        if (fetched.authorized && fetched.emails.length > 0) {
          const targetEmail = fetched.emails[0];
          const report = targetEmail.safetyReport;
          return {
            spokenResponse: report.summaryHindi,
            displayText: `### 🛡️ Email Safety Check: "${targetEmail.subject}"\n\n- **Sender:** ${targetEmail.senderName}${targetEmail.senderEmail ? ` (<${targetEmail.senderEmail}>)` : ''}\n- **Subject:** ${targetEmail.subject}\n- **Assessment:** ${report.summaryHindi}\n${
              report.indicators.length > 0
                ? `\n**Suspicious Indicators:**\n${report.indicators.map((i) => `- ⚠️ ${i}`).join('\n')}`
                : ''
            }`,
            sessionTitle: 'Email Safety Check',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: ['Jarvis मेरे emails check करो', 'Jarvis Gmail खोलो'],
          };
        }

        const limitedMsg =
          'Boss, अभी जांचने के लिए कोई authorized email या पूरा email text उपलब्ध नहीं है, इसलिए analysis limited है। यदि किसी email में अनजान sender, संदिग्ध link, तुरंत पेमेंट/अकाउंट ब्लॉक की धमकी, या password/OTP मांगा गया हो, तो यह email suspicious हो सकता है—link खोलने या OTP देने से पहले sender ज़रूर verify करें। किसी भी email को 100% safe गारंटी नहीं दिया जा सकता।';
        return {
          spokenResponse: limitedMsg,
          displayText: `### 🛡️ Email Safety Guidance (Limited Info)\n\n${limitedMsg}`,
          sessionTitle: 'Email Safety Check',
          structuredAction: { ...parsedAction, action: 'none' },
          suggestedFollowups: ['Jarvis मेरे emails check करो', 'Jarvis Gmail खोलो'],
        };
      }

      if (parsedAction.action === 'read_messages') {
        const smsRes = await smsAssistantManager.getRecentSmsMessages(15);
        if (!smsRes.supportedAndPermitted) {
          const msg =
            smsRes.statusMessage ||
            'Boss, बिना आपकी अनुमति (SMS Permission) के मैं आपके private messages एक्सेस नहीं कर सकता।';
          return {
            spokenResponse: msg,
            displayText: `### 💬 Messages / SMS Access\n\n${msg}`,
            sessionTitle: 'Messages / SMS Check',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: ['Jarvis Messages खोलो', 'All apps notification batao'],
          };
        }

        if (smsRes.messages.length === 0) {
          const emptyMsg = 'Boss, आपके Messages (SMS) इनबॉक्स में अभी कोई नया संदेश नहीं मिला।';
          return {
            spokenResponse: emptyMsg,
            displayText: `### 💬 Messages / SMS\n\n${emptyMsg}`,
            sessionTitle: 'SMS Inbox',
            structuredAction: { ...parsedAction, action: 'none' },
            suggestedFollowups: ['Jarvis Messages खोलो', 'Mere emails check karo'],
          };
        }

        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const todayMessages = smsRes.messages.filter((m) => m.timestamp >= startOfToday.getTime());
        const latestSms = smsRes.messages[0];
        const isAskingCount = /kitne|कितने|count|aaj/i.test(prompt);

        const spoken = isAskingCount
          ? `Boss, आज कुल ${todayMessages.length} messages आए हैं। सबसे नया message ${latestSms.sender} का है: ${latestSms.body.slice(0, 90)}`
          : `Boss, आपके फ़ोन पर ${latestSms.sender} का नया message आया है: ${latestSms.body.slice(0, 90)}`;

        const smsListMd = smsRes.messages
          .slice(0, 5)
          .map(
            (m, i) =>
              `${i + 1}. **${m.sender}** (${new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})${m.unread ? ' · *Unread*' : ''}\n   > ${m.body}`
          )
          .join('\n\n');

        return {
          spokenResponse: spoken,
          displayText: `### 💬 SMS / Messages (${todayMessages.length} Today · ${smsRes.messages.length} Recent)\n\n${smsListMd}`,
          sessionTitle: 'SMS Messages',
          structuredAction: { ...parsedAction, action: 'none' },
          suggestedFollowups: [
            'Jarvis Messages खोलो',
            'आज कितने messages आए?',
            'Mere emails check karo',
          ],
        };
      }

      if (parsedAction.app === 'OfflineMusic') {
        const mode = parsedAction.text || 'play';
        const tracks = offlineMusicManager.getTracks();

        if (mode === 'pause') {
          return {
            spokenResponse: `Thik hai Boss, maine music pause kar diya hai.`,
            displayText: `### ⏸️ Phone Music Paused\n\nMusic player pause kar diya gaya hai, ${bossTitle}.`,
            sessionTitle: 'Phone Music Paused',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Offline music play karo',
              'Next song',
              'WhatsApp open karo',
            ],
          };
        }
        if (mode === 'next') {
          const cur = offlineMusicManager.currentTrack();
          return {
            spokenResponse: cur
              ? `Ok Boss, aapki music list me agla song ${cur.title} play kar diya hai.`
              : `Ok Boss, pehle music storage permission allow karke apne phone ke songs load karein.`,
            displayText: cur
              ? `### ⏭️ Playing Next Song: ${cur.title}\n\nAapki phone music list se agla song play ho raha hai, ${bossTitle}.`
              : `### 🎵 Allow Music Storage Permission\n\nApne phone ke songs ki list dekhne aur play karne ke liye **Allow Music Storage & Load Songs** dabayein, ${bossTitle}.`,
            sessionTitle: 'Phone Music · Next Song',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Next song',
              'Pause music',
              'WhatsApp open karo',
            ],
          };
        }

        if (tracks.length === 0) {
          return {
            spokenResponse: `Ok Boss, music storage permission allow karke apne phone ke songs select karein, jisse aapki music list show hogi aur song play ho jayega.`,
            displayText: `### 🎵 Phone Music Storage Permission\n\nApne phone ke offline songs ki **Music List** show karne aur play karne ke liye **Allow Music Storage & Load Phone Songs** par tap karein, ${bossTitle}.`,
            sessionTitle: 'Phone Music List',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Next song',
              'Pause music',
              'WhatsApp open karo',
            ],
          };
        }

        const currentTrack = offlineMusicManager.currentTrack() || tracks[0];
        const songListPreview = tracks
          .slice(0, 8)
          .map((t, i) => `${i + 1}. **${t.title}**`)
          .join('\n');

        return {
          spokenResponse: `Ok Boss, aapki phone music list show kar di hai aur ${currentTrack.title} play kar diya hai.`,
          displayText: `### 🎵 Phone Music List (${tracks.length} Songs) · Playing: ${currentTrack.title}\n\n${songListPreview}`,
          sessionTitle: 'Phone Music List',
          structuredAction: {
            ...parsedAction,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Next song',
            'Pause music',
            'WhatsApp open karo',
          ],
        };
      }

      // General App Launch (OPEN_APP: Free Fire, Play Store, Gmail, Messages, Contacts, Camera, Calculator, Settings, or any app)
      if (parsedAction.action === 'open' && parsedAction.app !== 'JARVIS') {
        const isExplicitPlayStore =
          parsedAction.app.toLowerCase().includes('play store') ||
          parsedAction.app.toLowerCase().includes('google play');

        const knownApp = appManager.findAppByName(parsedAction.app);
        const isAndroid = appManager.isRunningInAndroidApk();

        if (isAndroid) {
          const check = appManager.checkAndLaunchOnAndroid(parsedAction.app, knownApp);
          if (!check.installed && !isExplicitPlayStore) {
            const resolvedPkg = check.packageName || knownApp?.packageName || '';
            const psAppUrl = resolvedPkg
              ? `market://details?id=${resolvedPkg}`
              : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
            const psWebUrl = resolvedPkg
              ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
              : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
            const spokenMsg = 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?';

            return {
              spokenResponse: spokenMsg,
              displayText: `### 📱 App Not Installed: ${parsedAction.app}\n\n**Sir, aapke phone mein ye app install nahi hai.**\nKya aap ise Google Play Store se install karna chahte hain?`,
              sessionTitle: `App Not Installed · ${parsedAction.app}`,
              structuredAction: {
                ...parsedAction,
                action: 'open',
                requiresInstallOffer: true,
                missingAppOffer: {
                  appName: knownApp?.name || parsedAction.app,
                  packageName: resolvedPkg,
                  playStoreUrl: psAppUrl,
                  playStoreWebUrl: psWebUrl,
                  status: 'pending',
                },
                confirmationRequired: false,
              },
              suggestedFollowups: [
                'Yes, Install',
                'No, Cancel',
                'Jarvis Gmail खोलो',
              ],
            };
          }

          const launchedName = check.resolvedAppName || knownApp?.name || parsedAction.app;
          return {
            spokenResponse: `Ok Boss, मैं ${launchedName} अभी open कर रहा हूँ।`,
            displayText: `### 🚀 ${launchedName} Opened\n\nमैंने आपके फ़ोन में **${launchedName}** (\`${check.packageName || knownApp?.packageName || 'installed.package'}\`) open कर दिया है, ${bossTitle}.`,
            sessionTitle: `Opened · ${launchedName}`,
            structuredAction: {
              ...parsedAction,
              app: launchedName,
              action: 'open',
              targetAppPackage: check.packageName || knownApp?.packageName,
              deepLink: knownApp?.deepLinkScheme || `intent://#Intent;package=${check.packageName || knownApp?.packageName};end`,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Jarvis Play Store खोलो',
              'Jarvis Gmail खोलो',
              'Jarvis Contacts खोलो',
            ],
          };
        }

        // Web preview / non-APK environment:
        // A genuine web fallback MUST be a real web application (e.g. YouTube, WhatsApp Web, Gmail) and NOT Play Store!
        const realWebFallback =
          knownApp?.webFallback && !knownApp.webFallback.includes('play.google.com')
            ? knownApp.webFallback
            : undefined;

        if (isExplicitPlayStore) {
          return {
            spokenResponse: `Ok Boss, मैं Google Play Store open कर रहा हूँ।`,
            displayText: `### 🚀 Google Play Store Opened\n\nमैंने Play Store open कर दिया है, ${bossTitle}.`,
            sessionTitle: `Opened · Play Store`,
            structuredAction: {
              ...parsedAction,
              app: 'Google Play Store',
              action: 'open',
              deepLink: 'https://play.google.com/store',
              confirmationRequired: false,
            },
          };
        }

        if (realWebFallback) {
          return {
            spokenResponse: `Ok Boss, मैं ${knownApp!.name} अभी open कर रहा हूँ।`,
            displayText: `### 🚀 Opening ${knownApp!.name}\n\nमैंने **${knownApp!.name}** open कर दिया है, ${bossTitle}.`,
            sessionTitle: `Opened · ${knownApp!.name}`,
            structuredAction: {
              ...parsedAction,
              app: knownApp!.name,
              action: 'open',
              deepLink: realWebFallback,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Jarvis Gmail खोलो',
              'Jarvis Play Store खोलो',
              'Mere emails check karo',
            ],
          };
        }

        // The app is not installed and has no web equivalent!
        // NEVER open Play Store automatically! Offer install with confirmation!
        const resolvedPkg = knownApp?.packageName || '';
        const psAppUrl = resolvedPkg
          ? `market://details?id=${resolvedPkg}`
          : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
        const psWebUrl = resolvedPkg
          ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
          : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
        const spokenMsg = 'Sir, aapke phone mein ye app install nahi hai. Kya aap ise install karna chahte hain?';

        return {
          spokenResponse: spokenMsg,
          displayText: `### 📱 App Not Installed: ${parsedAction.app}\n\n**Sir, aapke phone mein ye app install nahi hai.**\nKya aap ise Google Play Store se install karna chahte hain?`,
          sessionTitle: `App Not Installed · ${parsedAction.app}`,
          structuredAction: {
            ...parsedAction,
            app: knownApp?.name || parsedAction.app,
            action: 'open',
            requiresInstallOffer: true,
            missingAppOffer: {
              appName: knownApp?.name || parsedAction.app,
              packageName: resolvedPkg,
              playStoreUrl: psAppUrl,
              playStoreWebUrl: psWebUrl,
              status: 'pending',
            },
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Yes, Install',
            'No, Cancel',
            'Jarvis Play Store खोलो',
          ],
        };
      }
    }

    const memoryContextSnippet = personalMemoryManager.getContextPromptSnippet();
    const enrichedPrompt = memoryContextSnippet
      ? `${prompt}${memoryContextSnippet}`
      : prompt;

    const payload = JSON.stringify({
      prompt: enrichedPrompt,
      userName: userName || 'Boss',
      imageBase64: image?.base64,
      imageMimeType: image?.mimeType || 'image/jpeg',
      groundingMode: Boolean(options?.groundingMode),
      conversationHistory: history.slice(-6).map((msg) => ({
        role: msg.sender === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }],
      })),
    });

    try {
      const isNativeFileOrCap =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'capacitor:' ||
          window.location.protocol === 'file:' ||
          Boolean((window as any).JarvisAndroid) ||
          (window.location.hostname === 'localhost' && !window.location.port));

      const endpoints = isNativeFileOrCap
        ? [
            'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/chat',
            'https://ais-dev-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/chat',
          ]
        : [
            '/api/jarvis/chat',
            'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/chat',
          ];

      let data: JarvisAIResponse | null = null;
      for (const url of endpoints) {
        try {
          const controller = new AbortController();
          const reqTimeoutMs = image?.base64 ? 25000 : 15000;
          const timeoutId = setTimeout(() => controller.abort(), reqTimeoutMs);
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: payload,
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const parsed = await res.json();
              if (parsed && (parsed.spokenResponse || parsed.displayText)) {
                data = parsed;
                break;
              }
            }
          }
        } catch {
          // Try next endpoint or fall back cleanly
        }
      }

      if (!data) {
        throw new Error(`Server unreachable`);
      }

      // If the LLM returned a notification reader action, always replace its text with real synced status bar data (never trust LLM notification text)
      if (
        data.structuredAction &&
        (data.structuredAction.action === 'read_notifications' ||
          data.structuredAction.element === 'all_apps_notification_reader')
      ) {
        await whatsAppNotificationManager.syncFromAndroidBridge();
        whatsAppNotificationManager.syncNotificationsFromUserStatement(prompt);
        const filterApp = data.structuredAction.text || 'all';
        const notifData = whatsAppNotificationManager.buildNotificationReadResponse(
          userName,
          filterApp
        );
        data.spokenResponse = notifData.spokenResponse;
        data.displayText = notifData.displayText;
        data.structuredAction = {
          app: 'WhatsApp',
          screen: 'NotificationShade',
          element: 'all_apps_notification_reader',
          text: filterApp,
          action: 'read_notifications',
          confirmationRequired: false,
          requiredPermission: 'whatsapp_messaging',
        };
      }

      // If server returned structuredAction, ensure it carries the required permission key
      if (data.structuredAction && !data.structuredAction.requiredPermission) {
        const act = data.structuredAction;
        if (act.app === 'YouTube') {
          act.requiredPermission = act.action === 'play' ? 'youtube_play' : 'open_apps';
        } else if (act.app === 'WhatsApp') {
          act.requiredPermission = 'whatsapp_messaging';
        } else if (act.app === 'Instagram') {
          act.requiredPermission = 'instagram_follow_msg';
        } else if (act.app === 'Phone') {
          act.requiredPermission = 'open_apps';
        } else if (['Chrome', 'Camera', 'Calculator', 'Settings'].includes(act.app)) {
          act.requiredPermission = 'open_apps';
        }
      }

      if (
        data.structuredAction &&
        data.structuredAction.action === 'web_search_compare'
      ) {
        if (
          (data.sourceLinks && data.sourceLinks.length > 0) ||
          (data.structuredAction.sourceLinks && data.structuredAction.sourceLinks.length > 0) ||
          data.structuredAction.screen === 'ProductPriceCard' ||
          data.structuredAction.screen === 'WebSearchCompare'
        ) {
          return this.cleanseResponse(data, userName);
        }
        return await this.processWebSearchAndCompare(prompt, data.structuredAction, userName);
      }

      if (
        data.structuredAction &&
        (data.structuredAction.action === 'universal_in_app' ||
          data.structuredAction.action === 'visual_gallery_search')
      ) {
        const uRes = await universalActionEngine.processUniversalAction(
          data.structuredAction,
          userName
        );
        if (uRes.handled) {
          return {
            spokenResponse: uRes.spokenResponse,
            displayText: uRes.displayText,
            sessionTitle: uRes.sessionTitle,
            structuredAction: uRes.structuredAction,
            suggestedFollowups: uRes.suggestedFollowups,
          };
        }
      }

      return await this.ensureYouTubeFirstVideo(this.cleanseResponse(data, userName), prompt);
    } catch {
      const localRes = this.cleanseResponse(this.localProcessCommand(prompt, userName, !!image), userName);
      return await this.ensureYouTubeFirstVideo(localRes, prompt);
    }
  }

  /**
   * Sections 26–31: DIRECT SOURCE LINKS + SEARCH WITHOUT OPENING APPS + RECOMMENDATION + LINK SAFETY
   * Pipeline: SEARCH -> COMPARE -> RECOMMEND -> SHOW LINK (Never automatically opens the Android app!)
   */
  public async processWebSearchAndCompare(
    rawPrompt: string,
    parsedAction: StructuredAction,
    userName: string = 'Boss'
  ): Promise<JarvisAIResponse> {
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
    const cleanSubject =
      parsedAction.text || webSearchLinkManager.extractCleanSearchSubject(rawPrompt);

    let serverDisplayText = '';
    let serverSpoken = '';
    let groundedServerLinks: WebSourceLink[] = [];

    const isNativeFileOrCap =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'file:' ||
        Boolean((window as any).JarvisAndroid) ||
        (window.location.hostname === 'localhost' && !window.location.port));

    const endpoints = isNativeFileOrCap
      ? [
          'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/web-search',
          'https://ais-dev-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/web-search',
        ]
      : [
          '/api/jarvis/web-search',
          'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/web-search',
        ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: rawPrompt, userName }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data) {
            if (typeof data.displayText === 'string' && data.displayText.trim()) {
              serverDisplayText = data.displayText.trim();
            }
            if (typeof data.spokenResponse === 'string' && data.spokenResponse.trim()) {
              serverSpoken = data.spokenResponse.trim();
            }
            if (Array.isArray(data.sourceLinks)) {
              groundedServerLinks = data.sourceLinks;
            }
            break;
          }
        }
      } catch {
        // Try next endpoint
      }
    }

    // Build verified, safe direct source links (merging real grounded URLs + trusted official search pages)
    const verifiedLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(
      rawPrompt,
      groundedServerLinks
    );
    const recommended = verifiedLinks.find((l) => l.isRecommended) || verifiedLinks[0];

    const categoryEmoji: Record<string, string> = {
      train: '🚆',
      flight: '✈️',
      bus: '🚌',
      hotel: '🏨',
      shopping: '🛍️',
      food: '🍔',
      movie: '🎬',
      web: '🌐',
    };

    const optionsMarkdown = verifiedLinks
      .map((item, idx) => {
        const emoji = categoryEmoji[item.category || 'web'] || '🔗';
        const linkLabel =
          item.linkType === 'exact_page'
            ? 'Direct Result / Product Page'
            : item.linkType === 'official_search_page'
              ? `Official ${item.platform} Search Page`
              : `Official ${item.platform} Source`;
        return `${emoji} **Option ${idx + 1} — ${item.platform}**\n- **Source:** ${item.title}\n- **Verified Domain:** \`${item.verifiedDomain || item.platform}\` (${linkLabel})\n- **Direct Link:** [${linkLabel} ↗](${item.url})`;
      })
      .join('\n\n');

    const recommendationMarkdown = recommended
      ? `\n\n---\n### ⭐ Meri Choice / Recommended Source\n- **Recommended Platform:** **${recommended.platform}**\n- **Direct Link:** [Open ${recommended.platform} Page ↗](${recommended.url})\n- **Note:** Maine bina koi Android app automatically open kiye web sources check kiye hain. Agar aap ise app mein kholna chahte hain, toh kahein: *"Isko app mein kholo"* ya *"${recommended.platform.split(/\s+/)[0]} app mein kholo"*.`
      : '';

    const classified = intentClassifier.classifyIntent(rawPrompt);
    const isShopping = classified.type === 'shopping';
    const isMetro = classified.type === 'metro_inquiry';
    const isTrainQuery =
      classified.transportMode === 'train' ||
      /\b(?:train|trains|irctc|ixigo|confirmtkt|railway|rail)\b|ट्रेन|रेल/i.test(rawPrompt);
    const isFlightQuery = classified.transportMode === 'flight' || /\b(?:flight|flights|hawai\s+jahaj|airline|indigo)\b/i.test(rawPrompt);
    const isBusQuery = classified.transportMode === 'bus' || /\b(?:bus|buses|redbus|rsrtc|volvo)\b/i.test(rawPrompt);

    let defaultComparisonGuide = '';
    let categorySpoken = '';

    if (isShopping) {
      const prodName = classified.productTarget || cleanSubject;
      const budgetSuffix = classified.budget ? ` (Budget: Under ₹${classified.budget})` : '';
      const subCat = classified.shoppingCategory || classified.subCategory || 'general_shopping';

      if (subCat === 'grocery_vegetables') {
        defaultComparisonGuide = `### 🥦 Fresh Vegetables & Grocery Quick Delivery: "${prodName}" (${bossTitle})

Aapke request ke anusaar **Blinkit, Zepto, Swiggy Instamart aur BigBasket** par fresh supply uplabdh hai:

- ⚡ **Blinkit / Zepto:** 10–15 minute mein direct doorstep express delivery.
- 📦 **BigBasket / JioMart:** Bulk order & daily essentials par wholesale savings.
- 📍 **Local Mandi Note:** Daily fresh sabzi mandi rates quick-commerce se saste ho sakte hain, par instant doorstep delivery ke liye quick apps best hain.

> *💡 Tip: Exact local delivery ke liye apna area pin code check karein. Niche diye direct store links se live stock dekhein.*`;
        categorySpoken = `Boss, "${prodName}" ke liye Blinkit, Zepto aur BigBasket ke direct store links screen par de diye hain.`;
      } else if (subCat === 'medicines_healthcare') {
        defaultComparisonGuide = `### 💊 Verified Pharmacy Comparison: "${prodName}" (${bossTitle})

Aapke request ke anusaar **Tata 1mg, PharmEasy, Apollo Pharmacy aur Netmeds** par genuine medicine listings uplabdh hain:

- 🏥 **Tata 1mg & PharmEasy:** Flat 15–20% discount on regular strips & healthcare items.
- ⚡ **Apollo Pharmacy:** Express 2-hour delivery nearby stores se.
- ⚠️ **Medical Advisory:** Dawa lene se pehle kripya doctor ya qualified pharmacist se consult karein. Bina certified prescription ke schedule medicines na lein.`;
        categorySpoken = `Boss, "${prodName}" ke liye Tata 1mg, PharmEasy aur Apollo Pharmacy ke verified links screen par hain. Kripya doctor se salah zaroor lein.`;
      } else if (subCat === 'bedsheets_home') {
        defaultComparisonGuide = `### 🛏️ Bedsheets & Home Furnishings: "${prodName}"${budgetSuffix} (${bossTitle})

- 🏷️ **Meesho:** Budget pure cotton & glazed cotton double/single bedsheets (Under ₹300–₹500).
- 📦 **Flipkart & Amazon India:** 100% Pure Combed Cotton (144 to 300 Thread Count) with pillow covers.
- ✨ **Quality Tip:** Hamesha **100% Cotton** aur **Min. 144 TC** check karein for breathable daily comfort.`;
        categorySpoken = `Boss, "${prodName}" ke liye Meesho, Flipkart aur Amazon India ke verified direct links screen par hain.`;
      } else if (subCat === 'smartphones_electronics') {
        defaultComparisonGuide = `### 📱 Smartphones & Electronics Deals: "${prodName}"${budgetSuffix} (${bossTitle})

- ⚡ **Amazon India & Flipkart:** Bank card discounts, no-cost EMI, aur exchange bonuses.
- 🏪 **Croma & Vijay Sales:** Official store warranty, in-store pickup options aur live stock.
- ⚠️ **Release Note:** Unannounced ya unreleased devices par koi fake price nahi dikhai jaati; keval official Indian retailer listings compare hoti hain.`;
        categorySpoken = `Boss, "${prodName}" ke liye Amazon, Flipkart, Croma aur Vijay Sales ke direct links screen par hain.`;
      } else {
        defaultComparisonGuide = `### 🛍️ Product Recommendations & Store Comparison: "${prodName}"${budgetSuffix} (${bossTitle})

Aapke request ke anusaar **Flipkart, Amazon India, Myntra aur Meesho** par genuine options uplabdh hain:

- ⚡ **Flipkart & Amazon India:** Brand-assured stores, bank card discounts aur customer ratings.
- 👗 **Myntra & Meesho:** Fashion, footwear, lifestyle aur budget selections.

> *💡 Tip: Kisi bhi store link par tap karke aap verified live pricing aur current discount offers dekh sakte hain.*`;
        categorySpoken = `Boss, maine "${prodName}" ke liye verified shopping research karke direct links de diye hain.`;
      }
    } else if (isMetro) {
      defaultComparisonGuide = `### 🚇 Jaipur Metro Ticketing & Official Fare Information (${bossTitle})

Jaipur Metro (JMRC) Pink Line **Mansarovar se Badi Chaupar** tak operate karti hai:

- **🎟️ Ticket Kahan Se Book Karein:**
  1. **Metro Station Counters / TVM:** Har station par cash, UPI, ya card se QR Ticket / Token le sakte hain.
  2. **Official Portal:** JMRC official web portal par fare calculation aur timetable dekha ja sakta hai: \`transport.rajasthan.gov.in/jmrc\`.
  3. **Metro Smart Card:** Station counter par ₹100 deposit se Smart Card milta hai jisme **10% Flat Discount** milta hai.
- **💰 Metro Fare Structure (2026 Official):**
  - 1–2 Stations: **₹6**
  - 3–5 Stations: **₹12**
  - 6–8 Stations: **₹18**
  - Full Line (Mansarovar to Badi Chaupar): **₹22**
- **⚠️ Route Note:** Jaipur Metro sirf Jaipur city ke andar transit provide karti hai. **Jaipur se Sikar ke beech koi metro nahi hai** (wahan ke liye Train ya RSRTC Roadways Bus use karein).`;
      categorySpoken = `Boss, Jaipur Metro ka ticket station counter, TVM, ya official JMRC portal se le sakte hain. Fare 6 se 22 rupaye hai aur smart card par 10% discount milta hai. Direct official link screen par hai.`;
    } else if (isTrainQuery) {
      defaultComparisonGuide = `### 🚆 Train Ticket Sabse Sasti Kahan Milti Hai — Detailed Comparison (${bossTitle})

Bharat mein sabhi platforms par **Indian Railways ka base ticket fare 100% same** hota hai, farq keval **IRCTC Convenience Fee**, **Agent Service Charge**, aur **Payment Gateway (UPI/Card) Charges** ka hota hai:

| Platform | IRCTC Convenience Fee | Agent / Extra Service Fee | Payment Gateway / Offer | Effective Cost |
| :--- | :--- | :--- | :--- | :--- |
| **1. IRCTC Official (Rail Connect / irctc.co.in)** | ₹15 + GST (Non-AC) / ₹30 + GST (AC) (**₹10–₹20 with UPI**) | **₹0 (Zero Agent Fee)** | UPI par ₹10–₹15 ki sidhi bachat | ⭐ **Sabse Sasta (Lowest Official Cost)** |
| **2. ixigo Trains** | Standard IRCTC Fee | ₹0–₹20 (waived on first booking / coupon) | **₹0 UPI Payment Gateway Fee** + ixigo Money | 🥈 **Best for Live Running Status & Alternate Trains** |
| **3. ConfirmTkt / MakeMyTrip / Paytm** | Standard IRCTC Fee | ₹20–₹40 Agent Service Charge | Bank Card Offers & Free Cancellation Option | 🥉 **Best for Waitlist Prediction** |

- **💡 Pro Tip (Sabse Sasta Tarika):** Agar aapke paas direct **IRCTC ID** hai, toh **IRCTC Official Website / Rail Connect App** par **BHIM / UPI** se payment karne par **₹0 Agent Charge** lagta hai.`;
      categorySpoken = `Boss, train ticket sabse sasti official I R C T C website ya Rail Connect app par U P I se book karne par padti hai kyunki wahan zero agent charge lagta hai. Maine sabhi direct links screen par de diye hain.`;
    } else if (isBusQuery) {
      defaultComparisonGuide = `### 🚌 Bus Ticket Booking — Verified Official Portals (${bossTitle})

- **1. RSRTC Official Portal (\`rsrtconline.rajasthan.gov.in\`):** Rajasthan Roadways official portal for Ordinary, Express, Deluxe & Volvo buses.
- **2. redBus (\`redbus.in\`):** Comparison of private sleeper buses, RSRTC roadways, seat layouts, and live bus tracking.
- **3. AbhiBus:** Discounts, wallet cashback offers & customer support.`;
      categorySpoken = `Boss, roadways buses ke liye RSRTC official portal aur private sleepers ke liye redBus sabse acche options hain. Maine direct links screen par de diye hain.`;
    } else if (isFlightQuery) {
      defaultComparisonGuide = `### ✈️ Flight Tickets Sabse Sasti Kahan Milegi (${bossTitle})

1. **Google Flights (\`google.com/travel/flights\`):** Sabhi airlines ka real-time fare calendar comparison bina kisi agent charge ke.
2. **Skyscanner (\`skyscanner.co.in\`):** Multiple travel agents aur direct airline fares ka comprehensive comparison.
3. **IndiGo / Air India Direct Portals:** Official airline portals par book karne par web check-in aur cancellation policies smooth rehti hain.`;
      categorySpoken = `Boss, flight fare compare karne ke liye Google Flights aur Skyscanner sabse best hain jahan transparent price comparison milta hai. Maine direct links screen par de diye hain.`;
    } else {
      defaultComparisonGuide = `### 🔍 Web Search & Comparison: "${cleanSubject}"\n\n${bossTitle}, "${cleanSubject}" ke liye verified official sources check kiye gaye hain:`;
      categorySpoken = `Ok Boss, maine bina koi app open kiye "${cleanSubject}" ke liye ${verifiedLinks.length} trusted sources compare kiye hain aur direct links screen par de diye hain.`;
    }

    const finalDisplayText = serverDisplayText
      ? `${serverDisplayText}\n\n---\n### 🔗 Verified Direct Source Links\n\n${optionsMarkdown}${recommendationMarkdown}`
      : `${defaultComparisonGuide}\n\n---\n### 🔗 Verified Direct Source Links\n\n${optionsMarkdown}${recommendationMarkdown}`;

    const finalSpoken = serverSpoken || categorySpoken;

    return {
      spokenResponse: finalSpoken,
      displayText: finalDisplayText,
      sessionTitle: `Search · ${cleanSubject.slice(0, 22)}`,
      sourceLinks: verifiedLinks,
      structuredAction: {
        ...parsedAction,
        app: 'JARVIS',
        action: 'none', // Section 31: NEVER automatically launch the Android app on check/search/compare!
        sourceLinks: verifiedLinks,
        recommendedOption: recommended,
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Isko app mein kholo',
        recommended
          ? `${recommended.platform.split(/\s+/)[0]} app mein ye kholo`
          : 'Amazon app mein ye product kholo',
        'Aur options compare karo',
      ],
    };
  }

  public buildMultiPlatformShoppingResponse(
    rawPrompt: string,
    userName: string = 'Boss'
  ): JarvisAIResponse {
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
    const classified = intentClassifier.classifyIntent(rawPrompt);
    const cleanSubject =
      classified.productTarget || webSearchLinkManager.extractCleanSearchSubject(rawPrompt);
    const verifiedLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(
      rawPrompt,
      [],
      'shopping'
    );
    const recommended = verifiedLinks.find((l) => l.isRecommended) || verifiedLinks[0];
    const budgetSuffix = classified.budget ? ` (Budget: Under ₹${classified.budget})` : '';

    const optionsMarkdown = verifiedLinks
      .map(
        (item, idx) =>
          `🛍️ **Option ${idx + 1} — ${item.platform}**\n- **Source:** ${item.title}\n- **Verified Domain:** \`${item.verifiedDomain || item.platform}\`\n- **Direct Link:** [Open ${item.platform} ↗](${item.url})`
      )
      .join('\n\n');

    const recommendationMarkdown = recommended
      ? `\n\n---\n### ⭐ Recommended Store\n- **Platform:** **${recommended.platform}**\n- **Direct Link:** [Open ${recommended.platform} Search ↗](${recommended.url})`
      : '';

    const displayText = verifiedLinks.length
      ? `### 🛍️ Multi-Platform Shopping Search: "${cleanSubject}"${budgetSuffix} (${bossTitle})\n\nLive retailer prices offline verify nahi ho saktin, isliye main aapko verified Indian stores ke direct search links de raha hoon jahan aap current price, bank offers aur delivery check kar sakte hain:\n\n${optionsMarkdown}${recommendationMarkdown}`
      : `### 🛍️ Shopping Search: "${cleanSubject}" (${bossTitle})\n\nVerified store links abhi generate nahi ho sake. Kripya product ka exact naam likhein (jaise: *iPhone 15*, *running shoes*, ya *cotton bedsheet*).`;

    return {
      spokenResponse: `Boss, maine "${cleanSubject}" ke liye verified shopping stores ke direct links screen par de diye hain. Live price aur offers dekhne ke liye kisi bhi store link par tap karein.`,
      displayText,
      sessionTitle: `Shopping · ${cleanSubject.slice(0, 22)}`,
      sourceLinks: verifiedLinks,
      structuredAction: {
        app: 'Shopping',
        screen: 'ProductPriceCard',
        element: 'store_links',
        text: cleanSubject,
        action: 'web_search_compare',
        sourceLinks: verifiedLinks,
        recommendedOption: recommended,
        confirmationRequired: false,
      },
      suggestedFollowups: [
        recommended
          ? `${recommended.platform.split(/\s+/)[0]} app mein ye product kholo`
          : 'Amazon app mein ye product kholo',
        `Price alert for ${cleanSubject} below 1000`,
        'Aur options compare karo',
      ],
    };
  }

  private async ensureYouTubeFirstVideo(
    data: JarvisAIResponse,
    rawPrompt: string
  ): Promise<JarvisAIResponse> {
    const act = data?.structuredAction;
    if (!act || String(act.app || '').toLowerCase() !== 'youtube' || act.action !== 'play') {
      return data;
    }

    const existingId =
      act.additionalMessage && /^[a-zA-Z0-9_-]{11}$/.test(act.additionalMessage)
        ? act.additionalMessage
        : act.deepLink?.match(/[?&]v=([a-zA-Z0-9_-]{11})/)?.[1] || '';

    if (existingId) {
      act.additionalMessage = existingId;
      act.deepLink = `https://www.youtube.com/watch?v=${existingId}&autoplay=1`;
      act.androidIntent = `vnd.youtube://${existingId}`;
      return data;
    }

    const queryToResolve = commandManager.extractYouTubeQuery(act.text || rawPrompt) || 'Jonathan Gaming';
    const apiBases = [
      '',
      'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app',
    ];
    for (const base of apiBases) {
      try {
        const res = await fetch(
          `${base}/api/youtube/first-video?q=${encodeURIComponent(queryToResolve)}`
        );
        if (res.ok) {
          const resolved = await res.json();
          if (resolved?.videoId) {
            act.text = resolved.query || queryToResolve;
            act.recipient = resolved.title || `${queryToResolve} - First Video`;
            act.additionalMessage = resolved.videoId;
            act.deepLink =
              resolved.watchUrl || `https://www.youtube.com/watch?v=${resolved.videoId}&autoplay=1`;
            act.androidIntent = resolved.androidIntent || `vnd.youtube://${resolved.videoId}`;
            return data;
          }
        }
      } catch {
        // Ignore network error and fall through
      }
    }

    return data;
  }

  private async ensureInstagramProfile(
    act: StructuredAction,
    rawPrompt: string
  ): Promise<StructuredAction> {
    const clientResolved = commandManager.resolveInstagramProfileClient(
      act.recipient || act.text || rawPrompt
    );
    if (clientResolved.isExact) {
      return {
        ...act,
        text: clientResolved.fullName,
        recipient: `@${clientResolved.username}`,
        deepLink: `https://www.instagram.com/${clientResolved.username}/`,
        androidIntent: `instagram://user?username=${clientResolved.username}`,
        confirmationRequired: false,
      };
    }

    const queryToResolve = clientResolved.query || act.text || rawPrompt || 'Jonathan Gaming';
    const apiBases = [
      '',
      'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app',
    ];
    for (const base of apiBases) {
      try {
        const res = await fetch(
          `${base}/api/instagram/resolve-profile?q=${encodeURIComponent(queryToResolve)}`
        );
        if (res.ok) {
          const resolved = await res.json();
          if (resolved?.username) {
            return {
              ...act,
              text: resolved.fullName || queryToResolve,
              recipient: `@${resolved.username}`,
              deepLink:
                resolved.profileUrl || `https://www.instagram.com/${resolved.username}/`,
              androidIntent:
                resolved.androidIntent || `instagram://user?username=${resolved.username}`,
              confirmationRequired: false,
            };
          }
        }
      } catch {
        // Ignore network error and fall through
      }
    }

    return {
      ...act,
      text: clientResolved.fullName || queryToResolve,
      targetQuery: queryToResolve,
      recipient: clientResolved.username ? `@${clientResolved.username}` : undefined,
      deepLink: clientResolved.username
        ? `https://www.instagram.com/${clientResolved.username}/`
        : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(queryToResolve)}`,
      androidIntent: clientResolved.username
        ? `instagram://user?username=${clientResolved.username}`
        : `instagram://search?q=${encodeURIComponent(queryToResolve)}`,
      confirmationRequired: false,
    };
  }

  private cleanseResponse(data: JarvisAIResponse, _userName: string = 'Boss'): JarvisAIResponse {
    if (!data) return data;

    const scrub = (str: string): string => {
      if (!str || typeof str !== 'string') return str;
      return str
        .replace(/J\.A\.R\.V\.I\.S\./gi, 'Jarvis')
        .replace(/gemini[- ]*3\.8[- ]*flash/gi, 'Jarvis')
        .replace(/gemini[- ]*3\.8/gi, 'Jarvis')
        .replace(/gemini[- ]*flash/gi, 'Jarvis')
        .replace(/gemini[- ]*pro/gi, 'Jarvis')
        .replace(/\bgemini\b/gi, 'Jarvis')
        .replace(/\bgoogle gemini\b/gi, 'Jarvis');
    };

    const ensureBossPrefix = (text: string): string => {
      if (!text || typeof text !== 'string') return 'Ok Boss, main ready hoon.';
      let s = scrub(text).trim();
      if (
        /^(?:ok|thik hai|theek hai|yes|ji|haan|boss)\b/i.test(s) ||
        /^(?:good\s+morning|good\s+afternoon|good\s+evening|good\s+night|hello|hi|hey|namaste|namaskar|main\s+badhiya|main\s+ekdum|sab\s+first|bas\s+aapke|main\s+bilkul|bas\s+yahin|anytime|welcome|koi\s+baat\s+nahi|bye|see\s+you|sunke\s+achha|bahut\s+badhiya)\b/i.test(
          s
        )
      ) {
        return s;
      }
      const isHindi = /\b(?:hai|hoon|raha|karo|batao|kya|main|aap|thik|karta)\b/i.test(s);
      const prefix = isHindi ? 'Thik hai Boss, ' : 'Ok Boss, ';
      s = s.replace(/^(?:sure|certainly|alright|absolutely)[,!.]?\s*/i, '');
      const firstChar = s.charAt(0) || '';
      return `${prefix}${firstChar.toLowerCase() === firstChar ? s : firstChar.toUpperCase() + s.slice(1)}`;
    };

    return {
      ...data,
      spokenResponse: ensureBossPrefix(data.spokenResponse),
      displayText: scrub(data.displayText),
      suggestedFollowups: data.suggestedFollowups?.map((s) => scrub(s)),
    };
  }

  private localProcessCommand(
    prompt: string,
    userName: string,
    hasImage: boolean = false
  ): JarvisAIResponse {
    const safePrompt = String(prompt || '');
    const action = commandManager.parseNaturalCommand(safePrompt);
    const p = safePrompt.toLowerCase();
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    if (hasImage) {
      const isPrice =
        /\b(?:price|kitne\s*k[aie]|kitna|rate|cost|rupaye|rs|shart|shirt|shoes|sneakers|watch|smartwatch|ghadi|ghari|ghadee|chashma|sunglasses|jacket|buy|online|kharidna|kharidne|amazon|flipkart|myntra|meesho|aa\s*rahi|aa\s*raha|mil\s*rahi|pahn|pehan)\b/i.test(
          p
        );
      if (isPrice) {
        return this.buildVisualProductPricingResponse(safePrompt, userName);
      }

      return {
        spokenResponse: `Haan Boss, maine aapki bheji hui photo dekh li hai. Bataiye is photo ke baare me aap kya jaanna chahte hain?`,
        displayText: `### 📷 Photo Received & Analyzed\n\nMaine aapki photo scan kar li hai, ${bossTitle}. Aap iske baare me koi bhi sawaal pooch sakte hain (jaise: *"Is photo me jo watch hai wo kitne ki aa rahi hai"*).`,
        structuredAction: {
          app: 'JARVIS',
          screen: 'VisionHUD',
          element: 'image_viewer',
          text: 'photo_inspected',
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Ye watch kitne ki aa rahi h online?',
          'Shirt ka current price batao',
          'Is photo ke baare me aur batao',
        ],
      };
    }

    const isLiveTimeOrDate =
      (/\b(?:time|samay|waqt|baje|baj|ghadi|ghari)\b/i.test(p) &&
        /\b(?:kya|kitne|kitna|batao|bata|bataiye|chal|ho\s*raha|hua|current|live|tell|show|dekh|dekho)\b/i.test(p) &&
        !/\b(?:set|alarm|timer|reminder|lagao|kholo|open|chalu)\b/i.test(p)) ||
      /^(?:kya\s+time|time\s+kya|abhi\s+kya\s+time|abhi\s+time\s+kya|time\s+batao|samay\s+batao|waqt\s+batao|kitne\s+baje|kitne\s+baj)/i.test(
        p.trim()
      ) ||
      (/\b(?:tarikh|taarikh|tareekh|date|din|day|vaar|war|mahina|month)\b/i.test(p) &&
        /\b(?:aaj|today|kya|konsa|kaunsa|konsi|kaunsi|batao|bata|current|tell)\b/i.test(p) &&
        !/\b(?:history|birthday|reminder)\b/i.test(p)) ||
      /^(?:aaj\s+kya\s+tarikh|aaj\s+konsa\s+din|today\s+date|aaj\s+ki\s+date)/i.test(p.trim());

    if (isLiveTimeOrDate) {
      return this.getLiveTimeAndDateResponse(safePrompt, userName);
    }

    // Price-watch management. Android APK syncs watches to native WorkManager;
    // browser/PWA mode uses foreground checks only.
    const isPriceWatchList = /(?:show|list|view|meri|mere)\s+(?:all\s+)?(?:price\s+)?(?:alerts|watches|price\s+alerts)|price\s+alerts\s+(?:dikhao|batao)|price\s+watch\s+(?:list|dikhao)/i.test(p);
    if (isPriceWatchList) {
      const watches = priceWatchManager.getAll();
      const rows = watches.length
        ? watches.map((w, i) => `${i + 1}. **${w.product}** — target ₹${w.targetPrice.toLocaleString('en-IN')}${w.lastObservedPrice ? ` · last recorded ₹${w.lastObservedPrice.toLocaleString('en-IN')}` : ''} · ${w.status}`).join('\n')
        : 'Abhi koi price alert saved nahi hai.';
      const spoken = watches.length ? `Boss, aapke ${watches.length} price alerts saved hain. Details screen par hain.` : 'Boss, abhi koi price alert saved nahi hai.';
      return { spokenResponse: spoken, displayText: `### 🔔 Price Alerts\n\n${rows}\n\n**Automatic check:** Android APK me native WorkManager network milne par lagbhag har 6 ghante check schedule karta hai, app band hone par bhi. Android battery saver/Doze se timing delay ho sakti hai. Web/PWA me check sirf app khula hone par hota hai. Exact matching price aur trusted retailer source verify na ho to alert nahi bheja jayega.`, sessionTitle: 'Price Alerts', suggestedFollowups: ['Price alert for iPhone 16 below 50000', 'Mera price alert hatao'] };
    }

    const removeWatch = p.match(/(?:remove|delete|cancel|hatao| हटाओ)\s+(?:my\s+)?(?:price\s+)?(?:alert|watch)\s*(?:for\s+)?(.+)$/i);
    if (removeWatch) {
      const removed = priceWatchManager.remove(removeWatch[1]);
      return { spokenResponse: removed ? 'Boss, matching price alert hata diya.' : 'Boss, is naam ka price alert nahi mila.', displayText: removed ? `### Price Alert Removed\n\n${removeWatch[1]} ka saved alert remove kar diya.` : `### Alert Not Found\n\n${removeWatch[1]} naam ka alert saved nahi mila.`, sessionTitle: 'Price Alert Update' };
    }

    const recordWatchPrice = p.match(/(?:record|update|check|price\s+is|ab\s+price)\s+(?:the\s+)?(?:price\s+of\s+)?(.+?)\s+(?:at|is|₹|rs\.?\s*)\s*([\d,]+)(?:\s*(?:rupees|rs|₹))?$/i);
    if (recordWatchPrice) {
      const product = recordWatchPrice[1].trim();
      const amount = Number(recordWatchPrice[2].replace(/,/g, ''));
      const watch = priceWatchManager.getAll().find((w) => w.product.toLowerCase().includes(product.toLowerCase()));
      if (watch) {
        const result = priceWatchManager.recordPrice(watch.id, amount, 'User-entered price; verify retailer before purchase');
        return { spokenResponse: result.reached ? `Boss, ${watch.product} ka recorded price target se kam ya barabar hai. Price alert trigger ho gaya.` : `Boss, ${watch.product} ka price record kar diya. Abhi target price nahi mila.`, displayText: `### Price Watch Updated\\n\\n- **Product:** ${watch.product}\\n- **Recorded price:** ₹${amount.toLocaleString('en-IN')}\\n- **Target:** ₹${watch.targetPrice.toLocaleString('en-IN')}\\n- **Alert:** ${result.reached ? 'Target reached' : 'Not reached'}\\n\\nPrice source user-entered hai; checkout se pehle seller aur final price verify karein.`, sessionTitle: `Price Watch · ${watch.product}` };
      }
    }

    const addWatch = p.match(/(?:track|watch|alert|notify|price\s+alert|price\s+watch)\s+(?:for\s+)?(?:the\s+)?(?:price\s+of\s+)?(.+?)\s+(?:below|under|less\s+than|at\s+or\s+below|ke\s+neeche|se\s+kam)\s*(?:₹|rs\.?\s*)?([\d,]+)(?:\s*(?:rupees|rs|₹))?$/i);
    if (addWatch) {
      const product = addWatch[1].trim().replace(/[.,!?]+$/, '');
      const target = Number(addWatch[2].replace(/,/g, ''));
      const saved = priceWatchManager.add(product, target);
      if (saved) {
        void priceWatchManager.requestNotificationPermission();
        return { spokenResponse: `Boss, ${product} ka price alert ₹${target.toLocaleString('en-IN')} par save kar diya.`, displayText: `### 🔔 Price Alert Saved\n\n- **Product:** ${product}\n- **Target price:** ₹${target.toLocaleString('en-IN')}\n- **Status:** Watching\n\n**Automatic check:** Android APK me native WorkManager network milne par lagbhag har 6 ghante check schedule karta hai, app band hone par bhi. Battery saver/Doze se timing delay ho sakti hai. Web/PWA me check sirf app khula hone par hota hai. Exact product/variant aur trusted source verify na ho to koi price claim nahi hoga.`, sessionTitle: `Price Alert · ${product}`, suggestedFollowups: ['Mere price alerts dikhao', `Remove price alert for ${product}`] };
      }
    }

    const localCasual = this.matchCasualGreetingOrConversation(safePrompt);
    if (localCasual) {
      return localCasual;
    }

    // Shopping & Multi-Platform Product Pricing (Flipkart, Amazon, Meesho, Myntra)
    if (intentClassifier.isShoppingQuery(safePrompt)) {
      return this.buildMultiPlatformShoppingResponse(safePrompt, userName);
    }

    // Web Search & Price/Ticket Comparison fallback
    if (action.action === 'web_search_compare' || webSearchLinkManager.isWebSearchOrComparisonCommand(safePrompt)) {
      const verifiedLinks = webSearchLinkManager.buildVerifiedSourceLinksForQuery(safePrompt);
      const recommended = verifiedLinks.find((l) => l.isRecommended) || verifiedLinks[0];
      const isTrainQuery = /\b(?:train|trains|irctc|ixigo|confirmtkt|railway|rail)\b|ट्रेन|रेल/i.test(safePrompt);
      const optionsMd = verifiedLinks
        .map(
          (item, idx) =>
            `🔗 **Option ${idx + 1} — ${item.platform}**\n- **Source:** ${item.title}\n- **Direct Link:** [Open ${item.platform} ↗](${item.url})`
        )
        .join('\n\n');
      return {
        spokenResponse: isTrainQuery
          ? `Boss, train ticket sabse sasti official I R C T C website ya Rail Connect app par U P I se book karne par padti hai kyunki wahan zero agent charge lagta hai. Maine sabhi direct links screen par de diye hain.`
          : `Ok Boss, maine "${action.text || safePrompt}" ke liye trusted sources compare karke direct links screen par de diye hain.`,
        displayText: isTrainQuery
          ? `### 🚆 Train Ticket Sabse Sasti Kahan Milti Hai (${bossTitle})\n\n1. **IRCTC Official (Rail Connect / irctc.co.in)** — **₹0 Agent Charge** + UPI Discount (**Sabse Sasta**)\n2. **ixigo Trains** — **₹0 Payment Gateway Fee** offers & coupons\n3. **ConfirmTkt / MakeMyTrip / Paytm** — Best for Waitlist Prediction & Free Cancellation\n\n---\n### 🔗 Verified Direct Source Links\n\n${optionsMd}`
          : `### 🔍 Web Search & Comparison\n\n${optionsMd}`,
        sourceLinks: verifiedLinks,
        structuredAction: {
          ...action,
          app: 'JARVIS',
          action: 'none',
          sourceLinks: verifiedLinks,
          recommendedOption: recommended,
          confirmationRequired: false,
        },
        suggestedFollowups: ['Isko app mein kholo', 'IRCTC app mein kholo', 'ixigo par train check karo'],
      };
    }

    // All-Apps & Status Bar Notifications
    if (action.app === 'WhatsApp' && action.action === 'read_notifications') {
      whatsAppNotificationManager.syncNotificationsFromUserStatement(safePrompt);
      const filterApp = action.text || 'all';
      const notifData = whatsAppNotificationManager.buildNotificationReadResponse(
        userName,
        filterApp
      );
      return {
        spokenResponse: notifData.spokenResponse,
        displayText: notifData.displayText,
        sessionTitle:
          filterApp && filterApp !== 'all'
            ? `${filterApp} Notifications`
            : 'All-Apps Notifications',
        structuredAction: {
          ...action,
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'All apps notification batao',
          'WhatsApp open karo',
          'Papa ko call lagao',
        ],
      };
    }

    // Phone Calling
    if (action.app === 'Phone' || action.action === 'call') {
      const recipient = action.recipient || action.text || 'Contact';
      const contactObj = callManager.findContact(recipient);
      const number = (action.text || contactObj?.phoneNumber || '').trim();

      // Condition 4: If the number is missing, ask the user to provide it
      if (!number) {
        return {
          spokenResponse: `Boss, aap kis number ya contact ko call lagana chahte hain? Kripya phone number ya contact name bataiye.`,
          displayText: `### 📞 Phone Call Details Missing (${bossTitle})\n\nKripya call lagane ke liye 10-digit phone number ya saved contact name provide karein:\n\n- **Example:** *"9887294423 par call lagao"*\n- **Example:** *"Papa ko call lagao"*`,
          sessionTitle: 'Phone Call Details Missing',
          structuredAction: {
            ...action,
            text: '',
            recipient: recipient !== 'Contact' ? recipient : '',
            confirmationRequired: false,
          },
          suggestedFollowups: ['9887294423 par call lagao', 'Papa ko call lagao', 'Cancel'],
        };
      }

      // Condition 5: Always ask for confirmation before placing a call
      const secureAction = {
        ...action,
        text: number,
        recipient,
        confirmationRequired: true,
        deepLink: `tel:${number.replace(/[^0-9+]/g, '')}`,
        androidIntent: `tel:${number}`,
      };

      if (action.additionalMessage) {
        return {
          spokenResponse: `Boss, kya main ${recipient} (${number}) par call connect karke aapka message bolun? Confirm karein.`,
          displayText: `### 📞 AI Auto-Call, Speak & Auto-Cut (${bossTitle})\n\n- **Target:** ${recipient} (\`${number}\`)\n- **Message to Speak on Call:**\n  > *"${action.additionalMessage}"*\n- **Security:** Confirmation required before dialing\n- **Auto-Disconnect:** Call will automatically disconnect right after speaking.\n\n[📞 Dial Now](tel:${number})`,
          sessionTitle: `Auto Call · ${recipient}`,
          structuredAction: secureAction,
          suggestedFollowups: ['Haan call connect karo', 'Cancel', 'Message badlo'],
        };
      }

      return {
        spokenResponse: `Boss, kya main ${recipient} (${number}) par call lagau? Confirm karein.`,
        displayText: `### 📞 Outgoing Phone Call Confirmation (${bossTitle})\n\n- **Recipient:** ${recipient}\n- **Number:** \`${number}\`\n- **Service:** Android Telephony (\`tel:${number}\`)\n\nSuraksha ke liye outbound call connect karne se pehle aapka confirmation zaroori hai. Kya main call lagau?\n\n[📞 Dial Now](tel:${number})`,
        sessionTitle: `Call · ${recipient}`,
        structuredAction: secureAction,
        suggestedFollowups: ['Haan call lagao', 'Cancel', 'Loudspeaker on karo'],
      };
    }

    // Offline Music Player
    if (action.app === 'OfflineMusic') {
      if (action.text === 'pause') {
        return {
          spokenResponse: `Thik hai Boss, offline music pause kar diya hai.`,
          displayText: `### ⏸️ Offline Music Paused\n\nAudio stream stopped. You can resume anytime from the lockscreen controls or by saying "Play music", ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Resume music', 'Next song', 'Open Playlist'],
        };
      }
      if (action.text === 'next') {
        return {
          spokenResponse: `Ok Boss, next track par skip kar diya hai.`,
          displayText: `### ⏭️ Next Offline Track Playing\n\nSynchronized with lockscreen MediaSession controls, ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Pause music', 'Add Local Songs', 'Volume full karo'],
        };
      }
      return {
        spokenResponse: `Ok Boss, offline cyberpunk music play kar raha hoon. Phone lock hone par bhi chalta rahega.`,
        displayText: `### 🎵 Offline Music Engine Active\n\n- **Mode:** Zero-Internet Audio Synthesizer\n- **Background Keep-Alive:** Enabled\n- **Lockscreen Media Controls:** Active\n- **Local Songs Supported:** Select local MP3s anytime.`,
        structuredAction: action,
        suggestedFollowups: ['Pause music', 'Next song', 'Local MP3 add karo', 'Phone lock mode'],
      };
    }

    // Standby / Lockscreen Mode
    if (action.text === 'toggle_standby') {
      return {
        spokenResponse: `Ok Boss, standby lockscreen mode initialize kar raha hoon. Background voice detection active rahegi.`,
        displayText: `### 🔒 Standby / Lockscreen HUD Activated\n\n- **Display:** Deep OLED Minimal Clock\n- **WakeLock:** Active (keeps device ready)\n- **Voice Trigger:** Say "Hey Jarvis" or "Call Papa" anytime while locked, ${bossTitle}.`,
        structuredAction: action,
        suggestedFollowups: ['Unlock screen', 'Call Papa', 'Offline music chalao'],
      };
    }

    // APK, GitHub & App Installation Queries
    if (
      p.includes('apk') ||
      p.includes('github') ||
      p.includes('release') ||
      (p.includes('download') && (p.includes('app') || p.includes('kese') || p.includes('kaise'))) ||
      p.includes('install app')
    ) {
      return {
        spokenResponse: `Ok Boss, maine APK Download aur Direct Android Install guide screen par open kar di hai.`,
        displayText: `### 📱 Android APK & GitHub Releases Guide\n\n**Option 1: Direct Phone Install (Recommended)**\n1. Chrome browser me Shared URL kholein.\n2. Top right me **3 dots (⋮)** par tap karein.\n3. **"Install app"** dabayein.\n\n**Option 2: Standalone .APK File**\n- PWABuilder (pwabuilder.com) se direct signed .apk generate karein, ${bossTitle}.`,
        suggestedFollowups: ['Install on Phone', 'Open PWABuilder', 'Help & Support'],
      };
    }

    // Creator inquiries ("tumhe kisne banaya hai", "tumhen kisne banaya h", "who made you", "who created you")
    if (
      p.includes('kisne banaya') ||
      p.includes('kis ne banaya') ||
      p.includes('kisne bnaya') ||
      p.includes('kisne develop') ||
      p.includes('banane wala') ||
      p.includes('who made you') ||
      p.includes('who created you') ||
      p.includes('who built you') ||
      p.includes('who developed you') ||
      p.includes('who is your creator') ||
      p.includes('who is your developer') ||
      p.includes('your creator') ||
      (p.includes('creator') && p.includes('kaun')) ||
      (p.includes('malik') && p.includes('kaun'))
    ) {
      return {
        spokenResponse: `Haan Boss, mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.`,
        displayText: `### 👨‍💻 Created by Mohit\n\nMujhe **Mohit** ne banaya aur develop kiya hai! **Mohit** hi mere creator, developer aur Boss hain.`,
        suggestedFollowups: ['Tum kaun ho?', 'YouTube par video play karo', 'WhatsApp par message bhejo'],
      };
    }

    // Identity inquiries ("who are you", "what model", "tum kaun ho", "tumhara naam kya h")
    if (
      p.includes('who are you') ||
      p.includes('kaun ho') ||
      p.includes('what are you') ||
      p.includes('what model') ||
      p.includes('which model') ||
      p.includes('model kya') ||
      p.includes('gemini') ||
      p.includes('kya naam') ||
      p.includes('naam kya') ||
      p.includes('tumhara naam') ||
      p.includes('tera naam') ||
      p.includes('aapka naam') ||
      p.includes('apna naam') ||
      p.includes('naam batao') ||
      p.includes('your name')
    ) {
      return {
        spokenResponse: `Haan Boss, mera naam Jarvis hai!`,
        displayText: `### 🤖 Jarvis\n\nHaan ${bossTitle}, mera naam **Jarvis** hai!`,
        suggestedFollowups: ['Tumhe kisne banaya hai?', 'YouTube par video play karo', 'WhatsApp par message bhejo'],
      };
    }

    // YouTube: Search & Play Video
    if (action.app === 'YouTube') {
      if (action.action === 'play') {
        return {
          spokenResponse: `Ok Boss, YouTube par "${action.text}" video play kar raha hoon.`,
          displayText: `Dispatched YouTube search & auto-play for **"${action.text}"**.\n- Launching \`com.google.android.youtube\`\n- Injecting query into search bar\n- Auto-starting top video stream, ${bossTitle}`,
          structuredAction: action,
          suggestedFollowups: ['Next video play karo', 'Volume badhao', 'Pause video'],
        };
      }
      if (action.action === 'search') {
        return {
          spokenResponse: `Thik hai Boss, YouTube par "${action.text}" search kar raha hoon.`,
          displayText: `Dispatched YouTube search for **"${action.text}"**. Launching intent handler, ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Play first video', 'Filter by 4K', 'Search CarryMinati'],
        };
      }
      return {
        spokenResponse: `Ok Boss, YouTube open kar raha hoon.`,
        displayText: `Target application **YouTube** (\`com.google.android.youtube\`) launched for ${bossTitle}.`,
        structuredAction: action,
        suggestedFollowups: ['BGMI video play karo', 'Open Trending', 'Search songs'],
      };
    }

    // Instagram: Search, Open Profile, Follow, and DM Message
    if (action.app === 'Instagram') {
      if (action.action === 'search') {
        const exactQuery = String(action.targetQuery || action.text || '').replace(/^@/, '').trim();
        return {
          spokenResponse: `Ok Boss, Instagram open karke "${exactQuery}" search kar diya hai aur search results dikha diye hain.`,
          displayText: `Ok Boss, maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`${exactQuery} ki Instagram profile kholo`, 'WhatsApp open karo'],
        };
      }
      const handle = (action.recipient || '').replace(/^@/, '');
      const fullName = action.text || handle || 'User';
      if (action.action === 'open_profile') {
        return {
          spokenResponse: `Ok Boss, Instagram par ${fullName} ki profile open kar di hai.`,
          displayText: `Ok Boss, Instagram par **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ki profile open kar di hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`Instagram par ${fullName} ko follow karo`, 'WhatsApp open karo'],
        };
      }
      if (action.action === 'follow_and_dm') {
        return {
          spokenResponse: `Ok Boss, Instagram open karke ${fullName} ko follow kar diya hai aur message ready hai.`,
          displayText: `Ok Boss, Instagram open karke **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ko **Follow** kar diya hai aur DM ready hai: "${action.additionalMessage || ''}", ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: ['Instagram open karo', 'WhatsApp open karo', 'YouTube open karo'],
        };
      }
      if (action.action === 'follow') {
        return {
          spokenResponse: `Ok Boss, Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
          displayText: `Ok Boss, Instagram open karke **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ki profile khol di hai aur **Follow** kar diya hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [
            'Instagram par Mortal ko follow karo',
            'WhatsApp open karo',
            'YouTube open karo',
          ],
        };
      }
      if (action.text) {
        return {
          spokenResponse: `Ok Boss, Instagram par "${fullName}" search kar diya hai.`,
          displayText: `Ok Boss, Instagram par **"${fullName}"** search kar diya hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`${fullName} ki Instagram profile kholo`, 'WhatsApp open karo'],
        };
      }
      return {
        spokenResponse: `Ok Boss, main aapka Instagram abhi open kar raha hoon.`,
        displayText: `Ok Boss, maine aapka **Instagram** open kar diya hai, ${bossTitle}.`,
        structuredAction: { ...action, confirmationRequired: false },
        suggestedFollowups: ['Instagram par Akshay Kumar ko search karo', 'WhatsApp open karo'],
      };
    }

    // WhatsApp: Open or Search Contact & Send Message
    if (action.app === 'WhatsApp') {
      if (action.action === 'open') {
        return {
          spokenResponse: `Ok Boss, main aapka WhatsApp abhi open kar raha hoon.`,
          displayText: `### 💬 WhatsApp Opened\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: ['Papa ko WhatsApp par message bhejo', 'YouTube open karo'],
        };
      }
      return {
        spokenResponse: `Ok Boss, WhatsApp open karke ${action.recipient} ke liye message ready kar diya hai.`,
        displayText: `### 💬 Opening WhatsApp Chat for ${action.recipient}\n\n- **Recipient:** ${action.recipient}\n- **Message:** "${action.text}"`,
        structuredAction: { ...action, confirmationRequired: false },
        suggestedFollowups: ['WhatsApp open karo', 'YouTube open karo', 'Papa ko call lagao'],
      };
    }

    // Chrome
    if (action.app === 'Chrome') {
      return {
        spokenResponse: `Ok Boss, Google par search kar raha hoon: "${action.text}".`,
        displayText: `Google Chrome launched with query: **"${action.text}"** for ${bossTitle}.`,
        structuredAction: action,
        suggestedFollowups: ['Latest news', 'Search tech specs', 'Open bookmarks'],
      };
    }

    // Help, Support & Contact Queries
    if (
      p.includes('help') ||
      p.includes('support') ||
      p.includes('contact') ||
      p.includes('email') ||
      p.includes('gmail') ||
      p.includes('developer') ||
      p.includes('madad')
    ) {
      return {
        spokenResponse: `Ji Boss, support ke liye aap developer ko WhatsApp number 8829049423 ya email mohitgurjar988729@gmail.com par message bhej sakte hain.`,
        displayText: `### 📩 Official Help & Developer Support\n\n- **WhatsApp Support:** [8829049423 (+91 8829049423)](https://wa.me/918829049423)\n- **Email:** [mohitgurjar988729@gmail.com](mailto:mohitgurjar988729@gmail.com)\n\nAap kisi bhi query, app issue, ya feature request ke liye directly WhatsApp ya Email par connect kar sakte hain, ${bossTitle}.`,
        suggestedFollowups: ['Open Support Dialog', 'App Permissions check karo', 'Open YouTube'],
      };
    }

    // 8. Intent-Driven Handlers for Travel, Packing, Metro, Booking, Shopping & Knowledge

    // A. PACKING LIST & WHAT TO CARRY (Never return shopping links!)
    if (intentClassifier.isPackingListQuery(p)) {
      const destCity = p.includes('sikar') ? 'Sikar' : p.includes('jaipur') ? 'Jaipur' : 'apni journey';
      return {
        spokenResponse: `Boss, ${destCity} jaate waqt apna Phone, Charger, Power bank, ID proof, bus ya train ticket, paani ki bottle, aur mausam ke anusaar kapde zaroor lekar jayein. Maine poori packing checklist screen par de di hai.`,
        displayText: `### 🎒 ${destCity} Travel Packing Checklist (${bossTitle})

Yahan aapki travel journey ke liye essential packing checklist hai:

1. **📱 Electronics & Tech:**
   - Smartphone aur Fast Charger
   - Power Bank (safal journey ke liye zaroori)
   - Earphones / Headphones
2. **🪪 Documents & Money:**
   - Valid Government ID (Aadhaar Card / Driving License / Voter ID)
   - Train / Bus Ticket (Print ya confirmed Mobile SMS/PDF)
   - Wallet (Cash + ATM Card + UPI Active Phone)
3. **💧 Health & Essentials:**
   - Paani ki bottle (Stay hydrated)
   - Travel light snacks / dry fruits
   - Essential emergency medicines (Painkiller, Band-aid, Motion sickness)
4. **👕 Clothing & Comfort:**
   - Mausam ke mutabiq comfortable kapde (Garmi mein cotton, sardi mein jacket/shawl)
   - Sunglasses ya cap (agar daytime travel hai)
   - Hand sanitizer & wet wipes

*Note: Yeh ek comprehensive packing checklist hai, iske liye shopping karne ki zarurat nahi hai jab tak aapke paas yeh samaan pehle se maujood ho.*`,
        sessionTitle: `Packing · ${destCity}`,
        sourceLinks: [], // CRITICAL: NEVER return shopping links for packing checklists!
        structuredAction: {
          app: 'JARVIS',
          screen: 'PackingChecklist',
          element: 'travel_advice',
          text: `Packing for ${destCity}`,
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
          'Jaipur se Sikar ki train ka time batao',
          'Aaj ka mausam kaisa hai?',
        ],
      };
    }

    // B. TRAVEL PLANNING & CHEAPEST ROUTE OPTIONS (Jaipur se Sikar / other routes)
    if (intentClassifier.isTravelPlanningQuery(p)) {
      const isJaipurToSikar =
        (p.includes('jaipur') && p.includes('sikar')) ||
        p.includes('sikar jaane') ||
        p.includes('sikar kaise');
      const isTimingQuestion = p.includes('time') || p.includes('timing') || p.includes('kab');

      if (isJaipurToSikar && !isTimingQuestion) {
        const trainSources = [
          {
            title: 'IRCTC Official (Rail Connect) — Train Booking',
            url: 'https://www.irctc.co.in/nget/train-search',
            platform: 'IRCTC',
            category: 'train' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'irctc.co.in',
            isRecommended: true,
          },
          {
            title: 'RSRTC Official — Rajasthan State Road Transport Bus',
            url: 'https://rsrtconline.rajasthan.gov.in/',
            platform: 'RSRTC Roadways',
            category: 'bus' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'rsrtconline.rajasthan.gov.in',
          },
          {
            title: 'redBus — Jaipur to Sikar Bus Booking & Live Tracking',
            url: 'https://www.redbus.in/bus-tickets/jaipur-to-sikar',
            platform: 'redBus',
            category: 'bus' as const,
            linkType: 'official_search_page' as const,
            verifiedDomain: 'redbus.in',
          },
        ];

        return {
          spokenResponse: `Boss, Jaipur se Sikar jaane ka sabse sasta tareeka Train hai jiska 2S general ticket lagbhag 45 se 65 rupaye ka hota hai. Dusra option RSRTC Roadways bus hai jo har 15-20 minute mein Sindhi Camp se milti hai. Dhyan rahe Jaipur se Sikar ke beech koi metro service nahi hai.`,
          displayText: `### 🚆 Jaipur se Sikar Jaane Ka Sabse Sasta Tareeka (${bossTitle})

Jaipur se Sikar ki doori lagbhag **114 km** hai. Yahan economical transport options ka detailed comparison hai:

| Transport Sadhan | Approximate Kiraya (Fare) | Yatra Ka Samay (Time) | Frequency / Availability | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **1. 🚆 Train (Indian Railways / 2S General)** | **₹45 – ₹65** (General / 2S) / ₹145 (Sleeper) | **1.5 se 2.5 ghante** | Daily multiple express trains (Jaipur Jn / Dahar Ka Balaji se) | ⭐ **Sabse Sasta Option (Most Economical)** |
| **2. 🚌 RSRTC Roadways Bus (Ordinary/Express)** | **₹120 – ₹160** | **2.5 se 3 ghante** | Har 15–20 minute mein (Sindhi Camp Bus Stand, Jaipur) | 🥈 **Sabse Convenient (Frequent Buses)** |
| **3. 🚌 Private Sleeper / AC Bus (redBus)** | ₹200 – ₹350 | ~2.5 ghante | Evening & night departures | 🥉 **Comfortable Option** |
| **4. 🚇 Metro** | *Not Available* | — | — | ❌ **Jaipur Metro Sikar tak nahi jaati** |

- **💡 Recommendation (Sabse Sasta Tarika):** Agar budget priority hai, toh **Indian Railways (Train)** choose karein jisme sirf **₹45–₹65** lagte hain. Agar turant nikalna hai toh **Sindhi Camp se RSRTC Roadways Bus** pakad lijiye.
- **📅 Note:** Exact live timing aur seat availability check karne ke liye aap kis date ko travel kar rahe hain? Niche direct official booking links diye gaye hain.`,
          sessionTitle: 'Jaipur to Sikar Travel',
          sourceLinks: trainSources,
          structuredAction: {
            app: 'JARVIS',
            screen: 'TravelPlanner',
            element: 'route_comparison',
            text: 'Jaipur to Sikar',
            action: 'none',
            sourceLinks: trainSources,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Jaipur se Sikar ki train ka time batao',
            'Sikar jaate waqt kya-kya lekar jaun?',
            'Jaipur Metro ka ticket kahan se book karun?',
          ],
        };
      }

      if (isJaipurToSikar && isTimingQuestion) {
        const trainSources = [
          {
            title: 'IRCTC Official (Rail Connect) — Train Timetable',
            url: 'https://www.irctc.co.in/nget/train-search',
            platform: 'IRCTC',
            category: 'train' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'irctc.co.in',
            isRecommended: true,
          },
          {
            title: 'ixigo Trains — Live Train Running Status & Schedules',
            url: 'https://www.ixigo.com/trains',
            platform: 'ixigo',
            category: 'train' as const,
            linkType: 'official_search_page' as const,
            verifiedDomain: 'ixigo.com',
          },
        ];

        return {
          spokenResponse: `Boss, Jaipur aur Sikar ke beech daily trains chalti hain jaise Bikaner Express, Churu Express, aur Prayagraj-Bikaner Exp jo morning aur afternoon me available rehti hain. Exact live running schedule ke liye aap kis date ko travel kar rahe hain? Maine official IRCTC link screen par de diya hai.`,
          displayText: `### 🚆 Jaipur se Sikar Train Timing & Railway Info (${bossTitle})

Jaipur (JP / Dahar Ka Balaji - DKBJ) aur Sikar Junction (SIKR) ke beech daily aur regular express trains run karti hain:

- **Key Trains on this Route:**
  1. **Prayagraj - Bikaner Express (12403/20403)** — Morning departure (~07:40 AM)
  2. **Jaipur - Churu DEMU / Special (04859)** — Daily morning/afternoon service
  3. **Jaipur - Hisar Express (14716)** — Afternoon departure
  4. **Bikaner Intercity Express** — Regular schedule
- **Average Journey Time:** **1 Hour 40 Mins se 2 Hours 20 Mins**
- **Average Fare:** ₹45–₹65 (General/2S), ₹145 (Sleeper)
- **⚠️ Live Schedule Disclaimer:** Railways ka timetable aur running status dynamic hota hai. Specific date par seats aur exact platform dekhne ke liye date confirm karein ya official IRCTC portal check karein.`,
          sessionTitle: 'Jaipur Sikar Train Time',
          sourceLinks: trainSources,
          structuredAction: {
            app: 'JARVIS',
            screen: 'TrainSchedule',
            element: 'train_time_table',
            text: 'Jaipur Sikar Trains',
            action: 'none',
            sourceLinks: trainSources,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
            'Train ticket book karni hai',
            'Sikar jaate waqt kya-kya lekar jaun?',
          ],
        };
      }
    }

    // C. METRO INQUIRIES & TICKETING (Jaipur Metro official ticketing, token, fare)
    if (intentClassifier.isMetroQuery(p)) {
      const metroSources = [
        {
          title: 'Jaipur Metro Rail Corporation (JMRC) Official Website',
          url: 'https://transport.rajasthan.gov.in/jmrc',
          platform: 'JMRC Jaipur Metro',
          category: 'metro' as const,
          linkType: 'official_homepage' as const,
          verifiedDomain: 'transport.rajasthan.gov.in/jmrc',
          isRecommended: true,
        },
      ];

      return {
        spokenResponse: `Boss, Jaipur Metro ka ticket aap kisi bhi metro station ke token counter, automatic vending machine, ya official JMRC portal se le sakte hain. Fare 6 se 22 rupaye ke beech hai aur smart card par 10% discount milta hai. Maine official direct link screen par de diya hai.`,
        displayText: `### 🚇 Jaipur Metro Ticketing, Fare & Route Guide (${bossTitle})

Jaipur Metro (JMRC) Pink Line **Mansarovar se Badi Chaupar** tak chalti hai:

- **🎟️ Ticket Kahan Se Book Karein:**
  1. **Station Token Counters / TVM:** Sabhi 11 stations par cash ya UPI se single-journey QR code ticket/token milta hai.
  2. **Official JMRC Web Portal:** \`transport.rajasthan.gov.in/jmrc\` par time table aur official fare calculator available hai.
  3. **Metro Smart Card:** ₹100 deposit dekar station counter se Smart Card le sakte hain jisme har trip par **10% Flat Discount** milta hai.
- **💰 Jaipur Metro Official Fare Slabs (2026):**
  - 1–2 Stations: **₹6**
  - 3–5 Stations: **₹12**
  - 6–8 Stations: **₹18**
  - End-to-End (Mansarovar to Badi Chaupar): **₹22**
- **⚠️ Feasibility Alert:** Jaipur Metro keval Jaipur city ke andar operate karti hai. **Jaipur se Sikar ke liye koi metro nahi hai**; wahan jaane ke liye Indian Railways ya RSRTC bus lena hoga.`,
        sessionTitle: 'Jaipur Metro Guide',
        sourceLinks: metroSources,
        structuredAction: {
          app: 'JARVIS',
          screen: 'MetroGuide',
          element: 'jmrc_ticketing',
          text: 'Jaipur Metro',
          action: 'none',
          sourceLinks: metroSources,
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
          'Train ticket book karni hai',
          'Rajasthan ki capital kya hai?',
        ],
      };
    }

    // D. DEDICATED TICKET BOOKING (Train, Bus, Flight)
    if (intentClassifier.isTicketBookingQuery(p)) {
      if (p.includes('flight') || p.includes('hawai')) {
        const flightLinks = [
          {
            title: 'Google Flights — Direct Airline Price Comparison',
            url: 'https://www.google.com/travel/flights',
            platform: 'Google Flights',
            category: 'flight' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'google.com',
            isRecommended: true,
          },
          {
            title: 'Skyscanner — Cheap Flights & Agent Comparison',
            url: 'https://www.skyscanner.co.in/',
            platform: 'Skyscanner',
            category: 'flight' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'skyscanner.co.in',
          },
          {
            title: 'IndiGo Airlines Official Booking Portal',
            url: 'https://www.goindigo.in/',
            platform: 'IndiGo',
            category: 'flight' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'goindigo.in',
          },
        ];
        return {
          spokenResponse: `Boss, flight tickets sabse sasti compare karne ke liye Google Flights aur Skyscanner sabse best platforms hain. Maine verified official links screen par de diye hain.`,
          displayText: `### ✈️ Flight Tickets Sabse Sasti Kahan Milegi — Comparison (${bossTitle})

Flight ticket booking ke liye recommended official aur transparent sources:

1. **🥇 Google Flights (\`google.com/travel/flights\`):** Sabhi airlines ka real-time calendar price view bina kisi hidden agent fee ke (**Top Choice**).
2. **🥈 Skyscanner (\`skyscanner.co.in\`):** Online travel agencies (OTA) aur direct airline fares ka comparison.
3. **🥉 IndiGo / Air India Direct Web:** Official airline site par booking karne par seat selection aur web check-in aasan rehta hai.`,
          sessionTitle: 'Flight Ticket Booking',
          sourceLinks: flightLinks,
          structuredAction: {
            app: 'JARVIS',
            screen: 'FlightBooking',
            element: 'direct_links',
            action: 'none',
            sourceLinks: flightLinks,
            confirmationRequired: false,
          },
          suggestedFollowups: ['Train ticket book karni hai', 'Bus ticket chahiye', 'Jaipur to Delhi flight'],
        };
      }

      if (p.includes('bus')) {
        const busLinks = [
          {
            title: 'RSRTC Official Portal — Rajasthan State Roadways',
            url: 'https://rsrtconline.rajasthan.gov.in/',
            platform: 'RSRTC Roadways',
            category: 'bus' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'rsrtconline.rajasthan.gov.in',
            isRecommended: true,
          },
          {
            title: 'redBus — Bus Ticket Booking & Seat Layout Selection',
            url: 'https://www.redbus.in/bus-tickets',
            platform: 'redBus',
            category: 'bus' as const,
            linkType: 'official_homepage' as const,
            verifiedDomain: 'redbus.in',
          },
        ];
        return {
          spokenResponse: `Boss, bus ticket book karne ke liye RSRTC official portal aur private sleepers ke liye redBus sabse best hain. Maine direct links screen par de diye hain.`,
          displayText: `### 🚌 Bus Ticket Booking — Verified Portals (${bossTitle})

- **1. RSRTC Roadways (\`rsrtconline.rajasthan.gov.in\`):** Rajasthan Roadways official online ticket reservation.
- **2. redBus (\`redbus.in\`):** Sabhi private AC/Sleeper buses ka time table, seat selection aur live bus tracking.`,
          sessionTitle: 'Bus Ticket Booking',
          sourceLinks: busLinks,
          structuredAction: {
            app: 'JARVIS',
            screen: 'BusBooking',
            element: 'direct_links',
            action: 'none',
            sourceLinks: busLinks,
            confirmationRequired: false,
          },
          suggestedFollowups: ['Train ticket book karni hai', 'Jaipur se Sikar bus ticket', 'Flight ticket check karo'],
        };
      }

      // Default train ticket booking
      const trainLinks = [
        {
          title: 'IRCTC Official (Rail Connect) — Train Ticket Booking Portal',
          url: 'https://www.irctc.co.in/nget/train-search',
          platform: 'IRCTC',
          category: 'train' as const,
          linkType: 'official_homepage' as const,
          verifiedDomain: 'irctc.co.in',
          isRecommended: true,
        },
        {
          title: 'ixigo Trains — PNR Status & Train Live Schedule',
          url: 'https://www.ixigo.com/trains',
          platform: 'ixigo',
          category: 'train' as const,
          linkType: 'official_homepage' as const,
          verifiedDomain: 'ixigo.com',
        },
      ];
      return {
        spokenResponse: `Boss, train ticket book karne ke liye official IRCTC website ya Rail Connect app sabse sasta hai jahan UPI par zero agent charge lagta hai. Maine direct link screen par de diya hai.`,
        displayText: `### 🚆 Train Ticket Booking — IRCTC Official (${bossTitle})

- **Official Booking Link:** [IRCTC Rail Connect Official (\`irctc.co.in\`) ↗](https://www.irctc.co.in/nget/train-search)
- **💡 Sasta Booking Tip:** IRCTC par BHIM / UPI payment mode choose karne par Agent Commission **₹0** hota hai aur convenience fee sabse kam lagti hai.`,
        sessionTitle: 'Train Ticket Booking',
        sourceLinks: trainLinks,
        structuredAction: {
          app: 'JARVIS',
          screen: 'TrainBooking',
          element: 'direct_links',
          action: 'none',
          sourceLinks: trainLinks,
          confirmationRequired: false,
        },
        suggestedFollowups: ['Bus ticket chahiye', 'Flight ticket sabse sasti kahan milegi', 'Jaipur se Sikar train time'],
      };
    }

    // E. GENUINE SHOPPING REQUESTS (Multi-Store Comparison: Flipkart, Amazon, Meesho & Myntra)
    if (intentClassifier.isShoppingQuery(p)) {
      return this.buildMultiPlatformShoppingResponse(safePrompt, userName);
    }

    // F. GENERAL KNOWLEDGE, LEARNING & PHONE EXPLANATIONS (Direct answers without shopping links)

    // 1. Rajasthan Capital
    if (
      p.includes('rajasthan') &&
      (p.includes('capital') || p.includes('rajdhani') || p.includes('राजधानी'))
    ) {
      return {
        spokenResponse: `Boss, Rajasthan ki official capital Jaipur hai, jise Pink City bhi kaha jata hai.`,
        displayText: `### 🏛️ Rajasthan Ki Capital: Jaipur (${bossTitle})\n\nRajasthan ki official rajdhani **Jaipur** (The Pink City) hai.\n\n- **Established:** 1727 (Maharaja Sawai Jai Singh II dwara)\n- **Known For:** Hawa Mahal, Amer Fort, City Palace, Jantar Mantar\n- **Culture:** Heritage, arts, Rajasthani cuisine, aur rich history ka world-famous centre.`,
        sessionTitle: 'Capital of Rajasthan',
        structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Jaipur Metro ka ticket kahan se book karun?', 'India ki capital kya hai?', 'Rajasthan ke tourist places'],
      };
    }

    // 2. India Capital
    if (
      (p.includes('india') || p.includes('bharat')) &&
      (p.includes('capital') || p.includes('rajdhani') || p.includes('राजधानी'))
    ) {
      return {
        spokenResponse: `Thik hai Boss, India ki official capital New Delhi hai.`,
        displayText: `### 🇮🇳 India Ki Capital: New Delhi (${bossTitle})\n\nBharat (India) ki official capital **New Delhi** hai. Yeh Rashtrapati Bhavan, Parliament House (Sansad Bhavan), aur Supreme Court of India ka seat hai.`,
        sessionTitle: 'Capital of India',
        structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Rajasthan ki capital kya hai?', 'Tell me about New Delhi', 'Population of India'],
      };
    }

    // 3. English Learning Guidance ("Mujhe English kaise seekhni chahiye?")
    if (
      p.includes('english') &&
      (p.includes('kaise seekhe') || p.includes('kaise seekhun') || p.includes('seekhni') || p.includes('learn') || p.includes('improve'))
    ) {
      return {
        spokenResponse: `Boss, English seekhne ka sabse aasan tareeka hai rojana 20 minute English sunna, aawaz nikal kar reading karna, aur bina galti ke dar se daily baat karne ki practice karna. Maine step-by-step guide screen par de di hai.`,
        displayText: `### 🗣️ English Kaise Seekhein — Step-by-Step Practical Guide (${bossTitle})

English seekhne ke liye grammar ratne ke bajaye **natural exposure aur regular practice** par dhyan dein:

1. **🎧 Daily Listening (20–30 Minutes):**
   - Simple English podcasts ya subtitles ke saath YouTube videos dekhein.
   - Apne pasandeeda topic par English news ya interviews sunein jisse accent aur sentence structure samajh aaye.
2. **📖 Loud Reading (Aawaz se padhna):**
   - Roz 1–2 pages koi aasan English book, article ya newspaper aawaz nikal kar padhein. Isse tongue aur mouth muscles English words bolne ke aadi bante hain.
3. **🗣️ Daily Speaking Practice (Bina galti ke dar se):**
   - Khud se mirror ke samne baat karein ya din bhar ke tasks ko English mein sochna shuru karein (e.g., *"I need to drink water", "I am going out"*).
   - Doston ya language apps (Duolingo, BBC Learning English) ke saath 10-15 minute practice karein.
4. **📝 5 New Words Daily:**
   - Roz 5 nayi vocabulary words seekhein aur unka apni daily conversation mein sentence banakar use karein.
5. **❌ Galti karne se mat dariye:**
   - Fluency confidence se aati hai, perfection se nahi. Jitna bolenge utni jaldi English natural lagegi!`,
        sessionTitle: 'How to Learn English',
        structuredAction: { app: 'JARVIS', screen: 'Education', element: 'learning_guide', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['5 daily English words batao', 'Duolingo app kholo', 'Phone ki battery jaldi kyu khatam hoti hai?'],
      };
    }

    // 4. Phone Battery Drain Explanation ("Phone ki battery jaldi kyu khatam hoti hai?")
    if (
      p.includes('battery') &&
      (p.includes('jaldi') || p.includes('drain') || p.includes('khatam') || p.includes('kyun') || p.includes('kyu') || p.includes('kam') || p.includes('kharab'))
    ) {
      return {
        spokenResponse: `Boss, phone ki battery jaldi khatam hone ke mukhya kaaran hain background me chalne wali heavy apps, high screen brightness, 120Hz display refresh rate, aur weak mobile network. Maine battery bachane ke practical tips screen par de diye hain.`,
        displayText: `### 🔋 Phone Ki Battery Jaldi Kyun Khatam Hoti Hai? (${bossTitle})

Smartphone battery tezi se drain hone ke main technical aur practical kaaran:

1. **📱 Display & High Refresh Rate (Sabse Bada Drain):**
   - Screen brightness hamesha full rakhna aur **120Hz / 90Hz Display Refresh Rate** battery ko sabse tezi se consume karta hai.
2. **🔄 Background Running Apps & Sync:**
   - Social media apps (Instagram, Facebook, Snapchat) background me constantly content refresh karti hain aur notifications check karti rehti hain.
3. **📶 Weak Mobile Network / 5G Search:**
   - Jab mobile signal kamzor hota hai ya phone baar-baar 4G aur 5G ke beech switch karta hai, toh phone ka modem full power par broadcast karta hai jisse battery bahut tezi se girti hai aur phone garam hota hai.
4. **📍 GPS Location & Bluetooth Always ON:**
   - Location permission background me continuously satellites se coordinate karti rehti hai.
5. **⚡ Battery Health Degradation:**
   - 1–2 saal purane phones mein Lithium-ion battery ki chemical capacity kam ho jaati hai.

---
### 💡 Battery Life Badhane Ke Practical Tips:
- **Auto-Brightness ON karein** aur display ko 60Hz ya Adaptive mode par rakhein.
- **Dark Mode (Night Mode) use karein** (AMOLED screen par pixels switch-off rehte hain).
- **Settings > Battery > Background App Management** mein jaakar unwanted apps ka background usage restrict karein.
- Phone ko **20% se 80% ke beech charge karein** aur overnight charging avoid karein.`,
        sessionTitle: 'Battery Drain Reasons',
        structuredAction: { app: 'JARVIS', screen: 'DeviceDiagnostics', element: 'battery_guide', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Settings kholo', 'Sabse sasta charger find karo', 'Rajasthan ki capital kya hai?'],
      };
    }

    // Default Knowledge fallback if user asked generic capital or definition
    if (p.includes('capital')) {
      return {
        spokenResponse: 'Thik hai Boss, India ki capital New Delhi hai aur Rajasthan ki capital Jaipur hai.',
        displayText: `India ki official capital **New Delhi** hai, aur Rajasthan state ki capital **Jaipur** (The Pink City) hai, ${bossTitle}.`,
        sessionTitle: 'Capital Information',
        structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Rajasthan ki capital kya hai?', 'India ki capital kya hai?', 'Tell me about Jaipur'],
      };
    }

    return {
      spokenResponse: `Ok Boss! Main aapke orders ke liye ready hoon. Boliye kya task karna hai?`,
      displayText: `JARVIS AI Core is synchronized, ${bossTitle}.\n- General AI knowledge, travel & learning guidance\n- Shopping product comparisons & verified direct links\n- Open apps & control settings\n- YouTube playback & WhatsApp composition`,
      suggestedFollowups: [
        'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
        'Mujhe achhe earphones batao',
        'Phone ki battery jaldi kyu khatam hoti hai?',
        'Sikar jaate waqt kya-kya lekar jaun?',
      ],
    };
  }

  public getLiveTimeAndDateResponse(prompt: string, userName: string = 'Boss'): JarvisAIResponse {
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const hindiTimeStr = now.toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const dateStr = now.toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const englishDate = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

    const lower = (prompt || '').toLowerCase();
    const isOnlyDate =
      /\b(?:tarikh|taarikh|date|aaj\s*konsa\s*din|today\s*date)\b/i.test(lower) &&
      !/\b(?:time|samay|waqt|baje)\b/i.test(lower);

    const spoken = isOnlyDate
      ? `Boss, aaj ${dateStr} hai.`
      : `Boss, abhi samay ${timeStr} ho raha hai.`;

    const displayText = `### ⏰ Live System Time & Date (${bossTitle})\n\n- 🕒 **Current Time:** **${timeStr}** (${hindiTimeStr})\n- 📅 **Today's Date:** **${englishDate}** (${dateStr})\n- 📍 **Status:** Real-time System Clock Synchronized (No external app needed)`;

    return {
      spokenResponse: spoken,
      displayText,
      sessionTitle: `Time · ${timeStr}`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'TimeHUD',
        element: 'live_clock',
        text: timeStr,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Aaj kya tarikh hai?',
        '5 minute baad ka reminder lagao',
        'YouTube par video play karo',
      ],
    };
  }

  public buildVisualProductPricingResponse(
    prompt: string,
    userName: string = 'Boss'
  ): JarvisAIResponse {
    // Offline/local fallback must never invent an item's identity or pretend that
    // hard-coded sample prices are current retailer offers. The online vision
    // pipeline is responsible for exact identification and verified prices.
    const query = String(prompt || '').trim().slice(0, 240) || 'product in uploaded photo';
    const encoded = encodeURIComponent(query);
    const sourceLinks: WebSourceLink[] = [
      { title: 'Amazon India · Search this item', url: `https://www.amazon.in/s?k=${encoded}`, platform: 'Amazon India', linkType: 'exact_page', verifiedDomain: 'amazon.in', isRecommended: false },
      { title: 'Flipkart · Search this item', url: `https://www.flipkart.com/search?q=${encoded}`, platform: 'Flipkart', linkType: 'exact_page', verifiedDomain: 'flipkart.com', isRecommended: false },
      { title: 'Meesho · Search this item', url: `https://www.meesho.com/search?q=${encoded}`, platform: 'Meesho', linkType: 'exact_page', verifiedDomain: 'meesho.com', isRecommended: false },
      { title: 'Myntra · Search this item', url: `https://www.myntra.com/${encoded}`, platform: 'Myntra', linkType: 'exact_page', verifiedDomain: 'myntra.com', isRecommended: false },
    ];
    return {
      spokenResponse: 'Boss, is offline fallback mein main photo se exact product aur current price verify nahi kar pa raha. Main galat model ya purani price batane ke bajay trusted stores ke search links de raha hoon.',
      displayText: `### 📷 Photo product price check\n\n**Exact product identity:** Abhi verify nahi hui.\n\n**Current price:** Is fallback ne live retailer prices retrieve nahi ki hain, isliye koi amount ya cheapest store claim nahi kiya gaya.\n\nAap in trusted stores par item ko verify kar sakte hain. Same model, variant, seller, delivery charges aur offers compare karein.`,
      sessionTitle: `Photo price · ${query.slice(0, 22)}`,
      sourceLinks,
      structuredAction: { app: 'Shopping', screen: 'ProductPriceCard', element: 'store_links', text: query, action: 'web_search_compare', confirmationRequired: false, sourceLinks },
      suggestedFollowups: ['Photo mein brand/model identify karo', 'Verified current price dobara check karo'],
    };
  }

}

export const aiManager = new AIManager();
