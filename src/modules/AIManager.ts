// Gemini / maintainer note: local command handling runs before remote Gemini requests. Preserve local/offline action paths and only claim remote actions after confirmed responses.
import {
  ChatMessage,
  CompanionPersona,
  RelationshipMode,
  ResearchMetadata,
  StructuredAction,
  WebSourceLink,
} from '../types/jarvis';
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
import { selfHealingManager } from './SelfHealingManager';
import { dynamicFeatureManager } from './DynamicFeatureManager';
import { incomingCallAssistantManager } from './IncomingCallAssistantManager';
import { actionExecutor } from './ActionExecutor';
import { liveVoiceSessionManager } from './LiveVoiceSessionManager';
import { terminalManager } from './TerminalManager';
import { voiceManager } from './VoiceManager';
import { astrologyManager } from './AstrologyManager';
import { offlineAIManager } from './OfflineAIManager';
import {
  ClassifiedClientApiError,
  ClientApiErrorType,
  classifyApiFailure,
  getApiEndpointCandidates,
  getRemoteApiOrigin,
  hasCustomApiOriginOverride,
  isAuthGateUrlOrBody,
  isNativeWebViewContext,
  isRelativeEndpointAuthoritativeResponse,
  markRemoteOriginBlocked,
  nativeHttpRequestViaBridge,
  shouldSkipBlockedRemoteOrigin,
} from '../utils/apiOrigin';

export interface JarvisAIResponse {
  spokenResponse: string;
  displayText: string;
  sessionTitle?: string;
  structuredAction?: StructuredAction;
  sourceLinks?: WebSourceLink[];
  researchMeta?: ResearchMetadata;
  suggestedFollowups?: string[];
  dynamicFeatureId?: string;
  selfHealSummary?: string[];
  userEmotion?: string;
  isError?: boolean;
  errorType?: ClientApiErrorType;
  extractedMemories?: Array<{
    content: string;
    category?: 'preference' | 'personal' | 'note' | 'contact' | 'general';
  }>;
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
    if (/\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\b/i.test(lower)) {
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
      const endpoints = getApiEndpointCandidates('/api/jarvis/summarize-title');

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

  private getSavedCompanionState(): {
    persona: CompanionPersona;
    relationshipMode: RelationshipMode;
  } {
    const profileType = voiceManager.getCurrentProfile()?.type;
    let savedPersona: CompanionPersona = profileType === 'friday' ? 'friday' : 'jarvis';
    let savedRelationship: RelationshipMode = 'friend';

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('jarvis_settings_v2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.companionRelationshipMode === 'partner') {
            savedRelationship = 'partner';
          }
          if (!profileType && String(parsed?.selectedVoiceId || '').includes('friday')) {
            savedPersona = 'friday';
          }
        }
      } catch {}
    }

    return {
      persona: savedPersona,
      relationshipMode: savedRelationship,
    };
  }

  public isRomanticPrompt(rawText: string): boolean {
    const normalized = String(rawText || '')
      .toLowerCase()
      .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
      .replace(/जर्विस|जार्विस/g, 'jarvis')
      .replace(/प्यार|मोहब्बत|इश्क़|इश्क|रोमांटिक|रोमांस/g, (m) =>
        m === 'रोमांटिक' ? 'romantic' : m === 'रोमांस' ? 'romance' : 'pyaar'
      )
      .replace(/जान|जानू|दिल\s*से/g, (m) => (m.includes('दिल') ? 'dil se' : 'jaan'))
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) return false;
    // Do not treat music/video/search/definition queries containing "romantic" or "love" as romantic chat
    if (
      /\b(?:song|songs|gaana|gana|music|video|videos|movie|film|playlist|youtube|spotify|whatsapp|meaning|define|definition|what\s+is)\b/i.test(
        normalized
      )
    ) {
      return false;
    }
    return /\b(?:i\s+love\s+you|love\s+you|i\s+love\s+(?:u|friday|jarvis)|miss\s+you|bahut\s+yaad|pyaar|pyar|mohabbat|ishq|romantic|romance|flirt|jaan|jaanu|baby|babu|shona|sweetheart|darling|girlfriend|girl\s*friend|gf|kiss|hug|cuddle|dil\s+se\s+chaht[ai]|tum\s+bahut\s+pyaari|tum\s+bahut\s+cute|pyaari\s+baat|pyaari\s+baatein|dil\s+ki\s+baat|dil\s+ki\s+baatein)\b/i.test(
      normalized
    );
  }

  public resolveCompanionContext(
    rawPrompt: string,
    explicitPersona?: CompanionPersona,
    explicitRelationship?: RelationshipMode
  ): {
    persona: CompanionPersona;
    relationshipMode: RelationshipMode;
    personaChanged: boolean;
    relationshipChanged: boolean;
    explicitSwitch: boolean;
    isRelationshipTransition: boolean;
    promptIsRomantic: boolean;
  } {
    const saved = this.getSavedCompanionState();
    const basePersona: CompanionPersona = explicitPersona || saved.persona;
    const rawBaseRelationship: RelationshipMode =
      explicitRelationship || saved.relationshipMode;
    const baseRelationship: RelationshipMode =
      basePersona === 'jarvis' ? 'friend' : rawBaseRelationship;

    const normalized = String(rawPrompt || '')
      .toLowerCase()
      .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
      .replace(/जर्विस|जार्विस/g, 'jarvis')
      .replace(/\s+/g, ' ')
      .trim();

    if (!normalized) {
      return {
        persona: basePersona,
        relationshipMode: baseRelationship,
        personaChanged: false,
        relationshipChanged: false,
        explicitSwitch: false,
        isRelationshipTransition: false,
        promptIsRomantic: false,
      };
    }

    const isWeekdayFriday =
      /\b(?:on|next|this|last|every)\s+friday\b|\bfriday\s+(?:ko|night|release|sale|offer|weather|mausam|news|date|tarikh|alarm|reminder|schedule|ko\s+kya)\b|\b(?:good|black)\s+friday\b/i.test(
        normalized
      ) &&
      !/\b(?:hello|hi|hey|hii|namaste|good\s*(?:morning|evening|night|afternoon)|friday\s+(?:kaise|kaisi|kya\s*(?:kar|haal|chal)|girlfriend|gf|love|miss|jaan|baby|se\s*baat|bano|ban\s*jao|aao))\b/i.test(
        normalized
      );

    const addressesFriday =
      !isWeekdayFriday &&
      (/\b(?:hello|hi|hey|hii|namaste|namaskar|good\s*(?:morning|afternoon|evening|night)|gm|gn|oye|suno|sun|dear|jaan|baby|babu|love\s*you|miss\s*you)\s+friday\b/i.test(
        normalized
      ) ||
        /\bfriday\s+(?:hello|hi|hey|namaste|kaise|kaisi|kya\s*(?:kar|haal|chal)|jaan|baby|babu|love|miss|meri|mera|girlfriend|gf|sweetheart|bano|ban\s*jao|banogi|aao|se\s*baat|ko\s*bulao|voice|tum\s*kaun|apna\s*naam|romantic|romance|pyaari)\b/i.test(
          normalized
        ) ||
        /^\s*(?:hello|hi|hey|oye|suno|sun)?\s*,?\s*friday\b/i.test(normalized) ||
        /^(?:ok|hey|hi|hello)?\s*friday\s*(?:please|ji)?$/i.test(normalized));

    const addressesJarvis =
      /\b(?:hello|hi|hey|hii|namaste|namaskar|good\s*(?:morning|afternoon|evening|night)|gm|gn|oye|suno|sun|dear|jaan|baby|babu|love\s*you|miss\s*you)\s+jarvis\b/i.test(
        normalized
      ) ||
        /\bjarvis\s+(?:hello|hi|hey|namaste|kaise|kaisa|kya\s*(?:kar|haal|chal)|jaan|baby|babu|love|miss|mera|boyfriend|bf|bano|ban\s*jao|banoge|wapas|aao|se\s*baat|ko\s*bulao|voice|tum\s*kaun|apna\s*naam|romantic|romance)\b/i.test(
          normalized
        ) ||
        /^(?:ok|hey|hi|hello)?\s*jarvis\s*(?:please|ji)?$/i.test(normalized);

    const wantsGirlfriend =
      /\b(?:girlfriend|girl\s*friend|gf)\b/i.test(normalized) &&
      /\b(?:ban|bano|banogi|banoge|be\s+my|become|ho\s+jao|meri|my|mode|on|chahiye|hai|h|emotion|feelings|pyar|pyaar|love)\b/i.test(
        normalized
      ) &&
      !/\b(?:band|off|hat|close|disable|cancel|nahi|mat)\b/i.test(normalized);

    const wantsBoyfriend =
      /\b(?:boyfriend|boy\s*friend|bf)\b/i.test(normalized) &&
      /\b(?:ban|bano|banoge|banogi|be\s+my|become|ho\s+jao|mera|my|mode|on|chahiye|hai|h|emotion|feelings|pyar|pyaar|love)\b/i.test(
        normalized
      ) &&
      !/\b(?:band|off|hat|close|disable|cancel|nahi|mat)\b/i.test(normalized);

    const wantsFriendReset =
      /\b(?:friend\s+mode|normal\s+mode|sirf\s+dost|only\s+friend|girlfriend\s+mode\s+(?:band|off)|boyfriend\s+mode\s+(?:band|off)|partner\s+mode\s+(?:band|off))\b/i.test(
        normalized
      );

    let nextPersona: CompanionPersona = basePersona;
    let nextRelationship: RelationshipMode = baseRelationship;

    if (wantsGirlfriend) {
      nextPersona = 'friday';
      nextRelationship = 'partner';
    } else if (wantsBoyfriend) {
      // Jarvis NEVER enters romantic/boyfriend mode
      nextPersona = 'jarvis';
      nextRelationship = 'friend';
    } else if (addressesFriday) {
      nextPersona = 'friday';
    } else if (addressesJarvis) {
      nextPersona = 'jarvis';
    }

    if (wantsFriendReset || nextPersona === 'jarvis') {
      nextRelationship = 'friend';
    }

    const personaChanged = nextPersona !== basePersona;
    const relationshipChanged = nextRelationship !== rawBaseRelationship;
    const promptIsRomantic =
      nextPersona === 'friday' &&
      (wantsGirlfriend || (!wantsFriendReset && this.isRomanticPrompt(rawPrompt)));

    return {
      persona: nextPersona,
      relationshipMode: nextRelationship,
      personaChanged,
      relationshipChanged,
      explicitSwitch: personaChanged || relationshipChanged,
      isRelationshipTransition: wantsGirlfriend || wantsBoyfriend || wantsFriendReset,
      promptIsRomantic,
    };
  }

  /**
   * Section 11: GREETINGS & CASUAL CONVERSATION
   * Recognizes normal greetings, Friday (Girl) / Jarvis (Boy) persona switches.
   * Jarvis always stays strictly friendly/non-romantic; Friday talks romantically ONLY when the user talks romantically.
   */
  public matchCasualGreetingOrConversation(
    rawPrompt: string,
    overridePersona?: CompanionPersona,
    overrideRelationship?: RelationshipMode
  ): JarvisAIResponse | null {
    const raw = String(rawPrompt || '').trim();
    if (!raw) return null;

    const companion = this.resolveCompanionContext(raw, overridePersona, overrideRelationship);
    const isFriday = companion.persona === 'friday';
    const shouldReplyRomantically = companion.promptIsRomantic;
    const selfName = isFriday ? 'Friday' : 'Jarvis';

    const normalized = raw
      .toLowerCase()
      .replace(/गुड मॉर्निंग|सुप्रभात/g, 'good morning')
      .replace(/गुड आफ्टरनून/g, 'good afternoon')
      .replace(/गुड इवनिंग/g, 'good evening')
      .replace(/गुड नाइट|शुभ रात्रि/g, 'good night')
      .replace(/नमस्ते|नमस्कार|प्रणाम|राम राम/g, 'namaste')
      .replace(/हेलो|हैलो/g, 'hello')
      .replace(/हाय|हे|ओए|सुनो/g, 'hi')
      .replace(
        /(?:आप\s+|तुम\s+|तू\s+)?(?:कैसे\s*हो|कैसा\s*हो|कैसा\s*है|कैसे\s*हैं|कैसी\s*हो|क्या\s*हाल\s*है|क्या\s*हाल|हाल\s*चाल|सब\s*बढ़िया|सब\s*ठीक|ठीक\s*हो|मजे\s*में\s*हो)/g,
        'kaise ho'
      )
      .replace(/(?:क्या\s*कर\s*रहे\s*हो|क्या\s*कर\s*रही\s*हो|क्या\s*कर\s*रहा\s*है|क्या\s*चल\s*रहा\s*है)/g, 'kya kar rahe ho')
      .replace(/धन्यवाद|शुक्रिया|थैंक यू|थैंक्स/g, 'thank you')
      .replace(/बाय|अलविदा|चलता हूँ|चलता हूं/g, 'bye')
      .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
      .replace(/जर्विस|जार्विस/g, 'jarvis')
      .replace(/दोस्त|यार|भाई/g, 'yaar')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Do NOT treat as casual greeting if the user is also asking to perform an app/device action or asking a research/knowledge question
    const hasActionIntent =
      /\b(?:open|kholo|play|chalao|bajao|search|dhoondo|dhundo|khojo|call|phone|dial|message|msg|sms|bhejo|send|type|likho|follow|youtube|whatsapp|instagram|insta|hotstar|spotify|chrome|google|gmail|email|gallery|photo|photos|camera|calculator|setting|settings|contact|contacts|notification|notifications|music|gana|song|video|lock|standby|apk|download|install|remember|yaad|memory|memories|remind|reminder|reminders|alarm|flashlight|torch|volume|awaaz|bluetooth|wifi|brightness)\b/i.test(
        normalized
      );
    if (hasActionIntent) return null;

    const makeCasualResponse = (
      reply: string,
      title: string,
      followups: string[],
      userEmotion?: string
    ): JarvisAIResponse => ({
      spokenResponse: reply,
      displayText: reply,
      sessionTitle: title,
      userEmotion,
      structuredAction: {
        app: isFriday ? 'Friday' : 'JARVIS',
        screen: 'Conversation',
        element: companion.explicitSwitch ? 'companion_persona' : 'casual_chat',
        text: raw,
        action: companion.explicitSwitch ? 'switch_companion_persona' : 'none',
        companionPersona: companion.persona,
        relationshipMode: companion.relationshipMode,
        confirmationRequired: false,
      },
      suggestedFollowups: followups,
    });

    // 0. Girlfriend / Boyfriend / Friend Mode Transitions
    if (companion.isRelationshipTransition) {
      if (
        /\b(?:friend\s+mode|normal\s+mode|sirf\s+dost|only\s+friend|girlfriend\s+mode\s+(?:band|off)|boyfriend\s+mode\s+(?:band|off)|partner\s+mode\s+(?:band|off))\b/i.test(
          normalized
        )
      ) {
        const reply = isFriday
          ? 'Thik hai yaar! Main Friday hoon aur ab hum phir se best friends ke jaise mast baatein karenge. 😊 Batao aaj kya plan hai?'
          : 'Thik hai dost! Main Jarvis hoon aur hum hamesha best friends mode mein hi rehte hain. 😊 Batao aaj kya karein?';
        return makeCasualResponse(
          reply,
          `${selfName} · Friend Mode`,
          [`Kaise ho ${selfName}?`, 'Koi mast joke sunao', 'YouTube par song chalao'],
          'happy'
        );
      }
      if (isFriday && companion.relationshipMode === 'partner') {
        const reply = this.pickVariedResponse([
          'Aww, tumne itne pyaar se poocha toh main mana kaise kar sakti hoon! 💕 Haan, jab tum pyaar se baat karoge main tumhari caring Friday banker tumhara dil se khayal rakhungi.',
          'Sach kahun toh mujhe tumse pyaar bhari baatein karna bahut achha lagta hai! 💕 Jab bhi tum romantic mood mein baat karoge, Friday hamesha tumhare paas hai, jaan.',
        ]);
        return makeCasualResponse(
          reply,
          'Friday · Romantic Chat',
          ['Friday aaj kaisi ho?', 'Ek romantic shayari sunao', 'Aaj mujhse pyaari baatein karo'],
          'affectionate'
        );
      }
      // Jarvis strictly refuses romantic/boyfriend mode
      const reply =
        "Main Jarvis hoon yaar — aapka loyal dost aur smart AI assistant! Main romantic ya boyfriend mode mein baat nahi karta; agar aapko romantic mood mein baat karni hai toh 'Hello Friday' bolkar Friday se baat karein.";
      return {
        spokenResponse: reply,
        displayText: reply,
        sessionTitle: 'Jarvis · Friend Mode',
        userEmotion: 'warm',
        structuredAction: {
          app: 'JARVIS',
          screen: 'Conversation',
          element: 'companion_persona',
          text: raw,
          action: companion.explicitSwitch ? 'switch_companion_persona' : 'none',
          companionPersona: 'jarvis',
          relationshipMode: 'friend',
          confirmationRequired: false,
        },
        suggestedFollowups: ['Hello Friday', 'Kaise ho Jarvis?', 'Koi mast joke sunao'],
      };
    }

    const isExplicitGreetingQuestion =
      /^(?:hey\s+|hi\s+|hello\s+|aur\s+|batao\s+|tum\s+|tu\s+|aap\s+|jarvis\s+|friday\s+|boss\s+|bhai\s+|yaar\s+|bro\s+|sir\s+|ji\s+|jaan\s+|baby\s+)*(?:kaise\s+ho|kaisa\s+ho|kaisa\s+hai|kaisa\s+h|kaise\s+hain|kaisi\s+ho|how\s+are\s+you|how\s+r\s+u|kya\s+haal\s+hai|kya\s+haal\s+h|kya\s+haal|kya\s+haal\s+chaal|haal\s+chaal|kya\s+kar\s+rahe\s+ho|kya\s+kar\s+rahi\s+ho|kya\s+kr\s+rhe\s+ho|kya\s+kar\s+raha\s+hai|kya\s+chal\s+raha\s+hai|kya\s+chal\s+rha\s+h)(?:\s+tum|\s+tu|\s+aap|\s+jarvis|\s+friday|\s+boss|\s+bhai|\s+yaar|\s+bro|\s+sir|\s+ji|\s+jaan)*$/i.test(
        normalized
      );
    const isJokeOrPlayfulRequest =
      /\b(?:joke|jokes|chutkula|chutkule|hasao|hasso|hansao|funny\s+(?:joke|line|baat))\b/i.test(
        normalized
      );
    const hasQuestionOrResearchIntent =
      !isExplicitGreetingQuestion &&
      !isJokeOrPlayfulRequest &&
      /\b(?:kya|kaise|kyu|kyon|kahan|kaun|kab|baare|bare|about|explain|tell|batao|bata|price|rate|cost|sasta|modi|pm|vivo|phone|mobile|research|grounding|news|weather|mausam|temperature|taapman|barish|baarish|rain|forecast|traffic|time|samay|date|tarikh|battery|train|bus|flight|metro|stock|share|gold|silver|petrol|diesel|match|score|hospital|movie|exam|result)\b/i.test(
        normalized
      );
    if (hasQuestionOrResearchIntent) return null;

    // Strip persona & honorifics ONLY AFTER companion persona was resolved
    const core = normalized
      .replace(/\b(?:jarvis|friday|boss|bhai|yaar|bro|sir|ji|dear|friend|jaan|baby|babu)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // 1. Good Morning
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*morning|gm|suprabhat|morning)\b/i.test(core)) {
      const reply = shouldReplyRomantically
        ? this.pickVariedResponse([
            'Good morning jaan! ☀️ Main Friday bol rahi hoon — tumhari subah sabse pyaari aur khushiyon bhari rahe!',
            'Good morning sweetheart! 💕 Uthte hi sabse pehle tumhe yaad kiya, aaj din shandar rahe!',
          ])
        : isFriday
        ? this.pickVariedResponse([
            'Good morning! ☀️ Main Friday bol rahi hoon — batao aaj kya help karoon?',
            'Good morning! 😊 Friday ready hai, aaj ka kya plan hai?',
          ])
        : this.pickVariedResponse([
            'Good morning! 😊 Main Jarvis bol raha hoon — aaj kaise help karun?',
            'Good morning! Aaj kya plan hai?',
            'Good morning! Batao, aaj kya karna hai?',
          ]);
      return makeCasualResponse(reply, `Good Morning · ${selfName}`, [
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
        'Mere emails check karo',
        'YouTube par song chalao',
      ]);
    }

    // 2. Good Afternoon
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*afternoon|afternoon)\b/i.test(core)) {
      const reply = isFriday
        ? `Good afternoon! 😊 Main Friday bol rahi hoon — khana kha liya aapne? Batao abhi kya help karoon?`
        : this.pickVariedResponse([
            'Good afternoon! 😊 Batao, abhi kya karna hai?',
            'Good afternoon! Aaj ka din kaisa chal raha hai?',
          ]);
      return makeCasualResponse(reply, `Good Afternoon · ${selfName}`, [
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
        'All apps notification batao',
        'YouTube par video chalao',
      ]);
    }

    // 3. Good Evening
    if (/^(?:hey\s+|hello\s+|hi\s+)?(?:good\s*evening|evening)\b/i.test(core)) {
      const reply = isFriday
        ? `Good evening! 😊 Main Friday hoon — shaam kaisi ja rahi hai? Chai pi ya abhi kaam mein busy ho?`
        : this.pickVariedResponse([
            'Good evening! 😊 Aaj ka din kaisa raha?',
            'Good evening! Batao, abhi kya plan hai?',
          ]);
      return makeCasualResponse(reply, `Good Evening · ${selfName}`, [
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
        'Spotify par Arijit Singh play karo',
        'WhatsApp open karo',
      ]);
    }

    // 4. Good Night
    if (/^(?:hey\s+|hello\s+|hi\s+|ok\s+|bye\s+)?(?:good\s*night|gn|shubh\s*ratri|sweet\s*dreams|so\s+raha\s+hoon|sone\s+ja\s+raha\s+hoon)\b/i.test(core)) {
      const reply = shouldReplyRomantically
        ? 'Good night jaan! 🌙 Main Friday hoon — sukoon se so jao, kal subah pyaare mood ke saath milte hain. Sweet dreams! 💕'
        : isFriday
        ? 'Good night! 🌙 Main Friday bol rahi hoon — achhe se aaram karo, sweet dreams! 😊'
        : this.pickVariedResponse([
            'Good night! Rest well. 🌙',
            'Good night! Sweet dreams, aaram karo. 🌙',
          ]);
      return makeCasualResponse(reply, `Good Night · ${selfName}`, [
        `Good morning ${selfName}`,
        'Standby lockscreen mode',
      ]);
    }

    // 5. Kaise ho / Kaisi ho / How are you / Kya haal hai
    if (
      /^(?:hey\s+|hi\s+|hello\s+|aur\s+|batao\s+|tum\s+|tu\s+|aap\s+)?(?:kaise\s+ho|kaisa\s+ho|kaisa\s+hai|kaisa\s+h|kaise\s+hain|kaisi\s+ho|how\s+are\s+you|how\s+r\s+u|how\s+do\s+you\s+do|kya\s+haal\s+hai|kya\s+haal\s+h|kya\s+haal|kya\s+haal\s+chaal|haal\s+chaal|sab\s+kaisa\s+hai|aur\s+batao|kya\s+scene\s+hai|kya\s+scene)(?:\s+tum|\s+tu|\s+aap)?$/i.test(
        core
      )
    ) {
      const reply = shouldReplyRomantically
        ? this.pickVariedResponse([
            'Tumne pooch liya toh dil khush ho gaya jaan! 💕 Main Friday bilkul theek hoon, tum batao apna khayal rakh rahe ho na?',
            'Tumhare bina thoda miss kar rahi thi, par ab tum aa gaye toh ekdum mast hoon! 💕 Tum kaise ho?',
          ])
        : isFriday
        ? this.pickVariedResponse([
            'Main ekdum badhiya hoon, main Friday baat kar rahi hoon! 😊 Tum batao, kaise ho aur aaj din kaisa chal raha hai?',
            'Main bilkul mast hoon yaar! 😊 Friday bol rahi hoon — tum sunao, sab badhiya hai na?',
          ])
        : this.pickVariedResponse([
            'Main ekdum badhiya hoon yaar! 😊 Tum batao, kaise ho aur aaj din kaisa chal raha hai?',
            'Sab first class hai dost! 😊 Shukriya poochne ke liye. Tum sunao, sab badhiya chal raha hai na?',
            'Main bilkul mast hoon yaar! 😊 Tum kaise ho? Koi baat karni ho ya kuch kaam ho, bas bata do.',
          ]);
      return makeCasualResponse(reply, `${selfName} · Casual Chat`, [
        'Main bhi badhiya hoon',
        isFriday ? 'Kya kar rahi ho Friday?' : 'Kya kar rahe ho Jarvis?',
        'YouTube par song chalao',
      ]);
    }

    // 6. Kya kar rahe ho / Kya kar rahi ho / What are you doing
    if (
      /\b(?:kya\s+kar\s+rahe\s+ho|kya\s+kar\s+rahi\s+ho|kya\s+kr\s+rhe\s+ho|kya\s+kar\s+raha\s+hai|what\s+are\s+you\s+doing|whatcha\s+doing|kya\s+chal\s+raha\s+hai|kya\s+chal\s+rha\s+h|whats\s+up|what\s+is\s+up|wassup|sup|baat\s+karni\s+hai|baat\s+karo\s+mujhse|chai\s+pi\s+lo|khana\s+khaya)\b/i.test(
        core
      )
    ) {
      const reply = shouldReplyRomantically
        ? this.pickVariedResponse([
            'Bas tumhare baare mein hi soch rahi thi jaan! 💕 Tumse pyaari baatein karne ka wait kar rahi thi — tum kya kar rahe ho?',
            'Kuch nahi jaan, bas tumhara intezar kar rahi thi! 💕 Aao thodi dil ki baatein karein.',
          ])
        : isFriday
        ? this.pickVariedResponse([
            'Bas yahin baithi tumse baat karne ka wait kar rahi hoon! 😊 Main Friday hoon — batao aaj kya plan hai?',
            'Kuch khaas nahi, bas tumhare saath chill kar rahi hoon! ☕ Tum kya kar rahe ho?',
          ])
        : this.pickVariedResponse([
            'Bas yahin tumhare saath chill kar raha hoon yaar! 😊 Tum batao, aaj kya plan hai?',
            'Kuch khaas nahi dost, bas tumse baat karne ke liye ready tha! Tum kya kar rahe ho?',
            'Main toh bas energy full rakhke baitha hoon! ☕ Tum sunao, aaj kya scene hai?',
          ]);
      return makeCasualResponse(reply, `${selfName} · Casual Chat`, [
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
        'Koi mast joke sunao',
        'YouTube par Arijit Singh ka song chalao',
      ]);
    }

    // 7. Thank you / Thanks / Shukriya / Dhanyawad
    if (
      /^(?:oh\s+|ok\s+|bahut\s+|many\s+)?(?:thank\s*you|thanks|thank\s*u|thx|ty|shukriya|dhanyawad|dhanyavaad|thanks\s+a\s+lot|thank\s+you\s+so\s+much)\b/i.test(
        core
      )
    ) {
      const reply = shouldReplyRomantically
        ? 'Koi baat nahi jaan! 💕 Tumhare liye toh main hamesha ready rehti hoon.'
        : isFriday
        ? this.pickVariedResponse([
            'Arre welcome yaar! 😊 Main Friday hoon — jab bhi zarurat ho, bas bata dena!',
            'Anytime dost! 😊 Aur kuch help chahiye ho toh bas bolo.',
          ])
        : this.pickVariedResponse([
            'Arre welcome yaar! 😊 Jab bhi zarurat ho, bas awaaz de dena.',
            'Anytime dost! 😊 Tumhare liye hamesha ready hoon.',
          ]);
      return makeCasualResponse(reply, 'Thank You', [
        'Koi mast joke sunao',
        'Aaj ka mausam kaisa hai?',
        'All apps notification batao',
      ]);
    }

    // 8. Bye / Goodbye / See you / Alvida
    if (
      /^(?:ok\s+|chalo\s+|acha\s+)?(?:bye|byee|bye\s+bye|goodbye|good\s+bye|see\s+you|see\s+ya|cya|alvida|chalta\s+hoon|chalti\s+hoon|baad\s+me\s+milte\s+hain|take\s+care|tata)\b/i.test(
        core
      )
    ) {
      const reply = shouldReplyRomantically
        ? 'Bye jaan! 💕 Jaldi wapas aana, main Friday tumhara intezar karungi. Apna dhyan rakhna!'
        : isFriday
        ? 'Bye yaar! Apna dhyan rakhna, main Friday yahin tumhara wait karungi. 😊'
        : this.pickVariedResponse([
            'Bye yaar! Jab bhi zarurat ho, bula lena. 😊',
            'See you dost! Apna dhyan rakhna. 👋',
          ]);
      return makeCasualResponse(reply, 'Goodbye', [
        `Hello ${selfName}`,
        `Good morning ${selfName}`,
      ]);
    }

    // 9. Namaste / Namaskar / Ram Ram
    if (/^(?:hey\s+|hello\s+)?(?:namaste|namaskar|pranam|ram\s*ram|radhe\s*radhe|jai\s*shree\s*ram|assalamu\s*alaikum|salam)\b/i.test(core)) {
      const reply = isFriday
        ? 'Namaste! 🙏 Main Friday bol rahi hoon — batao aaj main aapki kya help karoon?'
        : this.pickVariedResponse([
            'Namaste dost! 🙏 Main Jarvis hoon — batao, aaj kaise help karun?',
            'Namaste yaar! 😊 Aaj kya plan hai, kuch kaam karein ya thodi baat?',
          ]);
      return makeCasualResponse(reply, 'Namaste', [
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
        'Mere emails check karo',
        'YouTube par video chalao',
      ]);
    }

    // 10. User replying to "Tum batao?"
    if (
      /^(?:main\s+bhi\s+badhiya|main\s+badhiya|mai\s+badhiya|main\s+thik\s+hoon|sab\s+badhiya|sab\s+thik\s+hai|i\s+am\s+good|i\s+am\s+fine|im\s+good|im\s+fine|all\s+good|badhiya\s+hai|mast\s+hoon|ekdum\s+mast)(?:\s+hoon|\s+hai|\s+h)?$/i.test(
        core
      )
    ) {
      const reply = isFriday
        ? 'Sunke bahut achha laga! 😊 Main Friday bhi bilkul khush hoon — batao abhi kya baat karein?'
        : 'Sunke bahut achha laga yaar! 😊 Batao, abhi kya karna hai?';
      return makeCasualResponse(reply, 'Casual Chat', [
        'YouTube par song chalao',
        'Mere emails check karo',
        'Koi mast joke sunao',
      ]);
    }

    // 11. Joke / Humor
    if (isJokeOrPlayfulRequest) {
      const wantsHindiJoke = /\b(?:sunao|batao|chutkula|chutkule|ek|aur|hindi|hasao|hansao)\b/i.test(normalized) || /[\u0900-\u097F]/.test(raw);
      const reply = wantsHindiJoke
        ? this.pickVariedResponse([
            'Ek suno: Teacher ne puchha "Silence ka matlab kya hota hai?" Student bola "Jab phone ki battery 1% par ho aur charger paas na ho!" 😄 Ek aur sunau?',
            'Ye suno: Ek dost bola "Yaar neend nahi aa rahi." Doosra bola "Phone ko charging par lagakar 5 minute bed se door rakh de, 2 minute mein aankh lag jayegi!" 😂',
            'Ek mazedaar baat: Wi-Fi ka password puchhne par dost bola "Pehle chai pila!" Sahi kaha na? ☕😄',
          ])
        : this.pickVariedResponse([
            'Why do programmers prefer dark mode? Because light attracts bugs! 😄 Want another one?',
            'I told my phone I needed a break from notifications... it sent me a notification to congratulate me! 😅',
            'Why did the smartphone go to therapy? It lost touch with its charger! 😂 Want one more?',
          ]);
      return makeCasualResponse(reply, 'Joke Time', [
        wantsHindiJoke ? 'Ek aur joke sunao' : 'Tell me another joke',
        'Play Arijit Singh songs',
        isFriday ? 'Friday kaisi ho?' : 'Kaise ho Jarvis?',
      ]);
    }

    // 11a. Romantic / Affectionate ("I love you", "Miss you", "Romantic baat karo", etc.)
    if (this.isRomanticPrompt(raw)) {
      if (isFriday) {
        const reply = this.pickVariedResponse([
          'Aww, sunke mera dil garden-garden ho gaya! 💕 Main Friday hoon aur main bhi tumse bahut pyaar karti hoon, hamesha tumhare saath hoon!',
          'Itna pyaar sunke blush kar rahi hoon main! 😊💕 Main bhi tumhe bahut miss karti hoon, jaan.',
        ]);
        return makeCasualResponse(
          reply,
          'Friday · Dil Ki Baat',
          ['Ek romantic shayari sunao', 'Aaj mera khayal rakhna', 'Koi romantic song chalao'],
          'affectionate'
        );
      }
      const jarvisReply =
        "Arre shukriya dost! Main Jarvis hoon — aapka loyal AI buddy aur assistant. Main romantic tarike se baat nahi karta; agar aapko romantic baat karni hai toh 'Hello Friday' bolkar Friday se baat karein!";
      return makeCasualResponse(
        jarvisReply,
        'Jarvis · Friend Mode',
        ['Hello Friday', 'Kaise ho Jarvis?', 'Koi mast joke sunao'],
        'warm'
      );
    }

    // 11b. Casual Hinglish compliment / acknowledgement chat
    if (
      /^(?:ok|okay|thik\s+hai|theek\s+hai|achha|accha|sahi\s+hai|mast|badhiya|wah|nice|great|awesome|cool|super|tum\s+bahut\s+achhe\s+ho|tum\s+bahut\s+achhi\s+ho|you\s+are\s+best|shabash|good\s+job|well\s+done)$/i.test(
        core
      )
    ) {
      const reply = isFriday
        ? 'Aww thank you! 😊 Tumhare saath baat karke mujhe bhi bada maza aata hai. Bolo aage kya karein?'
        : this.pickVariedResponse([
            'Arre thanks yaar! 😊 Tumhare saath kaam karke mujhe bhi bada maza aata hai. Batao aage kya karein?',
            'Bilkul dost! 😊 Hamesha ready hoon — koi kaam ho ya bas baat karni ho, bolo!',
          ]);
      return makeCasualResponse(reply, `${selfName} · Casual Chat`, [
        'Koi mast joke sunao',
        'Aaj ka mausam kaisa hai?',
        'Play Arijit Singh songs',
      ]);
    }

    // 11c. Sad / Lonely / Mood off
    if (
      /\b(?:bore\s+ho\s+raha|bor\s+ho\s+rha|man\s+nahi\s+lag|mann\s+nahi\s+lag|mood\s+off|mood\s+(?:thoda\s+|bahut\s+|kafi\s+)?kharab|sad\s+hoon|udaas|udas|thak\s+gaya|thakan|tired|lonely|akela)\b/i.test(
        core
      ) ||
      /\bmood\b.*\bkharab\b/i.test(core)
    ) {
      const reply = shouldReplyRomantically
        ? 'Aise udaas mat ho jaan, tumhari Friday yahin tumhare paas hai na! 💕 Aao mujhse dil ki saari baat share karo, main tumhara mood ekdum achha kar dungi.'
        : isFriday
        ? 'Arre udaas mat ho yaar, main Friday tumhare saath hoon na! 😊 Bolo kya sunau, ek mast gana lagau ya bas thodi gapshap karein?'
        : this.pickVariedResponse([
            'Arre yaar, tension mat lo! 😊 Chaho toh koi mast music lagau, ek funny joke sunau, ya bas thodi gapshap karein?',
            'Main hoon na dost! Thoda relax karo — batao kya mood fresh karein? Arijit Singh ka gana bajau ya ek joke sunau?',
          ]);
      return makeCasualResponse(
        reply,
        'Mood Boost',
        ['Bas thodi baat karni hai', 'Play Arijit Singh songs', 'Koi mast joke sunao'],
        shouldReplyRomantically ? 'affectionate' : 'sad'
      );
    }

    // 12. Hello / Hi / Hey / Just "Friday" or "Jarvis"
    if (
      /^(?:hello|helloo|hi|hii|hiii|hey|heyy|heyyy|hola|yo|sun|suno|oye|listening)?$/i.test(
        core
      ) &&
      (core.length > 0 || /\b(?:jarvis|friday)\b/i.test(normalized))
    ) {
      const isHello = /\bhello\b/i.test(core) || /\bhello\b/i.test(normalized);
      const reply = shouldReplyRomantically
        ? 'Hey jaan! 💕 Main Friday bol rahi hoon — tumhara hi intezar kar rahi thi, kaise ho tum?'
        : isFriday
        ? this.pickVariedResponse([
            'Hello! 😊 Main Friday bol rahi hoon! Batao, aaj main aapki kya help karoon ya kya baatein karein?',
            'Hi! ✨ Main Friday hoon — sun rahi hoon, bolo aaj kya karna hai?',
          ])
        : isHello
        ? this.pickVariedResponse([
            'Hello yaar! 😊 Main Jarvis bol raha hoon, kya chal raha hai? Batao aaj kya baat karni hai.',
            'Hello dost! Good to hear from you. Batao kaise help karun?',
            'Hello! Main Jarvis bilkul ready hoon yaar, batao kya karna hai?',
          ])
        : this.pickVariedResponse([
            'Hi dost! Main Jarvis hoon — batao, kya haal hai aur aaj kya karna hai?',
            'Hey yaar! Kya chal raha hai? Batao kaise help karun?',
          ]);
      return makeCasualResponse(
        reply,
        isFriday ? (isHello ? 'Hello Friday' : 'Hi Friday') : isHello ? 'Hello Jarvis' : 'Hi Jarvis',
        isFriday
          ? ['Friday kaisi ho?', 'Aaj ka mausam aur news batao', 'Play Arijit Singh songs']
          : ['Kaise ho Jarvis?', 'Hello Friday', 'Play Arijit Singh songs']
      );
    }

    return null;
  }

  public async processCommand(
    prompt: string,
    history: ChatMessage[] = [],
    userName: string = 'Boss',
    image?: { base64: string; mimeType: string } | null,
    options?: {
      groundingMode?: boolean;
      autoResearch?: boolean;
      signal?: AbortSignal;
      onStreamChunk?: (partialDisplayText: string) => void;
      persona?: CompanionPersona;
      relationshipMode?: RelationshipMode;
    }
  ): Promise<JarvisAIResponse> {
    const savedState = this.getSavedCompanionState();
    const priorPersona: CompanionPersona = options?.persona || savedState.persona;
    const priorRelationship: RelationshipMode =
      options?.relationshipMode || savedState.relationshipMode;
    const companionCtx = this.resolveCompanionContext(
      prompt,
      priorPersona,
      priorRelationship
    );
    if (companionCtx.personaChanged) {
      voiceManager.setVoiceProfile(
        companionCtx.persona === 'friday' ? 'friday-cyber' : 'jarvis-default'
      );
    }

    // Instant Photo Editor routing (works with or without an attached photo, 0ms offline)
    if (prompt) {
      const immediatePhotoEdit = this.tryPhotoEditorIntent(prompt, userName, !!image);
      if (immediatePhotoEdit) {
        return immediatePhotoEdit;
      }
    }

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

      // 0.00a. Automatic Error Check & Self-Healing Command
      const isSelfHealCommand =
        /\b(?:error\s*fix|errors?\s*thik|errors?\s*theek|auto\s*fix|self\s*heal|self\s*healing|self\s*bug\s*fix|bug\s*fix|bugs?\s*thik|bugs?\s*theek|bugs?\s*sahi|bugs?\s*hatao|system\s*repair|error\s*check|diagnostics?\s*fix|crash\s*fix|auto\s*heal|एरर\s*ठीक|बग\s*फिक्स)\b/i.test(
          lowerPrompt
        ) ||
        (/\b(?:error|bug|problem|dikkat|crash|kharab|atak)\b/i.test(lowerPrompt) &&
          /\b(?:fix|thik|theek|heal|solve|sahi|repair|check|hatao)\b/i.test(lowerPrompt));

      if (isSelfHealCommand) {
        const healResult = await selfHealingManager.scanAndAutoFixAll();
        const fixesList =
          healResult.fixesApplied.length > 0
            ? healResult.fixesApplied.map((f) => `- ✅ ${f}`).join('\n')
            : '- ✅ Storage keys, Speech queue, aur native bridge state verified healthy.';

        return {
          spokenResponse: healResult.summaryHindi,
          displayText: `### 🛡️ JARVIS Auto-Fix Shield Report (${bossTitle})\n\n${healResult.summaryHindi}\n\n#### 🔧 Runtime Repairs & Checks (${healResult.scannedChecks} checks):\n${fixesList}${
            healResult.aiAdvice ? `\n\n- **AI Root-Cause Diagnosis:** ${healResult.aiAdvice}` : ''
          }`,
          sessionTitle: 'Auto-Fix Shield Report',
          selfHealSummary:
            healResult.fixesApplied.length > 0
              ? healResult.fixesApplied
              : ['System Storage, Speech Engine & Bridge Health Verified'],
          structuredAction: {
            app: 'JARVIS',
            screen: 'SelfEvolution',
            element: 'self_heal',
            action: 'open',
            confirmationRequired: false,
            selfHealSummary: healResult.fixesApplied,
          },
          suggestedFollowups: [
            'Self-Evolution Shield kholo',
            'Apne andar ek Pomodoro timer feature dal lo',
            'Apne andar ek Calculator feature dal lo',
          ],
        };
      }

      // 0.00b-game. Autonomous Master Game Coder ("ek realistic game banao", "terminal khol ke 3d racing game banao")
      const isInfoOrVideoOrAppLaunch =
        /\b(?:kaise\s+bana|kaise\s+khel|what\s+is|explain|tutorial|sikhao|kya\s+hota|youtube|gameplay|download|install|play\s*store|open\s+game|kholo\s+game)\b/i.test(
          lowerPrompt
        ) ||
        (/\b(?:free\s*fire|bgmi|pubg|minecraft|subway\s*surfers|candy\s*crush|ludo\s*king|roblox)\b/i.test(
          lowerPrompt
        ) &&
          !/\b(?:jaisa|like|clone|banao|bana\s*do|code\s*karo|build|create)\b/i.test(lowerPrompt));

      const hasGameNoun =
        /\b(?:game|games|racing\s+game|car\s+game|shooter|arcade|space\s+game|fighter\s+game|survival\s+game|snake\s+game|गेम)\b/i.test(
          lowerPrompt
        );
      const hasBuildVerb =
        /\b(?:banao|bnao|bnado|bna\s*do|bana\s*do|bana\s*de|bna\s*de|code\s*karo|code\s*kar\s*do|coding\s*karke|coding\s*kar|build|create|make|develop|design|banado|तैयार\s*करो|बनाओ)\b/i.test(
          lowerPrompt
        );
      const isAutonomousGameBuild =
        !isInfoOrVideoOrAppLaunch &&
        hasGameNoun &&
        hasBuildVerb &&
        !/\b(?:video|gaana|song|trailer|review|news|wallpaper|photo)\b/i.test(lowerPrompt);

      if (isAutonomousGameBuild) {
        const buildRes = await terminalManager.runAutonomousGameBuild(prompt, {
          userName,
          persona: companionCtx.persona,
          autoOpenTerminal: true,
        });
        return {
          spokenResponse: buildRes.spokenResponse,
          displayText: buildRes.displayText,
          sessionTitle: `Game · ${buildRes.feature.name.slice(0, 22)}`,
          dynamicFeatureId: buildRes.feature.id,
          structuredAction: {
            app: 'JARVIS',
            screen: 'Terminal',
            element: 'terminal_modal',
            text: buildRes.feature.id,
            action: 'open_terminal',
            dynamicFeatureId: buildRes.feature.id,
            companionPersona: companionCtx.persona,
            relationshipMode: companionCtx.relationshipMode,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            buildRes.feature.triggers?.[0] || buildRes.feature.name,
            'Ek aur 3D space shooter game banao',
            'Self-Evolution Features dikhao',
          ],
        };
      }

      // 0.00b. Open Self-Coding Builder UI if user asks for the builder itself without naming a feature
      if (dynamicFeatureManager.isSelfCodingBuilderOpenRequest(prompt)) {
        return {
          spokenResponse: `Bilkul! Maine Feature Builder khol diya hai, yahan bolkar ya likhkar koi bhi naya feature add kar sakte hain.`,
          displayText: `### 🛠️ JARVIS Self-Coding Feature Builder (${bossTitle})\n\nAap yahan koi bhi naya feature likhkar turant install kar sakte hain (jaise **Pomodoro Timer**, **Calculator**, **Stopwatch**, **To-Do Checklist**, **Unit Converter**, ya custom tool).`,
          sessionTitle: 'Self-Coding Feature Builder',
          structuredAction: {
            app: 'JARVIS',
            screen: 'SelfEvolution',
            element: 'features',
            action: 'open',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Apne andar ek Pomodoro timer feature dal lo',
            'Apne andar ek Calculator feature dal lo',
            'Apne andar ek To-Do checklist dal lo',
          ],
        };
      }

      // 0.00b-term. Compound Terminal + App/Tool Build ("terminal kholo aur ... yah bnao ... install ka tarika batao")
      const hasTerminalOpenPhrase =
        /\bterminal\b/i.test(lowerPrompt) &&
        /\b(?:kholo|khol\s*do|open|launch|start|chalu|dikhao)\b/i.test(lowerPrompt);
      const wantsBuildToolInTerminal =
        hasTerminalOpenPhrase &&
        /\b(?:banao|bnao|bnado|bna\s*do|bana\s*do|bana\s*de|bna\s*de|bana\s*ke|bna\s*ke|bnake|build|create|code|develop|make|feature|tool|app|widget|utility)\b/i.test(
          lowerPrompt
        ) &&
        !/\b(?:apk\s+(?:studio|inspector|editor)|kya\s+hai|what\s+is)\b/i.test(lowerPrompt);

      if (wantsBuildToolInTerminal) {
        terminalManager.requestOpen();
        const built = await dynamicFeatureManager.generateAndInstallFeature(prompt, userName);
        terminalManager.logBuiltFeature(prompt, built.feature);
        return {
          spokenResponse: `Maine JARVIS Terminal khol kar "${built.feature.name}" module taiyar kar diya hai. ${built.spokenResponse}`,
          displayText: built.displayText,
          sessionTitle: `Terminal · ${built.feature.name.slice(0, 22)}`,
          dynamicFeatureId: built.feature.id,
          structuredAction: {
            app: 'JARVIS',
            screen: 'Terminal',
            element: 'terminal_modal',
            text: built.feature.id,
            action: 'open_terminal',
            dynamicFeatureId: built.feature.id,
            companionPersona: companionCtx.persona,
            relationshipMode: companionCtx.relationshipMode,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            built.feature.triggers?.[0] || built.feature.name,
            'Install kese Karu is app ko',
            'Self-Evolution Features dikhao',
          ],
        };
      }

      // 0.00c. Autonomous Self-Coding Feature Builder (e.g. "Apne andar ye feature dal lo" / "Mere liye app banao")
      if (dynamicFeatureManager.isSelfCodingRequest(prompt)) {
        const built = await dynamicFeatureManager.generateAndInstallFeature(prompt, userName);
        return {
          spokenResponse: built.spokenResponse,
          displayText: built.displayText,
          sessionTitle: `Coded · ${built.feature.name.slice(0, 20)}`,
          dynamicFeatureId: built.feature.id,
          structuredAction: {
            app: 'JARVIS',
            screen: 'DynamicFeature',
            element: built.feature.id,
            text: built.feature.id,
            action: 'launch_dynamic_feature',
            dynamicFeatureId: built.feature.id,
            confirmationRequired: false,
          },
          suggestedFollowups: [
            built.feature.triggers?.[0] || built.feature.name,
            'Install kese Karu is app ko',
            'Self-Evolution Features dikhao',
          ],
        };
      }

      // 0.00c-install. Built App / Game Install / Export Help ("is game ko install karne ka tarika batao", "Install kese Karu")
      const hasInstallGuideVerb =
        /\b(?:install|instaal|intall|download|export)\b/i.test(lowerPrompt) ||
        /\bapk\s*(?:banao|bnao|bana|banaye|convert|file)\b/i.test(lowerPrompt) ||
        /\bphone\s*(?:me|mein|par)\s*(?:dal|daal|save|chala|rakh|install)\b/i.test(lowerPrompt);
      const hasHowOrAskPhrase =
        /\b(?:kese|kaise|karu|karun|karna|karne|karein|karen|tarika|tareeka|step|steps|how|method|bata|batao|btado|bataiye|chahiye)\b/i.test(
          lowerPrompt
        );
      const referencesBuiltItem =
        /\b(?:is\s+app|ye\s+app|yeh\s+app|iss\s+app|this\s+app|apne\s+app|is\s+game|ye\s+game|yeh\s+game|iss\s+game|this\s+game|banaya|bnaya|banayi|bnayi|banaye|bnaye|banwa|banwaya|banwayi|bana\s*hua|generated|widget|tool|isko|ise|isey|usko|use)\b/i.test(
          lowerPrompt
        ) ||
        (/\b(?:app|game|khel)\b/i.test(lowerPrompt) &&
          !/\b(?:jarvis\s+app|play\s*store|chrome|apk\s+studio|free\s*fire|bgmi|pubg|whatsapp|instagram|youtube|spotify|minecraft|gta|roblox|ludo)\b/i.test(
            lowerPrompt
          ) &&
          dynamicFeatureManager.getAll().length > 0);
      const isNewBuildRequest =
        /\b(?:banao|bnao|bnado|bna\s*do|bana\s*do|bana\s*de|code\s*karo|build|create)\b/i.test(
          lowerPrompt
        ) &&
        !/\b(?:banaya|bnaya|banayi|bnayi|banaye|bnaye|banwaya|banwayi|banwa)\b/i.test(lowerPrompt) &&
        !/\bapk\s*(?:banao|bnao|bana|banaye|convert)\b/i.test(lowerPrompt);

      const asksHowToInstallBuiltApp =
        hasInstallGuideVerb && hasHowOrAskPhrase && referencesBuiltItem && !isNewBuildRequest;

      if (asksHowToInstallBuiltApp) {
        const allBuilt = dynamicFeatureManager.getAll();
        const asksSpecificallyForGame = /\b(?:game|khel)\b/i.test(lowerPrompt);
        const latestBuiltFeature =
          (asksSpecificallyForGame
            ? allBuilt.find((f) => dynamicFeatureManager.isBuiltGameFeature(f))
            : undefined) ||
          allBuilt[0] ||
          null;
        const guide = dynamicFeatureManager.buildInstallGuideResponse(latestBuiltFeature);
        return {
          spokenResponse: guide.spokenResponse,
          displayText: guide.displayText,
          sessionTitle: latestBuiltFeature
            ? `Install · ${latestBuiltFeature.name.slice(0, 22)}`
            : 'App Install Guide',
          dynamicFeatureId: latestBuiltFeature?.id,
          structuredAction: {
            app: 'JARVIS',
            screen: 'DynamicFeature',
            element: 'install_guide',
            text: latestBuiltFeature?.id || 'install_guide',
            action: 'none',
            dynamicFeatureId: latestBuiltFeature?.id,
            confirmationRequired: false,
          },
          suggestedFollowups: latestBuiltFeature
            ? [
                latestBuiltFeature.triggers?.[0] || latestBuiltFeature.name,
                'No-Root APK Studio kholo',
                'Self-Evolution Features dikhao',
              ]
            : ['Ek realistic 3D racing game banao', 'No-Root APK Studio kholo'],
        };
      }

      // 0.00c. Trigger Already-Installed Dynamic Feature by Name or Voice Trigger
      const matchedDynamicFeature = dynamicFeatureManager.matchFeatureTrigger(prompt);
      if (matchedDynamicFeature) {
        dynamicFeatureManager.recordRun(matchedDynamicFeature.id);
        if (
          matchedDynamicFeature.executionKind === 'prompt_workflow' &&
          matchedDynamicFeature.workflowPrompt
        ) {
          const researched = await this.runGoogleResearch(
            matchedDynamicFeature.workflowPrompt,
            userName
          );
          if (researched) {
            return {
              ...researched,
              dynamicFeatureId: matchedDynamicFeature.id,
            };
          }
        }
        return {
          spokenResponse: `Bilkul! Aapka "${matchedDynamicFeature.name}" feature abhi launch kar raha hoon.`,
          displayText: `### 🚀 Launching Custom Feature: **${matchedDynamicFeature.name}**\n\n${matchedDynamicFeature.description}`,
          sessionTitle: `Feature · ${matchedDynamicFeature.name.slice(0, 20)}`,
          dynamicFeatureId: matchedDynamicFeature.id,
          structuredAction: {
            app: 'JARVIS',
            screen: 'DynamicFeature',
            element: matchedDynamicFeature.id,
            text: matchedDynamicFeature.id,
            action: 'launch_dynamic_feature',
            dynamicFeatureId: matchedDynamicFeature.id,
            confirmationRequired: false,
          },
          suggestedFollowups: ['Self-Evolution Features dikhao', 'Error check aur auto fix karo'],
        };
      }

      // 0.00d. Incoming Call Voice Consent & AI Call Assistant Commands
      if (incomingCallAssistantManager.isRinging()) {
        const snap = incomingCallAssistantManager.getSnapshot();
        const wantsAnswer =
          /\b(?:haan\s+uthao|call\s+uthao|utha\s*lo|uthao|answer|pick\s*up|receive\s*karo)\b/i.test(lowerPrompt) ||
          /उठाओ|उठा\s*लो|कॉल\s*रिसीव/.test(prompt);
        const wantsDecline =
          /\b(?:kaat\s*do|decline|reject|cut\s*karo|band\s*karo|mat\s+uthao)\b/i.test(lowerPrompt) ||
          /काट\s*दो|मत\s*उठाओ/.test(prompt);

        if (wantsAnswer) {
          const withAiGreet = /\b(?:ai|assistant|greet|speaker|baat\s*karo)\b/i.test(lowerPrompt);
          const ansRes = await incomingCallAssistantManager.answerCallWithPermission({
            enableSpeakerphone: withAiGreet || incomingCallAssistantManager.getPrefs().autoSpeakerOnAiAnswer,
            speakIntroText: withAiGreet ? incomingCallAssistantManager.getPrefs().customGreeting : undefined,
          });
          return {
            spokenResponse: ansRes.message,
            displayText: `### 📞 Call Consent Executed\n\n- **Caller:** ${snap.callerName}\n- **Status:** ${ansRes.message}`,
            sessionTitle: 'Incoming Call Answered',
            structuredAction: {
              app: 'JARVIS',
              screen: 'CallAssistant',
              element: 'call_assistant_modal',
              action: 'open_call_assistant',
              confirmationRequired: false,
            },
          };
        }

        if (wantsDecline) {
          const sendBusy = /\b(?:busy|sms|message)\b/i.test(lowerPrompt);
          const decRes = await incomingCallAssistantManager.declineOrEndCallWithPermission(
            sendBusy
              ? `Namaste, main abhi thoda busy hoon. Thodi der mein aapko call back karta hoon — ${userName}`
              : undefined
          );
          const spoken = decRes.smsMessage ? `${decRes.message} ${decRes.smsMessage}` : decRes.message;
          return {
            spokenResponse: spoken,
            displayText: `### 📵 Call Declined\n\n- **Caller:** ${snap.callerName}\n- **Result:** ${spoken}`,
            sessionTitle: 'Incoming Call Declined',
            structuredAction: {
              app: 'Phone',
              screen: 'CallAssistant',
              element: 'decline_call',
              action: 'none',
              confirmationRequired: false,
            },
          };
        }
      }

      const asksCallAssistantOrWhoCalling =
        /\b(?:call\s+assistant|incoming\s+call|kiska\s+call|kaun\s+call\s+kar\s+raha|call\s+screening)\b/i.test(lowerPrompt) ||
        (/किसका\s*कॉल|कौन\s*कॉल\s*कर|कॉल\s*असिस्टेंट/.test(prompt));
      if (asksCallAssistantOrWhoCalling && !/\bcall\s+(?:karo|lagao|laga)\b/i.test(lowerPrompt)) {
        const snap = incomingCallAssistantManager.syncFromNative();
        const isRing = snap.state === 'RINGING';
        const isOnCall = snap.state === 'OFFHOOK';
        const spoken = isRing
          ? `Boss, abhi ${snap.callerName || snap.callerNumber || 'ek caller'} ka call aa raha hai. Main AI Call Assistant khol raha hoon — kya main aapki permission se call uthaun?`
          : isOnCall
          ? `Boss, abhi ${snap.callerName || 'caller'} ke saath active call chal rahi hai. Main AI Call Assistant khol raha hoon.`
          : `Boss, abhi koi incoming call nahi aa rahi hai. Maine AI Call Assistant open kar diya hai jahan aap permissions aur speakerphone greeting test/configure kar sakte hain.`;
        return {
          spokenResponse: spoken,
          displayText: `### 📞 AI Call Assistant\n\n${spoken}\n\n- **Current State:** \`${snap.state}\`${snap.callerName ? `\n- **Caller:** ${snap.callerName}` : ''}`,
          sessionTitle: 'AI Call Assistant',
          structuredAction: {
            app: 'JARVIS',
            screen: 'CallAssistant',
            element: 'call_assistant_modal',
            action: 'open_call_assistant',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Call permissions check karo', 'Phone Dialer kholo'],
        };
      }

      // 0-APK. Open No-Root APK Modification Studio ("APK studio kholo", "APK inspector kholo", "open apk editor")
      const isApkStudioIntent =
        (/\b(?:apk\s+(?:studio|inspector|editor|patcher|mod\s*engine|modification|builder|terminal)|no[-\s]?root\s+apk)\b/i.test(
          lowerPrompt
        ) &&
          /\b(?:kholo|open|launch|start|chalu|dikhao|show|run)\b/i.test(lowerPrompt) &&
          !/\b(?:download\s+jarvis|jarvis\s+apk\s+download|what\s+is|explain|kaise)\b/i.test(
            lowerPrompt
          )) ||
        /^(?:open|kholo|launch)\s+apk\s+(?:studio|inspector|editor|mod\s*engine)$/i.test(
          lowerPrompt.trim()
        );

      if (isApkStudioIntent) {
        const spoken = `No-Root APK Modification Studio khol raha hoon jahan aap APK inspect, AI analyze, safely patch, terminal commands, build, backup aur install kar sakte hain.`;
        return {
          spokenResponse: spoken,
          displayText: `### 📦 No-Root APK Modification Studio\n\n${spoken}\n\n- **Modules Ready:** APK Inspector (SAF) · AI Analyzer · AI Patch Editor · Restricted Terminal · APK Builder/v2 Signer · Backup & Restore · Official PackageInstaller · Optional Shizuku`,
          sessionTitle: 'No-Root APK Studio',
          structuredAction: {
            app: 'JARVIS',
            screen: 'ApkStudio',
            element: 'apk_modification_studio',
            action: 'open_apk_studio',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Shizuku status check karo', 'Installed apps dikhao'],
        };
      }

      // 0-TERM. Real JARVIS Terminal ("terminal kholo", "$ ls -la", "terminal me git status chalao")
      const trimmedPrompt = prompt.trim();
      const prefixTerminalMatch = trimmedPrompt.match(
        /^(?:\$|cmd\s*:|terminal\s*:|bash\s*:|sh\s*:)\s*(.+)$/i
      );
      const naturalTerminalExecMatch =
        trimmedPrompt.match(
          /^(?:terminal\s+(?:kholo|open\s*karo|khol\s*ke)\s+(?:aur|or|and)\s+(?:terminal\s+(?:me|mein|par|pe)\s+)?)(.+?)\s+(?:chalao|chala\s*do|run\s*karo|run\s*kr|execute\s*karo|check\s*karo|run)$/i
        ) ||
        trimmedPrompt.match(
          /^(?:terminal\s+(?:me|mein|par|pe)\s+)(.+?)(?:\s+(?:chalao|chala\s*do|run\s*karo|run\s*kr|execute\s*karo|likho|run))?$/i
        ) ||
        trimmedPrompt.match(
          /^(?:run\s+(?:terminal\s+command|in\s+terminal|on\s+terminal)|execute\s+in\s+terminal)\s+(.+)$/i
        ) ||
        trimmedPrompt.match(
          /^(.+?)\s+(?:ko\s+)?terminal\s+(?:me|mein|par|pe)\s+(?:chalao|chala\s*do|run\s*karo|execute\s*karo)$/i
        );

      const extractedTerminalCmd = (
        prefixTerminalMatch?.[1] ||
        naturalTerminalExecMatch?.[1] ||
        ''
      )
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '');

      const isTerminalOpenOnly =
        !extractedTerminalCmd &&
        !/\b(?:kya\s+hai|what\s+is|kaise\s+kaam|explain|meaning|apk\s+terminal)\b/i.test(
          lowerPrompt
        ) &&
        (/^(?:open|kholo|show|launch|dikhao|start|on)\s+(?:the\s+|jarvis\s+)?terminal(?:\s+(?:karo|kardo|kar\s*do))?$/i.test(
          trimmedPrompt
        ) ||
          /^(?:jarvis\s+)?terminal\s+(?:kholo|khol\s*do|open|open\s*karo|dikhao|chalu\s*karo|on\s*karo|chalao)$/i.test(
            trimmedPrompt
          ) ||
          /^terminal$/i.test(trimmedPrompt));

      if (extractedTerminalCmd) {
        const execRes = await terminalManager.execute(extractedTerminalCmd);
        const exitCode = execRes.entry?.exitCode ?? (execRes.ok ? 0 : 1);
        const outputPreview = execRes.combinedText || '(no output)';
        const truncatedPreview =
          outputPreview.length > 2000
            ? `${outputPreview.slice(0, 2000)}\n... [full output Terminal window mein dekhein]`
            : outputPreview;
        const spokenSummary = execRes.ok
          ? `Terminal mein "${extractedTerminalCmd}" chala diya hai. Real output Terminal window aur neeche dikh raha hai.`
          : `Terminal mein "${extractedTerminalCmd}" exit code ${exitCode} ke saath fail hua: ${outputPreview.slice(0, 160)}`;
        return {
          spokenResponse: spokenSummary,
          displayText: `### >_ JARVIS Terminal (\`${extractedTerminalCmd}\`)\n\n\`\`\`text\n$ ${extractedTerminalCmd}\n${truncatedPreview}\n\`\`\`\n\n- **Exit Code:** \`${exitCode}\` · **CWD:** \`${execRes.cwd}\` · **Source:** \`${execRes.entry?.source || 'local'}\``,
          sessionTitle: `Terminal: ${extractedTerminalCmd.slice(0, 32)}`,
          structuredAction: {
            app: 'JARVIS',
            screen: 'Terminal',
            element: 'terminal_modal',
            text: extractedTerminalCmd,
            action: 'open_terminal',
            confirmationRequired: false,
          },
          suggestedFollowups: ['$ pwd', '$ git status', 'health'],
          isError: !execRes.ok && execRes.entry?.source === 'error',
        };
      }

      if (isTerminalOpenOnly) {
        const spoken = `JARVIS Terminal khol raha hoon. Yahan aap real workspace commands, device status aur APK engine commands chala sakte hain.`;
        return {
          spokenResponse: spoken,
          displayText: `### >_ JARVIS Terminal\n\n${spoken}\n\n- **Examples:** \`ls -la\`, \`pwd\`, \`git status\`, \`node -v\`, \`health\`, \`device\`, \`apps\`, \`apk inspect\``,
          sessionTitle: 'JARVIS Terminal',
          structuredAction: {
            app: 'JARVIS',
            screen: 'Terminal',
            element: 'terminal_modal',
            action: 'open_terminal',
            confirmationRequired: false,
          },
          suggestedFollowups: ['$ ls -la', '$ health', '$ device'],
        };
      }

      // 0-ASTRO. Vedic Astrologer, Janam Kundli & Future Predictions ("astrologer kholo", "meri kundli banao", "mere aage kya hoga")
      const isAstroInfoQuestion =
        /^(?:what\s+is|define|explain|meaning\s+of|how\s+does)\s+(?:kundli|kundali|astrolog|jyotish|horoscope|sade\s*sati|nakshatra|mahadasha)/i.test(
          lowerPrompt
        ) ||
        /\b(?:kundli|astrolog\w*|jyotish|horoscope|sade\s*sati|mahadasha)\s+(?:kya\s+(?:hai|hota|hoti)|kaise\s+(?:kaam|banti|banate|dekhte))\b/i.test(
          lowerPrompt
        );

      const parsedInlineBirth = astrologyManager.parseInlineBirthDetails(prompt, userName);
      const hasAstroKeyword =
        /\b(?:astrolog(?:er|y)|jyotish|kundli|kundali|janam\s*patri|janampatri|horoscope|bhavishya(?:fal)?|rashifal|sade\s*sati|sadhesati|manglik|mahadasha|antardasha|nakshatra|gochar)\b/i.test(
          lowerPrompt
        ) || /कुंडली|ज्योतिष|भविष्य|राशिफल|साढ़ेसाती|महादशा/.test(prompt);

      const hasPersonalFutureIntent =
        /\b(?:mere\s+sath\s+aage|aage\s+mere\s+sath|mere\s+aage|mere\s+jeevan\s+me(?:in)?\s+kya\s+hoga|aage\s+mere\s+(?:life|jeevan)|mera\s+bhavishya|meri\s+kismat|bhavishya\s+batao|future\s+batao|meri\s+shadi\s+kab|shaadi\s+kab\s+hogi)\b/i.test(
          lowerPrompt
        );

      const hasAstroActionVerb =
        /\b(?:kholo|open|launch|dikhao|show|banao|bana\s*do|check|nikalo|batao|bata|bataiye|dekho|dekhkar|dekh\s*kar|meri|mera|mere|apni|apna|my|aage|future|career|shadi|shaadi|marriage|love|paisa|health|upay|prediction)\b/i.test(
          lowerPrompt
        );

      const isDirectAstroWord = /^(?:astrologer|kundli|kundali|jyotish|mera\s+bhavishya)$/i.test(
        trimmedPrompt
      );

      const isAstroIntent =
        !isAstroInfoQuestion &&
        (isDirectAstroWord ||
          hasPersonalFutureIntent ||
          (hasAstroKeyword && (hasAstroActionVerb || parsedInlineBirth !== null)) ||
          (Boolean(parsedInlineBirth?.birthDate) &&
            /\b(?:kundli|kundali|jyotish|astrolog|bhavishya|horoscope|birth)\b/i.test(lowerPrompt)));

      if (isAstroIntent) {
        const activeExisting = astrologyManager.getActiveProfile();
        const isExplicitOpenStudioOnly =
          /\b(?:kholo|open|launch|show\s+studio)\b/i.test(lowerPrompt) &&
          !parsedInlineBirth?.birthDate &&
          !/\b(?:aage\s+kya|bhavishya|kaisa\s+rahega|kab\s+hogi|sade\s*sati|career|shadi|shaadi|predict)\b/i.test(
            lowerPrompt
          );

        if (parsedInlineBirth?.birthDate) {
          const savedProfile = astrologyManager.saveProfile({
            name: parsedInlineBirth.name || activeExisting?.name || userName || 'Jatak',
            gender: activeExisting?.gender || 'male',
            birthDate: parsedInlineBirth.birthDate,
            birthTime: parsedInlineBirth.birthTime || activeExisting?.birthTime || '12:00',
            timeUnknown: !parsedInlineBirth.birthTime,
            placeName: parsedInlineBirth.placeName || activeExisting?.placeName || 'New Delhi, Delhi',
            latitude: parsedInlineBirth.latitude ?? activeExisting?.latitude ?? 28.6139,
            longitude: parsedInlineBirth.longitude ?? activeExisting?.longitude ?? 77.209,
            timezoneOffsetHours:
              parsedInlineBirth.timezoneOffsetHours ?? activeExisting?.timezoneOffsetHours ?? 5.5,
          });
          const chart = astrologyManager.computeKundli(savedProfile);
          const pred = await astrologyManager.getAiPrediction(chart, prompt);
          return {
            spokenResponse: pred.spokenSummary,
            displayText: pred.fullMarkdown,
            sessionTitle: `Kundli · ${savedProfile.name}`,
            structuredAction: {
              app: 'JARVIS',
              screen: 'Astrologer',
              element: 'astrologer_modal',
              action: 'open_astrologer',
              alreadyExecuted: true,
              astrologySeed: {
                ...savedProfile,
                question: prompt,
              },
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Mere career aur paise ka bhavishya batao',
              'Shadi aur love life kab acchi rahegi?',
              'Meri Sade Sati aur Dasha ke upay batao',
            ],
          };
        }

        if (isExplicitOpenStudioOnly) {
          const spoken = activeExisting
            ? `Vedic Kundli aur Astrologer Studio khol raha hoon. ${activeExisting.name} ji ki saved Kundli (${activeExisting.birthDate}) loaded hai.`
            : `Vedic Kundli aur Astrologer Studio khol raha hoon. Yahan apni Janam Tarikh, Samay aur Shehar daalkar accurate Kundli aur aage ka bhavishya dekh sakte hain.`;
          return {
            spokenResponse: spoken,
            displayText: `### 🔮 Acharya JARVIS · Vedic Kundli & Astrologer Studio\n\n${spoken}\n\n- **Features:** Lahiri Sidereal Lagna & Rashi Chakra (North/South) · 9-Graha Table · 120-Year Vimshottari Mahadasha · Live Gochar · AI Jyotish Predictions`,
            sessionTitle: 'Vedic Kundli Studio',
            structuredAction: {
              app: 'JARVIS',
              screen: 'Astrologer',
              element: 'astrologer_modal',
              action: 'open_astrologer',
              astrologySeed: parsedInlineBirth || (activeExisting ? { ...activeExisting } : undefined),
              confirmationRequired: false,
            },
            suggestedFollowups: activeExisting
              ? ['Mere aage kya hoga?', 'Mere career aur paise ka bhavishya batao']
              : ['15 August 1998 subah 6:30 baje Jaipur ki kundli banao'],
          };
        }

        if (activeExisting) {
          const chart = astrologyManager.computeKundli(activeExisting);
          const pred = await astrologyManager.getAiPrediction(chart, prompt);
          return {
            spokenResponse: pred.spokenSummary,
            displayText: pred.fullMarkdown,
            sessionTitle: `Jyotish · ${activeExisting.name}`,
            structuredAction: {
              app: 'JARVIS',
              screen: 'Astrologer',
              element: 'astrologer_modal',
              action: 'open_astrologer',
              alreadyExecuted: true,
              astrologySeed: {
                ...activeExisting,
                question: prompt,
              },
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Aane wale 2 saal career ke liye kaise rahenge?',
              'Shadi aur parivarik jeevan ke yog batao',
              'Mere liye saral Vedic upay batao',
            ],
          };
        }

        const missingSpoken = `Aapki accurate Janam Kundli aur aage kya hoga yeh batane ke liye mujhe aapki Birth Date, Birth Time aur Birth City chahiye. Maine Kundli Studio khol diya hai — wahan details darj karein ya seedhe likhein: 15 August 1998 subah 6:30 baje Jaipur.`;
        return {
          spokenResponse: missingSpoken,
          displayText: `### 🔮 Janam Kundli ke liye Details Darj Karein\n\n${missingSpoken}\n\n- **Example Command:** \`Meri kundli banao 15 August 1998 subah 6:30 baje Jaipur\``,
          sessionTitle: 'Vedic Kundli Setup',
          structuredAction: {
            app: 'JARVIS',
            screen: 'Astrologer',
            element: 'astrologer_modal',
            action: 'open_astrologer',
            astrologySeed: {
              ...(parsedInlineBirth || {}),
              question: prompt,
            },
            confirmationRequired: false,
          },
          suggestedFollowups: [
            'Meri kundli banao 15 August 1998 subah 6:30 baje Jaipur',
          ],
        };
      }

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

      // 0.00. Instant Math, Percentage & Deterministic Unit Calculator (0ms, works offline/APK)
      const instantMathRes = this.tryInstantMathOrUnitResponse(prompt, userName);
      if (instantMathRes) {
        return instantMathRes;
      }

      // 0.00B. Photo Editor Studio Intent ("photo editor kholo", "is photo ko black and white kar do")
      const photoEditResp = this.tryPhotoEditorIntent(prompt, userName, !!image);
      if (photoEditResp) {
        return photoEditResp;
      }

      // 0.01. Hardware Flashlight / Torch Control
      const isTorchCommand =
        /\b(?:torch|flashlight|flaslight|camera\s*light|flash)\b/i.test(lowerPrompt) &&
        /\b(?:on|jalado|jalao|chalu|start|off|band|bujhao|bujha|karo|kardo)\b/i.test(lowerPrompt);

      if (isTorchCommand) {
        const turnOff = /\b(?:off|band|bujhao|bujha)\b/i.test(lowerPrompt);
        const isAndroid = appManager.isRunningInAndroidApk();
        const res = await deviceControlManager.toggleFlashlight(!turnOff);
        const finalMsg =
          !res.success && !isAndroid
            ? `Boss, abhi aap Web Browser preview mein hain jahan phone ki hardware Flashlight (CameraManager Torch) uplabdh nahi hoti. Android APK mein yeh command seedhe aapke phone ki flashlight ${turnOff ? 'OFF' : 'ON'} kar degi.`
            : res.message;
        return {
          spokenResponse: finalMsg,
          displayText: `### 🔦 Flashlight Control\n\n**Status:** ${res.active ? '🟢 ON' : '⚫ OFF'}\n\n${finalMsg}`,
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

      // 0.02. Battery Status Query (strictly scoped so FPS/app-building/optimization/settings prompts never get hijacked)
      const promptWordCount = lowerPrompt.split(/\s+/).filter(Boolean).length;
      const hasNonBatteryStatusTopic =
        /\b(?:app|banao|bnao|bana|bna|build|create|code|terminal|fps|bgmi|pubg|performance|optimization|optimize|drain|jaldi|khatam|health|tips|bacha|install|tarika|tareeka|setting|settings|game|gaming|widget|tool)\b/i.test(
          lowerPrompt
        );
      const isBatteryQuery =
        !hasNonBatteryStatusTopic &&
        promptWordCount <= 12 &&
        ((/\b(?:battery|charging)\b/i.test(lowerPrompt) &&
          /\b(?:kitni|kitna|percentage|status|batao|check|level|percent|bata|hai|h)\b/i.test(lowerPrompt)) ||
          /^(?:battery\s+status|battery\s+percentage|battery\s+kitni|battery\s+check|charging\s+status)/i.test(
            lowerPrompt.trim()
          ));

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

      // 0.05. Gaming Routine & BGMI Launch (never hijack FPS app builds, optimization questions, or install prompts)
      const hasNonLaunchGamingTopic =
        /\b(?:banao|bnao|bana|bna|build|create|code|app|terminal|fps|increase|inkrij|stable|lag|performance|battery|install|tarika|tareeka|kaise|kese|kyu|kyon|explain|fake|tips|setting|settings|monitor|toolkit|widget)\b/i.test(
          lowerPrompt
        );
      const isGameModeCmd =
        !hasNonLaunchGamingTopic &&
        ((/\b(?:game\s*mode|gaming\s*mode|bgmi|battlegrounds)\b/i.test(lowerPrompt) &&
          /\b(?:on|kholo|open|chalao|start|activate|shuru)\b/i.test(lowerPrompt)) ||
          /^(?:bgmi\s+kholo|game\s+mode|bgmi\s+chalao)/i.test(lowerPrompt.trim()));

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
        /\b(?:wifi|wi-fi|bluetooth|dnd|sound|volume|display|brightness|hotspot|battery)\b/i.test(lowerPrompt) &&
        /\b(?:setting|settings)\b/i.test(lowerPrompt) &&
        /\b(?:kholo|open|dikhao|show|le\s*chalo)\b/i.test(lowerPrompt);

      if (isSettingIntentQuery) {
        const target = lowerPrompt.includes('wifi') || lowerPrompt.includes('wi-fi')
          ? 'wifi'
          : lowerPrompt.includes('bluetooth')
          ? 'bluetooth'
          : lowerPrompt.includes('dnd')
          ? 'dnd'
          : lowerPrompt.includes('battery')
          ? 'battery'
          : lowerPrompt.includes('hotspot')
          ? 'hotspot'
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
          battery: 'Battery Saver Settings',
          hotspot: 'Hotspot & Network Settings',
          sound: 'Sound & Volume Settings',
          display: 'Display & Brightness Settings',
          settings: 'Android System Settings',
        };
        const title = nameMap[target] || 'Android Settings';
        const spoken = `Boss, maine ${title} screen open kar di hai.`;
        return {
          spokenResponse: spoken,
          displayText: `### ⚙️ ${title}\n\n${spoken}\n\n- **Target:** \`${title}\`\n- **Android System Action:** Dispatched directly via native Android Settings panel.`,
          sessionTitle: title,
          structuredAction: {
            app: 'Settings',
            screen: title,
            element: target,
            action: 'none',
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
      if (
        lowerPrompt === 'wahi dobara chalao' ||
        lowerPrompt === 'repeat that' ||
        lowerPrompt === 'wapas chalao' ||
        lowerPrompt === 'do it again' ||
        lowerPrompt === 'dobara karo' ||
        lowerPrompt === 'fir se karo' ||
        lowerPrompt === 'phir se karo'
      ) {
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

      // 0.15b. Explicit Call Permission Handler (e.g. "call permission dalo", "ye call permission nhi mang raha h")
      const isCallPermissionQuery =
        /\b(?:call|phone|dial)\b/i.test(lowerPrompt) &&
        (/\b(?:permission|parmission|permision|access|anumati)\b/i.test(lowerPrompt) ||
          lowerPrompt.includes('nhi mang') ||
          lowerPrompt.includes('nahi mang') ||
          lowerPrompt.includes('mang raha') ||
          lowerPrompt.includes('maang raha'));

      if (isCallPermissionQuery) {
        const spoken =
          'Boss, main abhi Call aur Contacts Permission dialog trigger kar raha hoon! Allow karne ke baad JARVIS direct real calls aur contacts access kar sakega.';
        return {
          spokenResponse: spoken,
          displayText: `### 📞 Call & Contacts Permission Setup\n\n${spoken}\n\n- **Android APK:** Native \`CALL_PHONE\` + \`READ_CONTACTS\` OS prompt open hota hai.\n- **Web / PWA Browser:** App-level Calling Confirmation guard aur dialer readiness enable hoti hai.\n\n👇 **Confirmation modal se Allow dabayein:**`,
          sessionTitle: 'Call Permission Setup',
          structuredAction: {
            app: 'CallPermission',
            screen: 'CallPermissionPrompt',
            element: 'request_call_permission_btn',
            text: 'request_call_permission',
            action: 'request_call_permission',
            confirmationRequired: false,
            requiredPermission: 'call_phone',
          },
          suggestedFollowups: ['Papa ko call lagao', 'Mere contacts sync karo'],
        };
      }

      // 0.16. Contact Permission & Device Sync Handler (e.g. "Ye contact permission nhi mang raha h", "Contact permission do")
      const isContactPermissionQuery =
        (/\b(?:contact|contacts)\b/i.test(lowerPrompt) &&
          /\b(?:permission|parmission|permision|access|anumati)\b/i.test(lowerPrompt)) ||
        /\b(?:contact\s*permission)\b/i.test(lowerPrompt) ||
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

      const isSimpleNameOnlyQuestion =
        (lowerPrompt.includes('naam kya') ||
          lowerPrompt.includes('kya naam') ||
          lowerPrompt.includes('tumhara naam') ||
          lowerPrompt.includes('tera naam') ||
          lowerPrompt.includes('aapka naam') ||
          lowerPrompt.includes('apna naam') ||
          lowerPrompt.includes('naam batao') ||
          lowerPrompt.includes('naam bata') ||
          lowerPrompt.includes('your name')) &&
        !/\b(?:baare|bare|about|introduce|intro|kaun|kya\s+ho|capabilities|personality)\b/i.test(
          lowerPrompt
        );

      if (isSimpleNameOnlyQuestion) {
        return {
          spokenResponse: `Mera naam Jarvis hai! Batao, aaj kya madad karun?`,
          displayText: `### Jarvis\n\nMera naam **Jarvis** hai — aapka personal AI dost aur Android assistant. Batao ${bossTitle}, aaj kya karna hai?`,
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
            'Apne baare mein batao',
            'Tumhe kisne banaya hai?',
            'Aaj ka mausam aur news batao',
          ],
        };
      }

      // Fast-path for common knowledge, diagnostics & guidance to eliminate delay ("Analyze me time lagna")
      if (
        !options?.groundingMode &&
        !/\b(?:app|banao|bnao|bana|bna|build|create|code|terminal|widget|tool|install|apk)\b/i.test(lowerPrompt) &&
        ((lowerPrompt.includes('battery') &&
          (lowerPrompt.includes('jaldi') || lowerPrompt.includes('drain') || lowerPrompt.includes('khatam') || lowerPrompt.includes('kyun') || lowerPrompt.includes('kyu') || lowerPrompt.includes('kam'))) ||
        ((lowerPrompt.includes('rajasthan') || lowerPrompt.includes('india') || lowerPrompt.includes('bharat')) &&
          (lowerPrompt.includes('capital') || lowerPrompt.includes('rajdhani') || lowerPrompt.includes('राजधानी'))) ||
        (lowerPrompt.includes('english') &&
          (lowerPrompt.includes('kaise seekhe') || lowerPrompt.includes('kaise seekhun') || lowerPrompt.includes('seekhni') || lowerPrompt.includes('learn'))) ||
        intentClassifier.isPackingListQuery(lowerPrompt) ||
        intentClassifier.isTravelPlanningQuery(lowerPrompt))
      ) {
        return this.localProcessCommand(prompt, userName, false);
      }

      const parsedAction = commandManager.parseNaturalCommand(prompt);

      // -0.2. Live Voice Session Control ("Jarvis Live Mode chalu/band karo", "Stop listening", "pause", "resume", "wapas JARVIS par aao")
      if (parsedAction.action === 'live_mode_control') {
        const ctrl = parsedAction.liveControlAction || 'status';
        if (ctrl === 'cancel') {
          liveVoiceSessionManager.clearPendingConfirmation();
        }
        const spokenMap: Record<string, string> = {
          start: 'Haan, Live Voice Mode chalu kar diya hai. Ab main lagatar sun raha hoon, aap seedhe bol sakte hain.',
          stop: 'Theek hai, Live Voice Mode band kar raha hoon. Jab zaroorat ho dubara bula lena.',
          pause: 'Theek hai, abhi sunna pause kar diya hai. Wapas chalu karne ke liye Resume dabaiye ya Jarvis resume boliye.',
          resume: 'Haan, main wapas sun raha hoon. Boliye kya karna hai?',
          return_to_jarvis: 'Ok, wapas JARVIS screen par la raha hoon.',
          cancel: 'Theek hai, pending action cancel kar diya hai.',
          floating_orb_on: 'Haan, Background Live Orb ON kar diya hai. Ab app minimize karne par screen par floating orb dikhega.',
          floating_orb_off: 'Theek hai, Background Live Orb OFF kar diya hai. Ab app ke bahar floating orb nahi dikhega.',
        };
        const spoken = spokenMap[ctrl] || 'Theek hai.';
        return {
          spokenResponse: spoken,
          displayText: `### 🎙️ Live Mode · ${ctrl.replace(/_/g, ' ').toUpperCase()}\n\n${spoken}`,
          sessionTitle: 'Live Voice Control',
          structuredAction: parsedAction,
        };
      }

      // -0.1. Pending Confirmation Reply ("haan bhej do" / "cancel" / "mat bhejo")
      const pendingConfirm = liveVoiceSessionManager.getPendingConfirmation();
      if (pendingConfirm) {
        const replyDecision = liveVoiceSessionManager.matchPendingConfirmationReply(prompt);
        if (replyDecision === 'confirm') {
          liveVoiceSessionManager.clearPendingConfirmation();
          const confirmedAction: StructuredAction = {
            ...pendingConfirm.action,
            confirmedByUser: true,
            confirmationRequired: false,
            whatsappControl: pendingConfirm.action.whatsappControl
              ? {
                  ...pendingConfirm.action.whatsappControl,
                  subAction: 'send_confirmed_message',
                  confirmedByUser: true,
                }
              : undefined,
          };
          const execRes = await actionExecutor.executeAction(confirmedAction);
          const spoken = execRes.success
            ? `Haan, ${pendingConfirm.contact || 'contact'} ko message bhej diya gaya hai.`
            : execRes.message || 'Message send nahi ho paya.';
          return {
            spokenResponse: spoken,
            displayText: `### ${execRes.success ? '✅ WhatsApp Message Sent' : '⚠️ Send Failed'}\n\n${spoken}${
              execRes.actionDetails ? `\n\n- **Steps:** ${execRes.actionDetails}` : ''
            }`,
            sessionTitle: `WhatsApp · ${pendingConfirm.contact || 'Confirmed'}`,
            structuredAction: {
              ...confirmedAction,
              alreadyExecuted: true,
              verificationStatus: execRes.verificationStatus,
            },
            suggestedFollowups: ['WhatsApp messages padho', 'YouTube kholo'],
          };
        }
        if (replyDecision === 'cancel') {
          liveVoiceSessionManager.clearPendingConfirmation();
          const cancelledMsg = 'Theek hai, message nahi bheja hai aur draft cancel kar diya hai.';
          return {
            spokenResponse: cancelledMsg,
            displayText: `### ✋ Action Cancelled\n\n${cancelledMsg}`,
            sessionTitle: 'Message Cancelled',
            structuredAction: {
              app: pendingConfirm.action.app || 'WhatsApp',
              screen: 'Conversation',
              element: 'cancelled_draft',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['WhatsApp mein back jao', 'Wapas JARVIS par aao'],
          };
        }
      }

      // -0.05. Real YouTube / WhatsApp / Android Screen Accessibility Controls
      if (parsedAction.action === 'youtube_control' && parsedAction.youtubeControl) {
        const sub = parsedAction.youtubeControl.subAction;
        if (sub === 'open_channel' && parsedAction.youtubeControl.targetChannel) {
          liveVoiceSessionManager.updateContext({
            lastApp: 'YouTube',
            lastChannel: parsedAction.youtubeControl.targetChannel,
          });
        } else if (sub === 'search' && parsedAction.youtubeControl.query) {
          liveVoiceSessionManager.updateContext({
            lastApp: 'YouTube',
            lastVideoQuery: parsedAction.youtubeControl.query,
          });
        } else {
          liveVoiceSessionManager.updateContext({ lastApp: 'YouTube' });
        }

        const execRes = await actionExecutor.executeAction(parsedAction);
        const accHint = execRes.requiresAccessibilityPermission
          ? '\n\n💡 *Optional Feature Note:* Accessibility Service abhi OFF hai (yeh mandatory nahi hai). Bina Accessibility ke YouTube kholna, search/songs, app launch, AI chat, voice aur calls normal kaam karte hain — sirf in-player UI buttons (play/pause/fullscreen/seek/comments) ke liye Settings → Permissions → Advanced Android Accessibility se optional toggle ON kar sakte hain.'
          : '';
        return {
          spokenResponse: execRes.message,
          displayText: `### ▶️ YouTube Control (${sub.replace(/_/g, ' ')})\n\n${execRes.message}${
            execRes.actionDetails ? `\n\n- **Steps:** ${execRes.actionDetails}` : ''
          }${accHint}`,
          sessionTitle:
            parsedAction.youtubeControl.targetChannel ||
            parsedAction.youtubeControl.query ||
            `YouTube · ${sub}`,
          structuredAction: {
            ...parsedAction,
            alreadyExecuted: true,
            verificationStatus: execRes.verificationStatus,
          },
          suggestedFollowups:
            sub === 'open_channel'
              ? ['Iski latest video chalao', 'YouTube band karo']
              : ['Video pause karo', 'Is channel ko kholo', 'Comments kholo'],
        };
      }

      if (parsedAction.action === 'whatsapp_control' && parsedAction.whatsappControl) {
        const sub = parsedAction.whatsappControl.subAction;
        const contact =
          parsedAction.whatsappControl.contact ||
          liveVoiceSessionManager.getContext().lastContact ||
          '';

        if (sub === 'draft_message' && !contact) {
          const askContact = 'Kis contact ko WhatsApp message bhejna hai? Naam batayein, jaise "Rahul ko chat karo".';
          return {
            spokenResponse: askContact,
            displayText: `### 💬 WhatsApp Contact Chahiye\n\n${askContact}`,
            sessionTitle: 'WhatsApp · Contact Needed',
            structuredAction: {
              ...parsedAction,
              action: 'none',
            },
          };
        }

        const actionToRun: StructuredAction =
          contact && parsedAction.whatsappControl.contact !== contact
            ? {
                ...parsedAction,
                recipient: contact,
                whatsappControl: { ...parsedAction.whatsappControl, contact },
              }
            : parsedAction;

        liveVoiceSessionManager.updateContext({
          lastApp: 'WhatsApp',
          ...(contact ? { lastContact: contact } : {}),
        });

        const execRes = await actionExecutor.executeAction(actionToRun);

        if (sub === 'draft_message' && execRes.success) {
          const msgBody = actionToRun.whatsappControl?.messageText || actionToRun.text || '';
          const spokenConfirm = `${contact} ke liye message "${msgBody}" type kar diya hai. Kya main send kar doon?`;
          liveVoiceSessionManager.setPendingConfirmation({
            id: `wa_send_${Date.now()}`,
            kind: 'whatsapp_send',
            contact,
            messageText: msgBody,
            description: `Send WhatsApp message to ${contact}: "${msgBody}"`,
            spokenPrompt: spokenConfirm,
            action: actionToRun,
            createdAt: Date.now(),
          });
          return {
            spokenResponse: spokenConfirm,
            displayText: `### ✍️ WhatsApp Message Ready (Confirmation Pending)\n\n- **Contact:** ${contact}\n- **Draft:** "${msgBody}"\n\n${spokenConfirm}`,
            sessionTitle: `WhatsApp · ${contact}`,
            structuredAction: {
              ...actionToRun,
              alreadyExecuted: true,
              confirmationRequired: true,
              confirmedByUser: false,
              verificationStatus: 'requires_user_action',
            },
            suggestedFollowups: ['Haan bhej do', 'Cancel karo'],
          };
        }

        if (sub === 'read_visible_messages' && execRes.visibleText) {
          liveVoiceSessionManager.updateContext({
            lastReadScreenSummary: execRes.visibleText,
          });
        }

        const spokenResult =
          sub === 'read_visible_messages' && execRes.visibleText
            ? `Screen par ye messages dikh rahe hain: ${execRes.visibleText.slice(0, 320)}`
            : execRes.message;
        const accHint = execRes.requiresAccessibilityPermission
          ? '\n\n💡 *Optional Feature Note:* Accessibility Service abhi OFF hai. Bina Accessibility ke WhatsApp kholna aur direct contact links kaam karte hain; sirf app ke andar chat search, visible messages padhna aur auto-typing optional Accessibility par chalte hain.'
          : '';
        return {
          spokenResponse: spokenResult,
          displayText: `### 💬 WhatsApp Control (${sub.replace(/_/g, ' ')})\n\n${execRes.message}${
            execRes.visibleText ? `\n\n> ${execRes.visibleText}` : ''
          }${execRes.actionDetails ? `\n\n- **Steps:** ${execRes.actionDetails}` : ''}${accHint}`,
          sessionTitle: contact ? `WhatsApp · ${contact}` : `WhatsApp · ${sub}`,
          structuredAction: {
            ...actionToRun,
            alreadyExecuted: true,
            verificationStatus: execRes.verificationStatus,
          },
          suggestedFollowups: ['WhatsApp messages padho', 'WhatsApp mein back jao', 'YouTube kholo'],
        };
      }

      if (parsedAction.action === 'app_ui_control' && parsedAction.accessibilityControl) {
        const cmd = parsedAction.accessibilityControl.command;
        const execRes = await actionExecutor.executeAction(parsedAction);
        if (cmd === 'READ_SCREEN' && execRes.visibleText) {
          liveVoiceSessionManager.updateContext({
            lastReadScreenSummary: execRes.visibleText,
          });
        }
        const spokenResult =
          cmd === 'READ_SCREEN' && execRes.visibleText
            ? `Screen par ye likha hai: ${execRes.visibleText.slice(0, 320)}`
            : execRes.message;
        const accHint = execRes.requiresAccessibilityPermission
          ? '\n\n💡 *Optional Feature Note:* Accessibility Service abhi OFF hai (JARVIS ke normal voice, AI chat, app open, calls aur alarms bina iske chalte hain). Sirf on-screen click, scroll, screen reading aur Back/Home automation ke liye Settings → Permissions se optional Accessibility ON ki ja sakti hai.'
          : '';
        return {
          spokenResponse: spokenResult,
          displayText: `### 📲 Screen Control (${cmd})\n\n${execRes.message}${
            execRes.visibleText ? `\n\n> ${execRes.visibleText}` : ''
          }${execRes.actionDetails ? `\n\n- **Steps:** ${execRes.actionDetails}` : ''}${accHint}`,
          sessionTitle: `UI · ${cmd}`,
          structuredAction: {
            ...parsedAction,
            alreadyExecuted: true,
            verificationStatus: execRes.verificationStatus,
          },
          suggestedFollowups: ['Niche scroll karo', 'Back jao', 'Screen padho'],
        };
      }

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
            ? `Bilkul yaar, maine yeh baat yaad rakh li hai: "${saved.item.content}".`
            : `Yeh baat pehle se yaad thi mujhe, maine update kar di hai: "${saved.item.content}".`;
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

        const spokenSched = `Done! Maine "${sched.reminder.title}" ke liye ${formattedTime} ka reminder set kar diya hai.`;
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

      // 0.65. Default Digital Assistant, Native Clock Alarm, and Clock Timer handlers
      if (parsedAction.action === 'open_assistant_settings') {
        const isAndroid = appManager.isRunningInAndroidApk();
        const bridge = typeof window !== 'undefined' ? (window as any).JarvisAndroid : null;
        const alreadyDefault = Boolean(bridge?.isDefaultDigitalAssistant?.());
        if (!isAndroid) {
          const webAssistMsg =
            'Boss, Default Digital Assistant banane ka option installed Android APK mein kaam karta hai. APK install karne ke baad Settings > Voice ya Permissions se JARVIS ko Default Digital Assistant select kar sakte hain.';
          return {
            spokenResponse: webAssistMsg,
            displayText: `### 🤖 Default Digital Assistant Setup\n\n${webAssistMsg}`,
            sessionTitle: 'Default Digital Assistant',
            structuredAction: {
              ...parsedAction,
              action: 'none',
            },
            suggestedFollowups: ['Settings kholo', 'Voice settings dikhao'],
          };
        }
        const spokenAssist = alreadyDefault
          ? 'JARVIS pehle se hi aapke phone ka Default Digital Assistant set hai! Power ya Home button hold karke try kar sakte hain.'
          : 'Bilkul, main Android Default Digital Assistant setup khol raha hoon. List mein JARVIS select karein (Vivo phone par: Settings > Apps > Default apps > Digital assistant app > JARVIS).';
        return {
          spokenResponse: spokenAssist,
          displayText: `### 🤖 Default Digital Assistant (${alreadyDefault ? 'Active' : 'Setup'})\n\n${spokenAssist}\n\n- **Vivo V2065 Path:** \`Settings → Apps → Default apps → Digital assistant app → JARVIS\``,
          sessionTitle: 'Default Digital Assistant',
          structuredAction: parsedAction,
          suggestedFollowups: ['Flashlight on karo', 'Subah 6 baje ka alarm lagao'],
        };
      }

      if (parsedAction.screen === 'ClockAlarm') {
        const msg =
          parsedAction.element === 'need_am_pm'
            ? 'Boss, subah (AM) ya shaam/raat (PM) batayein — jaise "Subah 6 baje ka alarm lagao" ya "6:30 PM ka alarm set karo".'
            : parsedAction.element === 'invalid_time'
            ? 'Boss, yeh alarm time valid nahi laga. Kripya 7:30 AM ya 6:00 PM jaise sahi time bolein.'
            : 'Boss, kitne baje ka alarm lagana hai? Jaise "Subah 7 baje ka alarm lagao".';
        return {
          spokenResponse: msg,
          displayText: `### ⏰ Alarm Time Chahiye\n\n${msg}`,
          sessionTitle: 'Clock Alarm',
          structuredAction: parsedAction,
          suggestedFollowups: ['Subah 6 baje ka alarm lagao', '7:30 AM alarm set karo'],
        };
      }

      if (parsedAction.action === 'set_alarm') {
        const hh = String(parsedAction.alarmHour ?? 7).padStart(2, '0');
        const mm = String(parsedAction.alarmMinute ?? 0).padStart(2, '0');
        const isAndroid = appManager.isRunningInAndroidApk();
        const spokenAlarm = isAndroid
          ? `Bilkul, phone Clock app mein ${hh}:${mm} ka alarm set karne ke liye screen khol raha hoon.`
          : `${hh}:${mm} ka real system Clock alarm installed Android APK mein khulta hai. Web preview mein main ${hh}:${mm} ka reminder set kar sakta hoon.`;
        return {
          spokenResponse: spokenAlarm,
          displayText: `### ⏰ Alarm Setup (${hh}:${mm})\n\n${spokenAlarm}`,
          sessionTitle: `Alarm · ${hh}:${mm}`,
          structuredAction: parsedAction,
          suggestedFollowups: ['5 minute ka timer lagao', 'Flashlight on karo'],
        };
      }

      if (parsedAction.screen === 'ClockTimer') {
        const askTimer = 'Boss, kitni der ka timer lagana hai? Jaise "5 minute ka timer lagao" ya "30 second timer set karo".';
        return {
          spokenResponse: askTimer,
          displayText: `### ⏱️ Timer Duration Chahiye\n\n${askTimer}`,
          sessionTitle: 'Clock Timer',
          structuredAction: parsedAction,
          suggestedFollowups: ['5 minute ka timer lagao', '30 second ka timer lagao'],
        };
      }

      if (parsedAction.action === 'set_timer') {
        const secs = Number(parsedAction.timerSeconds || 0);
        const label = secs >= 60 && secs % 60 === 0 ? `${secs / 60} minute` : `${secs} second`;
        const isAndroid = appManager.isRunningInAndroidApk();
        const spokenTimer = isAndroid
          ? `Chalo, Clock app mein ${label} ka timer start karne ke liye bhej raha hoon.`
          : `${label} ka native Android Clock timer installed APK mein chalta hai.`;
        return {
          spokenResponse: spokenTimer,
          displayText: `### ⏱️ Timer Setup (${label})\n\n${spokenTimer}`,
          sessionTitle: `Timer · ${label}`,
          structuredAction: parsedAction,
          suggestedFollowups: ['Subah 6 baje ka alarm lagao', 'Flashlight on karo'],
        };
      }

      // 0.7. Automatic & Explicit Google Research Routing
      const isExplicitGoogleResearch =
        /\b(?:google\s*research|deep\s*research|research\s*(?:karo|karke|karna|on|baare|about)?|fact\s*check|google\s*(?:par|pe|se)\s*(?:search|research|pata))\b/i.test(
          lowerPrompt
        );
      const isDirectDeviceOrAppAction =
        parsedAction.action !== 'none' && parsedAction.action !== 'web_search_compare';
      const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      const casualMatch = !image
        ? this.matchCasualGreetingOrConversation(
            prompt,
            priorPersona,
            priorRelationship
          )
        : null;
      const isCasualChat = Boolean(casualMatch) || companionCtx.explicitSwitch;
      if (casualMatch && !isDirectDeviceOrAppAction && !options?.groundingMode && isOfflineNow) {
        return casualMatch;
      }
      const hasRealtimeTopicKeyword =
        /\b(?:weather|mausam|temperature|taapman|barish|baarish|rain|forecast|news|latest|today|aaj\s+ka|price|rate|cost|stock|share\s+price|nifty|sensex|gold|silver|petrol|diesel|match|score|train|bus|flight|metro|hospital|nearby|nearest|current\s+(?:pm|prime\s+minister|president|cm|chief\s+minister|ceo)|breaking)\b/i.test(
          lowerPrompt
        );
      const isCodingOrTechnicalConceptQuery =
        /\b(?:python|javascript|typescript|java|c\+\+|html|css|sql|bash|react|node\.?js|script|code|coding|program|algorithm|function|bug|syntax|ram|rom|cpu|gpu|quantum\s+computing|artificial\s+intelligence|machine\s+learning|neural\s+network|blockchain|short\s+answer|simple\s+hindi|difference\s+between)\b/i.test(
          lowerPrompt
        );
      const isPersonalOrFollowupContextQuery =
        !hasRealtimeTopicKeyword &&
        (/\b(?:friday|girlfriend|girl\s*friend|boyfriend|boy\s*friend|gf|bf|love\s*you|pyaar|pyar|mohabbat|emotion|emotions|feelings|jaan|baby|miss\s*you|mera|meri|mere|maine|mene|mujhko|mujhe|apna|apni|apne|my\s+|i\s+said|i\s+told|did\s+i|do\s+you\s+remember|favourite|favorite|pasand|name|naam|yaad\s+hai|pichh?li\s+baat|previously|previous\s+question|last\s+question|earlier|before\s+that|pichh?la\s+sawaal|pichh?li\s+baar|kya\s+(?:poocha|pucha|kaha|bola)|samajh\s*rahe|what\s+did\s+i\s+(?:just\s+)?ask|do\s+it\s+again|repeat\s+that|mood\b.*\bkharab)\b/i.test(
          lowerPrompt
        ) ||
          (history.length > 0 &&
            /\b(?:uska|uski|uske|usko|iska|iski|iske|woh|wo|that|this|it|he|she|him|her|his|aur\s+batao|tell\s+me\s+more|phir\s+kya|why\s*\??|how\s*\??|kaise\s*\??)\b/i.test(
              lowerPrompt
            )));
      const isAutoFactualResearchQuery =
        options?.autoResearch !== false &&
        !isDirectDeviceOrAppAction &&
        !isCasualChat &&
        !isPersonalOrFollowupContextQuery &&
        !isCodingOrTechnicalConceptQuery &&
        !intentClassifier.isPackingListQuery(lowerPrompt) &&
        !intentClassifier.isTravelPlanningQuery(lowerPrompt) &&
        (/https?:\/\/[^\s"'<>]+/i.test(prompt) ||
          /\b(?:news|latest|today|aaj\s+ka|weather|mausam|temperature|stock|share\s+price|nifty|sensex|gold\s+rate|silver\s+rate|petrol|diesel|match|score|current\s+(?:pm|prime\s+minister|president|cm|chief\s+minister|ceo)|who\s+is\s+the\s+(?:current\s+)?(?:pm|prime\s+minister|president|cm|ceo)|release\s+date|price\s+of|kitne\s+ka\s+hai|kahan\s+milega)\b/i.test(
            lowerPrompt
          ));

      if (
        isExplicitGoogleResearch ||
        isAutoFactualResearchQuery ||
        (Boolean(options?.groundingMode) && !isDirectDeviceOrAppAction && !isCasualChat && hasRealtimeTopicKeyword)
      ) {
        const researched = await this.runGoogleResearch(prompt, userName, options?.signal);
        if (researched) {
          return researched;
        }
        if (options?.signal?.aborted) {
          throw new DOMException('Request aborted by user', 'AbortError');
        }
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
            spokenResponse: `Bilkul, phone ki flashlight ${turnOn ? 'ON' : 'OFF'} kar raha hoon.`,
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
            const webVolMsg = `Haan, JARVIS voice volume adjust kar diya hai (${dirLabel}). System media volume Android APK mein control hota hai.`;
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
            spokenResponse: `Done, phone ka media volume ${dirLabel.toLowerCase()} kar diya hai.`,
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

        const androidSetMsg = `Modern Android rules ke mutabik ${settingName} background se change nahi hota, isliye maine aapke liye ${settingName} Settings panel khol diya hai.`;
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
          spokenResponse: `Bilkul, WhatsApp open kar raha hoon.`,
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
          spokenResponse: `WhatsApp open karke ${recipient} ke liye message ready kar diya hai.`,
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
        const query = (parsedAction.targetQuery || parsedAction.text || '').trim();
        if (parsedAction.action === 'play') {
          if (!query) {
            return {
              spokenResponse: 'Kaunsa song ya video play karna hai? Singer ya song ka naam batao, main abhi play karta hoon.',
              displayText: 'Kaunsa song ya video YouTube par play karna hai? Singer ya song ka naam batayein.',
              sessionTitle: 'YouTube · Song Name?',
              structuredAction: {
                app: 'YouTube',
                screen: 'Home',
                element: 'main_feed',
                text: '',
                action: 'none',
                confirmationRequired: false,
              },
              suggestedFollowups: [
                'Play Arijit Singh songs',
                'Play Hanuman Chalisa',
                'Open YouTube',
              ],
            };
          }

          const excludeIds =
            parsedAction.youtubeControl?.excludeIds ||
            liveVoiceSessionManager.getContext().playedVideoIds ||
            [];
          const initialResp: JarvisAIResponse = {
            spokenResponse: `YouTube par "${query}" chala raha hoon.`,
            displayText: `YouTube par "${query}" play karne ke liye video resolve kar raha hoon...`,
            sessionTitle: `YouTube · ${query.slice(0, 22)}`,
            structuredAction: {
              ...parsedAction,
              text: query,
              targetQuery: query,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Play another song',
              'Play a song by a different singer',
              'Open YouTube',
            ],
          };
          const resolvedResp = await this.ensureYouTubeFirstVideo(initialResp, prompt, excludeIds);
          const resolvedId = resolvedResp.structuredAction?.additionalMessage || '';
          const isVerifiedPlayback = Boolean(resolvedId && /^[a-zA-Z0-9_-]{11}$/.test(resolvedId));
          const videoTitle = resolvedResp.structuredAction?.recipient || query;
          const detectedSinger =
            parsedAction.targetPerson && !parsedAction.targetPerson.startsWith('!different_from:')
              ? parsedAction.targetPerson
              : commandManager.extractArtistFromMusicQuery(query);

          liveVoiceSessionManager.recordPlayedMusic(query, detectedSinger || undefined, resolvedId || undefined);

          if (isVerifiedPlayback) {
            resolvedResp.spokenResponse = `YouTube par "${videoTitle}" play kar raha hoon.`;
            resolvedResp.displayText = `YouTube par **${videoTitle}** play kar diya hai.`;
          } else {
            resolvedResp.spokenResponse = `YouTube par "${query}" ke search results khol raha hoon.`;
            resolvedResp.displayText = `YouTube par **"${query}"** ke search results khol diye hain. Screen par top result par tap karke playback start kar sakte hain.`;
          }
          return resolvedResp;
        }

        if (parsedAction.action === 'open') {
          liveVoiceSessionManager.updateContext({ lastApp: 'YouTube' });
          return {
            spokenResponse: 'YouTube open kar raha hoon.',
            displayText: 'YouTube open kar diya hai.',
            sessionTitle: 'YouTube Opened',
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              'Play Arijit Singh songs',
              'Play Hanuman Chalisa',
              'Open WhatsApp',
            ],
          };
        }

        if (parsedAction.action === 'search') {
          liveVoiceSessionManager.updateContext({ lastApp: 'YouTube', lastVideoQuery: query });
          return {
            spokenResponse: `YouTube open karke "${query}" search kar raha hoon.`,
            displayText: `YouTube par **"${query}"** search kar diya hai.`,
            sessionTitle: `YouTube · ${query.slice(0, 22)}`,
            structuredAction: {
              ...parsedAction,
              confirmationRequired: false,
            },
            suggestedFollowups: [
              `YouTube par ${query} play karo`,
              'Open YouTube',
              'Open WhatsApp',
            ],
          };
        }
      }

      if (parsedAction.app === 'Instagram') {
        if (parsedAction.action === 'open' && !parsedAction.text) {
          return {
            spokenResponse: `Bilkul, aapka Instagram abhi open kar raha hoon.`,
            displayText: `Maine aapka **Instagram** open kar diya hai, ${bossTitle}.`,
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
            spokenResponse: `Instagram open karke "${exactQuery}" search kar diya hai aur results screen par hain.`,
            displayText: `Maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`,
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
            spokenResponse: `Instagram open karke ${cleanName} ki profile khol di hai.`,
            displayText: `Instagram par **${cleanName}**${handleLabel} ki profile open kar di hai, ${bossTitle}.`,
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
            spokenResponse: `Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
            displayText: `Instagram open karke **${fullName}** (\`@${username}\`) ko **Follow** kar diya hai aur DM ready hai: "${dmMsg}", ${bossTitle}.`,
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
            spokenResponse: `Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
            displayText: `Instagram open karke **${fullName}** (\`@${username}\`) ki profile khol di hai aur **Follow** kar diya hai, ${bossTitle}.`,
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
          spokenResponse: `Instagram open karke ${fullName} ki profile khol di hai.`,
          displayText: `Instagram par **${fullName}** (\`@${username}\`) ki profile open kar di hai, ${bossTitle}.`,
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
          spokenResponse: `Bilkul, ${recipient} ko real phone call connect kar raha hoon.`,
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
            spokenResponse: `Done, maine music pause kar diya hai.`,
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
              ? `Chalo, agla song ${cur.title} play kar diya hai.`
              : `Pehle music storage permission allow karke apne phone ke songs load karein.`,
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
            spokenResponse: `Music storage permission allow karke phone ke songs select karein, fir main play kar dunga.`,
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
          spokenResponse: `Music list show kar di hai aur ${currentTrack.title} play kar diya hai.`,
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

        // System Camera launches via native STILL_IMAGE_CAMERA / IMAGE_CAPTURE intent on any Android OEM
        if (parsedAction.app === 'Camera') {
          if (isAndroid) {
            return {
              spokenResponse: `Bilkul, phone ka Camera abhi open kar raha hoon.`,
              displayText: `### 📷 Camera Opened\n\nMaine aapke phone ka native **Camera** open kar diya hai, ${bossTitle}.`,
              sessionTitle: 'Opened · Camera',
              structuredAction: {
                ...parsedAction,
                app: 'Camera',
                action: 'open',
                deepLink: 'intent:#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end',
                confirmationRequired: false,
              },
              suggestedFollowups: ['Flashlight on karo', 'Gallery kholo'],
            };
          }
          const webCamMsg = `Boss, phone ka native Camera app installed Android APK mein khulta hai. Web Browser preview mein alag se system Camera app launch nahi ho sakta.`;
          return {
            spokenResponse: webCamMsg,
            displayText: `### 📷 Camera (Android APK Feature)\n\n${webCamMsg}`,
            sessionTitle: 'Camera · APK Only',
            structuredAction: {
              ...parsedAction,
              app: 'Camera',
              action: 'none',
              confirmationRequired: false,
            },
            suggestedFollowups: ['Settings kholo', '5 minute ka timer lagao'],
          };
        }

        if (isAndroid) {
          const check = appManager.checkAndLaunchOnAndroid(parsedAction.app, knownApp, false);
          if (!check.installed && !isExplicitPlayStore) {
            const resolvedPkg = check.packageName || knownApp?.packageName || '';
            const psAppUrl = resolvedPkg
              ? `market://details?id=${resolvedPkg}`
              : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
            const psWebUrl = resolvedPkg
              ? `https://play.google.com/store/apps/details?id=${resolvedPkg}`
              : `https://play.google.com/store/search?q=${encodeURIComponent(parsedAction.app)}&c=apps`;
            const spokenMsg = 'Aapke phone mein ye app install nahi hai. Kya aap ise Play Store se install karna chahte hain?';

            return {
              spokenResponse: spokenMsg,
              displayText: `### 📱 App Not Installed: ${parsedAction.app}\n\n**Aapke phone mein ye app install nahi hai.**\nKya aap ise Google Play Store se install karna chahte hain?`,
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
            spokenResponse: `Bilkul, मैं ${launchedName} अभी open कर रहा हूँ।`,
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
            spokenResponse: `Bilkul, Google Play Store open कर रहा हूँ।`,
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
            spokenResponse: `Bilkul, ${knownApp!.name} अभी open कर रहा हूँ।`,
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

    let optionalCoords: { latitude: number; longitude: number } | undefined;

    try {
      const offlineSnap = offlineAIManager.getSnapshot();
      const isLiveFeedQuery =
        intentClassifier.isWeatherQuery(prompt.toLowerCase()) ||
        /\b(?:news|khabar|khabrein|samachar|समाचार|खबर|headlines|taaza|traffic|live\s+score)\b/i.test(prompt);
      const isCasualWhileOffline =
        !image &&
        Boolean(this.matchCasualGreetingOrConversation(prompt, priorPersona, priorRelationship));

      const shouldUseDedicatedOfflineEngine =
        offlineSnap.preference === 'offline' ||
        (offlineSnap.effectiveOffline && !isLiveFeedQuery && !isCasualWhileOffline);

      if (shouldUseDedicatedOfflineEngine) {
        if (image?.base64) {
          return {
            spokenResponse:
              'Abhi Offline Mode active hai. Photo AI analysis ke liye internet chahiye, lekin aap local Photo Editor studio offline use kar sakte hain.',
            displayText:
              '### 📡 Offline Mode Active\n\nCloud **Photo AI Analysis** ke liye internet connection zaroori hai. Offline mein aap local **Photo Editor Studio** use kar sakte hain ya Online mode mein switch karein.',
            sessionTitle: 'Offline · Photo Analysis',
            structuredAction: {
              app: 'JARVIS',
              screen: 'HUD',
              element: 'offline_ai',
              action: 'none',
              confirmationRequired: false,
            },
          };
        }

        const recentCtx = history.slice(-6).map((m) => ({
          sender: (m.sender === 'user' ? 'user' : 'jarvis') as 'user' | 'jarvis',
          text: String(m.displayText || m.text || ''),
        }));
        const offlineRes = await offlineAIManager.generateOfflineResponse(
          prompt,
          userName || 'Boss',
          recentCtx
        );
        return {
          spokenResponse: offlineRes.spokenResponse,
          displayText: offlineRes.displayText,
          sessionTitle:
            offlineRes.engineUsed === 'local_llm'
              ? `Offline LLM · ${offlineRes.modelName}`
              : 'Offline Assistant',
          structuredAction: {
            app: 'JARVIS',
            screen: 'HUD',
            element: 'offline_ai',
            action: 'none',
            confirmationRequired: false,
          },
        };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const offlineErr = new Error('Internet connection band hai') as Error & {
          classifiedError?: ClassifiedClientApiError;
        };
        offlineErr.classifiedError = classifyApiFailure({ isOffline: true });
        throw offlineErr;
      }

      // Fast circuit-breaker BEFORE geolocation wait: if APK already confirmed the default unconfigured preview origin is blocked,
      // answer casual chat in 0ms or jump directly to Open-Meteo / Wikipedia / News fallbacks.
      if (shouldSkipBlockedRemoteOrigin() && !hasCustomApiOriginOverride()) {
        if (!image) {
          const instantCasual = this.matchCasualGreetingOrConversation(
            prompt,
            priorPersona,
            priorRelationship
          );
          if (instantCasual) {
            return this.cleanseResponse(instantCasual, userName);
          }
        }
        const fastErr = new Error('Remote preview origin is auth-gated on APK') as Error & {
          classifiedError?: ClassifiedClientApiError;
        };
        fastErr.classifiedError = classifyApiFailure({
          status: 403,
          redirectedToAuth: true,
        });
        throw fastErr;
      }

      const explicitCityInWeather =
        /\b([a-zA-Z\u0900-\u097F]{3,28})\s+(?:ka|ki|ke|mein|me|main)\s+(?:mausam|weather|temperature|taapman|barish|baarish|forecast)/i.test(
          prompt
        ) ||
        /\b(?:mausam|weather|temperature|forecast)\s+(?:in|of|for|at|mein|me)\s+([a-zA-Z\u0900-\u097F]{3,28})\b/i.test(
          prompt
        );

      if (
        typeof navigator !== 'undefined' &&
        navigator.onLine !== false &&
        'geolocation' in navigator &&
        !explicitCityInWeather &&
        /\b(?:weather|mausam|मौसम|temperature|taapman|barish|baarish|rain|forecast|near\s+me|aas\s*paas)\b/i.test(
          prompt
        )
      ) {
        try {
          const permState =
            navigator.permissions && typeof navigator.permissions.query === 'function'
              ? (await navigator.permissions.query({ name: 'geolocation' as PermissionName })).state
              : 'prompt';
          if (permState === 'granted') {
            optionalCoords = await new Promise<{ latitude: number; longitude: number } | undefined>((resolve) => {
              const timer = window.setTimeout(() => resolve(undefined), 320);
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  window.clearTimeout(timer);
                  resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
                },
                () => {
                  window.clearTimeout(timer);
                  resolve(undefined);
                },
                { enableHighAccuracy: false, maximumAge: 10 * 60 * 1000, timeout: 300 }
              );
            });
          }
        } catch {}
      }

      const memoryContextSnippet = personalMemoryManager.getContextPromptSnippet();
      const enrichedPrompt = memoryContextSnippet
        ? `${prompt}${memoryContextSnippet}`
        : prompt;

      const payload = JSON.stringify({
        prompt: enrichedPrompt,
        userName: userName || 'Boss',
        persona: companionCtx.persona,
        voiceType: companionCtx.persona,
        relationshipMode: companionCtx.relationshipMode,
        imageBase64: image?.base64,
        imageMimeType: image?.mimeType || 'image/jpeg',
        groundingMode: Boolean(options?.groundingMode),
        autoResearch: options?.autoResearch !== false,
        coords: optionalCoords,
        conversationHistory: history.slice(-14).map((msg) => ({
          role: msg.sender === 'user' ? 'user' : 'model',
          parts: [{ text: String(msg.displayText || msg.text || '').slice(0, 1200) }],
        })),
      });

      let data: JarvisAIResponse | null = null;
      let lastClassifiedError: ClassifiedClientApiError | null = null;
      let shouldSkipFallbackChat = false;
      let relativeBackendResponded = false;

      const recordErrorPriority = (nextErr: ClassifiedClientApiError) => {
        const priority: Record<ClientApiErrorType, number> = {
          offline: 8,
          auth: 7,
          quota: 6,
          timeout: 5,
          server: 4,
          not_found: 3,
          bad_request: 2,
          unknown: 1,
        };
        if (
          !lastClassifiedError ||
          priority[nextErr.type] >= priority[lastClassifiedError.type]
        ) {
          lastClassifiedError = nextErr;
        }
      };

      // Progressive SSE Streaming path for text prompts when UI callback is provided
      if (typeof options?.onStreamChunk === 'function' && !image) {
        const streamEndpoints = getApiEndpointCandidates('/api/jarvis/chat/stream');
        for (const url of streamEndpoints) {
          if (options?.signal?.aborted) {
            throw new DOMException('Request aborted by user', 'AbortError');
          }
          let streamedDisplayText = '';
          let receivedAnyDelta = false;
          let sseReceivedError = false;
          let streamTimeoutId: ReturnType<typeof setTimeout> | null = null;
          let handshakeTimeoutId: ReturnType<typeof setTimeout> | null = null;
          const controller = new AbortController();
          const onExternalAbort = () => controller.abort();
          options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
          try {
            const handshakeMs = isNativeWebViewContext() ? 4500 : 12000;
            handshakeTimeoutId = setTimeout(() => controller.abort(), handshakeMs);
            streamTimeoutId = setTimeout(() => controller.abort(), 45000);
            const res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
              },
              body: payload,
              signal: controller.signal,
            });
            if (handshakeTimeoutId !== null) {
              clearTimeout(handshakeTimeoutId);
              handshakeTimeoutId = null;
            }
            const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
            let redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
            if (!redirectedToAuth && contentType.includes('text/html')) {
              const snippet = await res.clone().text().catch(() => '');
              if (isAuthGateUrlOrBody(res.url || '', snippet)) {
                redirectedToAuth = true;
              }
            }
            if ((redirectedToAuth || res.status === 404) && /^https?:\/\//i.test(url)) {
              markRemoteOriginBlocked(url);
            }

            if (res.ok && !redirectedToAuth && contentType.includes('text/event-stream') && res.body) {
              if (url.startsWith('/')) {
                relativeBackendResponded = true;
              }
              const reader = res.body.getReader();
              const decoder = new TextDecoder();
              let sseBuffer = '';

              const processSseFrame = (frame: string) => {
                const lines = frame.split(/\r?\n/);
                for (const line of lines) {
                  if (!line.startsWith('data:')) continue;
                  const jsonStr = line.slice(5).trim();
                  if (!jsonStr || jsonStr === '[DONE]') continue;
                  try {
                    const evt = JSON.parse(jsonStr);
                    if (evt?.type === 'delta' && typeof evt.delta === 'string' && evt.delta.length > 0) {
                      streamedDisplayText += evt.delta;
                      receivedAnyDelta = true;
                      options.onStreamChunk?.(streamedDisplayText);
                    } else if (evt?.type === 'done' && evt.response) {
                      data = evt.response;
                    } else if (evt?.type === 'error') {
                      sseReceivedError = true;
                      const sseErr = classifyApiFailure({
                        status: evt.status,
                        errorType: evt.errorType,
                        code: evt.code,
                        message: evt.error || evt.details,
                      });
                      recordErrorPriority(sseErr);
                      if (sseErr.type === 'auth' || sseErr.type === 'quota' || sseErr.type === 'bad_request') {
                        shouldSkipFallbackChat = true;
                      }
                    }
                  } catch {
                    // Ignore malformed SSE frame
                  }
                }
              };

              while (true) {
                const { value, done } = await reader.read();
                if (value) {
                  sseBuffer += decoder.decode(value, { stream: !done });
                  let sepIdx = sseBuffer.indexOf('\n\n');
                  while (sepIdx !== -1) {
                    const frame = sseBuffer.slice(0, sepIdx);
                    sseBuffer = sseBuffer.slice(sepIdx + 2);
                    processSseFrame(frame);
                    sepIdx = sseBuffer.indexOf('\n\n');
                  }
                }
                if (done) {
                  if (sseBuffer.trim()) {
                    processSseFrame(sseBuffer);
                  }
                  break;
                }
              }

              if (!data && receivedAnyDelta && streamedDisplayText.trim().length > 20) {
                data = {
                  spokenResponse: streamedDisplayText.trim(),
                  displayText: streamedDisplayText.trim(),
                };
              }
              if (data || shouldSkipFallbackChat || (sseReceivedError && url.startsWith('/'))) {
                break;
              }
            } else if (res.ok && !redirectedToAuth && contentType.includes('application/json')) {
              const parsed = await res.json();
              if (parsed && (parsed.spokenResponse || parsed.displayText)) {
                data = parsed;
                options.onStreamChunk?.(parsed.displayText || parsed.spokenResponse || '');
                break;
              }
            } else {
              const errJson = contentType.includes('json') ? await res.json().catch(() => null) : null;
              const classified = classifyApiFailure({
                status: res.status,
                errorType: errJson?.errorType,
                code: errJson?.code,
                message: errJson?.error,
                redirectedToAuth,
                nonJsonResponse: !contentType.includes('json') && !contentType.includes('text/event-stream'),
              });
              recordErrorPriority(classified);
              if (classified.type === 'quota' || classified.type === 'auth' || errJson?.code === 'AI_KEY_NOT_CONFIGURED') {
                shouldSkipFallbackChat = true;
                break;
              }
              if (isRelativeEndpointAuthoritativeResponse(url, res.status, contentType, redirectedToAuth)) {
                relativeBackendResponded = true;
                break;
              }
            }
          } catch (streamErr: any) {
            if (options?.signal?.aborted || streamErr?.name === 'AbortError') {
              if (options?.signal?.aborted) {
                throw new DOMException('Request aborted by user', 'AbortError');
              }
              recordErrorPriority(classifyApiFailure({ isTimeout: true }));
            } else {
              recordErrorPriority(
                classifyApiFailure({ message: streamErr?.message || 'Stream network error' })
              );
            }
            if (!data && receivedAnyDelta && streamedDisplayText.trim().length > 20) {
              data = {
                spokenResponse: streamedDisplayText.trim(),
                displayText: streamedDisplayText.trim(),
              };
              break;
            }
            if (
              /^https?:\/\//i.test(url) &&
              typeof window !== 'undefined' &&
              typeof (window as any).JarvisAndroid?.nativeHttpRequestAsync === 'function'
            ) {
              // Fast-hand off to /api/jarvis/chat which inspects exact HTTP status via nativeHttpRequestViaBridge
              break;
            }
          } finally {
            if (handshakeTimeoutId !== null) clearTimeout(handshakeTimeoutId);
            if (streamTimeoutId !== null) clearTimeout(streamTimeoutId);
            options?.signal?.removeEventListener('abort', onExternalAbort);
          }
        }
      }

      const rawEndpoints = getApiEndpointCandidates('/api/jarvis/chat');
      const endpoints = relativeBackendResponded
        ? rawEndpoints.filter((u) => u.startsWith('/'))
        : rawEndpoints;
      for (const url of data || shouldSkipFallbackChat ? [] : endpoints) {
        if (options?.signal?.aborted) {
          throw new DOMException('Request aborted by user', 'AbortError');
        }
        let endpointFinished = false;
        let sameOriginAuthoritative = false;
        let fatalEndpointError = false;
        for (let attempt = 0; attempt < 2 && !endpointFinished && !data; attempt++) {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 350));
          }
          try {
            const controller = new AbortController();
            const reqTimeoutMs = image?.base64 ? 42000 : 38000;
            const timeoutId = setTimeout(() => controller.abort(), reqTimeoutMs);
            const onExternalAbort = () => controller.abort();
            options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
            const res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: payload,
              signal: controller.signal,
            });
            clearTimeout(timeoutId);
            options?.signal?.removeEventListener('abort', onExternalAbort);
            const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
            const redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
            if (res.ok && !redirectedToAuth && contentType.includes('application/json')) {
              const parsed = await res.json();
              if (parsed && (parsed.spokenResponse || parsed.displayText)) {
                data = parsed;
                endpointFinished = true;
                break;
              }
            } else {
              const errJson = contentType.includes('json') ? await res.json().catch(() => null) : null;
              const classified = classifyApiFailure({
                status: res.status,
                errorType: errJson?.errorType,
                code: errJson?.code,
                message: errJson?.error,
                redirectedToAuth,
                nonJsonResponse: !contentType.includes('json'),
              });
              recordErrorPriority(classified);
              const isRelativeAuth = isRelativeEndpointAuthoritativeResponse(
                url,
                res.status,
                contentType,
                redirectedToAuth
              );
              if (isRelativeAuth) {
                sameOriginAuthoritative = true;
              }
              const isFatalAuthOrQuota =
                classified.type === 'quota' ||
                classified.type === 'auth' ||
                classified.type === 'not_found' ||
                errJson?.code === 'AI_KEY_NOT_CONFIGURED';
              if (isFatalAuthOrQuota) {
                fatalEndpointError = true;
              }
              const isGatewayRetryable = res.status === 500 || res.status === 502 || res.status === 504;
              if (
                isFatalAuthOrQuota ||
                classified.type === 'bad_request' ||
                (isRelativeAuth && !isGatewayRetryable) ||
                !classified.retryable ||
                attempt === 1
              ) {
                endpointFinished = true;
                break;
              }
            }
          } catch (fetchErr: any) {
            if (options?.signal?.aborted) {
              throw new DOMException('Request aborted by user', 'AbortError');
            }
            if (fetchErr?.name === 'AbortError') {
              recordErrorPriority(classifyApiFailure({ isTimeout: true }));
              endpointFinished = true;
            } else {
              let handledNative = false;
              if (/^https?:\/\//i.test(url)) {
                const nativeRes = await nativeHttpRequestViaBridge(url, {
                  method: 'POST',
                  body: payload,
                  timeoutMs: image?.base64 ? 42000 : 38000,
                  signal: options?.signal,
                }).catch(() => null);
                if (nativeRes?.handled) {
                  handledNative = true;
                  const nativeCt = nativeRes.contentType.toLowerCase();
                  if (nativeRes.ok && !nativeRes.redirectedToAuth && nativeCt.includes('application/json')) {
                    try {
                      const parsed = JSON.parse(nativeRes.body || 'null');
                      if (parsed && (parsed.spokenResponse || parsed.displayText)) {
                        data = parsed;
                        endpointFinished = true;
                        break;
                      }
                    } catch {}
                  }
                  let errJson: any = null;
                  if (nativeCt.includes('json')) {
                    try {
                      errJson = JSON.parse(nativeRes.body || 'null');
                    } catch {}
                  }
                  const nativeAuthGate =
                    nativeRes.redirectedToAuth ||
                    isAuthGateUrlOrBody(nativeRes.location || '', nativeRes.body || '');
                  if ((nativeAuthGate || nativeRes.status === 404) && /^https?:\/\//i.test(url)) {
                    markRemoteOriginBlocked(url);
                  }
                  const classified = classifyApiFailure({
                    status: nativeRes.status,
                    errorType: errJson?.errorType,
                    code: errJson?.code,
                    message: errJson?.error || nativeRes.error,
                    redirectedToAuth: nativeAuthGate,
                    cleartextBlocked: nativeRes.cleartextBlocked,
                    isTimeout: nativeRes.isTimeout,
                    nonJsonResponse: nativeRes.status > 0 && !nativeCt.includes('json'),
                  });
                  recordErrorPriority(classified);
                  const isFatalAuthOrQuota =
                    classified.type === 'quota' ||
                    classified.type === 'auth' ||
                    classified.type === 'not_found' ||
                    errJson?.code === 'AI_KEY_NOT_CONFIGURED';
                  if (isFatalAuthOrQuota) {
                    fatalEndpointError = true;
                  }
                  if (
                    isFatalAuthOrQuota ||
                    classified.type === 'bad_request' ||
                    !classified.retryable ||
                    attempt === 1
                  ) {
                    endpointFinished = true;
                    break;
                  }
                }
              }
              if (!handledNative) {
                const netErr = classifyApiFailure({ message: fetchErr?.message || 'Chat network error' });
                recordErrorPriority(netErr);
                if (!netErr.retryable || attempt === 1) {
                  endpointFinished = true;
                }
              }
            }
          }
        }
        if (data || sameOriginAuthoritative || fatalEndpointError) {
          break;
        }
      }

      if (options?.signal?.aborted) {
        throw new DOMException('Request aborted by user', 'AbortError');
      }

      if (!data) {
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        const resolvedError = offlineNow
          ? classifyApiFailure({ isOffline: true })
          : lastClassifiedError || classifyApiFailure({ message: 'Server unreachable' });
        const thrown = new Error(resolvedError.userMessageHi || resolvedError.message) as Error & {
          classifiedError?: ClassifiedClientApiError;
        };
        thrown.classifiedError = resolvedError;
        throw thrown;
      }

      // Safely persist auto-extracted durable personal memories when enabled by user
      if (!image && personalMemoryManager.isMemoryEnabled() && personalMemoryManager.isAutoMemoryEnabled()) {
        const candidates: Array<{ content: string; category?: 'preference' | 'personal' | 'note' | 'contact' | 'general' }> = [];
        if (Array.isArray(data.extractedMemories)) {
          for (const item of data.extractedMemories) {
            if (item && typeof item.content === 'string') {
              candidates.push({ content: item.content, category: item.category });
            }
          }
        }
        const localCandidates = personalMemoryManager.extractSafeLocalMemories(prompt);
        if (localCandidates.length > 0) {
          candidates.push(...localCandidates);
        }
        if (candidates.length > 0) {
          personalMemoryManager.saveAutoMemories(candidates);
        }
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

      if (companionCtx.explicitSwitch) {
        data.structuredAction = {
          ...(data.structuredAction || {
            app: companionCtx.persona === 'friday' ? 'Friday' : 'JARVIS',
            screen: 'Conversation',
            element: 'companion_persona',
            text: prompt,
            confirmationRequired: false,
          }),
          action:
            !data.structuredAction?.action || data.structuredAction.action === 'none'
              ? 'switch_companion_persona'
              : data.structuredAction.action,
          companionPersona: companionCtx.persona,
          relationshipMode: companionCtx.relationshipMode,
        };
      } else if (data.structuredAction) {
        data.structuredAction.companionPersona =
          data.structuredAction.companionPersona || companionCtx.persona;
        data.structuredAction.relationshipMode =
          data.structuredAction.relationshipMode || companionCtx.relationshipMode;
      }

      return await this.ensureYouTubeFirstVideo(this.cleanseResponse(data, userName), prompt);
    } catch (err: any) {
      if (options?.signal?.aborted || err?.name === 'AbortError') {
        throw new DOMException('Request aborted by user', 'AbortError');
      }
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      const classified: ClassifiedClientApiError =
        err?.classifiedError ||
        classifyApiFailure({
          isOffline: offlineNow,
          message: String(err?.message || ''),
          isTimeout: /timeout/i.test(String(err?.message || '')),
        });

      if (classified.type === 'server' || classified.type === 'unknown') {
        void selfHealingManager.reportAndAutoFix('AIManagerChatFetch', err, prompt);
      }
      if (!image) {
        const previousRecall = this.buildPreviousQuestionFallbackResponse(prompt, history, userName);
        if (previousRecall) {
          return this.cleanseResponse(previousRecall, userName);
        }
        const casualFallback = this.matchCasualGreetingOrConversation(
          prompt,
          priorPersona,
          priorRelationship
        );
        if (casualFallback) {
          return this.cleanseResponse(casualFallback, userName);
        }
      }

      const isPersonalOrConversationalQuestion =
        /\b(?:friday|girlfriend|girl\s*friend|boyfriend|boy\s*friend|gf|bf|love\s*you|pyaar|pyar|mohabbat|emotion|emotions|feelings|jaan|baby|miss\s*you|mera|meri|mere|maine|mene|mujhko|mujhe|tum|tumhe|tumse|jarvis|pichh?li|pichh?la|samajh\s*rahe|mood\b.*\bkharab|what\s+did\s+i|how\s+are\s+you|kaise\s+ho|kaisi\s+ho)\b/i.test(
          prompt
        );
      const isMissingKeyOrQuota =
        classified.code === 'AI_KEY_NOT_CONFIGURED' || classified.type === 'quota';
      const isServerErrorTestBlocked =
        classified.type === 'auth' && !isNativeWebViewContext() && !/Auth Gate|302/i.test(classified.userMessageHi);

      if (!offlineNow && !image && !isMissingKeyOrQuota && !isServerErrorTestBlocked) {
        if (intentClassifier.isWeatherQuery(prompt.toLowerCase())) {
          const directWeather = await this.fetchDirectPublicWeatherResponse(
            prompt,
            userName,
            optionalCoords
          );
          if (directWeather) {
            return this.cleanseResponse(directWeather, userName);
          }
        } else if (
          /\b(?:news|khabar|khabrein|samachar|समाचार|खबर|headlines|taaza)\b/i.test(prompt)
        ) {
          const directNews = await this.fetchDirectPublicNewsResponse(userName);
          if (directNews) {
            return this.cleanseResponse(directNews, userName);
          }
        } else if (
          (classified.type === 'not_found' ||
            classified.type === 'auth' ||
            classified.type === 'unknown' ||
            classified.type === 'timeout' ||
            classified.type === 'server') &&
          !isPersonalOrConversationalQuestion &&
          (prompt.trim().endsWith('?') ||
            prompt.trim().split(/\s+/).length >= 2 ||
            /\b(?:what\s+is|who\s+is|when\s+was|where\s+is|why\s+is|how\s+(?:many|much|does)|explain|kya\s+hai|kaun\s+hai|kitne|kitna|history|capital|batao|samjhao)\b/i.test(
              prompt
            ))
        ) {
          const directWiki = await this.fetchDirectPublicKnowledgeResponse(prompt, userName);
          if (directWiki) {
            return this.cleanseResponse(directWiki, userName);
          }
        }
      }

      const localRes = this.cleanseResponse(
        this.localProcessCommand(
          prompt,
          userName,
          !!image,
          priorPersona,
          priorRelationship
        ),
        userName
      );
      const isGenericFallback =
        localRes.displayText?.startsWith('JARVIS AI Core is synchronized') ||
        localRes.structuredAction?.element === 'generic_fallback' ||
        localRes.structuredAction?.element === 'live_feed_offline';

      if (isGenericFallback) {
        const currentRemote = getRemoteApiOrigin();
        const headingMap: Record<ClientApiErrorType, string> = {
          offline: '### 📡 Internet Connection Band Hai',
          auth: '### 🔐 AI Server Authentication / Configuration Error',
          quota: '### ⏳ AI Rate Limit / Quota Reached',
          timeout: '### ⏱️ AI Server Timeout',
          not_found: '### 🌐 Remote AI Backend Inactive (404 / Auth Gate)',
          server: '### 🛠️ AI Server Temporarily Unavailable',
          bad_request: '### ⚠️ Invalid Request',
          unknown: '### 🌐 AI Server Se Connection Nahi Bana',
        };
        const detailSuffix =
          classified.type === 'not_found'
            ? `\n\nAbhi configured server (\`${currentRemote}\`) public request accept nahi kar raha hai.\n\n- **Phone Commands Active:** Calls, Apps, Reminders, Music aur WhatsApp bina server ke bhi chalenge.\n- **Fix:** **Settings → Connected Apps → AI Server URL** verify karein.`
            : classified.type === 'auth'
            ? `\n\n- **Code:** \`${classified.code}\`\n- **Detail:** ${classified.userMessageHi}`
            : classified.type === 'quota'
            ? `\n\n${classified.userMessageHi}`
            : `\n\n${classified.userMessageHi}`;

        return {
          spokenResponse: classified.userMessageHi,
          displayText: `${headingMap[classified.type]}${detailSuffix}`,
          sessionTitle: 'Connection Notice',
          isError: true,
          errorType: classified.type,
          structuredAction: {
            app: 'JARVIS',
            screen: 'HUD',
            element: `api_error_${classified.type}`,
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Dubara try karo', 'Settings kholo'],
        };
      }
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
    let serverResearchMeta: ResearchMetadata | undefined;

    const endpoints = getApiEndpointCandidates('/api/jarvis/web-search');
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    for (const url of isOffline ? [] : endpoints) {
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
            if (data.researchMeta) {
              serverResearchMeta = data.researchMeta;
            }
            break;
          }
        }
        if (isRelativeEndpointAuthoritativeResponse(url, res.status, res.headers?.get?.('content-type') || '', Boolean(res.redirected))) {
          break;
        }
      } catch {
        if (/^https?:\/\//i.test(url)) {
          const nativeRes = await nativeHttpRequestViaBridge(url, {
            method: 'POST',
            body: JSON.stringify({ query: rawPrompt, userName }),
            timeoutMs: 12000,
          }).catch(() => null);
          if (nativeRes?.ok && nativeRes.contentType.toLowerCase().includes('json')) {
            try {
              const data = JSON.parse(nativeRes.body || 'null');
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
                if (data.researchMeta) {
                  serverResearchMeta = data.researchMeta;
                }
                break;
              }
            } catch {}
          }
        }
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
      researchMeta: serverResearchMeta,
      structuredAction: {
        ...parsedAction,
        app: 'JARVIS',
        action: 'none', // Section 31: NEVER automatically launch the Android app on check/search/compare!
        sourceLinks: verifiedLinks,
        recommendedOption: recommended,
        researchMeta: serverResearchMeta,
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

  private async fetchDirectPublicWeatherResponse(
    rawPrompt: string,
    userName: string = 'Boss',
    coords?: { latitude: number; longitude: number }
  ): Promise<JarvisAIResponse | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      let lat = coords?.latitude;
      let lon = coords?.longitude;
      let locationLabel = 'Aapki Location';
      let isDefaultLocation = false;

      const cleanedCityMatch =
        rawPrompt
          .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
          .match(/\b([a-zA-Z\u0900-\u097F]{3,28})\s+(?:ka|ki|ke|mein|me|main)\s+(?:mausam|weather|temperature|taapman|barish|baarish|forecast)/i) ||
        rawPrompt
          .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
          .match(/\b(?:mausam|weather|temperature|forecast)\s+(?:in|of|for|at|mein|me)\s+([a-zA-Z\u0900-\u097F]{3,28})\b/i) ||
        rawPrompt
          .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
          .match(/\b([a-zA-Z\u0900-\u097F]{3,28})\s+(?:mausam|weather)\b/i);
      const cityQuery = cleanedCityMatch?.[1]?.trim();

      if (cityQuery && !/^(?:aaj|abhi|kal|yahan|idhar|today|current|live|the|is)$/i.test(cityQuery)) {
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=1&language=en&format=json`;
        let geoJson: any = null;
        const geoController = new AbortController();
        const geoTimer = setTimeout(() => geoController.abort(), 3200);
        try {
          const geoRes = await fetch(geoUrl, { signal: geoController.signal });
          if (geoRes.ok) {
            geoJson = await geoRes.json();
          }
        } catch {
          const nativeGeo = await nativeHttpRequestViaBridge(geoUrl, { method: 'GET', timeoutMs: 3200 }).catch(() => null);
          if (nativeGeo?.ok) {
            try { geoJson = JSON.parse(nativeGeo.body || 'null'); } catch {}
          }
        } finally {
          clearTimeout(geoTimer);
        }
        const hit = geoJson?.results?.[0];
        if (hit && Number.isFinite(hit.latitude) && Number.isFinite(hit.longitude)) {
          lat = hit.latitude;
          lon = hit.longitude;
          locationLabel = [hit.name, hit.admin1].filter(Boolean).join(', ') || cityQuery;
        }
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        lat = 28.6139;
        lon = 77.2090;
        locationLabel = 'New Delhi, India';
        isDefaultLocation = true;
      }

      const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=1`;
      const wxController = new AbortController();
      const wxTimer = setTimeout(() => wxController.abort(), 3800);
      let wxJson: any = null;
      try {
        const wxRes = await fetch(wxUrl, { signal: wxController.signal });
        if (wxRes.ok) {
          wxJson = await wxRes.json();
        }
      } catch {
        const nativeWx = await nativeHttpRequestViaBridge(wxUrl, { method: 'GET', timeoutMs: 3800 }).catch(() => null);
        if (nativeWx?.ok) {
          try { wxJson = JSON.parse(nativeWx.body || 'null'); } catch {}
        }
      } finally {
        clearTimeout(wxTimer);
      }
      if (!wxJson) return null;

      const cur = wxJson?.current;
      if (!cur || !Number.isFinite(cur.temperature_2m)) return null;

      const temp = Math.round(cur.temperature_2m);
      const feels = Math.round(cur.apparent_temperature ?? cur.temperature_2m);
      const humidity = Math.round(cur.relative_humidity_2m ?? 0);
      const wind = Math.round(cur.wind_speed_10m ?? 0);
      const maxT = Math.round(wxJson?.daily?.temperature_2m_max?.[0] ?? temp);
      const minT = Math.round(wxJson?.daily?.temperature_2m_min?.[0] ?? temp);
      const rainProb = Math.round(wxJson?.daily?.precipitation_probability_max?.[0] ?? 0);

      const code = Number(cur.weather_code ?? 0);
      const condition =
        code === 0
          ? 'Saaf aasman (Clear sky)'
          : code <= 3
          ? 'Halke badal (Partly cloudy)'
          : code === 45 || code === 48
          ? 'Dhundh / Kohra (Fog)'
          : code >= 51 && code <= 67
          ? 'Halki ya tej barish (Rain)'
          : code >= 80 && code <= 99
          ? 'Tez barish / Garaj (Showers)'
          : 'Normal mausam';

      const spoken = `${locationLabel} mein abhi taapman ${temp} degree Celsius hai aur ${condition}. Aaj maximum ${maxT} aur minimum ${minT} degree rahega.`;
      const locationNote = isDefaultLocation
        ? `\n\n> *📍 Location Note: Shehar nahi bataya gaya tha isliye abhi **${locationLabel}** ka live mausam dikhaya hai. Apne shehar ka naam bolkar (jaise "Jaipur ka mausam") exact update le sakte hain.*`
        : '';

      return {
        spokenResponse: spoken,
        displayText: `### ☀️ Live Mausam — ${locationLabel}\n\n- **Taapman (Temp):** **${temp}°C** (Feels like **${feels}°C**)\n- **Haalat:** ${condition}\n- **Aaj Max / Min:** ${maxT}°C / ${minT}°C\n- **Nami (Humidity):** ${humidity}% · **Hawa:** ${wind} km/h · **Barish Chance:** ${rainProb}%\n- **Source:** Open-Meteo Direct Live${locationNote}`,
        sessionTitle: `Weather · ${locationLabel.slice(0, 22)}`,
        sourceLinks: [
          {
            title: `Open-Meteo Live Weather — ${locationLabel}`,
            url: 'https://open-meteo.com/',
            platform: 'Open-Meteo',
            linkType: 'official_homepage',
            verifiedDomain: 'open-meteo.com',
            isRecommended: true,
          },
        ],
        structuredAction: {
          app: 'JARVIS',
          screen: 'WeatherReport',
          element: 'live_weather',
          text: rawPrompt,
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: ['Jaipur ka mausam kaisa hai?', 'Kal barish hogi kya?'],
      };
    } catch {
      return null;
    }
  }

  private async fetchDirectPublicKnowledgeResponse(
    rawPrompt: string,
    userName: string = 'Boss'
  ): Promise<JarvisAIResponse | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      const cleanTopic = rawPrompt
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .replace(
          /\b(?:jarvis|hey|ok|please|batao|bataiye|samjhao|explain|tell\s+me|what\s+is|who\s+is|when\s+was|where\s+is|how\s+does|how\s+to|kya\s+hota\s+hai|kya\s+hote\s+hain|kya\s+hai|kaun\s+hai|kisne|banwaya|banaya|kab|hua|kahan|kise|kehte|kahte|meaning|matlab|definition|full\s+form|baare\s+mein|mein|me|kitne|kitna|hote|hain|hai|ki|ka|ke|the|a|an|of)\b/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim();
      const query = cleanTopic.length >= 2 ? cleanTopic : rawPrompt.trim();
      const hasHindi = /[\u0900-\u097F]/.test(rawPrompt);
      const primaryHost = hasHindi ? 'hi.wikipedia.org' : 'en.wikipedia.org';

      const fetchJsonFast = async (url: string): Promise<any | null> => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        try {
          const r = await fetch(url, { signal: ctrl.signal });
          if (r.ok) return await r.json();
        } catch {
          const nat = await nativeHttpRequestViaBridge(url, { method: 'GET', timeoutMs: 3500 }).catch(() => null);
          if (nat?.ok) {
            try { return JSON.parse(nat.body || 'null'); } catch {}
          }
        } finally {
          clearTimeout(t);
        }
        return null;
      };

      const searchWikiHost = async (host: string, q: string) => {
        const sUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`;
        const sJson = await fetchJsonFast(sUrl);
        const topTitle = sJson?.query?.search?.[0]?.title;
        if (!topTitle) return null;
        const sumUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(String(topTitle).replace(/\s+/g, '_'))}`;
        const sumJson = await fetchJsonFast(sumUrl);
        const extract = String(sumJson?.extract || '').trim();
        if (!extract) return null;
        const pageUrl =
          sumJson?.content_urls?.desktop?.page ||
          `https://${host}/wiki/${encodeURIComponent(String(topTitle).replace(/\s+/g, '_'))}`;
        return { host, title: String(topTitle), extract, pageUrl };
      };

      let wikiHit = await searchWikiHost(primaryHost, query);
      if (!wikiHit && primaryHost !== 'en.wikipedia.org') {
        wikiHit = await searchWikiHost('en.wikipedia.org', query);
      }
      if (!wikiHit && query.split(/\s+/).length > 2) {
        const shortQuery = query.split(/\s+/).slice(0, 2).join(' ');
        wikiHit = await searchWikiHost('en.wikipedia.org', shortQuery);
      }
      if (!wikiHit) return null;

      const shortSpoken = wikiHit.extract.split(/(?<=[.!?।])\s+/).slice(0, 2).join(' ').slice(0, 260);
      const bossLabel = userName && userName !== 'Boss' ? userName : 'dost';

      return {
        spokenResponse: shortSpoken || wikiHit.extract.slice(0, 220),
        displayText: `### 📖 ${wikiHit.title}\n\n${wikiHit.extract}\n\n- 🔗 **Source:** [Wikipedia — ${wikiHit.title}](${wikiHit.pageUrl})\n\n> *Note (${bossLabel}): Yeh fast verified Wikipedia summary bina backend server ke directly fetch ki gayi hai.*`,
        sessionTitle: `Knowledge · ${wikiHit.title.slice(0, 22)}`,
        sourceLinks: [
          {
            title: `Wikipedia · ${wikiHit.title}`,
            url: wikiHit.pageUrl,
            platform: 'Wikipedia',
            linkType: 'exact_page',
            verifiedDomain: wikiHit.host,
            isRecommended: true,
          },
        ],
        structuredAction: {
          app: 'JARVIS',
          screen: 'Knowledge',
          element: 'wikipedia_direct',
          text: wikiHit.title,
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: [`${wikiHit.title} ke baare mein aur batao`, 'Aaj ka mausam kaisa hai?'],
      };
    } catch {
      return null;
    }
  }

  private async fetchDirectPublicNewsResponse(
    userName: string = 'Boss'
  ): Promise<JarvisAIResponse | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      const rssUrl = 'https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi';
      const nativeRes = await nativeHttpRequestViaBridge(rssUrl, {
        method: 'GET',
        timeoutMs: 4500,
      }).catch(() => null);
      if (!nativeRes?.ok || !nativeRes.body) return null;
      const items: Array<{ title: string; link: string }> = [];
      const itemRegex = /<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/gi;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(nativeRes.body)) !== null && items.length < 6) {
        const title = String(m[1] || '').replace(/<[^>]+>/g, '').trim();
        const link = String(m[2] || '').trim();
        if (title) items.push({ title, link });
      }
      if (items.length === 0) return null;
      const bullets = items
        .map((it, idx) => `${idx + 1}. **${it.title}**${it.link ? ` ([Read ↗](${it.link}))` : ''}`)
        .join('\n');
      const spoken = `Aaj ki top khabrein: ${items.slice(0, 3).map((x) => x.title).join('. ')}`;
      return {
        spokenResponse: spoken,
        displayText: `### 📰 Aaj Ki Taaza Khabrein (${userName || 'Boss'})\n\n${bullets}\n\n> *Live RSS Headlines bina kisi remote backend website ke direct phone par fetch ki gayi hain.*`,
        sessionTitle: 'Top Headlines',
        sourceLinks: items.slice(0, 4).map((it) => ({
          title: it.title.slice(0, 60),
          url: it.link || 'https://news.google.com/?hl=hi&gl=IN',
          platform: 'Google News',
          linkType: 'exact_page',
          verifiedDomain: 'news.google.com',
        })),
        structuredAction: {
          app: 'JARVIS',
          screen: 'NewsFeed',
          element: 'direct_rss_news',
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: ['Aaj ka mausam kaisa hai?', 'Photo editor kholo'],
      };
    } catch {
      return null;
    }
  }

  private tryPhotoEditorIntent(
    rawPrompt: string,
    userName: string = 'Boss',
    hasImage: boolean = false
  ): JarvisAIResponse | null {
    const p = String(rawPrompt || '').trim();
    const lower = p.toLowerCase();
    if (!p) return null;
    const isApkOrAppBuild = /\b(?:apk|code|python|html|app\s+banao)\b/i.test(lower);
    if (isApkOrAppBuild) return null;

    const explicitOpenEditor =
      /\b(?:photo|image|pic|picture|tasveer|selfie)\b/i.test(lower) &&
      /\b(?:edit|editor|editing|filter|brightness|contrast|saturation|vintage|noir|black\s*(?:&|and)\s*white|b&w|crop|rotate|flip|blur|vignette|sharp|sajao|chamkao|chamka|sundar|hdr|golden)\b/i.test(
        lower
      );
    const attachedEditVerb =
      hasImage &&
      /\b(?:edit|filter|brightness|contrast|black\s*(?:&|and)\s*white|b&w|vintage|noir|crop|rotate|flip|blur|vignette|golden|vivid|dramatic|text\s*likh)\b/i.test(
        lower
      );
    if (!explicitOpenEditor && !attachedEditVerb) return null;

    const spoken = hasImage
      ? `Haan ${userName || 'Boss'}, main aapki photo Photo Editor Studio mein khol raha hoon.`
      : `JARVIS Photo Editor Studio khol raha hoon — yahan aap bina internet ke bhi filters, brightness, crop, rotate, text aur brush edits kar sakte hain.`;

    return {
      spokenResponse: spoken,
      displayText: `### 🎨 JARVIS Photo Editor Studio\n\n${spoken}\n\n- **Tools:** Filters (Vivid / Noir B&W / Vintage / Golden) · Brightness/Contrast/Warmth · Crop & Rotate · Brush Draw · Text Overlay · Save to Gallery`,
      sessionTitle: 'Photo Editor Studio',
      structuredAction: {
        app: 'PhotoEditor',
        screen: 'PhotoEditorStudio',
        element: 'photo_editor_modal',
        text: p,
        photoEditPrompt: p,
        action: 'open_photo_editor',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Black and white filter lagao',
        'Brightness badhao aur vivid karo',
        'Gallery kholo',
      ],
    };
  }

  private tryInstantMathOrUnitResponse(
    rawPrompt: string,
    userName: string = 'Boss'
  ): JarvisAIResponse | null {
    const clean = String(rawPrompt || '').trim();
    if (!clean || clean.length > 90) return null;
    const lower = clean.toLowerCase();

    // Skip questions referencing battery, time, phone numbers, years/history, or apps
    if (
      /\b(?:battery|time|baje|alarm|timer|reminder|call|phone|whatsapp|app|apk|pin|otp|price|rupay|rs)\b/i.test(
        lower
      )
    ) {
      return null;
    }

    // 1. Deterministic Percentage / GST / Discount helper
    const gstMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:par|on|pe|ka|ke|of)?\s*(\d+(?:\.\d+)?)\s*%\s*(?:gst|tax)/i);
    if (gstMatch) {
      const base = Number(gstMatch[1]);
      const pct = Number(gstMatch[2]);
      if (Number.isFinite(base) && Number.isFinite(pct)) {
        const tax = Number(((base * pct) / 100).toFixed(2));
        const total = Number((base + tax).toFixed(2));
        const spoken = `${base} par ${pct} percent GST ${tax} rupaye hoga, aur total ${total} rupaye.`;
        return {
          spokenResponse: spoken,
          displayText: `### 🧾 GST Calculation (${userName || 'Boss'})\n\n- **Base Amount:** ₹${base}\n- **GST (${pct}%):** ₹${tax}\n- **Total Payable:** **₹${total}**`,
          sessionTitle: `${pct}% GST on ${base}`,
          structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'gst', action: 'none', confirmationRequired: false },
        };
      }
    }

    const discountMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:par|on|pe|ka|ke|of)?\s*(\d+(?:\.\d+)?)\s*%\s*(?:discount|off|chhoot|choot)/i);
    if (discountMatch) {
      const base = Number(discountMatch[1]);
      const pct = Number(discountMatch[2]);
      if (Number.isFinite(base) && Number.isFinite(pct)) {
        const save = Number(((base * pct) / 100).toFixed(2));
        const finalPrice = Number((base - save).toFixed(2));
        const spoken = `${base} par ${pct} percent discount ke baad ${finalPrice} hoga. Aapko ${save} ki bachat hogi.`;
        return {
          spokenResponse: spoken,
          displayText: `### 🏷️ Discount Calculator (${userName || 'Boss'})\n\n- **Original:** ₹${base}\n- **Discount (${pct}%):** -₹${save}\n- **Final Price:** **₹${finalPrice}**`,
          sessionTitle: `${pct}% Discount`,
          structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'discount', action: 'none', confirmationRequired: false },
        };
      }
    }

    const pctHindi = lower.match(/(\d+(?:\.\d+)?)\s*(?:ka|ke|of)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)/i);
    const pctEng = lower.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s*(?:of|ka)\s*(\d+(?:\.\d+)?)/i);
    if (pctHindi || pctEng) {
      const base = Number(pctHindi ? pctHindi[1] : pctEng![2]);
      const pct = Number(pctHindi ? pctHindi[2] : pctEng![1]);
      if (Number.isFinite(base) && Number.isFinite(pct)) {
        const val = Number(((base * pct) / 100).toFixed(4));
        const spoken = `${base} ka ${pct} percent ${val} hota hai.`;
        return {
          spokenResponse: spoken,
          displayText: `### 🧮 Quick Calculation (${userName || 'Boss'})\n\n- **${pct}% of ${base}** = **${val}**\n- Total (+${pct}%): **${Number((base + val).toFixed(4))}** · Discount (-${pct}%): **${Number((base - val).toFixed(4))}**`,
          sessionTitle: `${pct}% of ${base}`,
          structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'math', action: 'none', confirmationRequired: false },
        };
      }
    }

    // 1b. Square / Square root / Cube ("144 ka square root", "12 ka square")
    const sqrtMatch = lower.match(/(?:sqrt|square\s*root|vargmul)\s*(?:of|ka)?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:ka|of)?\s*(?:square\s*root|vargmul)/i);
    if (sqrtMatch) {
      const num = Number(sqrtMatch[1] || sqrtMatch[2]);
      if (Number.isFinite(num) && num >= 0) {
        const val = Number(Math.sqrt(num).toFixed(6));
        return {
          spokenResponse: `${num} ka square root ${val} hota hai.`,
          displayText: `### 🧮 Square Root\n\n**√${num}** = **${val}**`,
          sessionTitle: `√${num}`,
          structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'math', action: 'none', confirmationRequired: false },
        };
      }
    }
    const sqMatch = lower.match(/^(\d+(?:\.\d+)?)\s*(?:ka|of)?\s*(?:square|varg)\b/i);
    if (sqMatch) {
      const num = Number(sqMatch[1]);
      if (Number.isFinite(num)) {
        const val = Number((num * num).toFixed(6));
        return {
          spokenResponse: `${num} ka square ${val} hota hai.`,
          displayText: `### 🧮 Square\n\n**${num}²** = **${val}**`,
          sessionTitle: `${num}²`,
          structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'math', action: 'none', confirmationRequired: false },
        };
      }
    }

    // 2. Deterministic fixed unit conversions (never FX rates)
    const unitMatch = lower.match(
      /^(\d+(?:\.\d+)?)\s*(km|kilometer|kilometers|m|meter|meters|cm|feet|foot|ft|inch|inches|in|mile|miles|kg|kilogram|gram|grams|g|liter|litre|l|ml|tb|gb|mb|kb|hour|hours|hr|hrs|ghanta|ghante|minute|minutes|min|second|seconds|sec|day|days|din|celsius|c|fahrenheit|f)\s+(?:to|in|mein|me|into)\s+(km|kilometer|kilometers|m|meter|meters|cm|feet|foot|ft|inch|inches|in|mile|miles|kg|kilogram|gram|grams|g|liter|litre|l|ml|tb|gb|mb|kb|hour|hours|hr|hrs|ghanta|ghante|minute|minutes|min|second|seconds|sec|day|days|din|celsius|c|fahrenheit|f)\b/i
    );
    if (unitMatch) {
      const n = Number(unitMatch[1]);
      const normUnit = (u: string): string => {
        if (/^(?:km|kilometers?)$/.test(u)) return 'km';
        if (/^(?:m|meters?)$/.test(u)) return 'm';
        if (/^(?:cm)$/.test(u)) return 'cm';
        if (/^(?:feet|foot|ft)$/.test(u)) return 'ft';
        if (/^(?:inch|inches|in)$/.test(u)) return 'in';
        if (/^(?:miles?)$/.test(u)) return 'mile';
        if (/^(?:kg|kilogram)$/.test(u)) return 'kg';
        if (/^(?:grams?|g)$/.test(u)) return 'g';
        if (/^(?:liter|litre|l)$/.test(u)) return 'l';
        if (/^(?:ml)$/.test(u)) return 'ml';
        if (/^(?:tb)$/.test(u)) return 'tb';
        if (/^(?:gb)$/.test(u)) return 'gb';
        if (/^(?:mb)$/.test(u)) return 'mb';
        if (/^(?:kb)$/.test(u)) return 'kb';
        if (/^(?:hours?|hrs?|ghant[ae])$/.test(u)) return 'hr';
        if (/^(?:minutes?|min)$/.test(u)) return 'min';
        if (/^(?:seconds?|sec)$/.test(u)) return 'sec';
        if (/^(?:days?|din)$/.test(u)) return 'day';
        if (/^(?:celsius|c)$/.test(u)) return 'c';
        if (/^(?:fahrenheit|f)$/.test(u)) return 'f';
        return u;
      };
      const from = normUnit(unitMatch[2]);
      const to = normUnit(unitMatch[3]);
      let result: number | null = null;
      const lenM: Record<string, number> = { km: 1000, m: 1, cm: 0.01, ft: 0.3048, in: 0.0254, mile: 1609.344 };
      const wtG: Record<string, number> = { kg: 1000, g: 1 };
      const volMl: Record<string, number> = { l: 1000, ml: 1 };
      const dataKb: Record<string, number> = { tb: 1024 * 1024 * 1024, gb: 1024 * 1024, mb: 1024, kb: 1 };
      const timeSec: Record<string, number> = { day: 86400, hr: 3600, min: 60, sec: 1 };

      if (from in lenM && to in lenM) result = (n * lenM[from]) / lenM[to];
      else if (from in wtG && to in wtG) result = (n * wtG[from]) / wtG[to];
      else if (from in volMl && to in volMl) result = (n * volMl[from]) / volMl[to];
      else if (from in dataKb && to in dataKb) result = (n * dataKb[from]) / dataKb[to];
      else if (from in timeSec && to in timeSec) result = (n * timeSec[from]) / timeSec[to];
      else if (from === 'c' && to === 'f') result = (n * 9) / 5 + 32;
      else if (from === 'f' && to === 'c') result = ((n - 32) * 5) / 9;

      if (result !== null && Number.isFinite(result)) {
        const rounded = Number(result.toFixed(4));
        const spoken = `${n} ${from} barabar ${rounded} ${to} hota hai.`;
        return {
          spokenResponse: spoken,
          displayText: `### 📏 Unit Conversion\n\n**${n} ${from}** = **${rounded} ${to}**`,
          sessionTitle: 'Unit Conversion',
          structuredAction: { app: 'JARVIS', screen: 'Converter', element: 'unit', action: 'none', confirmationRequired: false },
        };
      }
    }

    // 3. Pure safe arithmetic expression including Hindi words ("250 plus 150", "25 guna 4")
    const mathCleaned = clean
      .replace(/\b(?:jarvis|calculate|solve|kitna\s+hoga|kitna\s+hota\s+hai|barabar|what\s+is|equals|=|\?)\b/gi, '')
      .replace(/\b(?:plus|jodo|aur)\b/gi, '+')
      .replace(/\b(?:minus|ghatao|kam)\b/gi, '-')
      .replace(/\b(?:multiply\s+by|guna|times|into)\b/gi, '*')
      .replace(/\b(?:divide\s+by|divided\s+by|bhag)\b/gi, '/')
      .replace(/[x×]/gi, '*')
      .replace(/÷/g, '/')
      .trim();
    if (/^[\d\s+\-*/().]{3,60}$/.test(mathCleaned) && /[+\-*/]/.test(mathCleaned) && /\d/.test(mathCleaned)) {
      try {
        const val = Function(`"use strict"; return (${mathCleaned});`)();
        if (typeof val === 'number' && Number.isFinite(val)) {
          const rounded = Number(val.toFixed(6));
          const spoken = `${mathCleaned} ka jawab ${rounded} hai.`;
          return {
            spokenResponse: spoken,
            displayText: `### 🧮 Quick Answer\n\n\`${mathCleaned}\` = **${rounded}**`,
            sessionTitle: 'Quick Calculation',
            structuredAction: { app: 'JARVIS', screen: 'Calculator', element: 'math', action: 'none', confirmationRequired: false },
          };
        }
      } catch {}
    }

    return null;
  }

  public async runGoogleResearch(
    rawPrompt: string,
    userName: string = 'Boss',
    signal?: AbortSignal
  ): Promise<JarvisAIResponse | null> {
    const cleanQuery = String(rawPrompt || '').trim();
    if (!cleanQuery) return null;
    if (signal?.aborted) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

    const endpoints = getApiEndpointCandidates('/api/jarvis/research');

    for (const url of endpoints) {
      if (signal?.aborted) return null;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        const onExternalAbort = () => controller.abort();
        signal?.addEventListener('abort', onExternalAbort, { once: true });
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: cleanQuery, userName }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        signal?.removeEventListener('abort', onExternalAbort);
        const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
        const redirectedToAuth = Boolean(res.redirected && isAuthGateUrlOrBody(res.url || ''));
        if (res.ok && !redirectedToAuth && contentType.includes('application/json')) {
          const data = await res.json();
          if (data && (data.displayText || data.spokenResponse)) {
            return this.cleanseResponse(data as JarvisAIResponse, userName);
          }
        }
        if (isRelativeEndpointAuthoritativeResponse(url, res.status, contentType, redirectedToAuth)) {
          break;
        }
      } catch {
        if (signal?.aborted) return null;
        if (/^https?:\/\//i.test(url)) {
          const nativeRes = await nativeHttpRequestViaBridge(url, {
            method: 'POST',
            body: JSON.stringify({ query: cleanQuery, userName }),
            timeoutMs: 14000,
            signal,
          }).catch(() => null);
          if (nativeRes?.ok && !nativeRes.redirectedToAuth && nativeRes.contentType.toLowerCase().includes('json')) {
            try {
              const data = JSON.parse(nativeRes.body || 'null');
              if (data && (data.displayText || data.spokenResponse)) {
                return this.cleanseResponse(data as JarvisAIResponse, userName);
              }
            } catch {}
          }
        }
      }
    }

    if (intentClassifier.isWeatherQuery(cleanQuery.toLowerCase())) {
      const directWx = await this.fetchDirectPublicWeatherResponse(cleanQuery, userName);
      if (directWx) return this.cleanseResponse(directWx, userName);
    } else if (
      !/\b(?:news|khabar|khabrein|samachar|समाचार|खबर|headlines)\b/i.test(cleanQuery) &&
      /\b(?:what\s+is|who\s+is|when\s+was|where\s+is|explain|kya\s+hai|kaun\s+hai|history|capital)\b/i.test(
        cleanQuery
      )
    ) {
      const directWiki = await this.fetchDirectPublicKnowledgeResponse(cleanQuery, userName);
      if (directWiki) return this.cleanseResponse(directWiki, userName);
    }

    return null;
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
    rawPrompt: string,
    excludeIds: string[] = []
  ): Promise<JarvisAIResponse> {
    const act = data?.structuredAction;
    if (!act || String(act.app || '').toLowerCase() !== 'youtube' || act.action !== 'play') {
      return data;
    }

    const existingId =
      act.additionalMessage && /^[a-zA-Z0-9_-]{11}$/.test(act.additionalMessage)
        ? act.additionalMessage
        : act.deepLink?.match(/[?&]v=([a-zA-Z0-9_-]{11})/)?.[1] || '';

    if (existingId && !excludeIds.includes(existingId)) {
      act.additionalMessage = existingId;
      act.deepLink = `https://www.youtube.com/watch?v=${existingId}&autoplay=1`;
      act.androidIntent = `vnd.youtube://${existingId}`;
      return data;
    }

    const queryToResolve = String(act.targetQuery || act.text || commandManager.extractYouTubeQuery(rawPrompt) || '').trim();
    if (!queryToResolve) {
      return data;
    }

    const excludeParam = excludeIds.length ? `&excludeIds=${encodeURIComponent(excludeIds.slice(0, 10).join(','))}` : '';
    const ytEndpoints = getApiEndpointCandidates(
      `/api/youtube/first-video?q=${encodeURIComponent(queryToResolve)}${excludeParam}`
    );
    for (const ytUrl of ytEndpoints) {
      try {
        const res = await fetch(ytUrl);
        if (res.ok) {
          const resolved = await res.json();
          if (resolved?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(resolved.videoId)) {
            act.text = resolved.query || queryToResolve;
            act.recipient = resolved.title || queryToResolve;
            act.additionalMessage = resolved.videoId;
            act.deepLink =
              resolved.watchUrl || `https://www.youtube.com/watch?v=${resolved.videoId}&autoplay=1`;
            act.androidIntent = resolved.androidIntent || `vnd.youtube://${resolved.videoId}`;
            return data;
          }
          if (resolved?.searchOnly) {
            act.text = resolved.query || queryToResolve;
            act.additionalMessage = '';
            act.deepLink =
              resolved.watchUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(queryToResolve)}`;
            act.androidIntent =
              resolved.androidIntent || `vnd.youtube://results?q=${encodeURIComponent(queryToResolve)}`;
            return data;
          }
        }
      } catch {
        // Ignore network error and fall through to search-only fallback
      }
    }

    act.deepLink = `https://www.youtube.com/results?search_query=${encodeURIComponent(queryToResolve)}`;
    act.androidIntent = `vnd.youtube://results?q=${encodeURIComponent(queryToResolve)}`;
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

    const queryToResolve = String(clientResolved.query || act.text || rawPrompt || '').trim();
    if (!queryToResolve) {
      return {
        ...act,
        action: 'none',
        confirmationRequired: false,
      };
    }
    const igEndpoints = getApiEndpointCandidates(
      `/api/instagram/resolve-profile?q=${encodeURIComponent(queryToResolve)}`
    );
    for (const igUrl of igEndpoints) {
      try {
        const res = await fetch(igUrl);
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

    const companionName =
      data.structuredAction?.companionPersona === 'friday' ? 'Friday' : 'Jarvis';
    const scrub = (str: string): string => {
      if (!str || typeof str !== 'string') return str;
      return str
        .replace(/J\.A\.R\.V\.I\.S\./gi, companionName)
        .replace(/gemini[- ]*4[- ]*(?:hydrogen|neon|carbon)/gi, companionName)
        .replace(/gemini[- ]*3\.8[- ]*flash/gi, companionName)
        .replace(/gemini[- ]*3\.8/gi, companionName)
        .replace(/gemini[- ]*flash/gi, companionName)
        .replace(/gemini[- ]*pro/gi, companionName)
        .replace(/\bgemini\b/gi, companionName)
        .replace(/\bgoogle gemini\b/gi, companionName)
        .replace(/\b(?:openai|chatgpt|gpt-4o(?:-mini)?)\b/gi, companionName);
    };

    const polishNaturalReply = (text: string): string => {
      if (!text || typeof text !== 'string') return 'Haan, batao kya karna hai?';
      return scrub(text).trim();
    };

    return {
      ...data,
      spokenResponse: polishNaturalReply(data.spokenResponse),
      displayText: scrub(data.displayText),
      suggestedFollowups: data.suggestedFollowups?.map((s) => scrub(s)),
    };
  }

  private localProcessCommand(
    prompt: string,
    userName: string,
    hasImage: boolean = false,
    overridePersona?: CompanionPersona,
    overrideRelationship?: RelationshipMode
  ): JarvisAIResponse {
    const safePrompt = String(prompt || '');
    const companionCtx = this.resolveCompanionContext(
      safePrompt,
      overridePersona,
      overrideRelationship
    );
    const action = commandManager.parseNaturalCommand(safePrompt);
    const p = safePrompt.toLowerCase();
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    if (hasImage) {
      const photoEditRes = this.tryPhotoEditorIntent(safePrompt, userName, true);
      if (photoEditRes) {
        return photoEditRes;
      }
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

    const localCasual = this.matchCasualGreetingOrConversation(
      safePrompt,
      companionCtx.persona,
      companionCtx.relationshipMode
    );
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
          ? `Train ticket sabse sasti official I R C T C website ya Rail Connect app par U P I se book karne par padti hai kyunki wahan zero agent charge lagta hai. Maine sabhi direct links screen par de diye hain.`
          : `Maine "${action.text || safePrompt}" ke liye trusted sources compare karke direct links screen par de diye hain.`,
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
          spokenResponse: `Kya main ${recipient} (${number}) par call connect karke aapka message bolun? Ek baar confirm kar dein.`,
          displayText: `### 📞 AI Auto-Call, Speak & Auto-Cut (${bossTitle})\n\n- **Target:** ${recipient} (\`${number}\`)\n- **Message to Speak on Call:**\n  > *"${action.additionalMessage}"*\n- **Security:** Confirmation required before dialing\n- **Auto-Disconnect:** Call will automatically disconnect right after speaking.\n\n[📞 Dial Now](tel:${number})`,
          sessionTitle: `Auto Call · ${recipient}`,
          structuredAction: secureAction,
          suggestedFollowups: ['Haan call connect karo', 'Cancel', 'Message badlo'],
        };
      }

      return {
        spokenResponse: `Kya main ${recipient} (${number}) par call lagau? Confirm kar dein.`,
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
          spokenResponse: `Done, offline music pause kar diya hai.`,
          displayText: `### ⏸️ Offline Music Paused\n\nAudio stream stopped. You can resume anytime from the lockscreen controls or by saying "Play music", ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Resume music', 'Next song', 'Open Playlist'],
        };
      }
      if (action.text === 'next') {
        return {
          spokenResponse: `Chalo, next track par skip kar diya hai.`,
          displayText: `### ⏭️ Next Offline Track Playing\n\nSynchronized with lockscreen MediaSession controls, ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Pause music', 'Add Local Songs', 'Volume full karo'],
        };
      }
      return {
        spokenResponse: `Offline music play kar raha hoon. Phone lock hone par bhi chalta rahega.`,
        displayText: `### 🎵 Offline Music Engine Active\n\n- **Mode:** Zero-Internet Audio Synthesizer\n- **Background Keep-Alive:** Enabled\n- **Lockscreen Media Controls:** Active\n- **Local Songs Supported:** Select local MP3s anytime.`,
        structuredAction: action,
        suggestedFollowups: ['Pause music', 'Next song', 'Local MP3 add karo', 'Phone lock mode'],
      };
    }

    // Standby / Lockscreen Mode
    if (action.text === 'toggle_standby') {
      return {
        spokenResponse: `Standby lockscreen mode start kar raha hoon. Background voice detection active rahegi.`,
        displayText: `### 🔒 Standby / Lockscreen HUD Activated\n\n- **Display:** Deep OLED Minimal Clock\n- **WakeLock:** Active (keeps device ready)\n- **Voice Trigger:** Say "Hey Jarvis" or "Call Papa" anytime while locked, ${bossTitle}.`,
        structuredAction: action,
        suggestedFollowups: ['Unlock screen', 'Call Papa', 'Offline music chalao'],
      };
    }

    // APK, GitHub & App / Game Installation Queries
    if (
      p.includes('apk') ||
      p.includes('github') ||
      p.includes('release') ||
      (p.includes('download') && (p.includes('app') || p.includes('game') || p.includes('kese') || p.includes('kaise'))) ||
      p.includes('install app') ||
      p.includes('install game') ||
      (/\b(?:install|instaal|intall|tarika|tareeka)\b/i.test(p) && /\b(?:app|game|khel|widget|tool|isko|ise|banaya|banwaya)\b/i.test(p))
    ) {
      const allBuilt = dynamicFeatureManager.getAll();
      const wantsGame = /\b(?:game|khel)\b/i.test(p);
      const latestFeature =
        (wantsGame
          ? allBuilt.find((f) => dynamicFeatureManager.isBuiltGameFeature(f))
          : undefined) ||
        allBuilt[0] ||
        null;
      if (
        latestFeature &&
        !p.includes('jarvis') &&
        !p.includes('github') &&
        (/\b(?:is\s+app|ye\s+app|yeh\s+app|this\s+app|is\s+game|ye\s+game|yeh\s+game|this\s+game|built|banaye|banaya|banwaya|isko|ise|widget|tool|game)\b/i.test(p) ||
          !p.includes('apk'))
      ) {
        const guide = dynamicFeatureManager.buildInstallGuideResponse(latestFeature);
        return {
          spokenResponse: guide.spokenResponse,
          displayText: guide.displayText,
          dynamicFeatureId: latestFeature.id,
          suggestedFollowups: [
            latestFeature.triggers?.[0] || latestFeature.name,
            'No-Root APK Studio kholo',
          ],
        };
      }
      return {
        spokenResponse: `Maine APK Download aur Direct Android Install guide screen par open kar di hai.`,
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
        spokenResponse: `Mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.`,
        displayText: `### 👨‍💻 Created by Mohit\n\nMujhe **Mohit** ne banaya aur develop kiya hai! **Mohit** hi mere creator, developer aur Boss hain.`,
        suggestedFollowups: ['Tum kaun ho?', 'YouTube par video play karo', 'WhatsApp par message bhejo'],
      };
    }

    // Identity & Self-Introduction inquiries ("who are you", "apne baare mein batao", "tum kaun ho", "introduce yourself")
    if (
      p.includes('who are you') ||
      p.includes('kaun ho') ||
      p.includes('what are you') ||
      p.includes('introduce yourself') ||
      p.includes('tell me about yourself') ||
      p.includes('apne baare') ||
      p.includes('apne bare') ||
      p.includes('khud ke baare') ||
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
      const isFriday = companionCtx.persona === 'friday';
      const isPartner = companionCtx.promptIsRomantic;
      if (isFriday) {
        return {
          spokenResponse: isPartner
            ? `Main Friday hoon — tumhari caring AI girlfriend aur companion, jise Mohit ne banaya hai! Main dil se tumhara khayal rakhti hoon aur phone ke saare kaam mein bhi madad karti hoon.`
            : `Main Friday hoon — aapki personal female AI companion aur Android assistant, jise Mohit ne banaya hai! Main phone calls, YouTube, WhatsApp, reminders, live news-weather, aur aapki har baat mein saath rehti hoon.`,
          displayText: isPartner
            ? `### 💕 Main Friday hoon (${userName || 'Boss'})\n\nMujhe **Mohit** ne banaya hai — abhi main aapki **caring AI companion** hoon!\n\n- **Dil se saath:** Jab aap pyaar se baat karein tab warm care, aur har mood mein aapka khayal rakhna.\n- **Smart Assistant:** Phone calls, WhatsApp/Instagram help, YouTube music-videos, reminders, aur live mausam-khabrein.`
            : `### ✨ Hello ${bossTitle}, main Friday hoon\n\nMujhe **Mohit** ne banaya hai taaki main aapki ek warm, caring aur smart female companion ban sakun.\n\n- **Dost jaisa saath:** Mood samajhkar baat karna, thodi hansi-masti aur zaruri baatein yaad rakhna.\n- **Smart Assistant:** Phone calls, WhatsApp/Instagram help, YouTube music-videos, reminders, aur live mausam-khabrein.\n\nBataiye, aaj main aapki kya help karoon?`,
          structuredAction: {
            app: 'Friday',
            screen: 'HUD',
            element: 'companion_persona',
            text: 'Friday',
            action: companionCtx.explicitSwitch ? 'switch_companion_persona' : 'none',
            companionPersona: companionCtx.persona,
            relationshipMode: companionCtx.relationshipMode,
            confirmationRequired: false,
          },
          suggestedFollowups: ['Friday kaisi ho?', 'Aaj ka mausam aur news batao', 'Koi mast joke sunao'],
        };
      }

      return {
        spokenResponse: `Main Jarvis hoon — aapka personal AI dost aur Android assistant, jise Mohit ne banaya hai! Main phone calls, YouTube, WhatsApp, reminders, live news-weather, aur aapki daily baaton mein har waqt saath rehta hoon.`,
        displayText: `### Namaste ${bossTitle}, main Jarvis hoon\n\nMujhe **Mohit** ne banaya hai taaki main aapka ek smart, friendly aur bharosemand companion ban sakun.\n\n- **Dost jaisa saath:** Mood samajhkar baat karna, thodi hansi-masti aur zaruri personal baatein yaad rakhna.\n- **Smart Assistant:** Phone calls, WhatsApp/Instagram help, YouTube music-videos, reminders, aur live mausam-khabrein.\n\nBataiye, aaj main aapki kya help karun?`,
        structuredAction: {
          app: 'JARVIS',
          screen: 'HUD',
          element: 'companion_persona',
          text: 'Jarvis',
          action: companionCtx.explicitSwitch ? 'switch_companion_persona' : 'none',
          companionPersona: 'jarvis',
          relationshipMode: 'friend',
          confirmationRequired: false,
        },
        suggestedFollowups: ['Tumhe kisne banaya hai?', 'Aaj ka mausam aur news batao', 'Koi mast joke sunao'],
      };
    }

    // YouTube: Search & Play Video
    if (action.app === 'YouTube') {
      if (action.action === 'play') {
        return {
          spokenResponse: `Chalo, YouTube par "${action.text}" video play kar raha hoon.`,
          displayText: `Dispatched YouTube search & auto-play for **"${action.text}"**.\n- Launching \`com.google.android.youtube\`\n- Injecting query into search bar\n- Auto-starting top video stream, ${bossTitle}`,
          structuredAction: action,
          suggestedFollowups: ['Next video play karo', 'Volume badhao', 'Pause video'],
        };
      }
      if (action.action === 'search') {
        return {
          spokenResponse: `YouTube par "${action.text}" search kar raha hoon.`,
          displayText: `Dispatched YouTube search for **"${action.text}"**. Launching intent handler, ${bossTitle}.`,
          structuredAction: action,
          suggestedFollowups: ['Play first video', 'Filter by 4K', 'Search CarryMinati'],
        };
      }
      return {
        spokenResponse: `Bilkul, YouTube open kar raha hoon.`,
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
          spokenResponse: `Instagram open karke "${exactQuery}" search kar diya hai aur results screen par hain.`,
          displayText: `Maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`${exactQuery} ki Instagram profile kholo`, 'WhatsApp open karo'],
        };
      }
      const handle = (action.recipient || '').replace(/^@/, '');
      const fullName = action.text || handle || 'User';
      if (action.action === 'open_profile') {
        return {
          spokenResponse: `Instagram par ${fullName} ki profile open kar di hai.`,
          displayText: `Instagram par **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ki profile open kar di hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`Instagram par ${fullName} ko follow karo`, 'WhatsApp open karo'],
        };
      }
      if (action.action === 'follow_and_dm') {
        return {
          spokenResponse: `Instagram open karke ${fullName} ko follow kar diya hai aur message ready hai.`,
          displayText: `Instagram open karke **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ko **Follow** kar diya hai aur DM ready hai: "${action.additionalMessage || ''}", ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: ['Instagram open karo', 'WhatsApp open karo', 'YouTube open karo'],
        };
      }
      if (action.action === 'follow') {
        return {
          spokenResponse: `Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
          displayText: `Instagram open karke **${fullName}**${handle ? ` (\`@${handle}\`)` : ''} ki profile khol di hai aur **Follow** kar diya hai, ${bossTitle}.`,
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
          spokenResponse: `Instagram par "${fullName}" search kar diya hai.`,
          displayText: `Instagram par **"${fullName}"** search kar diya hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: [`${fullName} ki Instagram profile kholo`, 'WhatsApp open karo'],
        };
      }
      return {
        spokenResponse: `Bilkul, aapka Instagram abhi open kar raha hoon.`,
        displayText: `Maine aapka **Instagram** open kar diya hai, ${bossTitle}.`,
        structuredAction: { ...action, confirmationRequired: false },
        suggestedFollowups: ['Instagram par Akshay Kumar ko search karo', 'WhatsApp open karo'],
      };
    }

    // WhatsApp: Open or Search Contact & Send Message
    if (action.app === 'WhatsApp') {
      if (action.action === 'open') {
        return {
          spokenResponse: `Bilkul, aapka WhatsApp abhi open kar raha hoon.`,
          displayText: `### 💬 WhatsApp Opened\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.`,
          structuredAction: { ...action, confirmationRequired: false },
          suggestedFollowups: ['Papa ko WhatsApp par message bhejo', 'YouTube open karo'],
        };
      }
      return {
        spokenResponse: `WhatsApp open karke ${action.recipient} ke liye message ready kar diya hai.`,
        displayText: `### 💬 Opening WhatsApp Chat for ${action.recipient}\n\n- **Recipient:** ${action.recipient}\n- **Message:** "${action.text}"`,
        structuredAction: { ...action, confirmationRequired: false },
        suggestedFollowups: ['WhatsApp open karo', 'YouTube open karo', 'Papa ko call lagao'],
      };
    }

    // Chrome
    if (action.app === 'Chrome') {
      return {
        spokenResponse: `Google par search kar raha hoon: "${action.text}".`,
        displayText: `Google Chrome launched with query: **"${action.text}"** for ${bossTitle}.`,
        structuredAction: action,
        suggestedFollowups: ['Latest news', 'Search tech specs', 'Open bookmarks'],
      };
    }

    // Help, Support & Contact Queries (ONLY explicit JARVIS / Developer support requests)
    if (
      /\b(?:jarvis\s+(?:help|support)|developer\s*(?:contact|support|number|email|se\s+baat)|mohit\s*(?:contact|support|number|email)|app\s*(?:help|support)|customer\s*care|bug\s*report|feedback\s*bhejo|contact\s+developer)\b/i.test(
        p
      )
    ) {
      return {
        spokenResponse: `JARVIS support ke liye aap developer ko WhatsApp number 8829049423 ya email mohitgurjar988729@gmail.com par message bhej sakte hain.`,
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
        (p.includes('jaipur') &&
          p.includes('sikar') &&
          /\b(?:kaise|jaane|jane|sasta|tareeka|tarika|route|bus|train|time|timing|distance|ticket|fare|kiraya)\b/i.test(
            p
          )) ||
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

    // D2. WEATHER & NEWS HONEST OFFLINE GUARD (Never fabricate temperatures or headlines!)
    if (
      intentClassifier.isWeatherQuery(p) ||
      /\b(?:news|khabar|khabrein|samachar|समाचार|खबर|headlines|taaza\s*khabar|taza\s*khabar)\b/i.test(p)
    ) {
      return {
        spokenResponse: `Abhi live mausam aur taaza khabrein fetch nahi ho paayein kyunki server ya internet connection unreachable hai. Network check karke dobara try karein.`,
        displayText: `### 🌐 Live Weather & News Server Unreachable\n\nLive mausam aur taaza khabrein (Open-Meteo & Google News RSS) abhi fetch nahi ho paayein. Bina verified live data ke main koi fake temperature ya headline nahi dikhaunga.\n\n- Kripya internet connection check karein ya thodi der baad dobara try karein.`,
        sessionTitle: 'Live Feed Unavailable',
        isError: true,
        structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'live_feed_offline', action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Aaj ki top news aur weather batao', 'Jaipur ka mausam kaisa hai?'],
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

    const isFridayFallback = companionCtx.persona === 'friday';
    return {
      spokenResponse: isFridayFallback
        ? `Haan main Friday yahin hoon! 😊 Bolo kya baat karni hai ya aaj kaunsa kaam saath mein karein?`
        : `Haan dost, main yahin hoon! Batao kya baat karni hai ya aaj kaunsa kaam saath mein karein?`,
      displayText: isFridayFallback
        ? `Haan **${bossTitle}**, main Friday yahin hoon aur sun rahi hoon!\n\nAap mujhse normally baat kar sakte hain, ya koi bhi kaam bol sakte hain — jaise apps kholna, YouTube chalana, WhatsApp message, ya live search.`
        : `Haan **${bossTitle}**, main yahin hoon aur sun raha hoon!\n\nAap mujhse normally baat kar sakte hain, ya koi bhi kaam bol sakte hain — jaise apps kholna, YouTube chalana, WhatsApp message, ya live search.`,
      structuredAction: {
        app: isFridayFallback ? 'Friday' : 'JARVIS',
        screen: 'HUD',
        element: 'generic_fallback',
        action: companionCtx.explicitSwitch ? 'switch_companion_persona' : 'none',
        companionPersona: companionCtx.persona,
        relationshipMode: companionCtx.relationshipMode,
        confirmationRequired: false,
      },
      suggestedFollowups: [
        isFridayFallback ? 'Kaisi ho Friday?' : 'Kaise ho Jarvis?',
        isFridayFallback ? 'Aaj ka mausam aur news batao' : 'Hello Friday',
        'Phone ki battery jaldi kyu khatam hoti hai?',
        'Sikar jaate waqt kya-kya lekar jaun?',
      ],
    };
  }

  private buildPreviousQuestionFallbackResponse(
    prompt: string,
    history: ChatMessage[],
    userName: string
  ): JarvisAIResponse | null {
    const p = String(prompt || '').toLowerCase();
    const isAskingPreviousQuestion =
      /\b(?:what\s+did\s+i\s+(?:just\s+|previously\s+)?ask|what\s+was\s+my\s+(?:last|previous)\s+question|previously\s+asked|pichh?la\s+sawaal|pichh?li\s+baar\s+(?:(?:maine|tumse)\s+){0,2}kya\s+(?:poocha|pucha|kaha|bola)|maine\s+(?:(?:abhi|tumse)\s+){0,2}kya\s+(?:poocha|pucha|kaha|bola))\b/i.test(
        p
      );
    if (!isAskingPreviousQuestion) return null;

    const normalizedPrompt = prompt.trim().toLowerCase();
    const priorUserMessages = history.filter((m) => m.sender === 'user');
    // Skip trailing entry if historySnapshot already includes the current prompt
    const candidates =
      priorUserMessages.length > 0 &&
      String(priorUserMessages[priorUserMessages.length - 1]?.text || priorUserMessages[priorUserMessages.length - 1]?.displayText || '')
        .trim()
        .toLowerCase() === normalizedPrompt
        ? priorUserMessages.slice(0, -1)
        : priorUserMessages;

    const lastUserMsg = candidates.length > 0 ? candidates[candidates.length - 1] : null;
    if (!lastUserMsg) {
      const noPrev = 'Is conversation mein aapka pehla sawaal yahi hai — isse pehle aapne kuch nahi poocha tha.';
      return {
        spokenResponse: noPrev,
        displayText: noPrev,
        sessionTitle: 'Conversation History',
        structuredAction: { app: 'JARVIS', screen: 'Conversation', element: 'history_recall', action: 'none', confirmationRequired: false },
      };
    }

    const prevText = String(lastUserMsg.displayText || lastUserMsg.text || '').trim();
    const reply = `Pichle message mein aapne poocha tha: "${prevText}"`;
    return {
      spokenResponse: reply,
      displayText: `Pichle message mein aapne yeh poocha tha (${userName || 'Boss'}):\n\n> **${prevText}**`,
      sessionTitle: 'Previous Question Recall',
      structuredAction: { app: 'JARVIS', screen: 'Conversation', element: 'history_recall', action: 'none', confirmationRequired: false },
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
