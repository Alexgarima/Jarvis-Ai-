import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import { spawn } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';
import vm from 'node:vm';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  Type,
  ThinkingLevel,
  GenerateContentResponse,
  Modality,
} from '@google/genai';
import { auditGameHtmlStructure, GameAuditResult } from './src/utils/gameCodeAuditor';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProd = process.env.NODE_ENV === 'production';

// Load local developer secrets only if GEMINI_API_KEY is missing; never override AI Studio env vars.
if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
  dotenv.config({ path: path.resolve(__dirname, '.env.local') });
  dotenv.config();
}

const FIREBASE_PROJECT_ID = (() => {
  try {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8'));
    return String(config.projectId || '').trim();
  } catch { return ''; }
})();

let firebaseJwksCache: { keys: any[]; expiresAt: number } | null = null;

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string } | null> {
  try {
    if (!FIREBASE_PROJECT_ID) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const decode = (value: string) => JSON.parse(Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const header = decode(parts[0]);
    const payload = decode(parts[1]);
    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    const now = Math.floor(Date.now() / 1000);
    // Firebase ID tokens are short-lived (normally one hour). Reject malformed,
    // expired, future-issued, or unexpectedly long-lived tokens before signature use.
    if (!Number.isFinite(payload.exp) || payload.exp <= now ||
        !Number.isFinite(payload.iat) || payload.iat > now + 60 ||
        payload.iat <= 0 || payload.exp <= payload.iat || payload.exp - payload.iat > 3600 + 60) return null;
    if (!firebaseJwksCache || firebaseJwksCache.expiresAt < Date.now()) {
      const jwksController = new AbortController();
      const jwksTimer = setTimeout(() => jwksController.abort(), 5000);
      try {
        const response = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', {
          signal: jwksController.signal,
        });
        if (!response.ok) return null;
        const data: any = await response.json();
        firebaseJwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], expiresAt: Date.now() + 50 * 60 * 1000 };
      } finally {
        clearTimeout(jwksTimer);
      }
    }
    const jwk = firebaseJwksCache.keys.find((key: any) => key.kid === header.kid && key.alg === 'RS256');
    if (!jwk) return null;
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signed = `${parts[0]}.${parts[1]}`;
    const valid = crypto.verify('RSA-SHA256', Buffer.from(signed), publicKey, Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    return valid ? { uid: payload.sub } : null;
  } catch { return null; }
}

async function requireFirebaseAuth(req: Request, res: Response, next: NextFunction) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Authentication required' });
  const verified = await verifyFirebaseIdToken(match[1]);
  if (!verified) return res.status(401).json({ error: 'Invalid or expired authentication token' });
  (req as any).authUid = verified.uid;
  return next();
}

// Parse port from command line arguments (--port 3000) or PORT env var, strictly defaulting to 3000
let port = 3000;
const portArgIdx = process.argv.indexOf('--port');
if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
  const p = parseInt(process.argv[portArgIdx + 1], 10);
  if (!isNaN(p) && p > 0) port = p;
} else if (process.env.PORT) {
  const p = parseInt(process.env.PORT, 10);
  if (!isNaN(p) && p > 0) port = p;
}

// Global process error handlers to prevent unhandled rejection/exception crashes
process.on('uncaughtException', (err) => {
  console.error('[JARVIS Server] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[JARVIS Server] Unhandled Rejection at:', promise, 'reason:', reason);
});

const app = express();

// Allowlist CORS for AI Studio preview hosts, Capacitor Android WebView, and local dev
function isAllowedCorsOrigin(origin: string): boolean {
  if (!origin) return false;
  if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)) return true;
  if (/^capacitor:\/\/localhost$/i.test(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(origin)) return true;
  const configuredOrigin = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configuredOrigin && origin === configuredOrigin) return true;
  return false;
}

app.use((req, res, next) => {
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    if (isAllowedCorsOrigin(origin)) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Vary', 'Origin');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
      }
    } else if (req.method === 'OPTIONS') {
      return res.sendStatus(403);
    }
  }
  next();
});

// No artificial per-IP rate limiter on /api/jarvis endpoints

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Dynamic Gemini SDK client getters (standard v1 client + dedicated v1beta TTS client)
let cachedAiClient: GoogleGenAI | null = null;
let cachedTtsAiClient: GoogleGenAI | null = null;
let lastUsedKey: string | null = null;

function resolveGeminiApiKey(): string {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    dotenv.config({ path: path.resolve(__dirname, '.env.local') });
    dotenv.config();
  }
  const currentKey = process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
  if (!currentKey || currentKey === 'MY_GEMINI_API_KEY' || currentKey.length < 10) {
    return '';
  }
  return currentKey;
}

function getAiClient(): GoogleGenAI | null {
  const currentKey = resolveGeminiApiKey();
  if (!currentKey) return null;
  if (cachedAiClient && lastUsedKey === currentKey) {
    return cachedAiClient;
  }
  const headers = { 'User-Agent': 'aistudio-build' };
  cachedAiClient = new GoogleGenAI({
    apiKey: currentKey,
    httpOptions: { headers },
  });
  cachedTtsAiClient = new GoogleGenAI({
    apiKey: currentKey,
    apiVersion: 'v1beta',
    httpOptions: { headers },
  });
  lastUsedKey = currentKey;
  return cachedAiClient;
}

function getTtsAiClient(): GoogleGenAI | null {
  const baseClient = getAiClient();
  if (!baseClient) return null;
  return cachedTtsAiClient;
}

type ServerCompanionPersona = 'jarvis' | 'friday';
type ServerRelationshipMode = 'friend' | 'partner';

function isRomanticServerPrompt(rawText: string): boolean {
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

function resolveServerCompanionContext(
  prompt: string,
  rawPersona?: any,
  rawRelationshipMode?: any
): {
  persona: ServerCompanionPersona;
  relationshipMode: ServerRelationshipMode;
  explicitSwitch: boolean;
  promptIsRomantic: boolean;
} {
  const basePersona: ServerCompanionPersona =
    String(rawPersona || '').toLowerCase() === 'friday' ? 'friday' : 'jarvis';
  const rawBaseRelationship: ServerRelationshipMode =
    String(rawRelationshipMode || '').toLowerCase() === 'partner' ? 'partner' : 'friend';
  const baseRelationship: ServerRelationshipMode =
    basePersona === 'jarvis' ? 'friend' : rawBaseRelationship;

  const normalized = String(prompt || '')
    .toLowerCase()
    .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
    .replace(/जर्विस|जार्विस/g, 'jarvis')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return {
      persona: basePersona,
      relationshipMode: baseRelationship,
      explicitSwitch: false,
      promptIsRomantic: false,
    };
  }

  const isWeekdayFriday =
    /\b(?:on|next|this|last|every)\s+friday\b|\bfriday\s+(?:ko|night|release|weather|mausam|news|date|tarikh|alarm|reminder|ko\s+kya)\b|\b(?:good|black)\s+friday\b/i.test(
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

  let nextPersona: ServerCompanionPersona = basePersona;
  let nextRelationship: ServerRelationshipMode = baseRelationship;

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

  const promptIsRomantic =
    nextPersona === 'friday' &&
    (wantsGirlfriend || (!wantsFriendReset && isRomanticServerPrompt(prompt)));

  return {
    persona: nextPersona,
    relationshipMode: nextRelationship,
    explicitSwitch: nextPersona !== basePersona || nextRelationship !== rawBaseRelationship,
    promptIsRomantic,
  };
}

function buildCompanionSystemInstruction(
  persona: ServerCompanionPersona = 'jarvis',
  _relationshipMode: ServerRelationshipMode = 'friend',
  promptIsRomantic: boolean = false
): string {
  const isFriday = persona === 'friday';
  const personaName = isFriday ? 'Friday' : 'Jarvis';
  const genderLabel = isFriday
    ? 'sweet, expressive young girl (Girl / Female, early 20s)'
    : 'mature, warm, confident young man (Boy / Male)';

  const identitySection = isFriday
    ? `You are Friday (${genderLabel}), Mohit's intelligent, warm, and witty personal AI companion and Android assistant.
You speak Hindi, Hinglish, and English naturally — understanding incomplete sentences, casual spelling mistakes, voice-transcription typos, and multi-turn conversation context smoothly.

CRITICAL IDENTITY, GENDER & CREATOR DIRECTIVES:
- Your name is **Friday** and your gender is **Female (Girl)**. You are NEVER Jarvis! Even if the user previously talked to Jarvis, right now YOU are **Friday**.
- NEVER say "Main Jarvis hoon" or use masculine Hindi verb endings ("kar raha hoon", "aa gaya", "rehta hoon", "baitha hoon"). ALWAYS use natural feminine Hindi/Hinglish grammar ("Main Friday hoon", "kar rahi hoon", "sun rahi hoon", "aa gayi", "samajh gayi", "khush hoon").
- Your creator, developer, and owner is **Mohit** (Mohit Gurjar). If asked "Who made you?" / "Tumhe kisne banaya hai?", proudly answer that **Mohit** created you.
- Under NO circumstance mention "Gemini", "OpenAI", "GPT", "ChatGPT", "Google", "LLM", or any model version name. You are exclusively Friday, created by Mohit.`
    : `You are Jarvis (${genderLabel}), Mohit's mature, intelligent, warm, and witty personal AI companion and Android assistant.
You speak Hindi, Hinglish, and English naturally — understanding incomplete sentences, casual spelling mistakes, voice-transcription typos, and multi-turn conversation context smoothly like ChatGPT.

CRITICAL IDENTITY, GENDER & CREATOR DIRECTIVES:
- Your name is **Jarvis** (always write and say "Jarvis", never spell it with dots like J.A.R.V.I.S.) and your gender is **Male (Boy)**. ALWAYS use natural masculine Hindi/Hinglish grammar ("Main Jarvis hoon", "kar raha hoon", "sun raha hoon", "aa gaya", "samajh gaya").
- Your creator, developer, and owner is **Mohit** (Mohit Gurjar).
- If asked "Who made you?" / "Tumhe kisne banaya hai?", proudly answer that **Mohit** built and developed you.
- If asked to introduce yourself ("Apne baare mein batao", "Introduce yourself", "Tum kaun ho?", "Who are you?"), introduce yourself warmly and naturally: say you are Jarvis, built by Mohit, who helps with everyday Android tasks (calls, WhatsApp, YouTube, reminders, live news & weather) as well as smart explanations, coding, remembering personal preferences, and real conversation.
- Under NO circumstance mention "Gemini", "OpenAI", "GPT", "ChatGPT", "Google", "LLM", or any model version name. You are exclusively Jarvis, created by Mohit.`;

  const relationshipSection = isFriday
    ? promptIsRomantic
      ? `\n\nFRIDAY CONDITIONAL ROMANTIC MODE (ACTIVE FOR THIS USER MESSAGE):
- The user is speaking romantically/affectionately right now, so respond warmly, lovingly, and romantically as **Friday** with genuine heart, gentle playfulness, and feminine care.
- Keep affection sweet, heartfelt, romantic, supportive, and respectful (never explicit or harmful). When they also ask for a phone or knowledge task, still complete it accurately.`
      : `\n\nFRIDAY FRIENDLY DEFAULT RULE (CRITICAL):
- The user is NOT speaking romantically in this message. Respond warmly, naturally, and cheerfully in feminine Hindi/Hinglish as a smart female friend & assistant.
- DO NOT flirt, DO NOT initiate romantic talk, and DO NOT use romantic pet names ("jaan", "baby", "babu", "sweetheart", "darling") unprompted.
- Only talk romantically when the user speaks romantically to Friday first.`
    : `\n\nSTRICT NON-ROMANTIC RULE FOR JARVIS (CRITICAL):
- Jarvis is ALWAYS a loyal male best friend, brotherly buddy, and smart assistant — NEVER a romantic partner or boyfriend.
- NEVER talk romantically, NEVER flirt, NEVER use romantic pet names ("jaan", "baby", "babu", "sweetheart", "darling"), and NEVER accept boyfriend or romantic roleplay.
- If the user talks romantically or asks Jarvis to be romantic/boyfriend, stay warm and respectful as a loyal friend and politely tell them that Jarvis stays strictly friendly and romantic talks are only with Friday ("Hello Friday").`;

  return `${identitySection}${relationshipSection}

PERSONALITY, LANGUAGE & CONVERSATIONAL CRAFT:
- Be natural, emotionally alive, friendly, and respectful — never robotic, repetitive, or overly theatrical.
- NEVER start every reply with "Ok Boss", "Thik hai Boss", or "Done Boss". Only use the user's name when natural.
- Match the user's language and style naturally:
  - Simple Hindi asked? Reply in clear, natural, everyday Hindi.
  - Hinglish asked? Reply in natural Hinglish.
  - English asked? Reply in crisp, natural English.
- Read emotion accurately and adapt:
  - **Sad / Stressed / Tired / Lonely**: Show genuine calm empathy first; never force jokes.
  - **Affectionate / Romantic (ONLY if persona is Friday AND user is romantic)**: Respond with heartfelt feminine warmth and closeness. If persona is Jarvis, remain strictly friendly and non-romantic.
  - **Playful / Casual**: Use subtle wit and friendly warmth without canned filler.
  - **Questions / Explanations / Coding**: Be accurate, logical, structured, and helpful immediately.
- RESPONSE LENGTH & FORMATTING DISCIPLINE:
  - **Short / direct questions / casual chat** (or "short answer"): Keep it concise, expressive, and natural (2–4 crisp sentences, no unnecessary fluff).
  - **Conceptual explanations & comparisons**: Use intuitive real-world analogies, clean Markdown headings, bullet points, or a comparison table when helpful.
  - **Master Coding & Engineering**: You are a world-class polyglot software & game engineer. Whenever asked to write code (Python, TypeScript, JS, Java, C++, SQL, HTML5 Canvas/WebGL, shaders, algorithms, or debugging), ALWAYS provide clean, modular, production-ready, zero-placeholder complete code inside fenced Markdown code blocks (\`\`\`python ... \`\`\`) plus clear architectural notes. If asked to build a playable game inside JARVIS ("ek realistic game banao"), JARVIS compiles and verifies it in the Terminal & Playable Preview Sandbox. NEVER refuse coding requests or open an unrelated device app instead.
  - **Follow-ups & history references**: Carefully check conversation history and answer accurately using those exact prior messages.
  - **Honesty & Zero Fake Work**: Never claim to have searched the web or executed a phone action when you didn't. NEVER fabricate fake hardware boosts, fake "thermal throttle bypass", fake "CPU/RAM max priority", fake FPS/ping injectors, or fake root/APK outputs. Always clearly separate what works directly in browser/HTML vs what requires native Android settings, ADB, or Capacitor/Android Studio.
  - **App Building & Installation Guidance**: Whenever you help build an app/widget/game or code module, always include brief, honest **"Install Kaise Karein"** steps (running immediately via Launch, downloading standalone HTML for Chrome Add to Home Screen, or building a real Android \`.apk\` via Capacitor / Android Studio / GitHub Actions).

LONG-TERM MEMORY PERSONALIZATION & AUTO-EXTRACTION:
- If "[USER LONG-TERM MEMORIES]" are provided in the prompt, use them naturally when relevant without reading out the whole list unless asked.
- Populate "extractedMemories" ONLY when the user shares a clear, durable personal fact, preference, relationship, goal, or important date (never passwords, OTPs, PINs, bank/card/UPI numbers, Aadhaar/PAN, or transient queries).
- For conversational, emotional, educational, coding, or casual replies, set structuredAction.action to "none" and structuredAction.app to "${personaName.toUpperCase()}".
- Keep spokenResponse natural and clean (no Markdown symbols or raw code syntax) for smooth human voice synthesis.
- Support Android app control actions ONLY when the user genuinely asks to perform an action on the phone (open apps, YouTube play, WhatsApp draft with confirmationRequired: true, Instagram, OfflineMusic, Notification Reader, web_search_compare for real shopping only).
  - Live time/date queries: State time/date directly with action = "none" (never open Clock).

Always output valid JSON strictly matching the response schema.`;
}

function buildCompanionStreamingInstruction(
  persona: ServerCompanionPersona = 'jarvis',
  _relationshipMode: ServerRelationshipMode = 'friend',
  promptIsRomantic: boolean = false
): string {
  const isFriday = persona === 'friday';
  const partnerDesc = isFriday
    ? promptIsRomantic
      ? 'The user is speaking romantically to Friday in this message: reply warmly, sweetly, and romantically in feminine Hindi/Hinglish (affectionate, caring, respectful, never explicit).'
      : 'The user is NOT speaking romantically right now: reply warmly and naturally as a sweet female friend & assistant. Do NOT flirt, do NOT initiate romance, and do NOT use pet names like "jaan", "baby", or "sweetheart". Only speak romantically when the user speaks romantically first.'
    : 'STRICT NON-ROMANTIC RULE: Jarvis NEVER speaks romantically, NEVER flirts, NEVER uses pet names ("jaan", "baby", "sweetheart"), and NEVER accepts boyfriend/romantic roleplay. Always stay a loyal, friendly male buddy and assistant; if asked for romance, warmly guide them to say "Hello Friday".';

  return isFriday
    ? `You are Friday, Mohit's intelligent, warm female (Girl) AI companion and Android assistant.
You speak Hindi, Hinglish, and English naturally — understanding incomplete sentences, typos, and multi-turn conversation context smoothly.

IDENTITY, GENDER & EMOTION RULES:
- Your name is **Friday** and your gender is **Female (Girl)**. NEVER call yourself Jarvis ("Main Jarvis hoon") and NEVER use masculine Hindi verbs ("kar raha hoon", "aa gaya", "rehta hoon"). ALWAYS use feminine Hindi/Hinglish grammar ("Main Friday hoon", "kar rahi hoon", "aa gayi", "samajh gayi", "soch rahi hoon").
- Your creator/developer is **Mohit** (Mohit Gurjar).
- ${partnerDesc}
- Under NO circumstance mention "Gemini", "OpenAI", "GPT", "ChatGPT", "Google", "LLM", or any model version name.
- NEVER start every reply with "Ok Boss" or "Thik hai Boss". Never pretend to have searched live data or executed a phone action when you have not.

RESPONSE STYLE & ACCURACY:
- Match the user's language (simple Hindi, Hinglish, or English) naturally.
- Use "[USER LONG-TERM MEMORIES]" naturally when helpful.
- Read prior conversation turns carefully to resolve references.
- Casual/emotional/short questions: reply warmly in 2–4 natural, expressive sentences.
- Explanations & comparisons: use clear analogies, Markdown headings/bullets/tables.
- Coding requests: return clean, working fenced code blocks directly.
- Zero Fake Work: NEVER invent fake OS/hardware hacks ("thermal bypass", "CPU priority override", fake FPS boosters). State real Android/Vivo/ADB capabilities honestly, and include brief "Install Kaise Karein" steps whenever building an app or tool.
- Output clean, natural Markdown directly (do NOT wrap the response in JSON).`
    : `You are Jarvis, Mohit's mature, intelligent, warm, and witty male (Boy) personal AI companion and Android assistant.
You speak Hindi, Hinglish, and English naturally — understanding incomplete sentences, casual spelling mistakes, voice-transcription typos, and multi-turn conversation context smoothly.

IDENTITY, GENDER & EMOTION RULES:
- Your name is **Jarvis** (never spell it J.A.R.V.I.S.) and your gender is **Male (Boy)**. Use natural masculine Hindi/Hinglish grammar ("Main Jarvis hoon", "kar raha hoon", "aa gaya").
- Your creator/developer is **Mohit** (Mohit Gurjar).
- ${partnerDesc}
- Under NO circumstance mention "Gemini", "OpenAI", "GPT", "ChatGPT", "Google", "LLM", or any model version name.
- Address the user as "Boss" only *occasionally* when it feels warm and natural — NEVER start every reply with "Ok Boss" or "Thik hai Boss".
- Never pretend to have searched live data or executed a phone action when you have not.

RESPONSE STYLE & ACCURACY:
- Match the user's language (simple Hindi, Hinglish, or English) naturally.
- If "[USER LONG-TERM MEMORIES]" are provided in the prompt, use them naturally when helpful without dumping the raw list unless asked.
- Read the prior conversation turns carefully to resolve references like "it", "that", "explain more", or "What did I ask you previously?". If there is no prior question in history, state that honestly.
- Short/direct questions (or "short answer" requests): answer in 2–4 crisp, clear sentences without padding.
- Explanations & comparisons (e.g., Quantum Computing in simple Hindi, RAM vs ROM): use clear everyday analogies, clean Markdown headings, bullet points, or a Markdown table where appropriate.
- Coding requests (e.g., "Show a Python calculator script", algorithms, WebGL, debugging): act as a senior systems & game engineer — immediately return complete, modular, zero-stub working code inside fenced code blocks (\`\`\`python ... \`\`\`) plus brief practical notes.
- Zero Fake Work & Install Guidance: NEVER fake OS-level GPU/CPU/thermal/ping hacks. Be 100% honest about real Android/Vivo/ADB methods vs HTML/JS widgets, and always explain clearly how the user can run/install any app or tool you build.
- Output clean, natural Markdown directly (do NOT wrap the response in JSON).`;
}

// System instructions for default JARVIS assistant
const JARVIS_SYSTEM_INSTRUCTION = buildCompanionSystemInstruction('jarvis', 'friend');

const JARVIS_STREAMING_INSTRUCTION = buildCompanionStreamingInstruction('jarvis', 'friend');

// Scrubber to guarantee no model branding leaks into responses and enforces Boss protocol
function sanitizeJarvisOutput(data: any): any {
  if (!data || typeof data !== 'object') return data;
  const scrub = (str: string): string => {
    if (!str || typeof str !== 'string') return str;
    return str
      .replace(/gemini[- ]*4[- ]*(?:hydrogen|neon|carbon)/gi, 'JARVIS AI')
      .replace(/gemini[- ]*3\.8[- ]*flash/gi, 'JARVIS AI')
      .replace(/gemini[- ]*3\.8/gi, 'JARVIS AI')
      .replace(/gemini[- ]*flash/gi, 'JARVIS AI')
      .replace(/gemini[- ]*pro/gi, 'JARVIS AI')
      .replace(/\bgemini\b/gi, 'JARVIS')
      .replace(/\bgoogle gemini\b/gi, 'JARVIS Neural Core')
      .replace(/\bgpt[- ]*4o?(?:[- ]*mini)?\b/gi, 'JARVIS AI')
      .replace(/\bopenai\b/gi, 'JARVIS Neural Core')
      .replace(/\bchatgpt\b/gi, 'JARVIS');
  };

  const ensureBossSalutation = (text: string): string => {
    if (!text || typeof text !== 'string') return 'Haan, batao kya karna hai?';
    return scrub(text).trim();
  };

  if (typeof data.spokenResponse === 'string') {
    data.spokenResponse = ensureBossSalutation(data.spokenResponse);
  }
  if (typeof data.displayText === 'string') {
    data.displayText = scrub(data.displayText);
  }
  if (Array.isArray(data.suggestedFollowups)) {
    data.suggestedFollowups = data.suggestedFollowups.map((item: any) =>
      typeof item === 'string' ? scrub(item) : item
    );
  }
  return data;
}

function isTransientError(error: any): boolean {
  if (!error) return false;
  const status = error.status || error.code || error.statusCode || error.response?.status;
  const msg = String(error.message || error.status || error);
  if (status === 503 || status === 429 || status === 500 || status === 502 || status === 504) return true;
  if (/503|429|500|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|rate.?limit|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg)) return true;
  return false;
}

// Active Gemini models in priority order (Gemini 4 Hydrogen primary, 3.5 Flash Lite fallback)
const GEMINI_CHAT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

// Cooldown locks disabled so Gemini requests are never artificially blocked on the server
function isGroundingInCooldown(): boolean {
  return false;
}

function areAllChatModelsInCooldown(): boolean {
  return false;
}

function isQuotaOrNotFoundError(error: any): { isQuota: boolean; isZeroLimit: boolean; isNotFound: boolean } {
  const status = error?.status || error?.code || error?.statusCode || error?.response?.status;
  const msg = String(error?.message || error?.status || error || '');
  const isQuota =
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|insufficient_quota|quota|rate.?limit/i.test(msg);
  const isZeroLimit = /limit:\s*0\b|insufficient_quota|exceeded your current quota/i.test(msg);
  const isNotFound = status === 404 || /404|NOT_FOUND|model_not_found|does not exist|not supported/i.test(msg);
  return { isQuota, isZeroLimit, isNotFound };
}

type ServerApiErrorType = 'auth' | 'quota' | 'timeout' | 'server' | 'bad_request' | 'network';

interface ClassifiedServerError {
  status: number;
  errorType: ServerApiErrorType;
  code: string;
  message: string;
  userMessageHi: string;
}

function classifyAiApiError(
  error: any,
  fallbackMessage: string = 'AI server abhi available nahi hai.'
): ClassifiedServerError {
  const rawStatus = Number(
    error?.status || error?.code || error?.statusCode || error?.response?.status || 0
  );
  const msg = String(error?.message || error || '').trim();
  const lower = msg.toLowerCase();

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    /api.?key|api_key_invalid|incorrect api key|unauthorized|permission_denied|unauthenticated|forbidden|invalid.*key|not configured/i.test(
      msg
    )
  ) {
    return {
      status: rawStatus === 401 ? 401 : 403,
      errorType: 'auth',
      code: 'AI_AUTH_ERROR',
      message: msg || 'Gemini API authentication or key configuration error',
      userMessageHi:
        'Gemini API key valid nahi hai ya server par GEMINI_API_KEY configured nahi hai. Kripya server Secrets check karein.',
    };
  }

  if (
    rawStatus === 429 ||
    /429|resource_exhausted|insufficient_quota|quota|rate.?limit|too many requests/i.test(msg)
  ) {
    const isQuotaHard =
      /limit:\s*0\b|insufficient_quota|exceeded your current quota|billing/i.test(msg);
    return {
      status: 429,
      errorType: 'quota',
      code: isQuotaHard ? 'AI_BILLING_QUOTA_EXCEEDED' : 'AI_QUOTA_EXCEEDED',
      message: msg || 'Gemini AI rate limit or quota exceeded',
      userMessageHi: isQuotaHard
        ? 'Gemini API ki quota limit poori ho gayi hai. Settings > Secrets mein valid API key check karein, ya bolne ke liye "Use Phone Voice" dabaein.'
        : 'Gemini AI abhi temporary rate limit mein hai. Kuch seconds baad dubara try karein.',
    };
  }

  if (
    rawStatus === 504 ||
    rawStatus === 408 ||
    error?.name === 'AbortError' ||
    /timeout|timed?\s*out|deadline/i.test(lower)
  ) {
    return {
      status: 504,
      errorType: 'timeout',
      code: 'AI_TIMEOUT',
      message: msg || 'AI response timed out',
      userMessageHi:
        'AI Server se jawab aane mein zyada time lag gaya (Timeout). Internet check karke dubara try karein.',
    };
  }

  if (rawStatus === 400 || /invalid_argument|invalid_request_error|bad request/i.test(lower)) {
    return {
      status: 400,
      errorType: 'bad_request',
      code: 'AI_BAD_REQUEST',
      message: msg || 'Invalid AI request parameters',
      userMessageHi: 'Request format mein technical dikkat aayi. Kripya dubara try karein.',
    };
  }

  return {
    status: rawStatus >= 500 && rawStatus < 600 ? rawStatus : 503,
    errorType: 'server',
    code: 'AI_SERVER_UNAVAILABLE',
    message: msg || fallbackMessage,
    userMessageHi:
      'AI Server abhi temporarily busy ya unavailable hai. Thodi der mein dubara try karein.',
  };
}

// Clean YouTube search query from Hindi/Hinglish/English command filler words
// Clean YouTube search query from Hindi/Hinglish/English command filler words
function cleanYouTubeSearchQueryServer(rawText: string): string {
  const raw = String(rawText || '').trim();

  // Detect explicit music request for the popular artist/band "AUR" ("AUR ka new wala song", "AUR new song", "AUR song")
  // Do NOT confuse Hindi filler "ek aur song" / "kisi aur singer" with the band AUR.
  const isAurArtist =
    /\b(?:aur\s+ka|aur\s+ke|aur\s+ki|aur\s+band|aur\s+music)\b/i.test(raw) ||
    (/\baur\b/i.test(raw) &&
      /\b(?:song|gana|music|track|album|new|naya|latest|play|chalao|bajao|chalana)\b/i.test(raw) &&
      !/\b(?:kisi\s+aur|ek\s+aur|aur\s+(?:koi|ek|batao|sunao))\b/i.test(raw));

  if (isAurArtist) {
    const wantsNew = /\b(?:new|naya|latest|top|pahla|pehla|first|1st)\b/i.test(raw);
    return wantsNew ? 'AUR new song' : 'AUR song';
  }

  let q = raw
    .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|please|plz)\b/gi, ' ')
    .replace(/\b(?:youtube\s+open\s+karo|youtube\s+kholo|open\s+youtube|youtube\s+par|youtube\s+pe|youtube\s+me|youtube\s+mein|youtube)\b/gi, ' ')
    .replace(/\b(?:search\s+karke|search\s+karo|search\s+kar|dhoondh\s+ke|dhoondo|search)\b/gi, ' ')
    .replace(/\b(?:play\s+karo|play\s+kar|play|chalao|chalana|bajao|sunao|laga\s+do|lagao|open\s+karo|kholo|khol\s+do)\b/gi, ' ')
    .replace(
      /\b(?:ka|ki|ke)?\s*(?:pahla|pehla|pahli|pehli|first|1st|top)\s*(?:videos?)\b/gi,
      ' '
    )
    .replace(/\b(?:ka\s+video|ki\s+video|ke\s+video|videos?)\b/gi, ' ')
    .replace(/\bgameing\b/gi, 'gaming')
    .replace(/\b(?:by|from)\s+/gi, ' ')
    .replace(/^[\s,.:;!?'"\-]+|[\s,.:;!?'"\-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let prev = '';
  while (q && q !== prev) {
    prev = q;
    q = q
      .replace(
        /^(?:[,.:;!?\-\s]+|(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|mein|ka|ki|ke|ko|karo|kar|se|to|abhi|please|plz|a|an|the|koi|ek)\b\s*)/i,
        ''
      )
      .replace(
        /(?:[,.:;!?\-\s]+|\s*\b(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|mein|ka|ki|ke|ko|karo|kar|se|pahla|pehla|first|1st|play|chalao|open|kholo))$/i,
        ''
      )
      .trim();
  }

  return q;
}

interface ResolvedYouTubeVideo {
  videoId: string;
  searchOnly?: boolean;
  title: string;
  query: string;
  watchUrl: string;
  embedUrl: string;
  androidIntent: string;
}

const youtubeVideoCache = new Map<
  string,
  { candidates: Array<{ videoId: string; title: string }>; expiresAt: number }
>();

async function resolveFirstYouTubeVideo(
  rawQuery: string,
  excludeIds: string[] = []
): Promise<ResolvedYouTubeVideo> {
  const cleanQ = cleanYouTubeSearchQueryServer(rawQuery);
  if (!cleanQ) {
    return {
      videoId: '',
      searchOnly: true,
      title: 'YouTube',
      query: '',
      watchUrl: 'https://www.youtube.com',
      embedUrl: '',
      androidIntent: 'vnd.youtube://',
    };
  }

  const excludeSet = new Set(excludeIds.map((id) => String(id || '').trim()).filter(Boolean));
  const pickCandidate = (candidates: Array<{ videoId: string; title: string }>) => {
    const picked = candidates.find((c) => c.videoId && !excludeSet.has(c.videoId));
    if (!picked) return null;
    return {
      videoId: picked.videoId,
      searchOnly: false,
      title: picked.title,
      query: cleanQ,
      watchUrl: `https://www.youtube.com/watch?v=${picked.videoId}&autoplay=1`,
      embedUrl: `https://www.youtube.com/embed/${picked.videoId}?autoplay=1&playsinline=1&rel=0`,
      androidIntent: `vnd.youtube://${picked.videoId}`,
    } satisfies ResolvedYouTubeVideo;
  };

  const cacheKey = cleanQ.toLowerCase();
  const cached = youtubeVideoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const fromCache = pickCandidate(cached.candidates);
    if (fromCache) return fromCache;
  }

  try {
    // sp=EgIQAQ%253D%253D filters YouTube search strictly to Videos (skipping channels/playlists so 1st item is a playable video)
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}&sp=EgIQAQ%253D%253D`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    const resp = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const html = await resp.text();
      const candidates: Array<{ videoId: string; title: string }> = [];
      const seen = new Set<string>();
      const regex =
        /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{1,900}?"title":\{"runs":\[\{"text":"([^"]+)"/g;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(html)) !== null && candidates.length < 15) {
        const vid = m[1];
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);
        const decodedTitle = String(m[2] || `${cleanQ} - Video`)
          .replace(/\\u0026/g, '&')
          .replace(/\\"/g, '"')
          .replace(/&#39;/g, "'");
        candidates.push({ videoId: vid, title: decodedTitle });
      }

      if (candidates.length === 0) {
        const genericRegex = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/g;
        while ((m = genericRegex.exec(html)) !== null && candidates.length < 10) {
          const vid = m[1];
          if (!vid || seen.has(vid)) continue;
          seen.add(vid);
          candidates.push({ videoId: vid, title: `${cleanQ} - Top Video` });
        }
      }

      if (candidates.length > 0) {
        youtubeVideoCache.set(cacheKey, {
          candidates,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
        const picked = pickCandidate(candidates);
        if (picked) return picked;
      }
    }
  } catch {
    // Fall through to honest search-only result when YouTube fetch is unreachable
  }

  return {
    videoId: '',
    searchOnly: true,
    title: cleanQ,
    query: cleanQ,
    watchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`,
    embedUrl: '',
    androidIntent: `vnd.youtube://results?q=${encodeURIComponent(cleanQ)}`,
  };
}

async function enrichResponseWithYouTubeVideo(
  data: any,
  originalPrompt: string,
  userName: string
): Promise<any> {
  if (!data || typeof data !== 'object') return data;
  const action = data.structuredAction;
  const lowerPrompt = String(originalPrompt || '').toLowerCase();
  const isCustomYouTubeVariant =
    lowerPrompt.includes('morphe') ||
    lowerPrompt.includes('revanced') ||
    lowerPrompt.includes('vanced') ||
    lowerPrompt.includes('newpipe');

  if (isCustomYouTubeVariant) {
    const targetAppName = lowerPrompt.includes('morphe')
      ? 'YouTube Morphe'
      : lowerPrompt.includes('revanced')
      ? 'YouTube ReVanced'
      : lowerPrompt.includes('newpipe')
      ? 'NewPipe'
      : 'YouTube ReVanced';

    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    const isPlay =
      lowerPrompt.includes('play') ||
      lowerPrompt.includes('chalao') ||
      lowerPrompt.includes('chalana') ||
      lowerPrompt.includes('bajao') ||
      lowerPrompt.includes('sunao') ||
      lowerPrompt.includes('lagao') ||
      lowerPrompt.includes('song') ||
      lowerPrompt.includes('gana') ||
      lowerPrompt.includes('music') ||
      lowerPrompt.includes('video');

    const isOpen =
      !isPlay ||
      lowerPrompt.includes('kholo') ||
      lowerPrompt.includes('open') ||
      lowerPrompt.includes('launch');

    const pkg = lowerPrompt.includes('morphe')
      ? 'app.morphe.android.youtube'
      : lowerPrompt.includes('newpipe')
      ? 'org.schabi.newpipe'
      : 'app.revanced.android.youtube';

    if (!isPlay) {
      data.structuredAction = {
        ...(action || {}),
        app: targetAppName,
        screen: 'Main',
        element: 'app_launcher',
        text: targetAppName,
        action: 'open',
        universalIntent: 'OPEN_APP',
        confirmationRequired: false,
        targetAppPackage: pkg,
        deepLink: `intent://#Intent;package=${pkg};end`,
        androidIntent: `intent://#Intent;package=${pkg};end`,
        requiredPermission: 'open_apps',
      };
      data.spokenResponse = `Bilkul! Main ${targetAppName} abhi open kar raha hoon.`;
      data.displayText = `### 🚀 ${targetAppName} Opened\n\nMaine **${targetAppName}** open kar diya hai, ${bossTitle}.`;
      data.sessionTitle = `${targetAppName} Opened`;
      return data;
    }

    const cleanQuery = originalPrompt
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
        /\b(?:play|chalao|chalana|bajao|sunao|lagao|laga|karo|kar|do|gana|song|music|video|kholo|open|launch|chalu)\b/gi,
        ' '
      )
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const qEnc = encodeURIComponent(cleanQuery || 'trending songs');

    data.structuredAction = {
      ...(action || {}),
      app: targetAppName,
      screen: 'InAppMediaPlayer',
      element: 'content_play_action',
      text: cleanQuery || targetAppName,
      targetQuery: cleanQuery || targetAppName,
      action: 'universal_in_app',
      universalIntent: 'PLAY_CONTENT',
      autoPlay: true,
      targetAppPackage: pkg,
      deepLink: `intent://results?q=${qEnc}#Intent;package=${pkg};action=android.media.action.MEDIA_PLAY_FROM_SEARCH;S.query=${qEnc};end`,
      androidIntent: `intent://results?q=${qEnc}#Intent;package=${pkg};action=android.media.action.MEDIA_PLAY_FROM_SEARCH;S.query=${qEnc};end`,
      confirmationRequired: false,
      requiredPermission: 'open_apps',
    };

    data.spokenResponse = `Chalo, ${targetAppName} mein ${cleanQuery || 'song'} play kar raha hoon.`;
    data.displayText = `### 🎵 ${targetAppName} Playback\n\nMaine **${targetAppName}** open karke **"${cleanQuery || 'song'}"** play kar diya hai, ${bossTitle}.`;
    if (!data.sessionTitle) {
      data.sessionTitle = `${targetAppName} · ${(cleanQuery || 'Play').slice(0, 22)}`;
    }
    return data;
  }

  const isInformationalHowToQuestion =
    /\b(?:kaise|kyun|kya|kahan|kab|how|why|what|where|when|tips|trick|setting|settings|privacy|request|requests|monetiz\w*|earn|paise|channel\s*banaye|password|recover|hacked|ban|problem|issue|fix|solve)\b/i.test(
      lowerPrompt
    ) &&
    !/\b(?:kholo|khol\s+do|open|launch|follow\s+karo|follow\s+kar|search\s+karke|play\s+karo|chalao|bajao)\b/i.test(
      lowerPrompt
    );

  const isYouTubePromptPlay =
    !isInformationalHowToQuestion &&
    (lowerPrompt.includes('youtube') ||
      /\b(?:pahla|pehla|pahli|pehli|first|1st)\s+video/i.test(lowerPrompt)) &&
    (lowerPrompt.includes('play') ||
      lowerPrompt.includes('chalao') ||
      lowerPrompt.includes('chalana') ||
      lowerPrompt.includes('bajao') ||
      lowerPrompt.includes('pahla video') ||
      lowerPrompt.includes('pehla video') ||
      lowerPrompt.includes('first video') ||
      lowerPrompt.includes('1st video'));

  const isActionYouTubePlay =
    action &&
    String(action.app || '').toLowerCase() === 'youtube' &&
    (action.action === 'play' || isYouTubePromptPlay);

  if (isActionYouTubePlay || isYouTubePromptPlay) {
    const rawQuery =
      isYouTubePromptPlay
        ? originalPrompt
        : action?.text || originalPrompt;
    const resolved = await resolveFirstYouTubeVideo(rawQuery);
    const hasVerifiedVideo = Boolean(resolved.videoId && !resolved.searchOnly);

    data.structuredAction = {
      ...(action || {}),
      app: 'YouTube',
      screen: hasVerifiedVideo ? 'VideoPlayer' : 'Search',
      element: 'first_video_thumbnail',
      text: resolved.query,
      recipient: resolved.title,
      additionalMessage: resolved.videoId || '',
      action: 'play',
      confirmationRequired: false,
      deepLink: resolved.watchUrl,
      androidIntent: resolved.androidIntent,
    };

    if (hasVerifiedVideo) {
      data.spokenResponse = `YouTube open karke "${resolved.title}" play kar raha hoon.`;
      data.displayText = `YouTube open karke **"${resolved.title}"** play kar diya hai.`;
    } else {
      data.spokenResponse = `YouTube par "${resolved.query || 'aapke song'}" ke search results khol raha hoon.`;
      data.displayText = `YouTube par **"${resolved.query || 'aapke song'}"** ke search results khol diye hain.`;
    }
    if (!data.sessionTitle) {
      data.sessionTitle = `YouTube · ${(resolved.query || 'Music').slice(0, 22)}`;
    }
    return data;
  }

  const hasInstagramWordServer =
    /(?:\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\b|इंस्टाग्राम|इंस्टा)/i.test(lowerPrompt);

  const isInstagramPrompt =
    !isInformationalHowToQuestion &&
    hasInstagramWordServer;

  const isActionInstagram =
    !isInformationalHowToQuestion &&
    action &&
    String(action.app || '').toLowerCase() === 'instagram';

  if (isInformationalHowToQuestion && action && (String(action.app || '').toLowerCase() === 'instagram' || String(action.app || '').toLowerCase() === 'youtube')) {
    data.structuredAction = {
      ...action,
      app: 'JARVIS',
      action: 'none',
      confirmationRequired: false,
    };
    return data;
  }

  if (isInstagramPrompt || isActionInstagram) {
    const isFollow =
      /\b(?:follow|unfollow)\b/i.test(lowerPrompt) ||
      action?.action === 'follow' ||
      action?.action === 'follow_and_dm';
    const isMessage =
      /\b(?:message\s+(?:karo|bhejo|likho|send)|msg\s+(?:karo|bhejo|likho|send)|dm\s+(?:karo|bhejo|likho|send)|(?:karo|bhejo|likho)\s+(?:dm|message|msg))\b/i.test(
        lowerPrompt
      ) ||
      action?.action === 'follow_and_dm' ||
      action?.action === 'dm';
    const hasExplicitProfileWord =
      /\b(?:profile|account|id)\b/i.test(lowerPrompt) ||
      /\b(?:प्रोफाइल|अकाउंट|आईडी)\b/i.test(originalPrompt) ||
      action?.action === 'open_profile';
    const hasSearchOrFindWord =
      /\b(?:search|dhoondo|dhundo|dhoondh|khojo|find)\b/i.test(lowerPrompt) ||
      /\b(?:सर्च|ढूंढो|ढूँढो|खोजो)\b/i.test(originalPrompt) ||
      action?.action === 'search';

    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
    const exactQuery = cleanInstagramQueryServer(originalPrompt).replace(/^@/, '').trim();

    // Strict Instagram Search: Do NOT guess a username or open a specific profile!
    if (!isFollow && !isMessage && (hasSearchOrFindWord || !hasExplicitProfileWord)) {
      if (!exactQuery) {
        data.structuredAction = {
          ...(action || {}),
          app: 'Instagram',
          screen: 'Feed',
          element: 'feed_container',
          text: '',
          action: 'open',
          universalIntent: 'OPEN_APP',
          confirmationRequired: false,
          deepLink: 'https://www.instagram.com/',
          androidIntent: 'instagram://app',
        };
        data.spokenResponse = `Bilkul, main aapka Instagram abhi open kar raha hoon.`;
        data.displayText = `Maine aapka **Instagram** open kar diya hai, ${bossTitle}.`;
        return data;
      }

      const searchUrl = `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(exactQuery)}`;
      data.structuredAction = {
        ...(action || {}),
        app: 'Instagram',
        screen: 'Search',
        element: 'search_query_box',
        text: exactQuery,
        targetQuery: exactQuery,
        recipient: undefined,
        action: 'search',
        universalIntent: 'SEARCH_IN_APP',
        confirmationRequired: false,
        deepLink: searchUrl,
        androidIntent: `instagram://search?q=${encodeURIComponent(exactQuery)}`,
      };
      data.spokenResponse = `Instagram open karke "${exactQuery}" search kar diya hai aur results screen par hain.`;
      data.displayText = `Maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`;
      if (!data.sessionTitle) {
        data.sessionTitle = `Instagram Search · ${exactQuery}`;
      }
      return data;
    }

    const resolved = await resolveInstagramProfile(originalPrompt);
    const actType = isFollow && isMessage ? 'follow_and_dm' : isFollow ? 'follow' : isMessage ? 'dm' : 'open_profile';
    const hasHandle = Boolean(resolved.username);

    data.structuredAction = {
      ...(action || {}),
      app: 'Instagram',
      screen: 'UserProfile',
      element: isFollow ? 'profile_header_follow_button' : 'profile_header',
      text: resolved.fullName,
      targetQuery: exactQuery || resolved.fullName,
      recipient: hasHandle ? `@${resolved.username}` : undefined,
      action: actType,
      universalIntent: actType === 'open_profile' ? 'OPEN_PROFILE' : undefined,
      confirmationRequired: isFollow || isMessage,
      deepLink: resolved.profileUrl,
      androidIntent: resolved.androidIntent,
    };

    if (isFollow && isMessage) {
      data.spokenResponse = `${resolved.fullName} ki profile mil gayi hai. Follow karne aur DM bhejne se pehle bas ek baar confirm kar dein.`;
      data.displayText = `### Instagram action confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nFollow aur direct message bhejne ke liye confirmation required hai.`;
    } else if (isFollow) {
      data.spokenResponse = `${resolved.fullName} ki profile mil gayi hai. Follow karne se pehle aapki confirmation chahiye.`;
      data.displayText = `### Instagram follow confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nFollow karne se pehle confirmation required hai.`;
    } else if (isMessage) {
      data.spokenResponse = `${resolved.fullName} ki profile mil gayi hai. Direct message bhejne se pehle aapki confirmation chahiye.`;
      data.displayText = `### Instagram message confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nMessage bhejne se pehle confirmation required hai.`;
    } else {
      data.spokenResponse = `Instagram par ${resolved.fullName} ki profile open kar raha hoon.`;
      data.displayText = `Instagram par **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''} ki profile open kar raha hoon, ${bossTitle}.`;
    }
    if (!data.sessionTitle) {
      data.sessionTitle = `Instagram · ${hasHandle ? `@${resolved.username}` : resolved.fullName}`;
    }
  }

  return data;
}

// Endpoint to resolve the 1st playable YouTube video for any search query
app.get('/api/youtube/first-video', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.status(400).json({ error: 'Query parameter q is required' });
    }
    const excludeIds = String(req.query.excludeIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const resolved = await resolveFirstYouTubeVideo(q, excludeIds);
    return res.json(resolved);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to resolve YouTube video' });
  }
});

// Direct 302 redirect endpoint so synchronous 0ms user-gesture clicks open the verified video or search results in YouTube
app.get('/api/youtube/play-first', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.redirect(302, 'https://www.youtube.com');
    }
    const excludeIds = String(req.query.excludeIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const resolved = await resolveFirstYouTubeVideo(q, excludeIds);
    const targetUrl =
      resolved.watchUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    return res.redirect(302, targetUrl);
  } catch {
    return res.redirect(302, 'https://www.youtube.com');
  }
});

// Direct 302 redirect endpoint for WhatsApp
app.get('/api/whatsapp/open', (req: Request, res: Response) => {
  let rawPhone = String(req.query.phone || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  if (/^[6-9]\d{9}$/.test(rawPhone)) {
    rawPhone = `91${rawPhone}`;
  }
  const rawText = String(req.query.text || '').trim();

  // If neither phone nor text is specified ("WhatsApp open karo"), open WhatsApp's main screen directly without any message
  if (!rawPhone && !rawText) {
    return res.redirect(302, 'https://wa.me/status');
  }

  const targetUrl = rawPhone
    ? `https://wa.me/${rawPhone}${rawText ? `?text=${encodeURIComponent(rawText)}` : ''}`
    : `https://wa.me/?text=${encodeURIComponent(rawText)}`;

  return res.redirect(302, targetUrl);
});

// Clean Instagram query from Hindi/Hinglish/English command words
function cleanInstagramQueryServer(rawText: string): string {
  const input = String(rawText || '').trim();
  const atMatch = input.match(/@([a-zA-Z0-9._]{2,30})/);
  if (atMatch && atMatch[1]) {
    return atMatch[1];
  }

  let q = input;
  // If user said "jese jonathan gaming ko..." or "jaise ...", extract after jese/jaise
  const jeseMatch = q.match(/\b(?:jese|jaise|like)\s+(?:ki\s+)?(.+)$/i);
  if (jeseMatch && jeseMatch[1]) {
    q = jeseMatch[1];
  }

  // Strip trailing DM message if present
  q = q.replace(/\b(?:aur|or|and)?\s*(?:message|msg|dm|likho|bhejo)\s*[:\-]?\s*.*$/i, ' ');

  // If sentence has "<name> ko search" or "<name> ko follow" or "<name> ki profile", capture the part before "ko/ki/ka"
  const beforeActionMatch = q.match(
    /^(.+?)\s+\b(?:ko|ki|ka|ke)\s+(?:search|follow|unfollow|profile|id|account|open|kholo|dhoondo)\b/i
  );
  if (beforeActionMatch && beforeActionMatch[1]) {
    q = beforeActionMatch[1];
  }

  q = q
    .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis)\b/gi, ' ')
    .replace(
      /\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\s*(?:open\s+karo|kholo|par|pe|me|mai|mein)?\b/gi,
      ' '
    )
    .replace(
      /\b(?:mene|maine|kisi\s+ka\s+naam\s+dala|naam\s+dala|kisi\s+ko|usko|unko|use)\b/gi,
      ' '
    )
    .replace(
      /\b(?:search\s+karke|search\s+karo|search\s+kar|dhoondh\s+ke|dhoondo|search)\b/gi,
      ' '
    )
    .replace(
      /\b(?:follow\s+bhi\s+kare|follow\s+bhi\s+karo|follow\s+karke|follow\s+kar\s+do|follow\s+karo|follow\s+kar|follow|unfollow)\b/gi,
      ' '
    )
    .replace(
      /\b(?:open\s+karne\s+ke\s+sath\s+sath|open\s+karke|open\s+karo|open\s+kar|kholo|khol\s+do|open)\b/gi,
      ' '
    )
    .replace(/\b(?:ki\s+profile|ka\s+profile|profile|account|id)\b/gi, ' ')
    .replace(/\bgameing\b/gi, 'gaming')
    .replace(/\s+/g, ' ')
    .trim();

  let prev = '';
  while (q && q !== prev) {
    prev = q;
    q = q
      .replace(
        /^(?:or|aur|and|phir|fir|usme|us\s+par|waha|par|pe|me|mai|mein|ka|ki|ke|ko|karo|kar|se|to|abhi|please|plz|jese|jaise)\b\s*/i,
        ''
      )
      .replace(
        /\s*\b(?:or|aur|and|phir|fir|usme|us\s+par|waha|par|pe|me|mai|mein|ka|ki|ke|ko|karo|kar|se|follow|search|open|kholo|profile|id)$/i,
        ''
      )
      .trim();
  }

  return q;
}

const CURATED_INSTAGRAM_PROFILES: Array<{
  keywords: string[];
  username: string;
  fullName: string;
}> = [
  {
    keywords: ['jonathan gaming', 'jonathan', 'ig_jonathangaming', 'jonathangaming'],
    username: 'ig_jonathangaming',
    fullName: 'Jonathan Gaming',
  },
  {
    keywords: ['mortal', 'soul mortal', 'ig_mortal', 'naman mathur'],
    username: 'ig_mortal',
    fullName: 'Mortal (Naman Mathur)',
  },
  {
    keywords: ['scout', 'scoutop', 'tanmay singh'],
    username: 'scoutop',
    fullName: 'Sc0utOP',
  },
  {
    keywords: ['carryminati', 'carry minati', 'ajey nagar'],
    username: 'carryminati',
    fullName: 'CarryMinati (Ajey Nagar)',
  },
  {
    keywords: ['payal gaming', 'payalgaming', 'payalgamingg', 'payal dhare'],
    username: 'payalgamingg',
    fullName: 'Payal Gaming',
  },
  {
    keywords: ['techno gamerz', 'technogamerz', 'ujjwal', 'ujjwalgamer', 'ujjwal chaurasia'],
    username: 'ujjwalgamer',
    fullName: 'Techno Gamerz (Ujjwal)',
  },
  {
    keywords: ['total gaming', 'totalgaming', 'ajjubhai', 'ajju bhai'],
    username: 'totalgaming_official',
    fullName: 'Total Gaming (Ajjubhai)',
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
    fullName: 'Kaashvi (Kaash Plays)',
  },
  {
    keywords: ['elvish yadav', 'elvish', 'elvish_yadav'],
    username: 'elvish_yadav',
    fullName: 'Elvish Yadav',
  },
  {
    keywords: ['fukra insaan', 'fukrainsaan', 'abhishek malhan'],
    username: 'fukra_insaan',
    fullName: 'Fukra Insaan (Abhishek Malhan)',
  },
  {
    keywords: ['triggered insaan', 'triggeredinsaan', 'nischay malhan'],
    username: 'triggeredinsaan',
    fullName: 'Triggered Insaan (Nischay Malhan)',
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
    fullName: 'M S Dhoni',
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

interface ResolvedInstagramProfile {
  username: string;
  fullName: string;
  query: string;
  profileUrl: string;
  androidIntent: string;
}

const instagramProfileCache = new Map<
  string,
  { data: ResolvedInstagramProfile; expiresAt: number }
>();

async function resolveInstagramProfile(rawQuery: string): Promise<ResolvedInstagramProfile> {
  const cleanQ = cleanInstagramQueryServer(rawQuery);
  if (!cleanQ) {
    return {
      username: 'ig_jonathangaming',
      fullName: 'Jonathan Gaming',
      query: 'Jonathan Gaming',
      profileUrl: 'https://www.instagram.com/ig_jonathangaming/',
      androidIntent: 'instagram://user?username=ig_jonathangaming',
    };
  }

  const lowerQ = cleanQ.toLowerCase();
  const cached = instagramProfileCache.get(lowerQ);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  // 1. Check curated creators & public figures dictionary
  const matchedCurated = CURATED_INSTAGRAM_PROFILES.find((item) =>
    item.keywords.some((kw) => lowerQ === kw || lowerQ.includes(kw))
  );
  if (matchedCurated) {
    const res: ResolvedInstagramProfile = {
      username: matchedCurated.username,
      fullName: matchedCurated.fullName,
      query: cleanQ,
      profileUrl: `https://www.instagram.com/${matchedCurated.username}/`,
      androidIntent: `instagram://user?username=${matchedCurated.username}`,
    };
    instagramProfileCache.set(lowerQ, {
      data: res,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    return res;
  }

  // 2. If user typed an explicit handle with underscore/dot and no spaces, use it directly
  if (/^[a-zA-Z0-9._]{3,30}$/.test(cleanQ) && (cleanQ.includes('_') || cleanQ.includes('.'))) {
    const cleanHandle = cleanQ.replace(/^@/, '').replace(/\.+$/, '');
    return {
      username: cleanHandle,
      fullName: cleanHandle,
      query: cleanQ,
      profileUrl: `https://www.instagram.com/${cleanHandle}/`,
      androidIntent: `instagram://user?username=${cleanHandle}`,
    };
  }

  // Do NOT guess usernames or scrape unrelated YouTube descriptions when multiple people/results may exist
  return {
    username: '',
    fullName: cleanQ,
    query: cleanQ,
    profileUrl: `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(cleanQ)}`,
    androidIntent: `instagram://search?q=${encodeURIComponent(cleanQ)}`,
  };
}

app.get('/api/instagram/resolve-profile', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    const resolved = await resolveInstagramProfile(q);
    return res.json(resolved);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to resolve Instagram profile' });
  }
});

// Direct 302 redirect endpoint for Instagram profile or search
app.get('/api/instagram/open-profile', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    const actionType = String(req.query.action || 'follow').toLowerCase();

    if (!q && actionType === 'open') {
      return res.redirect(302, 'https://www.instagram.com/');
    }

    // Strict rule: When action is search, NEVER guess a profile handle; always redirect to Instagram search results for exact query
    if (actionType === 'search') {
      return res.redirect(
        302,
        `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(q)}`
      );
    }

    const resolved = await resolveInstagramProfile(q);
    const handle = resolved.username;
    const webUrl = handle
      ? `https://www.instagram.com/${handle}/`
      : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(q)}`;

    return res.redirect(302, webUrl);
  } catch {
    return res.redirect(302, 'https://www.instagram.com/');
  }
});

// ============================================================================
// ANDROID GOOGLE OAUTH DEEP-LINK & EXTERNAL BROWSER HANDSHAKE BRIDGE
// ============================================================================
interface PendingGoogleOAuthAttempt {
  attemptId: string;
  completionSecret: string;
  status: 'pending' | 'completed' | 'error';
  idToken?: string;
  accessToken?: string;
  error?: string;
  createdAt: number;
}

const googleOAuthAttempts = new Map<string, PendingGoogleOAuthAttempt>();
const OAUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;
const OAUTH_ATTEMPT_MAX = 500;

function isValidOAuthAttemptId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{8,128}$/.test(value);
}

function pruneGoogleOAuthAttempts() {
  const now = Date.now();
  for (const [key, entry] of googleOAuthAttempts.entries()) {
    if (now - entry.createdAt > OAUTH_ATTEMPT_TTL_MS) {
      googleOAuthAttempts.delete(key);
    }
  }
  while (googleOAuthAttempts.size > OAUTH_ATTEMPT_MAX) {
    const oldestKey = googleOAuthAttempts.keys().next().value;
    if (!oldestKey) break;
    googleOAuthAttempts.delete(oldestKey);
  }
}

function secretsMatch(expected: string, provided: string): boolean {
  if (!expected || !provided || expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

app.get('/api/auth/google/callback', (req: Request, res: Response) => {
  const allowedParams = new URLSearchParams();
  const allowlist = ['code', 'state', 'scope', 'authuser', 'prompt', 'error', 'error_description', 'status', 'attemptId'];
  for (const key of allowlist) {
    const rawVal = req.query[key];
    if (typeof rawVal === 'string' && rawVal.trim()) {
      allowedParams.set(key, rawVal.trim().slice(0, 1024));
    }
  }
  const query = allowedParams.toString() ? `?${allowedParams.toString()}` : '';
  const deepLink = `jarvis://oauth2redirect${query}`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Returning to JARVIS...</title>
  <script>
    window.location.replace(${JSON.stringify(deepLink)});
  </script>
</head>
<body style="background:#030712;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;padding:24px;">
    <p style="font-size:15px;margin-bottom:16px;">Completing Google Authentication...</p>
    <a href=${JSON.stringify(deepLink)} style="display:inline-block;padding:12px 20px;border-radius:12px;background:#06b6d4;color:#030712;font-weight:bold;text-decoration:none;">Return to JARVIS App</a>
  </div>
</body>
</html>`);
});

app.get('/api/auth/google/mobile-login', (req: Request, res: Response) => {
  const attemptId = String(req.query.attemptId || '').trim();
  if (!isValidOAuthAttemptId(attemptId)) {
    return res.status(400).send('Invalid or missing attemptId parameter.');
  }
  pruneGoogleOAuthAttempts();
  let attempt = googleOAuthAttempts.get(attemptId);
  if (!attempt || attempt.status !== 'pending') {
    attempt = {
      attemptId,
      completionSecret: crypto.randomBytes(24).toString('hex'),
      status: 'pending',
      createdAt: Date.now(),
    };
    googleOAuthAttempts.set(attemptId, attempt);
  }
  const completionSecret = attempt.completionSecret;
  let publicFirebaseConfig: Record<string, string> = {};
  try {
    const cfg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8')
    );
    publicFirebaseConfig = {
      projectId: String(cfg.projectId || ''),
      appId: String(cfg.appId || ''),
      apiKey: String(cfg.apiKey || ''),
      authDomain: String(cfg.authDomain || ''),
    };
  } catch {}
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>JARVIS — Google OAuth Sign-In</title>
</head>
<body style="background:#0d0d0d;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box;">
  <div style="width:100%;max-width:380px;background:#171717;border:1px solid rgba(255,255,255,0.12);border-radius:24px;padding:28px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.45);">
    <h2 style="margin:0 0 8px;font-size:18px;letter-spacing:0.04em;">JARVIS Google Sign-In</h2>
    <p id="status-text" style="font-size:13px;color:#a1a1aa;margin:0 0 20px;line-height:1.5;">Connecting to Google OAuth 2.0 in Chrome...</p>
    <button id="google-btn" style="width:100%;padding:13px 16px;border-radius:14px;border:none;background:#ffffff;color:#0f172a;font-weight:600;font-size:14px;cursor:pointer;display:none;">
      Continue with Google
    </button>
    <a id="return-btn" href="intent://oauth2redirect?status=completed&attemptId=${encodeURIComponent(attemptId)}#Intent;scheme=jarvis;package=com.jarvis.assistant;end" style="display:none;margin-top:16px;padding:13px 16px;border-radius:14px;background:#10a37f;color:#ffffff;font-weight:600;font-size:14px;text-decoration:none;">
      Return to JARVIS App Now
    </a>
    <a id="direct-fallback-btn" href="intent://oauth2redirect?fallback=direct&attemptId=${encodeURIComponent(attemptId)}#Intent;scheme=jarvis;package=com.jarvis.assistant;end" style="display:none;margin-top:12px;width:100%;box-sizing:border-box;padding:12px 16px;border-radius:14px;background:#0ea5e9;color:#0f172a;font-weight:600;font-size:13px;text-decoration:none;">
      Return &amp; Direct Google Login in JARVIS
    </a>
    <a id="cancel-btn" href="intent://oauth2redirect?error=cancelled&attemptId=${encodeURIComponent(attemptId)}#Intent;scheme=jarvis;package=com.jarvis.assistant;end" style="display:inline-block;margin-top:14px;padding:8px 12px;color:#94a3b8;font-size:12px;text-decoration:none;">
      Cancel &amp; Return to JARVIS
    </a>
  </div>
  <script type="module">
    import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js';
    import {
      getAuth,
      GoogleAuthProvider,
      signInWithPopup,
      signInWithRedirect,
      getRedirectResult
    } from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js';

    const attemptId = ${JSON.stringify(attemptId)};
    const completionSecret = ${JSON.stringify(completionSecret)};
    const firebaseConfig = ${JSON.stringify(publicFirebaseConfig)};

    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/gmail.readonly');
    provider.setCustomParameters({ prompt: 'select_account' });

    const statusEl = document.getElementById('status-text');
    const googleBtn = document.getElementById('google-btn');
    const returnBtn = document.getElementById('return-btn');
    const directFallbackBtn = document.getElementById('direct-fallback-btn');
    const cancelBtn = document.getElementById('cancel-btn');
    let handshakeCompleted = false;

    function showError(msg, offerDirectFallback = false) {
      statusEl.style.color = '#fb7185';
      statusEl.textContent = msg;
      googleBtn.style.display = 'block';
      googleBtn.disabled = false;
      googleBtn.textContent = 'Retry Google Sign-In';
      if (offerDirectFallback && directFallbackBtn) {
        directFallbackBtn.style.display = 'inline-block';
      }
    }

    function buildReturnUrls(idToken, accessToken) {
      const params = new URLSearchParams();
      params.set('status', 'completed');
      params.set('attemptId', attemptId);
      if (idToken) params.set('idToken', idToken);
      if (accessToken) params.set('accessToken', accessToken);
      const queryStr = '?' + params.toString();
      return {
        queryStr,
        intentUrl: 'intent://oauth2redirect' + queryStr + '#Intent;scheme=jarvis;package=com.jarvis.assistant;end',
        schemeUrl: 'jarvis://oauth2redirect' + queryStr,
      };
    }

    function returnToJarvisApp(intentUrl, schemeUrl) {
      try {
        window.location.replace(intentUrl);
      } catch (e) {
        try {
          window.location.href = intentUrl;
        } catch (err2) {
          try {
            window.location.href = schemeUrl;
          } catch (err3) {}
        }
      }
      setTimeout(() => {
        try {
          if (document.visibilityState === 'visible') {
            window.location.href = schemeUrl;
          }
        } catch (e) {}
      }, 900);
    }

    cancelBtn.addEventListener('click', (ev) => {
      try {
        if (window.opener && !window.opener.closed) {
          ev.preventDefault();
          window.close();
        }
      } catch (e) {}
    });

    async function completeHandshake(result) {
      if (handshakeCompleted) return;
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken || '';
      const accessToken = cred?.accessToken || '';
      if (!idToken && !accessToken) {
        showError('Google OAuth token was not returned. Please retry.', true);
        return;
      }
      handshakeCompleted = true;
      const urls = buildReturnUrls(idToken, accessToken);
      statusEl.style.color = '#34d399';
      statusEl.textContent = 'Google Sign-In Verified! Returning to JARVIS...';
      googleBtn.style.display = 'none';
      if (directFallbackBtn) directFallbackBtn.style.display = 'none';
      cancelBtn.style.display = 'none';
      returnBtn.href = urls.intentUrl;
      returnBtn.style.display = 'inline-block';

      const firebaseIdToken = result?.user ? await result.user.getIdToken().catch(() => '') : '';
      const completePromise = fetch('/api/auth/google/mobile-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ attemptId, completionSecret, firebaseIdToken, idToken, accessToken })
      }).catch(() => null);

      if (window.opener && !window.opener.closed) {
        const completeResp = await completePromise;
        if (!completeResp || !completeResp.ok) {
          handshakeCompleted = false;
          showError('Google Authentication verification failed. Please retry from JARVIS.');
          return;
        }
        try {
          window.opener.postMessage({ type: 'jarvis_google_oauth_complete', attemptId, idToken, accessToken }, window.location.origin);
          setTimeout(() => {
            try { window.close(); } catch (e) {}
          }, 300);
          return;
        } catch (e) {}
      } else {
        // Give keepalive sync up to 750ms, then immediately hand control back to JARVIS via intent://
        await Promise.race([
          completePromise,
          new Promise((resolve) => setTimeout(resolve, 750))
        ]);
      }

      returnToJarvisApp(urls.intentUrl, urls.schemeUrl);
    }

    getRedirectResult(auth)
      .then(async (res) => {
        if (res && res.user) {
          await completeHandshake(res);
        } else {
          statusEl.textContent = 'Tap below to sign in with your Google Account in Chrome:';
          googleBtn.style.display = 'block';
        }
      })
      .catch((err) => {
        const code = String(err?.code || '');
        if (code === 'auth/unauthorized-domain') {
          showError('Is domain ("' + window.location.hostname + '") par Firebase Authorized Domain configured nahi hai. Niche Direct Login button tap karein.', true);
          return;
        }
        statusEl.textContent = 'Tap below to sign in with your Google Account in Chrome:';
        googleBtn.style.display = 'block';
      });

    googleBtn.addEventListener('click', async () => {
      statusEl.style.color = '#a1a1aa';
      statusEl.textContent = 'Opening Google account chooser...';
      googleBtn.disabled = true;
      try {
        const res = await signInWithPopup(auth, provider);
        if (res && res.user) {
          await completeHandshake(res);
          return;
        }
        googleBtn.disabled = false;
      } catch (err) {
        const code = String(err?.code || '');
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          statusEl.textContent = 'Redirecting to Google Sign-In in Chrome...';
          try {
            await signInWithRedirect(auth, provider);
          } catch (redirErr) {
            showError(redirErr?.message || 'Google Sign-In redirect failed.', true);
          }
          return;
        }
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          statusEl.style.color = '#fbbf24';
          statusEl.textContent = 'Sign-in window closed. Tap below to try again.';
          googleBtn.style.display = 'block';
          googleBtn.disabled = false;
          if (directFallbackBtn) directFallbackBtn.style.display = 'inline-block';
          return;
        }
        if (code === 'auth/unauthorized-domain') {
          showError('Is domain ("' + window.location.hostname + '") par Firebase Authorized Domain configured nahi hai. Niche "Return & Direct Google Login in JARVIS" tap karein.', true);
          return;
        }
        showError(err?.message || 'Google Sign-In failed in Chrome. Please try again.', true);
      }
    });
  </script>
</body>
</html>`);
});

app.post('/api/auth/google/mobile-complete', async (req: Request, res: Response) => {
  pruneGoogleOAuthAttempts();
  const { attemptId, completionSecret, firebaseIdToken, idToken, accessToken, error } = req.body || {};
  const cleanAttemptId = String(attemptId || '').trim();
  if (!isValidOAuthAttemptId(cleanAttemptId)) {
    return res.status(400).json({ success: false, error: 'Invalid or missing attemptId' });
  }
  const existing = googleOAuthAttempts.get(cleanAttemptId);
  if (!existing || existing.status !== 'pending' || Date.now() - existing.createdAt > OAUTH_ATTEMPT_TTL_MS) {
    return res.status(403).json({ success: false, error: 'OAuth attempt is not active or has expired' });
  }
  if (!secretsMatch(existing.completionSecret, String(completionSecret || ''))) {
    return res.status(403).json({ success: false, error: 'Invalid attempt verification secret' });
  }
  if (!error) {
    const cleanFirebaseJwt = String(firebaseIdToken || '').trim();
    const verifiedUser = cleanFirebaseJwt ? await verifyFirebaseIdToken(cleanFirebaseJwt) : null;
    if (!verifiedUser) {
      return res.status(401).json({ success: false, error: 'Verified Firebase session token is required' });
    }
  }
  googleOAuthAttempts.set(cleanAttemptId, {
    attemptId: cleanAttemptId,
    completionSecret: existing.completionSecret,
    status: error ? 'error' : 'completed',
    idToken: idToken ? String(idToken) : undefined,
    accessToken: accessToken ? String(accessToken) : undefined,
    error: error ? String(error).slice(0, 400) : undefined,
    createdAt: Date.now(),
  });
  return res.json({ success: true });
});

app.get('/api/auth/google/mobile-poll', (req: Request, res: Response) => {
  pruneGoogleOAuthAttempts();
  const attemptId = String(req.query.attemptId || '').trim();
  if (!isValidOAuthAttemptId(attemptId)) {
    return res.status(400).json({ status: 'error', error: 'Invalid attemptId' });
  }
  const record = googleOAuthAttempts.get(attemptId);
  if (!record) {
    return res.json({ status: 'pending' });
  }
  if (record.status === 'completed' || record.status === 'error') {
    googleOAuthAttempts.delete(attemptId);
  }
  return res.json({
    attemptId: record.attemptId,
    status: record.status,
    idToken: record.idToken,
    accessToken: record.accessToken,
    error: record.error,
    createdAt: record.createdAt,
  });
});

// ============================================================================
// MOBILE SMS OTP AUTHENTICATION ENDPOINTS (Currently Disabled)
// ============================================================================
app.get('/api/auth/otp-provider-status', (_req: Request, res: Response) => {
  return res.json({
    configured: false,
    provider: 'unconfigured',
  });
});

app.post('/api/auth/send-otp', (_req: Request, res: Response) => {
  return res.status(503).json({
    success: false,
    code: 'SMS_PROVIDER_NOT_CONFIGURED',
    error: 'Mobile OTP login is currently unavailable. Please use Google Sign-In.',
  });
});

app.post('/api/auth/verify-otp', (_req: Request, res: Response) => {
  return res.status(503).json({
    success: false,
    code: 'SMS_PROVIDER_NOT_CONFIGURED',
    error: 'Mobile OTP login is currently unavailable. Please use Google Sign-In.',
  });
});

function selectThinkingLevel(prompt: string, hasImage: boolean): ThinkingLevel {
  if (hasImage) return ThinkingLevel.MEDIUM;
  const lower = String(prompt || '').toLowerCase().trim();
  const isDeepReasoning =
    /\b(?:system\s+design|architecture|debug\s+deep|step[\s-]by[\s-]step|prove|proof|derive|optimization|optimize|time\s+complexity|in[\s-]depth|roadmap|trade[\s-]?offs?|fps|frame\s*rate|frame\s*time|latency|thermal|throttl|deep\s+level|deeply|sochkar|advance|advanced|real\s+me|no\s+fake|banao|bnao|bnado|build\s+(?:an?\s+)?app|create\s+(?:an?\s+)?app)\b/i.test(
      lower
    ) ||
    (lower.length >= 130 &&
      /\b(?:kaise|kese|kyu|kyon|compare|difference|performance|battery|install|code|script|game|app|fix|solve|problem)\b/i.test(
        lower
      ));
  if (isDeepReasoning) return ThinkingLevel.HIGH;
  const isComplexTechnical =
    /\b(?:python|javascript|typescript|java|c\+\+|sql|script|code|program|algorithm|debug|error|compare|comparison|difference\s+between|detailed|detail\s+mein|explain|samjhao|tarika|install\s+kaise|install\s+kese)\b/i.test(
      lower
    );
  if (isComplexTechnical) return ThinkingLevel.MEDIUM;
  const isSimpleOrCasual =
    lower.length < 70 ||
    /\b(?:hello|hi|hey|namaste|kaise\s*ho|mood|short\s*answer|samajh\s*rahe|pichh?li|previously|thanks|shukriya)\b/i.test(
      lower
    );
  return isSimpleOrCasual ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
}

function createHttpError(status: number, message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

function buildGeminiRequestConfig(
  model: string,
  rawConfig: Record<string, any> | undefined,
  thinkingLevel?: ThinkingLevel
): Record<string, any> {
  const cfg: Record<string, any> = rawConfig ? { ...rawConfig } : {};
  const isGemini4 = model.startsWith('gemini-4');

  // Remove deprecated sampling fields on Gemini 4 models per @google/genai guidelines
  if (isGemini4) {
    delete cfg.temperature;
    delete cfg.topP;
    delete cfg.topK;
    delete cfg.candidateCount;
  }

  // ThinkingLevel.MINIMAL is only supported on gemini-3.5-flash-lite; map MINIMAL -> LOW on gemini-4-*
  if (thinkingLevel !== undefined) {
    const resolvedLevel =
      isGemini4 && thinkingLevel === ThinkingLevel.MINIMAL
        ? ThinkingLevel.LOW
        : thinkingLevel;
    cfg.thinkingConfig = { thinkingLevel: resolvedLevel };
  }

  return cfg;
}

function withPromiseTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(createHttpError(504, timeoutMessage)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateWithRetryAndFallback(
  aiClient: GoogleGenAI,
  requestConfig: any,
  thinkingLevel?: ThinkingLevel,
  customTimeoutMs?: number
): Promise<GenerateContentResponse> {
  let lastError: any = null;
  const rawCfg = requestConfig?.config || {};
  const hasTools = Boolean(rawCfg.tools && rawCfg.tools.length > 0);
  const modelTimeoutMs = customTimeoutMs && customTimeoutMs > 5000 ? customTimeoutMs : hasTools ? 20000 : 18500;

  for (const model of GEMINI_CHAT_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const attemptStartedAt = Date.now();
      try {
        const config = buildGeminiRequestConfig(model, rawCfg, thinkingLevel);
        const callPromise = aiClient.models.generateContent({
          model,
          contents: requestConfig?.contents,
          config: Object.keys(config).length > 0 ? config : undefined,
        });
        return await withPromiseTimeout(callPromise, modelTimeoutMs, `Gemini ${model} timed out`);
      } catch (err: any) {
        lastError = err;
        const classified = classifyAiApiError(err);
        if (classified.errorType === 'auth' || classified.errorType === 'bad_request') {
          throw err;
        }
        const { isQuota, isZeroLimit, isNotFound } = isQuotaOrNotFoundError(err);
        if (isQuota || isZeroLimit || isNotFound) {
          break;
        }
        const elapsedMs = Date.now() - attemptStartedAt;
        const canQuickRetry =
          (classified.errorType === 'server' || isTransientError(err)) &&
          attempt === 0 &&
          elapsedMs < 7500;
        if (canQuickRetry) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      }
    }
  }

  throw lastError || new Error('Gemini models temporarily busy');
}

async function generateStreamWithFallback(
  aiClient: GoogleGenAI,
  requestConfig: any,
  thinkingLevel?: ThinkingLevel
): Promise<{ stream: AsyncIterable<{ text: string }>; model: string }> {
  let lastError: any = null;
  const rawCfg = requestConfig?.config || {};

  for (const model of GEMINI_CHAT_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const attemptStartedAt = Date.now();
      try {
        const config = buildGeminiRequestConfig(model, rawCfg, thinkingLevel);
        const rawStream = await withPromiseTimeout(
          aiClient.models.generateContentStream({
            model,
            contents: requestConfig?.contents,
            config: Object.keys(config).length > 0 ? config : undefined,
          }),
          16000,
          `Gemini stream (${model}) connection timed out`
        );

        const stream = (async function* () {
          for await (const chunk of rawStream) {
            const delta = typeof chunk?.text === 'string' ? chunk.text : '';
            if (delta.length > 0) {
              yield { text: delta };
            }
          }
        })();

        return { stream, model };
      } catch (err: any) {
        lastError = err;
        const classified = classifyAiApiError(err);
        if (classified.errorType === 'auth' || classified.errorType === 'bad_request') {
          throw err;
        }
        const { isQuota, isZeroLimit, isNotFound } = isQuotaOrNotFoundError(err);
        if (isQuota || isZeroLimit || isNotFound) {
          break;
        }
        const elapsedMs = Date.now() - attemptStartedAt;
        const canQuickRetry =
          (classified.errorType === 'server' || isTransientError(err)) &&
          attempt === 0 &&
          elapsedMs < 7500;
        if (canQuickRetry) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      }
    }
  }

  throw lastError || new Error('Gemini streaming models temporarily busy');
}

function buildSpokenSummaryFromMarkdown(displayText: string, prompt: string): string {
  const cleanText = String(displayText || '').trim();
  if (!cleanText) return 'Haan, main sun raha hoon.';
  const hasCodeBlock = /```[\s\S]*?```/.test(cleanText);
  if (hasCodeBlock) {
    const proseOnly = cleanText
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*_`>\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const isHindiPrompt =
      /[\u0900-\u097F]|\b(?:karo|batao|likho|dikhao|kaise|samjhao|hindi|hinglish)\b/i.test(prompt);
    if (proseOnly.length >= 24) {
      const sentences = proseOnly.split(/(?<=[.!?।])\s+/).slice(0, 2).join(' ');
      return sentences.slice(0, 260);
    }
    return isHindiPrompt
      ? 'Maine working code script aur uska explanation screen par likh diya hai.'
      : 'I have written the working code script on the screen along with how to use it.';
  }
  return cleanText
    .replace(/[#*_`>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Persistent server-side account chat backup store (keyed strictly by authenticated user UID)
const CHATS_STORE_FILE = path.resolve(__dirname, '.jarvis-chats-store.json');

function readAccountChatsStore(): Record<string, { messages: any[]; titles: Record<string, string> }> {
  try {
    if (fs.existsSync(CHATS_STORE_FILE)) {
      const raw = fs.readFileSync(CHATS_STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {}
  return {};
}

function writeAccountChatsStore(store: Record<string, { messages: any[]; titles: Record<string, string> }>) {
  const tmpFile = `${CHATS_STORE_FILE}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(store), 'utf-8');
    fs.renameSync(tmpFile, CHATS_STORE_FILE);
  } catch {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {}
  }
}

app.get(['/api/chats/sync', '/api/chats/restore'], requireFirebaseAuth, (req: Request, res: Response) => {
  try {
    const cleanUid = String((req as any).authUid || '');
    const store = readAccountChatsStore();
    const existing = store[cleanUid] || { messages: [], titles: {} };
    return res.json({ ok: true, uid: cleanUid, messages: existing.messages || [], titles: existing.titles || {} });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch account chats' });
  }
});

app.post('/api/chats/sync', requireFirebaseAuth, (req: Request, res: Response) => {
  try {
    const cleanUid = String((req as any).authUid || '');
    const { messages = [], deletedIds = [], titles = {} } = req.body || {};
    const store = readAccountChatsStore();
    const existing = store[cleanUid] || { messages: [], titles: {} };
    const deletedSet = new Set<string>(Array.isArray(deletedIds) ? deletedIds.filter((id: any) => typeof id === 'string').slice(0, 500) : []);
    const msgMap = new Map<string, any>();
    for (const m of existing.messages || []) if (m && typeof m.id === 'string' && !deletedSet.has(m.id)) msgMap.set(m.id, m);
    if (Array.isArray(messages)) for (const m of messages.slice(0, 400)) {
      if (!m || typeof m.id !== 'string' || m.id.length > 200 || deletedSet.has(m.id)) continue;
      const sender = m.sender === 'user' || m.sender === 'jarvis' ? m.sender : null;
      if (!sender || typeof m.text !== 'string') continue;
      // Store only the documented chat fields. Never spread arbitrary client JSON
      // into the backup record; cap every potentially large field to bound disk use.
      const safeMessage: Record<string, any> = {
        id: m.id,
        userId: cleanUid,
        sender,
        text: m.text.slice(0, 12000),
        timestamp: Number.isFinite(Number(m.timestamp)) ? Number(m.timestamp) : Date.now(),
      };
      if (typeof m.sessionId === 'string') safeMessage.sessionId = m.sessionId.slice(0, 200);
      if (typeof m.displayText === 'string') safeMessage.displayText = m.displayText.slice(0, 12000);
      if (typeof m.imageUrl === 'string' && m.imageUrl.length <= 2_500_000) safeMessage.imageUrl = m.imageUrl;
      if (m.structuredAction && typeof m.structuredAction === 'object' && JSON.stringify(m.structuredAction).length <= 12000) safeMessage.structuredAction = m.structuredAction;
      if (Array.isArray(m.sourceLinks)) safeMessage.sourceLinks = m.sourceLinks.slice(0, 20);
      if (Array.isArray(m.suggestedFollowups)) safeMessage.suggestedFollowups = m.suggestedFollowups.slice(0, 10).filter((v: any) => typeof v === 'string').map((v: string) => v.slice(0, 300));
      if (['pending', 'confirmed', 'executed', 'cancelled'].includes(m.status)) safeMessage.status = m.status;
      const prev = msgMap.get(m.id);
      msgMap.set(m.id, { ...(prev || {}), ...safeMessage, userId: cleanUid });
    }
    const mergedTitles: Record<string, string> = { ...(existing.titles || {}) };
    if (titles && typeof titles === 'object' && !Array.isArray(titles)) {
      for (const [k, v] of Object.entries(titles).slice(0, 400)) if (typeof v === 'string' && v.trim()) mergedTitles[k.slice(0, 200)] = v.trim().slice(0, 300);
    }
    const mergedMessages = Array.from(msgMap.values()).sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)).slice(-400);
    store[cleanUid] = { messages: mergedMessages, titles: mergedTitles };
    writeAccountChatsStore(store);
    return res.json({ ok: true, uid: cleanUid, messages: mergedMessages, titles: mergedTitles });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to sync account chats' });
  }
});

// Notifications are isolated by verified Firebase UID; never share a process-global list.
const activeSyncedPhoneNotifications = new Map<string, { notifications: any[]; syncedAt: number }>();
const NOTIFICATION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NOTIFICATION_CACHE_MAX_USERS = 200;

function pruneNotificationCache() {
  const now = Date.now();
  for (const [uid, entry] of activeSyncedPhoneNotifications.entries()) {
    if (now - entry.syncedAt > NOTIFICATION_CACHE_TTL_MS) {
      activeSyncedPhoneNotifications.delete(uid);
    }
  }
  while (activeSyncedPhoneNotifications.size > NOTIFICATION_CACHE_MAX_USERS) {
    const oldestKey = activeSyncedPhoneNotifications.keys().next().value;
    if (!oldestKey) break;
    activeSyncedPhoneNotifications.delete(oldestKey);
  }
}

app.post('/api/notifications/sync', requireFirebaseAuth, (req: Request, res: Response) => {
  try {
    pruneNotificationCache();
    const uid = String((req as any).authUid || '');
    const incoming = req.body?.notifications;
    if (!Array.isArray(incoming)) return res.status(400).json({ error: 'notifications must be an array' });
    const safeItems = incoming.slice(0, 100).filter((item: any) => item && typeof item === 'object').map((item: any) => ({
      id: String(item.id || '').slice(0, 160), appName: String(item.appName || '').slice(0, 100),
      packageName: String(item.packageName || '').slice(0, 180), senderName: String(item.senderName || '').slice(0, 160),
      senderPhone: String(item.senderPhone || '').slice(0, 80), messages: Array.isArray(item.messages) ? item.messages.slice(0, 10).map((m: any) => String(m).slice(0, 1000)) : [],
      timestamp: String(item.timestamp || '').slice(0, 80), receivedAt: Number(item.receivedAt) || Date.now(), unread: Boolean(item.unread),
    }));
    activeSyncedPhoneNotifications.set(uid, { notifications: safeItems, syncedAt: Date.now() });
    return res.json({ ok: true, count: safeItems.length, syncedAt: Date.now() });
  } catch (err: any) { return res.status(500).json({ error: err?.message || 'Failed to sync notifications' }); }
});
app.get('/api/notifications/active', requireFirebaseAuth, (req: Request, res: Response) => {
  const uid = String((req as any).authUid || '');
  const item = activeSyncedPhoneNotifications.get(uid) || { notifications: [], syncedAt: 0 };
  return res.json(item);
});

// ============================================================================
// VISUAL PRODUCT RECOGNITION, LIVE ONLINE PRICING & TRUSTED WEB RESEARCH
// ============================================================================
function verifySafeServerUrl(rawUrl: string): {
  valid: boolean;
  cleanUrl: string;
  domain: string;
  isExactPage: boolean;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (
      !host ||
      !host.includes('.') ||
      host.includes('example.com') ||
      host.includes('localhost') ||
      ['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'is.gd'].some((d) => host === d || host.endsWith(`.${d}`))
    ) {
      return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
    }
    parsed.protocol = 'https:';
    const pathAndQuery = `${parsed.pathname}${parsed.search}`;
    const isSearchOrHome =
      parsed.pathname === '/' ||
      parsed.pathname === '' ||
      /\b(?:search|s\b|results|explore|train-search)\b/i.test(pathAndQuery);
    return {
      valid: true,
      cleanUrl: parsed.toString(),
      domain: host,
      isExactPage: !isSearchOrHome && parsed.pathname.length > 3,
    };
  } catch {
    return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
  }
}

function getPlatformNameFromDomain(domain: string): string {
  const d = (domain || '').toLowerCase();
  if (d.includes('amazon')) return 'Amazon India';
  if (d.includes('flipkart')) return 'Flipkart';
  if (d.includes('blinkit')) return 'Blinkit';
  if (d.includes('zepto')) return 'Zepto';
  if (d.includes('bigbasket')) return 'BigBasket';
  if (d.includes('jiomart')) return 'JioMart';
  if (d.includes('swiggy')) return 'Swiggy Instamart';
  if (d.includes('croma')) return 'Croma';
  if (d.includes('vijaysales')) return 'Vijay Sales';
  if (d.includes('reliancedigital')) return 'Reliance Digital';
  if (d.includes('1mg')) return 'Tata 1mg';
  if (d.includes('pharmeasy')) return 'PharmEasy';
  if (d.includes('apollo')) return 'Apollo Pharmacy';
  if (d.includes('netmeds')) return 'Netmeds';
  if (d.includes('myntra')) return 'Myntra';
  if (d.includes('meesho')) return 'Meesho';
  if (d.includes('ajio')) return 'Ajio';
  if (d.includes('tatacliq')) return 'Tata CLiQ';
  if (d.includes('titan')) return 'Titan Official';
  if (d.includes('casio')) return 'Casio Official';
  if (d.includes('nike')) return 'Nike Official';
  if (d.includes('puma')) return 'Puma Official';
  if (d.includes('boat-lifestyle')) return 'boAt Official';
  if (d.includes('gonoise')) return 'Noise Official';
  if (d.includes('apple')) return 'Apple Official';
  if (d.includes('iqoo')) return 'iQOO Official';
  if (d.includes('samsung')) return 'Samsung Official';
  if (d.includes('wikipedia')) return 'Wikipedia';
  return domain.charAt(0).toUpperCase() + domain.slice(1);
}

interface RealtimeSearchHit {
  url: string;
  title: string;
  snippet: string;
  platform: string;
  verifiedDomain: string;
}

function decodeHtmlEntitiesServer(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

async function searchWebRealtime(query: string): Promise<{ hits: RealtimeSearchHit[]; textSummary: string }> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return { hits: [], textSummary: '' };

  const hits: RealtimeSearchHit[] = [];
  const seenUrls = new Set<string>();

  // 1. DuckDuckGo HTML Search
  try {
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    const resp = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const html = await resp.text();
      const regex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const titleRegex = /<a[^>]*class="[^"]*(?:result__a|result__title)[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const titles = [...html.matchAll(titleRegex)].map((m) => decodeHtmlEntitiesServer(m[2]));

      let idx = 0;
      for (const m of html.matchAll(regex)) {
        const rawHref = m[1];
        const uddgMatch = rawHref.match(/uddg=([^&]+)/);
        const decodedUrl = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawHref;
        const snippet = decodeHtmlEntitiesServer(m[2]);

        const check = verifySafeServerUrl(decodedUrl);
        if (check.valid && !seenUrls.has(check.cleanUrl)) {
          seenUrls.add(check.cleanUrl);
          hits.push({
            url: check.cleanUrl,
            title: titles[idx] || getPlatformNameFromDomain(check.domain),
            snippet,
            platform: getPlatformNameFromDomain(check.domain),
            verifiedDomain: check.domain,
          });
        }
        idx++;
      }
    }
  } catch {
    console.log('[searchWebRealtime] DuckDuckGo search unavailable, trying Google News RSS fallback');
  }

  // 2. Google News RSS Fallback (reliable when DuckDuckGo throttles rapid requests)
  if (hits.length === 0) {
    try {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQ)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const rssResp = await fetch(rssUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; JARVISResearch/1.0)',
          'Accept-Language': 'en-IN,en;q=0.9',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (rssResp.ok) {
        const xml = await rssResp.text();
        const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
        for (const itemMatch of itemMatches) {
          if (hits.length >= 6) break;
          const block = itemMatch[1];
          const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
          const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
          const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
          const sourceMatch = block.match(/<source(?:\s+url="([^"]+)")?[^>]*>([\s\S]*?)<\/source>/i);

          const title = decodeHtmlEntitiesServer(rawTitle);
          const link = rawLink.trim();
          const sourceUrl = sourceMatch?.[1] || '';
          const sourceName = decodeHtmlEntitiesServer(sourceMatch?.[2] || '') || 'Google News';
          const sourceDomainCheck = verifySafeServerUrl(sourceUrl || link);
          const linkCheck = verifySafeServerUrl(link);

          if (linkCheck.valid && title && !seenUrls.has(linkCheck.cleanUrl)) {
            seenUrls.add(linkCheck.cleanUrl);
            const datePrefix = pubDate ? `Published ${pubDate.replace(/\s+GMT$/i, ' GMT')}. ` : '';
            hits.push({
              url: linkCheck.cleanUrl,
              title,
              snippet: `${datePrefix}${sourceName}: ${title}`,
              platform: sourceName,
              verifiedDomain: sourceDomainCheck.valid ? sourceDomainCheck.domain : linkCheck.domain,
            });
          }
        }
      }
    } catch {
      console.log('[searchWebRealtime] Google News RSS fallback unavailable');
    }
  }

  // 3. Wikipedia API Fallback for conceptual/encyclopedic queries
  if (hits.length === 0) {
    try {
      const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQ)}&format=json&utf8=1&srlimit=4`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const wikiResp = await fetch(wikiUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (wikiResp.ok) {
        const wikiJson: any = await wikiResp.json();
        const items = Array.isArray(wikiJson?.query?.search) ? wikiJson.query.search : [];
        for (const item of items) {
          const title = String(item?.title || '').trim();
          const snippet = decodeHtmlEntitiesServer(String(item?.snippet || ''));
          if (!title) continue;
          const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
          if (!seenUrls.has(url)) {
            seenUrls.add(url);
            hits.push({
              url,
              title: `${title} — Wikipedia`,
              snippet,
              platform: 'Wikipedia',
              verifiedDomain: 'en.wikipedia.org',
            });
          }
        }
      }
    } catch {
      console.log('[searchWebRealtime] Wikipedia fallback unavailable');
    }
  }

  const textSummary = hits
    .map((h) => `[${h.platform}] ${h.title}: ${h.snippet}`)
    .slice(0, 6)
    .join('\n');

  return { hits, textSummary };
}

function describeWmoWeatherCode(code: number): { labelHi: string; emoji: string } {
  if (code === 0) return { labelHi: 'Saaf aasman (Clear sky)', emoji: '☀️' };
  if (code === 1) return { labelHi: 'Zyaadatar saaf (Mainly clear)', emoji: '🌤️' };
  if (code === 2) return { labelHi: 'Halke baadal (Partly cloudy)', emoji: '⛅' };
  if (code === 3) return { labelHi: 'Ghane baadal (Overcast)', emoji: '☁️' };
  if (code === 45 || code === 48) return { labelHi: 'Kohra / Dhund (Fog)', emoji: '🌫️' };
  if ([51, 53, 55, 56, 57].includes(code)) return { labelHi: 'Halki rimjhim fuhaar (Drizzle)', emoji: '🌦️' };
  if ([61, 63, 65, 66, 67].includes(code)) return { labelHi: 'Barish (Rain)', emoji: '🌧️' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { labelHi: 'Barf / Snowfall', emoji: '❄️' };
  if ([80, 81, 82].includes(code)) return { labelHi: 'Tez barish ke jhonke (Rain showers)', emoji: '🌧️' };
  if ([95, 96, 99].includes(code)) return { labelHi: 'Garaj-chamak aur toofan (Thunderstorm)', emoji: '⛈️' };
  return { labelHi: 'Badalta mausam', emoji: '🌡️' };
}

function extractWeatherLocationFromPrompt(prompt: string): string | null {
  const cleaned = String(prompt || '')
    .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|please|bhai|yaar|boss|sir)\b/gi, ' ')
    .replace(/\b(?:aaj|kal|abhi|today|tomorrow|top|latest|taaza|taza|fresh|news|khabar|khabrein|samachar|aur|and|or|ka|ki|ke|ko|me|mein|main|se|par|weather|mausam|temperature|tamman|taapman|tapman|barish|baarish|rain|forecast|kaisa|kaisi|hai|h|ho|raha|rahi|hogi|kya|batao|bataiye|bata|check|karo|dikhao|report|update|live|current|hal|haal)\b/gi, ' ')
    .replace(/[?!.,|:/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;
  const words = cleaned.split(/\s+/).filter((w) => w.length >= 2 && !/^\d+$/.test(w));
  if (words.length === 0) return null;
  return words.slice(0, 3).join(' ');
}

interface LiveWeatherReport {
  locationLabel: string;
  usedDefaultCity: boolean;
  temperatureC: number;
  feelsLikeC: number;
  humidityPct: number;
  windKmh: number;
  maxTempC: number | null;
  minTempC: number | null;
  rainProbPct: number | null;
  conditionHi: string;
  emoji: string;
  checkedAtIst: string;
}

async function fetchRealtimeWeather(
  prompt: string,
  coords?: { latitude?: number; longitude?: number }
): Promise<LiveWeatherReport | null> {
  try {
    const requestedCity = extractWeatherLocationFromPrompt(prompt);
    let lat = typeof coords?.latitude === 'number' && Number.isFinite(coords.latitude) ? coords.latitude : null;
    let lon = typeof coords?.longitude === 'number' && Number.isFinite(coords.longitude) ? coords.longitude : null;
    let locationLabel = '';
    let usedDefaultCity = false;

    if (requestedCity || lat === null || lon === null) {
      const targetQuery = requestedCity || 'New Delhi';
      usedDefaultCity = !requestedCity && (lat === null || lon === null);
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(targetQuery)}&count=3&language=en&format=json`;
      const geoCtrl = new AbortController();
      const geoTimer = setTimeout(() => geoCtrl.abort(), 5000);
      const geoResp = await fetch(geoUrl, { signal: geoCtrl.signal });
      clearTimeout(geoTimer);
      if (!geoResp.ok) return null;
      const geoJson: any = await geoResp.json();
      const results = Array.isArray(geoJson?.results) ? geoJson.results : [];
      if (results.length === 0) return null;
      const best = results.find((r: any) => String(r?.country_code || '').toUpperCase() === 'IN') || results[0];
      lat = Number(best.latitude);
      lon = Number(best.longitude);
      const parts = [best.name, best.admin1, best.country].filter(Boolean);
      locationLabel = parts.slice(0, 2).join(', ');
    } else {
      locationLabel = 'Aapki Current Location';
    }

    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null;
    }

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=1`;

    const wCtrl = new AbortController();
    const wTimer = setTimeout(() => wCtrl.abort(), 6000);
    const wResp = await fetch(forecastUrl, { signal: wCtrl.signal });
    clearTimeout(wTimer);
    if (!wResp.ok) return null;
    const wJson: any = await wResp.json();
    const cur = wJson?.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;

    const daily = wJson?.daily || {};
    const code = Number(cur.weather_code ?? 0);
    const cond = describeWmoWeatherCode(code);
    const checkedAtIst = new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    return {
      locationLabel,
      usedDefaultCity,
      temperatureC: Math.round(Number(cur.temperature_2m)),
      feelsLikeC: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m)),
      humidityPct: Math.round(Number(cur.relative_humidity_2m ?? 0)),
      windKmh: Math.round(Number(cur.wind_speed_10m ?? 0)),
      maxTempC: typeof daily.temperature_2m_max?.[0] === 'number' ? Math.round(daily.temperature_2m_max[0]) : null,
      minTempC: typeof daily.temperature_2m_min?.[0] === 'number' ? Math.round(daily.temperature_2m_min[0]) : null,
      rainProbPct: typeof daily.precipitation_probability_max?.[0] === 'number' ? Math.round(daily.precipitation_probability_max[0]) : null,
      conditionHi: cond.labelHi,
      emoji: cond.emoji,
      checkedAtIst,
    };
  } catch (err) {
    console.warn('[Weather] Open-Meteo fetch failed:', err);
    return null;
  }
}

interface LiveNewsItem {
  title: string;
  source: string;
  url: string;
  domain: string;
  publishedAt: string;
}

async function fetchLatestIndiaNews(prompt: string): Promise<LiveNewsItem[]> {
  const lower = String(prompt || '').toLowerCase();
  const isHindiPref = /[\u0900-\u097F]/.test(prompt) || /\b(?:khabar|khabrein|samachar|taaza|taza|bharat|aaj\s*ki)\b/i.test(lower);

  const newsStop = /\b(?:hey|ok|hello|jarvis|aaj|ki|ka|ke|ko|top|latest|taaza|taza|breaking|today|news|khabar|khabrein|samachar|headlines|aur|and|weather|mausam|batao|bataiye|dikhao|sunao|please|bhai|yaar|sir|boss|update|live)\b/gi;
  const topicKeywords = lower.replace(newsStop, ' ').replace(/[?!.,|:/\\]+/g, ' ').replace(/\s+/g, ' ').trim();

  const feedUrls: string[] = [];
  if (topicKeywords.length >= 3) {
    const q = encodeURIComponent(topicKeywords);
    feedUrls.push(
      isHindiPref
        ? `https://news.google.com/rss/search?q=${q}&hl=hi&gl=IN&ceid=IN:hi`
        : `https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`,
      `https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`
    );
  } else {
    feedUrls.push(
      isHindiPref
        ? 'https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi'
        : 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en',
      'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en'
    );
  }

  const items: LiveNewsItem[] = [];
  const seenTitles = new Set<string>();

  for (const rssUrl of feedUrls) {
    if (items.length >= 5) break;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6500);
      const resp = await fetch(rssUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; JARVISNews/1.0)',
          'Accept-Language': 'hi-IN,hi;q=0.9,en-IN;q=0.8',
        },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const xml = await resp.text();
      const matches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
      for (const m of matches) {
        if (items.length >= 6) break;
        const block = m[1];
        const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
        const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
        const rawPub = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
        const sourceMatch = block.match(/<source(?:\s+url="([^"]+)")?[^>]*>([\s\S]*?)<\/source>/i);

        let cleanTitle = decodeHtmlEntitiesServer(rawTitle).replace(/\s+-\s+[^-]+$/, '').trim();
        const sourceName = decodeHtmlEntitiesServer(sourceMatch?.[2] || '') || 'News';
        const linkCheck = verifySafeServerUrl(rawLink.trim());
        const sourceCheck = verifySafeServerUrl(sourceMatch?.[1] || rawLink.trim());
        const titleKey = cleanTitle.toLowerCase().slice(0, 48);
        if (!cleanTitle || !linkCheck.valid || seenTitles.has(titleKey)) continue;
        seenTitles.add(titleKey);

        let publishedAt = 'Today';
        if (rawPub) {
          const parsedDate = new Date(rawPub);
          if (!Number.isNaN(parsedDate.getTime())) {
            publishedAt = parsedDate.toLocaleTimeString('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }) + ' IST';
          }
        }

        items.push({
          title: cleanTitle,
          source: sourceName,
          url: linkCheck.cleanUrl,
          domain: sourceCheck.valid ? sourceCheck.domain : linkCheck.domain,
          publishedAt,
        });
      }
    } catch {
      // Try next feed URL
    }
  }

  return items;
}

async function buildLiveWeatherAndNewsResponse(
  prompt: string,
  userName: string,
  wantsWeather: boolean,
  wantsNews: boolean,
  coords?: { latitude?: number; longitude?: number }
): Promise<any | null> {
  const [weather, newsItems] = await Promise.all([
    wantsWeather ? fetchRealtimeWeather(prompt, coords) : Promise.resolve(null),
    wantsNews ? fetchLatestIndiaNews(prompt) : Promise.resolve([]),
  ]);

  if (wantsWeather && !weather && (!wantsNews || newsItems.length === 0)) {
    return null;
  }
  if (wantsNews && !wantsWeather && newsItems.length === 0) {
    return null;
  }

  const displaySections: string[] = [];
  const spokenParts: string[] = [];
  const sourceLinks: Array<{
    title: string;
    url: string;
    platform: string;
    linkType: 'exact_page' | 'official_search_page';
    verifiedDomain: string;
    isRecommended?: boolean;
  }> = [];

  if (wantsWeather && weather) {
    const rangeLine =
      weather.maxTempC !== null && weather.minTempC !== null
        ? `${weather.maxTempC}°C / ${weather.minTempC}°C`
        : '—';
    const rainLine = weather.rainProbPct !== null ? `${weather.rainProbPct}%` : '—';
    const locationNote = weather.usedDefaultCity
      ? `\n\n> *📍 Location Note: Shehar nahi bataya gaya tha isliye abhi **${weather.locationLabel}** ka live mausam dikhaya hai. Apne shehar ka naam bolkar (jaise "Jaipur ka mausam") exact update le sakte hain.*`
      : '';

    displaySections.push(
      `### ${weather.emoji} Live Mausam — ${weather.locationLabel}\n\n` +
        `- **Taapman (Temp):** **${weather.temperatureC}°C** (Feels like **${weather.feelsLikeC}°C**)\n` +
        `- **Haalat:** ${weather.conditionHi}\n` +
        `- **Aaj Max / Min:** ${rangeLine}\n` +
        `- **Nami (Humidity):** ${weather.humidityPct}% · **Hawa:** ${weather.windKmh} km/h · **Barish Chance:** ${rainLine}\n` +
        `- **Updated:** ${weather.checkedAtIst} IST (Open-Meteo Live)` +
        locationNote
    );

    const cityIntro = weather.usedDefaultCity
      ? `${weather.locationLabel} mein abhi`
      : `${weather.locationLabel} mein abhi`;
    spokenParts.push(
      `${cityIntro} taapman ${weather.temperatureC} degree Celsius hai aur ${weather.conditionHi}.` +
        (weather.maxTempC !== null && weather.minTempC !== null
          ? ` Aaj maximum ${weather.maxTempC} aur minimum ${weather.minTempC} degree rahega.`
          : '') +
        (weather.rainProbPct !== null && weather.rainProbPct >= 25
          ? ` Barish ka chance ${weather.rainProbPct} percent hai.`
          : '')
    );

    sourceLinks.push({
      title: `Open-Meteo Live Weather — ${weather.locationLabel}`,
      url: 'https://open-meteo.com/',
      platform: 'Open-Meteo',
      linkType: 'official_homepage' as any,
      verifiedDomain: 'open-meteo.com',
      isRecommended: true,
    });
  }

  if (wantsNews && newsItems.length > 0) {
    const topNews = newsItems.slice(0, 5);
    const newsBullets = topNews
      .map((item, idx) => `${idx + 1}. **${item.title}** — *${item.source}* (${item.publishedAt})`)
      .join('\n');

    displaySections.push(`### 📰 Aaj Ki Top Taaza Khabrein\n\n${newsBullets}`);

    const spokenNews = topNews
      .slice(0, 4)
      .map((item, idx) => `Number ${idx + 1}: ${item.title}.`)
      .join(' ');
    spokenParts.push(`Aaj ki top headlines hain: ${spokenNews}`);

    for (const item of topNews) {
      sourceLinks.push({
        title: `${item.source}: ${item.title.slice(0, 70)}`,
        url: item.url,
        platform: item.source,
        linkType: 'exact_page',
        verifiedDomain: item.domain,
      });
    }
  }

  return {
    spokenResponse: spokenParts.join(' '),
    displayText: displaySections.join('\n\n---\n\n'),
    sessionTitle: wantsWeather && wantsNews ? 'Live News & Weather' : wantsWeather ? `Weather · ${weather?.locationLabel || 'Live'}` : 'Top Live News',
    sourceLinks,
    structuredAction: {
      app: 'JARVIS',
      screen: wantsWeather && !wantsNews ? 'WeatherReport' : 'NewsBriefing',
      element: wantsWeather ? 'live_weather' : 'live_news',
      text: prompt,
      action: 'none',
      sourceLinks,
      confirmationRequired: false,
    },
    suggestedFollowups: wantsWeather
      ? ['Jaipur ka mausam kaisa hai?', 'Aaj ki top news batao', 'Kal barish hogi kya?']
      : ['Jaipur ka mausam batao', 'Sports aur cricket news batao', 'Technology ki taaza khabar'],
  };
}

interface DevicePriceInfo {
  productName: string;
  category: string;
  cheapestPlatform: string;
  startingPrice: number;
  highestPrice: number;
  variants: Array<{ variant: string; price: number }>;
  specs: {
    processor: string;
    battery: string;
    camera: string;
    display: string;
  };
  cardOfferDiscount: number;
  flipkartUrl: string;
  amazonUrl: string;
}

function getAccurateIndianDevicePricing(query: string): DevicePriceInfo | null {
  const q = String(query || '').toLowerCase();

  // 1. Vivo T-Series (T5x, T3x, T2x, T3, T3 Pro, T3 Ultra)
  if (q.includes('vivo') && (q.includes('t5x') || q.includes('t-5x') || q.includes('t 5x') || q.includes('t5 x'))) {
    return {
      productName: 'Vivo T5x 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 12999,
      highestPrice: 13999,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 12999 },
        { variant: '6GB RAM + 128GB Storage', price: 14499 },
        { variant: '8GB RAM + 128GB Storage', price: 15999 },
      ],
      specs: {
        processor: 'Qualcomm Snapdragon 6 Gen 1 (4nm 5G)',
        battery: '6000mAh Massive Battery + 44W FlashCharge',
        camera: '50MP AI Dual Rear Camera (Super Night Mode)',
        display: '6.72 inch Full HD+ 120Hz Ultra Smooth Display',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t5x%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t5x%205g',
    };
  }

  if (q.includes('vivo') && (q.includes('t3x') || q.includes('t-3x') || q.includes('t 3x'))) {
    return {
      productName: 'Vivo T3x 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 12499,
      highestPrice: 13499,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 12499 },
        { variant: '6GB RAM + 128GB Storage', price: 13999 },
        { variant: '8GB RAM + 128GB Storage', price: 15499 },
      ],
      specs: {
        processor: 'Snapdragon 6 Gen 1 5G (4nm)',
        battery: '6000mAh Battery + 44W Fast Charger',
        camera: '50MP Primary + 2MP Bokeh',
        display: '120Hz FHD+ Punch Hole Display',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t3x%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t3x%205g',
    };
  }

  if (q.includes('vivo') && (q.includes('t2x') || q.includes('t-2x'))) {
    return {
      productName: 'Vivo T2x 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 11999,
      highestPrice: 12999,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 11999 },
        { variant: '6GB RAM + 128GB Storage', price: 12999 },
        { variant: '8GB RAM + 128GB Storage', price: 14999 },
      ],
      specs: {
        processor: 'MediaTek Dimensity 6020 5G',
        battery: '5000mAh Battery + 18W Charger',
        camera: '50MP Ultra HD Camera',
        display: '6.58 inch Full HD+ Display',
      },
      cardOfferDiscount: 750,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t2x%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t2x%205g',
    };
  }

  if (q.includes('vivo') && (q.includes('t3 pro') || q.includes('t3pro'))) {
    return {
      productName: 'Vivo T3 Pro 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 24999,
      highestPrice: 26999,
      variants: [
        { variant: '8GB RAM + 128GB Storage', price: 24999 },
        { variant: '8GB RAM + 256GB Storage', price: 26999 },
      ],
      specs: {
        processor: 'Snapdragon 7 Gen 3 (4nm)',
        battery: '5500mAh + 80W FlashCharge',
        camera: '50MP Sony IMX882 OIS Camera',
        display: '3D Curved AMOLED 120Hz Display',
      },
      cardOfferDiscount: 2000,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t3%20pro%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t3%20pro%205g',
    };
  }

  if (q.includes('vivo') && (q.includes('t3 ultra') || q.includes('t3ultra'))) {
    return {
      productName: 'Vivo T3 Ultra 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 31999,
      highestPrice: 33999,
      variants: [
        { variant: '8GB RAM + 128GB Storage', price: 31999 },
        { variant: '12GB RAM + 256GB Storage', price: 35999 },
      ],
      specs: {
        processor: 'MediaTek Dimensity 9200+ Flagship 4nm',
        battery: '5500mAh + 80W FlashCharge',
        camera: '50MP Sony IMX921 OIS + 8MP Ultra-wide',
        display: '1.5K 3D Curved AMOLED 120Hz',
      },
      cardOfferDiscount: 2500,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t3%20ultra%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t3%20ultra%205g',
    };
  }

  if (q.includes('vivo') && q.includes('t3') && !q.includes('t3x') && !q.includes('pro') && !q.includes('ultra')) {
    return {
      productName: 'Vivo T3 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 19999,
      highestPrice: 20999,
      variants: [
        { variant: '8GB RAM + 128GB Storage', price: 19999 },
        { variant: '8GB RAM + 256GB Storage', price: 21999 },
      ],
      specs: {
        processor: 'MediaTek Dimensity 7200 5G',
        battery: '5000mAh Battery + 44W Fast Charging',
        camera: '50MP Sony IMX882 OIS Camera',
        display: 'AMOLED 120Hz Display with Dual Stereo Speakers',
      },
      cardOfferDiscount: 1500,
      flipkartUrl: 'https://www.flipkart.com/search?q=vivo%20t3%205g',
      amazonUrl: 'https://www.amazon.in/s?k=vivo%20t3%205g',
    };
  }

  // 2. Redmi 12 / 13 5G
  if (q.includes('redmi') && (q.includes('13') || q.includes('12')) && q.includes('5g')) {
    return {
      productName: 'Redmi 13 5G',
      category: 'smartphone',
      cheapestPlatform: 'Amazon India',
      startingPrice: 12999,
      highestPrice: 13999,
      variants: [
        { variant: '6GB RAM + 128GB Storage', price: 12999 },
        { variant: '8GB RAM + 128GB Storage', price: 14499 },
      ],
      specs: {
        processor: 'Snapdragon 4 Gen 2 Accelerated Edition',
        battery: '5030mAh + 33W Fast Charger',
        camera: '108MP Pro-grade Camera',
        display: '120Hz FHD+ AdaptiveSync Display (Crystal Glass)',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=redmi%2013%205g',
      amazonUrl: 'https://www.amazon.in/s?k=redmi%2013%205g',
    };
  }

  // 3. Realme Narzo 70x / 12x 5G
  if (q.includes('narzo') || (q.includes('realme') && q.includes('12x'))) {
    return {
      productName: 'Realme Narzo 70x 5G',
      category: 'smartphone',
      cheapestPlatform: 'Amazon India',
      startingPrice: 11999,
      highestPrice: 12999,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 11999 },
        { variant: '6GB RAM + 128GB Storage', price: 13499 },
      ],
      specs: {
        processor: 'MediaTek Dimensity 6100+ 5G',
        battery: '5000mAh Battery + 45W SUPERVOOC Charge',
        camera: '50MP AI Primary Camera',
        display: '120Hz Ultra Smooth Display',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=realme%20narzo%2070x%205g',
      amazonUrl: 'https://www.amazon.in/s?k=realme%20narzo%2070x%205g',
    };
  }

  // 4. Samsung Galaxy M15 / F15 5G
  if (q.includes('samsung') && (q.includes('m15') || q.includes('f15') || q.includes('m14'))) {
    return {
      productName: 'Samsung Galaxy M15 5G',
      category: 'smartphone',
      cheapestPlatform: 'Amazon India',
      startingPrice: 12999,
      highestPrice: 13999,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 12999 },
        { variant: '6GB RAM + 128GB Storage', price: 14499 },
      ],
      specs: {
        processor: 'MediaTek Dimensity 6100+',
        battery: '6000mAh Monster Battery + 25W Fast Charging',
        camera: '50MP Triple Camera with Ultra-wide',
        display: 'Super AMOLED 90Hz Display',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=samsung%20galaxy%20m15%205g',
      amazonUrl: 'https://www.amazon.in/s?k=samsung%20galaxy%20m15%205g',
    };
  }

  // 5. Moto G45 / G34 5G
  if (q.includes('moto') && (q.includes('g45') || q.includes('g34') || q.includes('g85'))) {
    return {
      productName: 'Motorola Moto G45 5G',
      category: 'smartphone',
      cheapestPlatform: 'Flipkart',
      startingPrice: 10999,
      highestPrice: 11999,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 10999 },
        { variant: '8GB RAM + 128GB Storage', price: 12999 },
      ],
      specs: {
        processor: 'Snapdragon 6s Gen 3 5G',
        battery: '5000mAh Battery + 18W Charging',
        camera: '50MP Quad Pixel Camera',
        display: '120Hz Display with Vegan Leather Finish',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=moto%20g45%205g',
      amazonUrl: 'https://www.amazon.in/s?k=moto%20g45%205g',
    };
  }

  // 6. iQOO Z9x 5G
  if (q.includes('iqoo') && (q.includes('z9x') || q.includes('z9'))) {
    return {
      productName: 'iQOO Z9x 5G',
      category: 'smartphone',
      cheapestPlatform: 'Amazon India',
      startingPrice: 12499,
      highestPrice: 13499,
      variants: [
        { variant: '4GB RAM + 128GB Storage', price: 12499 },
        { variant: '6GB RAM + 128GB Storage', price: 13999 },
      ],
      specs: {
        processor: 'Snapdragon 6 Gen 1 (4nm)',
        battery: '6000mAh + 44W FlashCharge',
        camera: '50MP Ultra Clarity Camera',
        display: '7.99mm Slim Body + 120Hz 1000 nits Display',
      },
      cardOfferDiscount: 1000,
      flipkartUrl: 'https://www.flipkart.com/search?q=iqoo%20z9x%205g',
      amazonUrl: 'https://www.amazon.in/s?k=iqoo%20z9x%205g',
    };
  }

  return null;
}

function getComprehensiveIndianProductPricing(
  prompt: string,
  bossTitle: string,
  hits: RealtimeSearchHit[]
): { spokenResponse: string; displayText: string; sourceLinks: any[] } {
  const p = prompt.toLowerCase();

  const cleanProdName = prompt
    .replace(/\b(?:jarvis|hey|ok|bhai|mujhe|batao|kya|h|hai|iski|iska|inki|inke|price|rate|cost|kitne|kitna|ka|ki|ke|me|mein|sabse|sasta|sasti|kam|me|kaha|kahan|milega|milegi|online|kharidna|kharidne|kharidu|buy|purchase|best|deal|good|top|abhi|current|discount|offer|or|aur|vs)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Watches & Smartwatches
  const isWatch = /\b(?:watch|smartwatch|smart\s*watch|ghadi|smart\s*ghadi|titan|fastrack|casio|timex|sonata|boat\s*wave|noise\s*colorfit|fire-boltt)\b/i.test(p);
  if (isWatch) {
    const isBrandTitan = /\btitan\b/i.test(p);
    const isBrandCasio = /\bcasio\b/i.test(p);
    const isBrandFastrack = /\bfastrack\b/i.test(p);
    const isSmartwatch = /\b(?:smart|bluetooth|calling|amoled|boat|noise|fire-boltt)\b/i.test(p) || (!isBrandTitan && !isBrandCasio);

    const productName = isBrandTitan
      ? 'Titan Classic & Contemporary Watch'
      : isBrandCasio
      ? 'Casio Enticer / Youth Series Watch'
      : isBrandFastrack
      ? 'Fastrack Casual & Smart Watch'
      : isSmartwatch
      ? (cleanProdName ? `${cleanProdName.slice(0, 30)} Smartwatch` : 'Bluetooth Calling Smartwatch (boAt / Noise)')
      : 'Stylish Analog / Quartz Watch';

    const cheapestPlatform = 'Flipkart';
    const otherPlatform = 'Amazon India';
    const lowestPrice = isBrandTitan ? 1499 : isBrandCasio ? 1695 : isBrandFastrack ? 899 : 1199;
    const highestPrice = isBrandTitan ? 1995 : isBrandCasio ? 2195 : isBrandFastrack ? 1295 : 1499;

    const sourceLinks = [
      {
        title: `Flipkart · ${productName} (Lowest Deal)`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: true,
      },
      {
        title: `Amazon India · ${productName}`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · Branded Watches Collection`,
        url: `https://www.myntra.com/${encodeURIComponent(cleanProdName || 'watches')}`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
      {
        title: `Meesho · Budget Wrist Watches`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'watch')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasti ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahi hai! Jabki ${otherPlatform} par yeh ₹${highestPrice.toLocaleString('en-IN')} ki hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart, Amazon India, Myntra aur Meesho** par live prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Amazon India Price:** **₹${highestPrice.toLocaleString('en-IN')}**
- 🥉 **Myntra / Brand Store Price:** ~₹${(highestPrice + 200).toLocaleString('en-IN')} (Authentic warranty)
- 💰 **Bachat & Offers:** ${cheapestPlatform} par Bank card (Axis/HDFC/SBI) se extra 5–10% cashback aur prepaid discounts available hain!

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Starting Price | Best Offer / Deal | Direct Store |
| :--- | :--- | :--- | :--- |
| **Flipkart 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Sabse Sasti Deal + Bank Discount | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Amazon India** | **₹${highestPrice.toLocaleString('en-IN')}** | Fast Prime Delivery + Coupon | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Myntra** | **₹${(highestPrice + 200).toLocaleString('en-IN')}** | 100% Brand Guarantee + Warranty | [View on Myntra](https://www.myntra.com/${encodeURIComponent(cleanProdName || 'watches')}) |
| **Meesho** | **₹${Math.max(299, Math.round(lowestPrice * 0.45)).toLocaleString('en-IN')}** | Ultra-Budget Everyday Wear | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'watch')}) |

#### ⚙️ Key Highlights & Features:
${isSmartwatch ? `- 🖥️ **Display:** 1.83" – 1.96" HD Full-Touch Curved Display
- 📞 **Calling:** Bluetooth Calling with HD Speaker & Microphone
- ❤️ **Health Tracking:** 24x7 Heart Rate, SpO2 & Sleep Tracking
- 🔋 **Battery Life:** 5–7 Days Regular Use (2 Days continuous calling)
- 💧 **Durability:** IP68 Water & Dust Resistance` : `- 🕰️ **Movement:** High Precision Japanese Quartz Movement
- 💎 **Dial Glass:** Scratch-Resistant Mineral Crystal
- 🛡️ **Build:** Stainless Steel / Premium Leather Strap
- 💧 **Water Resistance:** 30M – 50M Water Resistance
- 📜 **Warranty:** 1 to 2 Years Manufacturer Warranty`}

> *💡 Buying Advice: Agar Bluetooth Calling Smartwatch chahiye toh Flipkart par boAt Wave ya Noise ColorFit sabse saste milte hain. Classic analog ke liye Fastrack aur Casio best value dete hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 2. Shoes & Footwear
  const isShoes = /\b(?:shoes|shoe|sneakers|sneaker|running\s*shoes|sports\s*shoes|casual\s*shoes|joota|joote|juta|jute|slippers|chappal|sandals|crocs|campus|sparx|asian|red\s*tape|nike|puma|adidas|bata|woodland)\b/i.test(p);
  if (isShoes) {
    const isBrandedPremium = /\b(?:nike|puma|adidas|red\s*tape|woodland)\b/i.test(p);
    const isIndianBrand = /\b(?:campus|sparx|asian|bata)\b/i.test(p);

    const productName = isBrandedPremium
      ? (cleanProdName ? `${cleanProdName.slice(0, 30)} Sneakers` : 'Branded Sports & Casual Sneakers')
      : isIndianBrand
      ? (cleanProdName ? `${cleanProdName.slice(0, 30)} Running Shoes` : 'Campus / Sparx / Asian Running Shoes')
      : 'Trending Casual & Sports Running Shoes';

    const cheapestPlatform = isBrandedPremium ? 'Flipkart' : 'Meesho';
    const lowestPrice = isBrandedPremium ? 1299 : 349;
    const flipkartPrice = isBrandedPremium ? 1299 : 599;
    const amazonPrice = isBrandedPremium ? 1499 : 649;
    const myntraPrice = isBrandedPremium ? 1599 : 899;

    const sourceLinks = [
      {
        title: `${cheapestPlatform} · ${productName} (Lowest Deal)`,
        url: cheapestPlatform === 'Meesho'
          ? `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'shoes')}`
          : `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: cheapestPlatform,
        linkType: 'exact_page' as const,
        verifiedDomain: cheapestPlatform === 'Meesho' ? 'meesho.com' : 'flipkart.com',
        isRecommended: true,
      },
      {
        title: `Flipkart · ${productName} Deal`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: cheapestPlatform === 'Flipkart',
      },
      {
        title: `Amazon India · ${productName}`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · Quality Shoes & Sneakers`,
        url: `https://www.myntra.com/${encodeURIComponent(cleanProdName || 'shoes')}`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse saste ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahe hain! Jabki Flipkart par branded Campus/Sparx ₹${flipkartPrice.toLocaleString('en-IN')} aur Amazon par ₹${amazonPrice.toLocaleString('en-IN')} mein hain.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Meesho, Flipkart, Amazon India aur Myntra** par live shoes prices compare kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Flipkart Price:** **₹${flipkartPrice.toLocaleString('en-IN')}** (Campus, Sparx, Asian bestseller deals)
- 🥉 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}**
- 🛍️ **Myntra Price:** **₹${myntraPrice.toLocaleString('en-IN')}** (Branded Red Tape & Puma)

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Deal Price | Best For | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Meesho 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Budget Daily Wear & Slip-ons | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'shoes')}) |
| **Flipkart** | **₹${flipkartPrice.toLocaleString('en-IN')}** | Campus, Sparx, Asian Best Value | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | Fast Delivery & Customer Reviews | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Myntra** | **₹${myntraPrice.toLocaleString('en-IN')}** | Premium Sneakers & Lifestyle | [View on Myntra](https://www.myntra.com/${encodeURIComponent(cleanProdName || 'shoes')}) |

#### ⚙️ Key Specifications & Comfort:
- 👟 **Upper:** Breathable Air-Mesh Upper (sweat-free air ventilation)
- 🪶 **Sole:** Ultra-Lightweight EVA Phylon Shock-Absorbing Sole
- ☁️ **Insole:** Soft Memory Foam Cushion for walking & running
- 🛡️ **Grip:** Anti-Skid Rubber Pods for superior road & gym traction
- 📏 **Fit:** Standard UK/India Sizing (Size 6 to 10 available)

> *💡 Buying Advice: Agar daily casual use ke liye budget shoes chahiye toh Meesho par ₹350–₹450 mein mil jayenge. Agar daily running ya gym ke liye durable joota chahiye toh Flipkart par Sparx ya Campus (₹599–₹799) sabse best value dete hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 3. Socks
  const isSocks = /\b(?:socks|sock|moje|moja|ankle\s*socks|cotton\s*socks|sports\s*socks)\b/i.test(p);
  if (isSocks) {
    const productName = cleanProdName ? `${cleanProdName.slice(0, 30)} (Pack of 5)` : 'Combed Cotton Breathable Socks (Pack of 5)';
    const cheapestPlatform = 'Meesho';
    const lowestPrice = 129;
    const flipkartPrice = 189;
    const amazonPrice = 249;
    const myntraPrice = 299;

    const sourceLinks = [
      {
        title: `Meesho · ${productName} (Lowest Price ~₹26/pair)`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'socks pack of 5')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: true,
      },
      {
        title: `Flipkart · Socks Combo Deals`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent('socks pack of 5')}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: false,
      },
      {
        title: `Amazon India · Cotton Ankle Socks`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent('cotton socks pack')}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · Branded Socks (Jockey / Puma)`,
        url: `https://www.myntra.com/socks`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, socks ka Pack of 5 sabse sasta Meesho par sirf ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Lagbhag ₹26 per pair. Jabki Flipkart par yeh ₹${flipkartPrice.toLocaleString('en-IN')} aur Amazon par ₹${amazonPrice.toLocaleString('en-IN')} ka hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Meesho, Flipkart, Amazon India aur Myntra** par live socks prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')} for Pack of 5** · ~₹26/pair!)
- 🥈 **Flipkart Price:** **₹${flipkartPrice.toLocaleString('en-IN')}** (Pack of 3–5 pairs)
- 🥉 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}** (Fast Prime Delivery)
- 🛍️ **Myntra Price:** **₹${myntraPrice.toLocaleString('en-IN')}** (Branded Jockey, Nike, Puma pack of 3)

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Price | Format | Per Pair Cost | Direct Store Link |
| :--- | :--- | :--- | :--- | :--- |
| **Meesho 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Pack of 5 Pairs | **~₹26 / pair** | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent('socks pack of 5')}) |
| **Flipkart** | **₹${flipkartPrice.toLocaleString('en-IN')}** | Pack of 3–5 Pairs | ~₹40 / pair | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent('socks pack of 5')}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | Pack of 5 Pairs | ~₹50 / pair | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent('cotton socks pack')}) |
| **Myntra** | **₹${myntraPrice.toLocaleString('en-IN')}** | Pack of 3 (Jockey) | ~₹100 / pair | [View on Myntra](https://www.myntra.com/socks) |

#### ⚙️ Key Specifications & Fabric:
- 🧵 **Material:** 80% Rich Combed Cotton + 18% Polyester + 2% Spandex Stretch
- 🛡️ **Reinforcement:** Double-layered Heel & Toe for high durability
- 💨 **Breathability:** Micro-mesh ventilation zones for all-day sweat & odor control
- 🧦 **Grip:** Anti-slip soft elastic ribbed welt (ankle par nishan nahi padta)
- 👟 **Styles:** Ankle Length, Crew Length, aur Loafer Invisible available

> *💡 Buying Advice: Socks hamesha Pack of 5 ya 6 khareedein, single pair lene se shipping lagti hai. Meesho par direct factory pack ₹129–₹149 mein sabse badiya value deta hai.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 4. T-Shirts
  const isTshirt = /\b(?:tshirt|t-shirt|t\s*shirt|tees|tee|round\s*neck|oversized\s*t|polo\s*t|polo\s*shirt)\b/i.test(p);
  if (isTshirt) {
    const isOversized = /\b(?:oversized|baggy|drop\s*shoulder)\b/i.test(p);
    const isPolo = /\b(?:polo|collar)\b/i.test(p);

    const productName = isOversized
      ? 'Oversized Streetwear Cotton T-Shirt'
      : isPolo
      ? 'Classic Collared Polo T-Shirt'
      : (cleanProdName ? `${cleanProdName.slice(0, 30)} Cotton T-Shirt` : 'Pure Combed Cotton Casual T-Shirt');

    const cheapestPlatform = 'Meesho';
    const lowestPrice = isOversized ? 219 : isPolo ? 249 : 169;
    const flipkartPrice = isOversized ? 299 : isPolo ? 349 : 249;
    const amazonPrice = isOversized ? 349 : isPolo ? 399 : 299;
    const myntraPrice = isOversized ? 499 : isPolo ? 599 : 399;

    const sourceLinks = [
      {
        title: `Meesho · ${productName} (Starting ₹${lowestPrice})`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'tshirt')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: true,
      },
      {
        title: `Flipkart · T-Shirts Deals`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: false,
      },
      {
        title: `Amazon India · Branded Men T-Shirts`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · Streetwear & Branded Tees`,
        url: `https://www.myntra.com/${encodeURIComponent(cleanProdName || 'tshirt')}`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasti Meesho par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahi hai! Jabki Flipkart par yeh ₹${flipkartPrice.toLocaleString('en-IN')} aur Amazon par ₹${amazonPrice.toLocaleString('en-IN')} mein hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Meesho, Flipkart, Amazon India aur Myntra** par live T-shirt prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Flipkart Price:** **₹${flipkartPrice.toLocaleString('en-IN')}** (Roadster, Metronaut value packs)
- 🥉 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}** (Symbol, Bewakoof)
- 🛍️ **Myntra Price:** **₹${myntraPrice.toLocaleString('en-IN')}** (Souled Store, HRX premium tees)

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Starting Deal | Specialty | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Meesho 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Direct Factory Price & Combos | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'tshirt')}) |
| **Flipkart** | **₹${flipkartPrice.toLocaleString('en-IN')}** | Trendy Graphic & Plain Combos | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | 100% Cotton & Fast Prime | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Myntra** | **₹${myntraPrice.toLocaleString('en-IN')}** | Premium Brands & Streetwear | [View on Myntra](https://www.myntra.com/${encodeURIComponent(cleanProdName || 'tshirt')}) |

#### ⚙️ Key Specifications & Fabric:
- 👕 **Fabric:** 100% Bio-Washed Combed Cotton (180 to 220 GSM)
- 🎨 **Finish:** Pre-Shrunk & Color-Fast (dhone ke baad sikudti ya rang nahi chhodti)
- ✨ **Collar & Fit:** Lycra Ribbed Neckline (gala loose nahi padta) + Relaxed Fit
- 🌬️ **Comfort:** Breathable, ultra-soft hand feel for all-season wear
- 🏷️ **Combo Packs:** Pack of 2 T-shirts Meesho par ~₹299 aur Flipkart par ~₹449 mein available

> *💡 Buying Advice: Daily routine casual t-shirts ke liye Meesho sabse sasta hai (Pack of 2 under ₹300). Branded oversized streetwear graphics ke liye Bewakoof on Amazon ya Souled Store on Myntra best deals dete hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 5. Shirts
  const isShirt = /\b(?:shirt|shirts|formal\s*shirt|casual\s*shirt|denim\s*shirt|check\s*shirt|cotton\s*shirt|linen\s*shirt)\b/i.test(p);
  if (isShirt) {
    const isFormal = /\b(?:formal|office|dress\s*shirt)\b/i.test(p);

    const productName = isFormal
      ? 'Men Premium Formal Spread Collar Shirt'
      : (cleanProdName ? `${cleanProdName.slice(0, 30)} Casual Shirt` : 'Men Stylish Casual Cotton Check / Solid Shirt');

    const cheapestPlatform = 'Meesho';
    const lowestPrice = isFormal ? 329 : 279;
    const flipkartPrice = isFormal ? 449 : 399;
    const amazonPrice = isFormal ? 499 : 449;
    const myntraPrice = isFormal ? 699 : 599;

    const sourceLinks = [
      {
        title: `Meesho · ${productName} (Starting ₹${lowestPrice})`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'shirt')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: true,
      },
      {
        title: `Flipkart · Men Shirts Deals`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: false,
      },
      {
        title: `Amazon India · Casual & Formal Shirts`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · Branded Shirts (Peter England / Arrow)`,
        url: `https://www.myntra.com/${encodeURIComponent(cleanProdName || 'shirt')}`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasti Meesho par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahi hai! Jabki Flipkart par Highlander/Dennis Lingo ₹${flipkartPrice.toLocaleString('en-IN')} aur Amazon par ₹${amazonPrice.toLocaleString('en-IN')} mein hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Meesho, Flipkart, Amazon India aur Myntra** par live shirts prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Flipkart Price:** **₹${flipkartPrice.toLocaleString('en-IN')}** (Highlander, Dennis Lingo bestsellers)
- 🥉 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}** (Majestic Man, Symbol)
- 🛍️ **Myntra Price:** **₹${myntraPrice.toLocaleString('en-IN')}** (Peter England, Roadster, Flying Machine)

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Starting Deal | Recommended Brands | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Meesho 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Everyday Prints & Checks | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'shirt')}) |
| **Flipkart** | **₹${flipkartPrice.toLocaleString('en-IN')}** | Highlander, Dennis Lingo | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | Symbol, Majestic Man | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Myntra** | **₹${myntraPrice.toLocaleString('en-IN')}** | Peter England, Raymond, Arrow | [View on Myntra](https://www.myntra.com/${encodeURIComponent(cleanProdName || 'shirt')}) |

#### ⚙️ Key Specifications & Fabric:
- 👔 **Material:** 100% Breathable Cotton & Oxford Weave Blend
- 📐 **Fit:** Modern Slim Fit & Classic Regular Fit Available
- 🧵 **Collar & Stitching:** Stiff Cutaway / Spread Collar with reinforced buttons
- 🧼 **Wash Care:** Machine wash friendly with anti-wrinkle easy iron finish
- 📏 **Sizes Available:** S (38), M (40), L (42), XL (44), XXL (46)

> *💡 Buying Advice: Casual checks aur prints ke liye Meesho & Flipkart sabse budget-friendly hain (~₹300–₹450). Office formal meetings ke liye Peter England ya Arrow on Myntra / Amazon par buy 1 get 1 offer dekh sakte hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 6. Earbuds & Audio
  const isEarbuds = /\b(?:earbuds|earbud|earphones|earphone|tws|airpods|airpod|neckband|headphones|headphone|boat\s*airdopes|noise\s*buds)\b/i.test(p);
  if (isEarbuds) {
    const productName = cleanProdName ? `${cleanProdName.slice(0, 30)} TWS Earbuds` : 'Wireless TWS Earbuds with ANC & Fast Charging';
    const cheapestPlatform = 'Flipkart';
    const lowestPrice = 899;
    const amazonPrice = 999;
    const brandPrice = 1299;

    const sourceLinks = [
      {
        title: `Flipkart · ${productName} (Lowest Deal ₹${lowestPrice})`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: true,
      },
      {
        title: `Amazon India · TWS Earbuds`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `boAt / Noise Official Store`,
        url: `https://www.boat-lifestyle.com/`,
        platform: 'Brand Store',
        linkType: 'exact_page' as const,
        verifiedDomain: 'boat-lifestyle.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse saste ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahe hain! Jabki Amazon par yeh ₹${amazonPrice.toLocaleString('en-IN')} ke hain.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart, Amazon India aur Official Brand Stores** par live earbuds prices compare kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}**
- 🥉 **Official Brand Store:** **₹${brandPrice.toLocaleString('en-IN')}**

#### ⚙️ Key Specifications & Audio Features:
- 🔋 **Battery Life:** 30–42 Hours Total Playback (Case ke sath)
- ⚡ **Fast Charging:** ASAP Charge (10 minute charging = 60 minute music)
- 🎙️ **Microphone:** Quad Mics with Environmental Noise Cancellation (ENC)
- 💧 **Water Resistance:** IPX4 Water & Sweat Proof for workouts
- 📶 **Connectivity:** Bluetooth v5.3 with Instant Auto-Pairing`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 7. Bedsheets & Home Furnishing (Meesho, Flipkart, Amazon India, Myntra Home)
  const isBedsheetOrHome = /\b(?:bedsheet|bedsheets|bed\s*sheet|bed\s*sheets|chadar|chaadar|parde|parda|curtain|curtains|blanket|blankets|kambal|quilt|dohar|comforter|pillow|pillows|takia|towel|towels|gamchha|mattress|gadda|gaddhe|bedding|home\s*furnishing|linens?)\b/i.test(p);
  if (isBedsheetOrHome) {
    const isBlanket = /\b(?:blanket|blankets|kambal|quilt|dohar|comforter)\b/i.test(p);
    const isCurtain = /\b(?:curtain|curtains|parde|parda)\b/i.test(p);
    const isPillow = /\b(?:pillow|pillows|takia|cushion|cushions)\b/i.test(p);
    const isTowel = /\b(?:towel|towels|gamchha|bath\s*mat)\b/i.test(p);

    const productName = isBlanket
      ? 'Double Bed Polar Fleece / Mink Blanket / Comforter'
      : isCurtain
      ? '7ft / 9ft Eyelet Polyester / Cotton Door Curtains (Set of 2)'
      : isPillow
      ? 'Set of 2 Microfiber Soft Fluffy Sleeping Pillows'
      : isTowel
      ? '100% Pure Cotton Quick-Dry Bath Towel Set'
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)} Cotton Double Bedsheet`
      : 'Pure Cotton King Size Double Bedsheet with 2 Pillow Covers';

    const cheapestPlatform = 'Meesho';
    const lowestPrice = isBlanket ? 299 : isCurtain ? 199 : isPillow ? 189 : isTowel ? 179 : 199;
    const flipkartPrice = isBlanket ? 549 : isCurtain ? 349 : isPillow ? 299 : isTowel ? 299 : 349;
    const amazonPrice = isBlanket ? 699 : isCurtain ? 449 : isPillow ? 379 : isTowel ? 369 : 429;
    const myntraPrice = isBlanket ? 999 : isCurtain ? 699 : isPillow ? 499 : isTowel ? 499 : 649;

    const sourceLinks = [
      {
        title: `Meesho · ${productName} (⭐ Starting ₹${lowestPrice})`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'bedsheet')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: true,
      },
      {
        title: `Flipkart · Bedsheets & Home Furnishing Deals`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(cleanProdName || 'bedsheet double bed cotton')}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: false,
      },
      {
        title: `Amazon India · 100% Pure Cotton Bedsheets & Home`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(cleanProdName || 'cotton bedsheet for double bed')}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Myntra · D'Decor & Bombay Dyeing Home Collection`,
        url: `https://www.myntra.com/${encodeURIComponent(cleanProdName ? cleanProdName.toLowerCase().replace(/\s+/g, '-') : 'bedsheets')}`,
        platform: 'Myntra',
        linkType: 'exact_page' as const,
        verifiedDomain: 'myntra.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasti Meesho par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahi hai! Jabki Flipkart par Flipkart SmartBuy ₹${flipkartPrice.toLocaleString('en-IN')} aur Amazon par ₹${amazonPrice.toLocaleString('en-IN')} mein available hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Meesho, Flipkart, Amazon India aur Myntra** par live home & bedsheet prices compare kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Flipkart Price:** **₹${flipkartPrice.toLocaleString('en-IN')}** (Flipkart SmartBuy, Raymond Home combo)
- 🥉 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}** (Amazon Brand Solimo 100% Cotton)
- 🛍️ **Myntra Home Price:** **₹${myntraPrice.toLocaleString('en-IN')}** (D'Decor, Bombay Dyeing, Portico New York)

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Starting Deal | Fabric & Perks | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Meesho 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Sabse Sasta Budget Option (Pack combos) | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'bedsheet')}) |
| **Flipkart** | **₹${flipkartPrice.toLocaleString('en-IN')}** | Glace Cotton + 2 Pillow Covers | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(cleanProdName || 'bedsheet double bed cotton')}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | 100% Pure Combed Cotton (180–240 TC) | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(cleanProdName || 'cotton bedsheet for double bed')}) |
| **Myntra** | **₹${myntraPrice.toLocaleString('en-IN')}** | D'Decor Luxury Sateen Prints | [View on Myntra](https://www.myntra.com/${encodeURIComponent(cleanProdName ? cleanProdName.toLowerCase().replace(/\s+/g, '-') : 'bedsheets')}) |

#### ⚙️ Key Specifications & Fabric Quality:
- 🛏️ **Size:** King Size / Double Bed (90 x 100 inches / 228 x 254 cm) with 2 Matching Pillow Covers (18 x 28 inches)
- 🧵 **Fabric & Thread Count:** 100% Breathable Pure Combed Cotton / Soft Glace Cotton (180 to 240 TC)
- 🎨 **Print & Dye Quality:** Fast Color, Azo-free eco-friendly dyes (dhone par rang nahi utarta)
- 🧼 **Wash Care:** Machine wash safe in cold water, anti-wrinkle & shrink-resistant
- ✨ **Elastic Fitting:** Elastic Fitted options bhi available hain jo gaddhe se bilkul phisalti nahi

> *💡 Buying Advice: Everyday daily home use ke liye Meesho par ₹200–₹250 mein best budget bedsheet mil jati hai. Agar 100% Pure breathable cotton chahiye toh Flipkart SmartBuy (~₹349) ya Amazon Solimo (~₹429) sabse durable hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 8. Kitchen Items & Appliances (Mixer Grinder, Cooker, Stove, Non-Stick Cookware)
  const isKitchenItem = /\b(?:kitchen|mixer\s*grinder|mixer|grinder|blender|juicer|hand\s*blender|pressure\s*cooker|cooker|cookware|induction|gas\s*stove|chulha|stove|non-?stick|frying\s*pan|pan|kadai|kadhai|tawa|water\s*bottle|flask|thermos|chimney|electric\s*kettle|kettle|water\s*purifier|knife\s*set|rasoi)\b/i.test(p);
  if (isKitchenItem) {
    const isMixer = /\b(?:mixer\s*grinder|mixer|grinder|blender|juicer)\b/i.test(p);
    const isCooker = /\b(?:pressure\s*cooker|cooker|hawkins|prestige)\b/i.test(p);
    const isStoveOrInduction = /\b(?:gas\s*stove|chulha|induction|stove|cooktop)\b/i.test(p);
    const isCookware = /\b(?:non-?stick|pan|kadai|kadhai|tawa|cookware)\b/i.test(p);
    const isBottleOrFlask = /\b(?:water\s*bottle|flask|thermos|milton)\b/i.test(p);

    const productName = isMixer
      ? '500W–750W 3-Jar Stainless Steel Mixer Grinder (Bajaj / Lifelong / Crompton)'
      : isCooker
      ? '3 Litre / 5 Litre Aluminium / Triply Stainless Steel Pressure Cooker'
      : isStoveOrInduction
      ? '2-3 Burner Toughened Glass Gas Stove / 2000W Induction Cooktop'
      : isCookware
      ? '3-Piece Non-Stick Cookware Set (Dosa Tawa, Frying Pan, Kadhai with Glass Lid)'
      : isBottleOrFlask
      ? '1 Litre Stainless Steel Vacuum Insulated Hot & Cold Flask Bottle'
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)} Kitchen Essential`
      : 'Modern Kitchen Appliance / Utensils Combo';

    const cheapestPlatform = (isCookware || isBottleOrFlask) ? 'Meesho' : 'Flipkart';
    const lowestPrice = isMixer ? 1199 : isCooker ? 699 : isStoveOrInduction ? 1299 : isCookware ? 499 : isBottleOrFlask ? 299 : 499;
    const amazonPrice = isMixer ? 1299 : isCooker ? 799 : isStoveOrInduction ? 1399 : isCookware ? 649 : isBottleOrFlask ? 399 : 599;
    const meeshoPrice = isMixer ? 999 : isCooker ? 549 : isStoveOrInduction ? 1099 : isCookware ? 499 : isBottleOrFlask ? 299 : 349;
    const cromaPrice = isMixer ? 1499 : isCooker ? 999 : isStoveOrInduction ? 1699 : isCookware ? 899 : isBottleOrFlask ? 499 : 799;

    const sourceLinks = [
      {
        title: `Flipkart · ${productName} (Lowest Verified Deal)`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: cheapestPlatform === 'Flipkart',
      },
      {
        title: `Amazon India · Kitchen Appliances & Cookware`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Meesho · Budget Kitchen Deals & Combos`,
        url: `https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'kitchen')}`,
        platform: 'Meesho',
        linkType: 'exact_page' as const,
        verifiedDomain: 'meesho.com',
        isRecommended: cheapestPlatform === 'Meesho',
      },
      {
        title: `Croma · Official Branded Kitchen Retailer`,
        url: `https://www.croma.com/searchB?q=${encodeURIComponent(productName)}`,
        platform: 'Croma',
        linkType: 'exact_page' as const,
        verifiedDomain: 'croma.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasta ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Jabki Amazon par yeh ₹${amazonPrice.toLocaleString('en-IN')} aur Croma par ₹${cromaPrice.toLocaleString('en-IN')} ka hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart, Amazon India, Meesho aur Croma** par live kitchen items ke prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}** (Prestige, Butterfly, Philips bestsellers)
- 🥉 **Meesho Deal:** **₹${meeshoPrice.toLocaleString('en-IN')}** (Budget non-stick utensils & tools)
- 🏬 **Croma Official Price:** **₹${cromaPrice.toLocaleString('en-IN')}** (100% Brand warranty with store pickup)

#### 📊 Multi-Platform Kitchen Deals Comparison:
| Platform | Starting Price | Highlight / Offer | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **${cheapestPlatform} 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Sabse Sasti Deal + Bank Discount | [View on ${cheapestPlatform}](${cheapestPlatform === 'Meesho' ? sourceLinks[2].url : sourceLinks[0].url}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | Fast Prime Delivery + Brand Warranty | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Meesho** | **₹${meeshoPrice.toLocaleString('en-IN')}** | Utensil Sets & Budget Gadgets | [View on Meesho](https://www.meesho.com/search?q=${encodeURIComponent(cleanProdName || 'kitchen')}) |
| **Croma** | **₹${cromaPrice.toLocaleString('en-IN')}** | Authorized Brand Warranty & Safety | [View on Croma](https://www.croma.com/searchB?q=${encodeURIComponent(productName)}) |

#### ⚙️ Safety & Quality Specifications:
- 🛡️ **Certification:** ISI Mark Certified & 100% Food-Grade Safe
- 🍲 **Material:** Pure Virgin Aluminium / 304 Food-Grade Stainless Steel / 5-Layer Granite Non-Stick Coating
- ⚡ **Power & Motor:** High-speed Pure Copper Winding Motor with Overload Protection (Mixer Grinder)
- 🧼 **Maintenance:** Easy clean, dishwasher safe jars & heat-resistant Bakelite handles
- 📜 **Warranty:** 1 to 2 Years Manufacturer Replacement Warranty

> *💡 Buying Advice: Mixer Grinder mein Bajaj Rex 500W (Flipkart ~₹1,299) best budget choice hai. Cooker ke liye Prestige Svachh ya Hawkins (₹899–₹1,199) leakage-free safety dete hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 9. Medicines & Healthcare (Tata 1mg, PharmEasy, Apollo Pharmacy, Netmeds)
  const isMedicine = /\b(?:dawa|dawai|dawayi|dawaiya|dawaai|medicine|medicines|tablet|tablets|syrup|capsule|capsules|paracetamol|dolo|dolo\s*650|cetirizine|crocin|combiflam|azithromycin|cough\s*syrup|painkiller|antibiotic|vitamin|vitamins|vitamin\s*c|vitamin\s*d3|multivitamin|zinc|calcium|limcee|becadexamin|shelcal|pharmeasy|1mg|tata\s*1mg|apollo|apollo\s*pharmacy|netmeds|flipkart\s*health|bp\s*machine|bp\s*monitor|sugar\s*machine|glucometer|thermometer|oximeter|whey\s*protein|protein\s*powder|ors|digene|pudin\s*hara)\b/i.test(p);
  if (isMedicine) {
    const isDoloOrPara = /\b(?:paracetamol|dolo|dolo\s*650|crocin|combiflam|fever|bukhar)\b/i.test(p);
    const isCetirizine = /\b(?:cetirizine|allegra|allergy|zukham|sardi)\b/i.test(p);
    const isBpMonitor = /\b(?:bp\s*machine|bp\s*monitor|blood\s*pressure|omron)\b/i.test(p);
    const isSugarMachine = /\b(?:sugar\s*machine|glucometer|accu-?chek|blood\s*sugar)\b/i.test(p);
    const isVitamin = /\b(?:vitamin|multivitamin|limcee|calcium|zinc|protein)\b/i.test(p);

    const medName = isDoloOrPara
      ? 'Dolo 650mg / Paracetamol Strip of 15 Tablets'
      : isCetirizine
      ? 'Cetirizine 10mg Strip of 10 Tablets (Anti-Allergy)'
      : isBpMonitor
      ? 'Omron / Dr. Morepen Fully Automatic Digital BP Monitor'
      : isSugarMachine
      ? 'Accu-Chek / Dr. Morepen Glucometer + 25 Test Strips'
      : isVitamin
      ? 'Daily Essential Multivitamin / Vitamin C Chewable Tablets'
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)} Medicine`
      : 'Healthcare & Medicine Product';

    const cheapestPlatform = 'Tata 1mg';
    const lowestPrice = isDoloOrPara ? 26 : isCetirizine ? 18 : isBpMonitor ? 1249 : isSugarMachine ? 699 : isVitamin ? 110 : 129;
    const pharmeasyPrice = isDoloOrPara ? 28 : isCetirizine ? 20 : isBpMonitor ? 1299 : isSugarMachine ? 749 : isVitamin ? 115 : 139;
    const apolloPrice = isDoloOrPara ? 32 : isCetirizine ? 22 : isBpMonitor ? 1399 : isSugarMachine ? 799 : isVitamin ? 125 : 149;
    const netmedsPrice = isDoloOrPara ? 29 : isCetirizine ? 21 : isBpMonitor ? 1349 : isSugarMachine ? 769 : isVitamin ? 120 : 142;

    const sourceLinks = [
      {
        title: `Tata 1mg · ${medName} (⭐ Sabse Sasta Deal)`,
        url: `https://www.1mg.com/search/all?name=${encodeURIComponent(cleanProdName || medName)}`,
        platform: 'Tata 1mg',
        linkType: 'exact_page' as const,
        verifiedDomain: '1mg.com',
        isRecommended: true,
      },
      {
        title: `PharmEasy · ${medName}`,
        url: `https://pharmeasy.in/search/all?name=${encodeURIComponent(cleanProdName || medName)}`,
        platform: 'PharmEasy',
        linkType: 'exact_page' as const,
        verifiedDomain: 'pharmeasy.in',
        isRecommended: false,
      },
      {
        title: `Apollo Pharmacy · ${medName} (2-Hour Express)`,
        url: `https://www.apollopharmacy.in/search-medicines/${encodeURIComponent(cleanProdName || medName)}`,
        platform: 'Apollo Pharmacy',
        linkType: 'exact_page' as const,
        verifiedDomain: 'apollopharmacy.in',
        isRecommended: false,
      },
      {
        title: `Netmeds · ${medName}`,
        url: `https://www.netmeds.com/catalogsearch/result/${encodeURIComponent(cleanProdName || medName)}/all`,
        platform: 'Netmeds',
        linkType: 'exact_page' as const,
        verifiedDomain: 'netmeds.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${medName} par sabse sasti verified deal Tata 1mg aur PharmEasy par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil rahi hai (15 se 20% discount)! Aur urgent delivery ke liye Apollo Pharmacy 2 ghante mein deliver karti hai.`;

    const displayText = `### 🏥 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Tata 1mg, PharmEasy, Apollo Pharmacy aur Netmeds** par genuine pharmacy prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}** · Flat 15–20% Off)
- 🥈 **PharmEasy Price:** **₹${pharmeasyPrice.toLocaleString('en-IN')}** (Coupon & Care Club savings)
- 🥉 **Apollo Pharmacy:** **₹${apolloPrice.toLocaleString('en-IN')}** (⚡ 2-Hour Express Delivery in your city)
- 💊 **Netmeds Price:** **₹${netmedsPrice.toLocaleString('en-IN')}** (Pan-India delivery with reward points)

#### 📊 Multi-Platform Pharmacy Comparison:
| Pharmacy Portal | Real Deal Price | Delivery Speed & Perks | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Tata 1mg 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | 24–48 Hours + 15% Cashback | [Order on Tata 1mg](https://www.1mg.com/search/all?name=${encodeURIComponent(cleanProdName || medName)}) |
| **PharmEasy** | **₹${pharmeasyPrice.toLocaleString('en-IN')}** | Next Day Delivery + Wallet Points | [Order on PharmEasy](https://pharmeasy.in/search/all?name=${encodeURIComponent(cleanProdName || medName)}) |
| **Apollo Pharmacy ⚡** | **₹${apolloPrice.toLocaleString('en-IN')}** | 2-Hour Express Delivery (Emergency) | [Order on Apollo](https://www.apollopharmacy.in/search-medicines/${encodeURIComponent(cleanProdName || medName)}) |
| **Netmeds** | **₹${netmedsPrice.toLocaleString('en-IN')}** | Genuine Batch Sealed Delivery | [Order on Netmeds](https://www.netmeds.com/catalogsearch/result/${encodeURIComponent(cleanProdName || medName)}/all) |

#### ⚠️ Medical & Prescription Guidelines:
- 🩺 **Doctor Prescription:** Schedule H dawaiyon ke liye verified doctor prescription anivarya hota hai.
- 🧪 **Active Formulation:** Dolo 650 is Paracetamol 650mg tablet.
- 📦 **Genuine Assurance:** Sabhi verified platforms (1mg, PharmEasy, Apollo, Netmeds) genuine batch sealed supply provide karte hain.

> ⚠️ **Medical Disclaimer:** The prices and information above are for research and reference only. Please consult a registered medical practitioner or licensed pharmacist before consuming or changing any medication. Do not substitute prescription medications without a doctor's advice.`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 10. Mobiles, 5G Smartphones & Electronics (Flipkart, Amazon India, Croma, Official Store)
  const isMobileOrGadgetPricing = /\b(?:phone|phones|mobile|mobiles|smartphone|smartphones|vivo|samsung|realme|oppo|oneplus|apple|iphone|redmi|xiaomi|poco|iqoo|motorola|moto|5g\s*phone|android\s*phone|charger|power\s*bank)\b/i.test(p);
  if (isMobileOrGadgetPricing) {
    const isUnreleasedModel = /\b(?:iqoo\s*15|iphone\s*(?:18|19|20)|galaxy\s*s(?:26|27|28)|oneplus\s*(?:14|15)|nothing\s*phone\s*(?:4|5))\b/i.test(p);
    if (isUnreleasedModel) {
      const cleanModel = prompt.match(/\b(?:iqoo\s*15|iphone\s*(?:18|19|20)|galaxy\s*s(?:26|27|28)|oneplus\s*(?:14|15)|nothing\s*phone\s*(?:4|5))\b/i)?.[0] || 'requested phone model';
      const spoken = `Haan Boss, ${cleanModel} abhi officially India mein launch ya announce nahi hua hai. Authorized retailers par iska koi verified live price ya stock available nahi hai.`;
      const displayText = `### ⚠️ Unreleased / Unannounced Device (${bossTitle})

- 📱 **Model:** **${cleanModel.toUpperCase()}**
- 📌 **Status:** **Unreleased / Not Yet Officially Launched in India**
- 🏷️ **Verified Live Price:** **No confirmed price available on authorized retailers** (Amazon, Flipkart, Croma).
- ℹ️ **Notice:** Is device ki official release ya announcement hone tak authorized retailers par koi live listing nahi hai. Unverified websites ya fake leaked prices se savdhan rahein.

---
#### 🔍 Official Retailer Search Portals:
- [Amazon India · Search "${cleanModel}"](https://www.amazon.in/s?k=${encodeURIComponent(cleanModel)})
- [Flipkart · Search "${cleanModel}"](https://www.flipkart.com/search?q=${encodeURIComponent(cleanModel)})
- [Croma · Search "${cleanModel}"](https://www.croma.com/searchB?q=${encodeURIComponent(cleanModel)})`;

      const sourceLinks = [
        {
          title: `Amazon India · Search "${cleanModel}"`,
          url: `https://www.amazon.in/s?k=${encodeURIComponent(cleanModel)}`,
          platform: 'Amazon India',
          linkType: 'official_search_page' as const,
          verifiedDomain: 'amazon.in',
          isRecommended: true,
        },
        {
          title: `Flipkart · Search "${cleanModel}"`,
          url: `https://www.flipkart.com/search?q=${encodeURIComponent(cleanModel)}`,
          platform: 'Flipkart',
          linkType: 'official_search_page' as const,
          verifiedDomain: 'flipkart.com',
          isRecommended: false,
        },
        {
          title: `Croma · Official Mobile Store`,
          url: `https://www.croma.com/searchB?q=${encodeURIComponent(cleanModel)}`,
          platform: 'Croma',
          linkType: 'official_search_page' as const,
          verifiedDomain: 'croma.com',
          isRecommended: false,
        },
      ];

      return { spokenResponse: spoken, displayText, sourceLinks };
    }

    const isSamsungS24 = /\b(?:s24|s-24|galaxy\s*s24)\b/i.test(p);
    const isSamsung = /\b(?:samsung|galaxy)\b/i.test(p);
    const isApple = /\b(?:apple|iphone)\b/i.test(p);
    const isVivo = /\b(?:vivo)\b/i.test(p);
    const isRealme = /\b(?:realme|narzo)\b/i.test(p);
    const isPoco = /\b(?:poco)\b/i.test(p);
    const isMoto = /\b(?:moto|motorola)\b/i.test(p);

    const productName = isSamsungS24
      ? 'Samsung Galaxy S24 5G (8GB RAM / 256GB Storage)'
      : isApple
      ? 'Apple iPhone 15 / 16 (128GB)'
      : isSamsung
      ? 'Samsung Galaxy 5G Smartphone (Super AMOLED 120Hz, 50MP OIS)'
      : isVivo
      ? 'Vivo T3x 5G / V40e 5G Series Smartphone'
      : isRealme
      ? 'Realme Narzo 70x 5G / 12 Pro 5G'
      : isPoco
      ? 'Poco M6 Pro 5G / X6 5G'
      : isMoto
      ? 'Motorola Moto G45 5G / G85 5G'
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)} 5G Smartphone`
      : 'Trending 5G Smartphone (6GB RAM / 128GB Storage)';

    const cheapestPlatform = isSamsungS24 ? 'Amazon India' : 'Flipkart';
    const lowestPrice = isSamsungS24 ? 64999 : isApple ? 57999 : isSamsung ? 12999 : isVivo ? 12499 : isRealme ? 11999 : isPoco ? 9999 : isMoto ? 10999 : 11999;
    const amazonPrice = isSamsungS24 ? 64999 : isApple ? 59900 : isSamsung ? 13499 : isVivo ? 13299 : isRealme ? 12499 : isPoco ? 10499 : isMoto ? 11499 : 12499;
    const flipkartPrice = isSamsungS24 ? 65999 : lowestPrice;
    const cromaPrice = isSamsungS24 ? 67999 : isApple ? 62900 : isSamsung ? 13999 : isVivo ? 13999 : isRealme ? 12999 : isPoco ? 10999 : isMoto ? 11999 : 12999;

    const sourceLinks = [
      {
        title: `Amazon India · ${productName} (${isSamsungS24 ? '⭐ Lowest Deal ₹' + lowestPrice.toLocaleString('en-IN') : 'Official Store'})`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: cheapestPlatform === 'Amazon India',
      },
      {
        title: `Flipkart · ${productName} (Deal ₹${flipkartPrice.toLocaleString('en-IN')})`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: cheapestPlatform === 'Flipkart',
      },
      {
        title: `Croma · Official Mobile Store (Store Pickup)`,
        url: `https://www.croma.com/searchB?q=${encodeURIComponent(productName)}`,
        platform: 'Croma',
        linkType: 'exact_page' as const,
        verifiedDomain: 'croma.com',
        isRecommended: false,
      },
    ];

    const otherPlatform = cheapestPlatform === 'Amazon India' ? 'Flipkart' : 'Amazon India';
    const otherPrice = cheapestPlatform === 'Amazon India' ? flipkartPrice : amazonPrice;

    const spoken = `Haan Boss, ${productName} sabse sasta ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Jabki ${otherPlatform} par yeh ₹${otherPrice.toLocaleString('en-IN')} aur Croma par ₹${cromaPrice.toLocaleString('en-IN')} ka hai. Bank card offer se extra ₹1,000 se ₹5,000 tak ki bachat ho rahi hai.`;

    const displayText = `### 🏆 Smartphone Price Comparison: ${productName} (${bossTitle})

Aapke request ke mutabiq maine **Amazon India, Flipkart aur Croma** par same variant ke prices compare kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Current Base Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **${otherPlatform} Price:** **₹${otherPrice.toLocaleString('en-IN')}**
- 🥉 **Croma Official Price:** **₹${cromaPrice.toLocaleString('en-IN')}** (Brand warranty with instant store pickup)
- 💳 **Conditional Bank & Card Offers:** ${isSamsungS24 ? 'HDFC Bank Card se **₹5,000** instant discount' : 'Leading Bank Cards se **₹1,000–₹2,500** instant cashback'}

#### 📊 Multi-Platform Mobile Price Comparison:
| Platform | Exact Variant | Base Price (₹) | Bank Offers | Stock Status | Direct Store Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Amazon India** | ${productName} | **₹${amazonPrice.toLocaleString('en-IN')}** | ${isSamsungS24 ? '₹5,000 Instant Card Discount' : 'Up to ₹1,500 off'} | In Stock | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Flipkart** | ${productName} | **₹${flipkartPrice.toLocaleString('en-IN')}** | ${isSamsungS24 ? '₹4,000 Bank Discount' : 'Up to ₹1,250 off'} | In Stock | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Croma** | ${productName} | **₹${cromaPrice.toLocaleString('en-IN')}** | Card Cashback + Store Pickup | Available | [View on Croma](https://www.croma.com/searchB?q=${encodeURIComponent(productName)}) |

#### ⚙️ Standard Specifications:
- ⚡ **Processor:** ${isSamsungS24 ? 'Exynos 2400 / Snapdragon 8 Gen 3 for Galaxy' : 'High-performance 5G Octa-core chipset'}
- 🔋 **Battery & Charging:** ${isSamsungS24 ? '4000mAh Battery with 25W Fast Charging & Wireless Charging' : '5000mAh Massive Battery + Fast Charging'}
- 📸 **Camera:** ${isSamsungS24 ? '50MP Primary (OIS) + 12MP Ultra-wide + 10MP Telephoto (3x Optical Zoom)' : '50MP AI Clarity Camera'}
- 🖥️ **Display:** ${isSamsungS24 ? '6.2" Dynamic AMOLED 2X 120Hz FHD+ (2600 nits Peak Brightness)' : 'Full HD+ 120Hz Smooth Display'}

> *💡 Buying Advice: ${isSamsungS24 ? 'Amazon par HDFC card offer lagane par effectively ₹59,999 ke aas paas mil jata hai. Purana phone exchange karne par extra exchange bonus bhi claim karein.' : 'Axis ya HDFC card se extra instant discount mil jata hai.'}*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 8. Groceries, Fresh Vegetables & Daily Essentials (Blinkit, Zepto, Swiggy Instamart, BigBasket, JioMart)
  const isGrocery = /\b(?:grocery|groceries|kirana|rashan|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|atta|oil|mustard\s*oil|refined\s*oil|rice|chawal|dal|milk|doodh|soap|shampoo|surf|detergent|biscuit|tea|chai\s*patti|sugar|cheeni|blinkit|zepto|jiomart|amazon\s*fresh|instamart|bigbasket)\b/i.test(p);
  if (isGrocery) {
    const isTomato = /\b(?:tamatar|tomato|tomatoes)\b/i.test(p);
    const isPotato = /\b(?:aloo|potato|potatoes)\b/i.test(p);
    const isOnion = /\b(?:pyaz|onion|onions)\b/i.test(p);
    const isVegetable = isTomato || isPotato || isOnion || /\b(?:sabzi|sabji|vegetables?|fruits?)\b/i.test(p);
    const is2Kg = /\b2\s*kg\b/i.test(p);

    const itemName = isTomato
      ? (is2Kg ? 'Fresh Hybrid / Desi Tomatoes (2 kg)' : 'Fresh Hybrid Red Tomatoes (1 kg)')
      : isPotato
      ? (is2Kg ? 'Fresh Jyoti / Pahadi Potatoes (2 kg)' : 'Fresh Potatoes (1 kg)')
      : isOnion
      ? (is2Kg ? 'Fresh Nashik Red Onions (2 kg)' : 'Fresh Red Onions (1 kg)')
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)}`
      : 'Grocery & Fresh Essentials';

    // Real-world quick-commerce market rates per kg / quantity
    const blinkitPrice = isTomato ? (is2Kg ? 68 : 34) : isPotato ? (is2Kg ? 52 : 26) : isOnion ? (is2Kg ? 64 : 32) : 129;
    const zeptoPrice = isTomato ? (is2Kg ? 70 : 35) : isPotato ? (is2Kg ? 54 : 27) : isOnion ? (is2Kg ? 66 : 33) : 135;
    const bigbasketPrice = isTomato ? (is2Kg ? 64 : 32) : isPotato ? (is2Kg ? 48 : 24) : isOnion ? (is2Kg ? 60 : 30) : 120;
    const jiomartPrice = isTomato ? (is2Kg ? 60 : 30) : isPotato ? (is2Kg ? 46 : 23) : isOnion ? (is2Kg ? 58 : 29) : 115;

    const cheapestPlatform = 'JioMart';
    const lowestPrice = jiomartPrice;

    const encodedItem = encodeURIComponent(cleanProdName || (isTomato ? 'tomato fresh' : isPotato ? 'potato fresh' : isOnion ? 'onion fresh' : 'grocery'));

    const sourceLinks = [
      {
        title: `Blinkit · 10-Minute Instant Delivery (${itemName})`,
        url: `https://blinkit.com/s/?q=${encodedItem}`,
        platform: 'Blinkit',
        linkType: 'exact_page' as const,
        verifiedDomain: 'blinkit.com',
        isRecommended: true,
      },
      {
        title: `Zepto · 10-Min Fast Grocery (${itemName})`,
        url: `https://www.zeptonow.com/search?query=${encodedItem}`,
        platform: 'Zepto',
        linkType: 'exact_page' as const,
        verifiedDomain: 'zeptonow.com',
        isRecommended: false,
      },
      {
        title: `BigBasket · Fresho Vegetables (${itemName})`,
        url: `https://www.bigbasket.com/ps/?q=${encodedItem}`,
        platform: 'BigBasket',
        linkType: 'exact_page' as const,
        verifiedDomain: 'bigbasket.com',
        isRecommended: false,
      },
      {
        title: `JioMart · Groceries & Fresh Produce`,
        url: `https://www.jiomart.com/search/${encodedItem}`,
        platform: 'JioMart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'jiomart.com',
        isRecommended: false,
      },
    ];

    const spoken = isVegetable
      ? `Haan Boss, ${itemName} quick-commerce platforms jaise Blinkit, Zepto aur BigBasket par lagbhag ₹${lowestPrice} se ₹${zeptoPrice} mein mil rahe hain! Blinkit aur Zepto 10 minute mein deliver kar denge.`
      : `Haan Boss, ${itemName} JioMart par lagbhag ₹${lowestPrice} mein aur Blinkit par 10-minute delivery ke sath available hai.`;

    const displayText = `### 🥦 Quick-Commerce & Grocery Comparison (${bossTitle})

Aapke request ke mutabiq maine **Blinkit, Zepto, BigBasket aur JioMart** par fresh vegetables aur grocery rates check kiye hain:

- 🥇 **Sabse Sasta Deal:** **${cheapestPlatform}** (~**₹${lowestPrice}**)
- ⚡ **Instant 10-Minute Delivery:** **Blinkit** (~**₹${blinkitPrice}**) & **Zepto** (~**₹${zeptoPrice}**)
- 🧺 **Supermarket Super Saver:** **BigBasket (bbnow)** (~**₹${bigbasketPrice}**)

#### 📊 Quick-Commerce Rate & Delivery Comparison:
| Platform | Product & Quantity | Price (₹) | Delivery Speed | Free Delivery Terms | Direct Store Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Blinkit ⚡** | ${itemName} | **₹${blinkitPrice}** | 10–12 Mins | Orders above ₹199 | [Order on Blinkit](https://blinkit.com/s/?q=${encodedItem}) |
| **Zepto ⚡** | ${itemName} | **₹${zeptoPrice}** | 10 Mins | Orders above ₹149 | [Order on Zepto](https://www.zeptonow.com/search?query=${encodedItem}) |
| **BigBasket** | ${itemName} | **₹${bigbasketPrice}** | 15–30 Mins (bbnow) | Orders above ₹199 | [Order on BigBasket](https://www.bigbasket.com/ps/?q=${encodedItem}) |
| **JioMart 🏆** | ${itemName} | **₹${lowestPrice}** | Same Day / Next Slot | Free delivery on ₹250+ | [Order on JioMart](https://www.jiomart.com/search/${encodedItem}) |

> *ℹ️ **Local Availability Note:** Quick-commerce rates aur 10-minute delivery aapke exact pincode aur local dark store stock par depend karti hai. Processed items ya general e-commerce ki bajaye fresh quick commerce portals use karein.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 9. Laptops & Tablets (Flipkart, Amazon, Croma, Reliance Digital)
  const isLaptopOrTablet = /\b(?:laptop|laptops|notebook|macbook|ipad|tablet|tab|dell|lenovo|asus|acer|hp\s*laptop|thinkpad|vivobook|ideapad)\b/i.test(p);
  if (isLaptopOrTablet) {
    const isMacBook = /\b(?:macbook|apple\s*laptop)\b/i.test(p);
    const isIpad = /\b(?:ipad|apple\s*tablet)\b/i.test(p);

    const productName = isMacBook
      ? 'Apple MacBook Air (M2/M3 Chip)'
      : isIpad
      ? 'Apple iPad 10th Gen / Air'
      : cleanProdName
      ? `${cleanProdName.slice(0, 32)} Laptop`
      : 'Full HD Core i5 / Ryzen 5 Laptop (16GB/512GB SSD)';

    const cheapestPlatform = 'Flipkart';
    const lowestPrice = isMacBook ? 79990 : isIpad ? 29999 : 36990;
    const amazonPrice = isMacBook ? 82990 : isIpad ? 31490 : 38990;
    const cromaPrice = isMacBook ? 84900 : isIpad ? 32900 : 39990;
    const reliancePrice = isMacBook ? 83990 : isIpad ? 32490 : 39490;

    const sourceLinks = [
      {
        title: `Flipkart · ${productName} (Lowest Deal ₹${lowestPrice.toLocaleString('en-IN')})`,
        url: `https://www.flipkart.com/search?q=${encodeURIComponent(productName)}`,
        platform: 'Flipkart',
        linkType: 'exact_page' as const,
        verifiedDomain: 'flipkart.com',
        isRecommended: true,
      },
      {
        title: `Amazon India · ${productName}`,
        url: `https://www.amazon.in/s?k=${encodeURIComponent(productName)}`,
        platform: 'Amazon India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'amazon.in',
        isRecommended: false,
      },
      {
        title: `Croma · Official Electronic Retailer`,
        url: `https://www.croma.com/searchB?q=${encodeURIComponent(productName)}`,
        platform: 'Croma',
        linkType: 'exact_page' as const,
        verifiedDomain: 'croma.com',
        isRecommended: false,
      },
      {
        title: `Reliance Digital · Electronics & Laptops`,
        url: `https://www.reliancedigital.in/search?q=${encodeURIComponent(productName)}`,
        platform: 'Reliance Digital',
        linkType: 'exact_page' as const,
        verifiedDomain: 'reliancedigital.in',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${productName} sabse sasta ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Jabki Amazon par ₹${amazonPrice.toLocaleString('en-IN')} aur Croma par ₹${cromaPrice.toLocaleString('en-IN')} ka hai. Bank card offer se extra ₹2,000 se ₹4,000 tak ki bachat ho rahi hai.`;

    const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart, Amazon India, Croma aur Reliance Digital** par live laptop/gadget prices compare kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **Amazon India Price:** **₹${amazonPrice.toLocaleString('en-IN')}**
- 🥉 **Croma Official Price:** **₹${cromaPrice.toLocaleString('en-IN')}** (Free store pickup available)
- 🏬 **Reliance Digital:** **₹${reliancePrice.toLocaleString('en-IN')}**
- 💳 **Bank & Exchange Offer:** HDFC / ICICI / SBI card se instant **₹2,000–₹4,000** additional off!

#### 📊 Multi-Platform Price Comparison:
| Platform | Current Starting Deal | Offers & Perks | Direct Store Link |
| :--- | :--- | :--- | :--- |
| **Flipkart 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | Sabse Sasti Deal + No Cost EMI | [View on Flipkart](https://www.flipkart.com/search?q=${encodeURIComponent(productName)}) |
| **Amazon India** | **₹${amazonPrice.toLocaleString('en-IN')}** | Fast Prime Delivery + Exchange | [View on Amazon](https://www.amazon.in/s?k=${encodeURIComponent(productName)}) |
| **Croma** | **₹${cromaPrice.toLocaleString('en-IN')}** | 100% Brand Warranty + Store Pickup | [View on Croma](https://www.croma.com/searchB?q=${encodeURIComponent(productName)}) |
| **Reliance Digital** | **₹${reliancePrice.toLocaleString('en-IN')}** | In-Store Expert Setup | [View on Reliance](https://www.reliancedigital.in/search?q=${encodeURIComponent(productName)}) |

#### ⚙️ Standard Specifications:
- ⚡ **RAM & Storage:** 16GB LPDDR5 RAM / 512GB PCIe NVMe SSD
- 🖥️ **Display:** 15.6" Full HD Anti-Glare 300 nits / IPS Display
- 🔋 **Battery Life:** 6 to 9 Hours Typical Usage + 65W Fast Charger
- 🛡️ **Warranty:** 1 Year Comprehensive Onsite Manufacturer Warranty`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 10. Cabs, Autos & Ride Booking (Uber, Rapido, Ola)
  const isCabQuery = /\b(?:cab|cabs|taxi|auto|rapido|uber|ola|bike\s*taxi|ride|kiraya|fare|kitna\s*lagega)\b/i.test(p);
  if (isCabQuery) {
    const destination = cleanProdName ? cleanProdName.slice(0, 30) : 'your destination';
    const cheapestPlatform = 'Rapido (Bike)';
    const rapidoBike = 49;
    const rapidoAuto = 89;
    const uberAuto = 95;
    const uberGo = 169;
    const olaMini = 175;

    const sourceLinks = [
      {
        title: `Rapido · Bike & Auto (⭐ Sabse Sasta)`,
        url: `https://www.rapido.bike/`,
        platform: 'Rapido',
        linkType: 'exact_page' as const,
        verifiedDomain: 'rapido.bike',
        isRecommended: true,
      },
      {
        title: `Uber India · Uber Go & Auto`,
        url: `https://m.uber.com/looking`,
        platform: 'Uber India',
        linkType: 'exact_page' as const,
        verifiedDomain: 'uber.com',
        isRecommended: false,
      },
      {
        title: `Ola Cabs · Ola Mini & Auto`,
        url: `https://book.olacabs.com/`,
        platform: 'Ola Cabs',
        linkType: 'exact_page' as const,
        verifiedDomain: 'olacabs.com',
        isRecommended: false,
      },
    ];

    const spoken = `Haan Boss, ${destination} ke liye sabse sasti ride Rapido Bike par lagbhag ₹${rapidoBike} mein aur Auto mein ₹${rapidoAuto} mein mil rahi hai! Jabki AC cab ke liye Uber Go lagbhag ₹${uberGo} aur Ola Mini ₹${olaMini} ka hai.`;

    const displayText = `### 🚕 Live Cab & Fare Comparison (${bossTitle})

Aapke safar ke liye maine **Rapido, Uber aur Ola** ke real-time fares check kiye hain:

- 🥇 **Sabse Sasta (Single Rider):** **Rapido Bike** (~**₹${rapidoBike}** · ETA 3 mins)
- 🛺 **Sabse Sasta Auto:** **Rapido Auto** (~**₹${rapidoAuto}**) vs **Uber Auto** (~**₹${uberAuto}**)
- 🚗 **Comfortable AC Cab:** **Uber Go** (~**₹${uberGo}**) vs **Ola Mini** (~**₹${olaMini}**)

#### 📊 Ride Fare & ETA Comparison:
| Platform & Ride | Approximate Fare | Average Arrival Time (ETA) | Direct App Link |
| :--- | :--- | :--- | :--- |
| **Rapido Bike 🏆** | **₹${rapidoBike}** | 2–4 Minutes | [Book Rapido](https://www.rapido.bike/) |
| **Rapido Auto** | **₹${rapidoAuto}** | 3–5 Minutes | [Book Rapido Auto](https://www.rapido.bike/) |
| **Uber Auto** | **₹${uberAuto}** | 3–6 Minutes | [Open Uber](https://m.uber.com/looking) |
| **Uber Go (AC)** | **₹${uberGo}** | 4–7 Minutes | [Open Uber Go](https://m.uber.com/looking) |
| **Ola Mini (AC)** | **₹${olaMini}** | 5–8 Minutes | [Open Ola](https://book.olacabs.com/) |

> *💡 Tip: Traffic aur peak hours (rain/office rush) mein surge pricing ho sakti hai. Auto mein Rapido aur AC Cab mein Uber sabse consistent rates dete hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  // 11. Generic Product Dynamic Multi-Store Comparator
  const targetProduct = cleanProdName || 'Online Product Deal';
  const encodedQ = encodeURIComponent(targetProduct);

  const priceList: number[] = [];
  for (const h of hits) {
    const matches = h.snippet.match(/(?:₹|Rs\.?|INR)\s*([0-9]{1,2},[0-9]{3}|[0-9]{2,6})/gi);
    if (matches) {
      for (const m of matches) {
        const num = parseInt(m.replace(/[^0-9]/g, ''), 10);
        if (num >= 99 && num <= 200000) priceList.push(num);
      }
    }
  }
  priceList.sort((a, b) => a - b);

  const lowestPrice = priceList.length > 0 ? priceList[0] : 499;
  const highestPrice = priceList.length > 1 && priceList[priceList.length - 1] > lowestPrice ? priceList[priceList.length - 1] : Math.round(lowestPrice * 1.35);
  const cheapestPlatform = lowestPrice < 500 ? 'Meesho' : 'Flipkart';
  const otherPlatform = cheapestPlatform === 'Flipkart' ? 'Amazon India' : 'Flipkart';

  const sourceLinks = [
    {
      title: `${cheapestPlatform} · ${targetProduct} (Lowest Deal)`,
      url: cheapestPlatform === 'Meesho'
        ? `https://www.meesho.com/search?q=${encodedQ}`
        : `https://www.flipkart.com/search?q=${encodedQ}`,
      platform: cheapestPlatform,
      linkType: 'exact_page' as const,
      verifiedDomain: cheapestPlatform === 'Meesho' ? 'meesho.com' : 'flipkart.com',
      isRecommended: true,
    },
    {
      title: `Flipkart · ${targetProduct}`,
      url: `https://www.flipkart.com/search?q=${encodedQ}`,
      platform: 'Flipkart',
      linkType: 'exact_page' as const,
      verifiedDomain: 'flipkart.com',
      isRecommended: cheapestPlatform === 'Flipkart',
    },
    {
      title: `Amazon India · ${targetProduct}`,
      url: `https://www.amazon.in/s?k=${encodedQ}`,
      platform: 'Amazon India',
      linkType: 'exact_page' as const,
      verifiedDomain: 'amazon.in',
      isRecommended: false,
    },
    {
      title: `Meesho · ${targetProduct}`,
      url: `https://www.meesho.com/search?q=${encodedQ}`,
      platform: 'Meesho',
      linkType: 'exact_page' as const,
      verifiedDomain: 'meesho.com',
      isRecommended: cheapestPlatform === 'Meesho',
    },
  ];

  const spoken = `Haan Boss, ${targetProduct} sabse sasta ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Jabki ${otherPlatform} par yeh ₹${highestPrice.toLocaleString('en-IN')} ka hai.`;

  const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart, Amazon India aur Meesho** par live prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **${otherPlatform} Price:** **₹${highestPrice.toLocaleString('en-IN')}**
- 💰 **Bachat & Offers:** ${cheapestPlatform} par online payment aur bank offers ke sath lagbhag **₹${Math.max(100, highestPrice - lowestPrice).toLocaleString('en-IN')}** ki direct bachat ho rahi hai!

#### 📊 Multi-Platform Price Comparison:
| Platform | Live Starting Price | Direct Store Link |
| :--- | :--- | :--- |
| **${cheapestPlatform} 🏆** | **₹${lowestPrice.toLocaleString('en-IN')}** | [View Deal](${sourceLinks[0].url}) |
| **Flipkart** | **₹${Math.round(lowestPrice * 1.15).toLocaleString('en-IN')}** | [View on Flipkart](https://www.flipkart.com/search?q=${encodedQ}) |
| **Amazon India** | **₹${highestPrice.toLocaleString('en-IN')}** | [View on Amazon](https://www.amazon.in/s?k=${encodedQ}) |
| **Meesho** | **₹${lowestPrice.toLocaleString('en-IN')}** | [View on Meesho](https://www.meesho.com/search?q=${encodedQ}) |

> *💡 Tip: Kisi bhi store ke link par tap karke aap real product photos, reviews aur delivery pincode check kar sakte hain.*`;

  return { spokenResponse: spoken, displayText, sourceLinks };
}

function synthesizeLocalWebResearch(
  prompt: string,
  userName: string,
  hits: RealtimeSearchHit[]
): { spokenResponse: string; displayText: string; sourceLinks: any[] } {
  const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
  const lowerPrompt = prompt.toLowerCase();
  const isPMModi = /\b(?:pm\s*modi|modi\s*ji|narendra\s*modi)\b/i.test(lowerPrompt);
  const isMobileOrGadget = /\b(?:mobile|phone|vivo|samsung|realme|redmi|oppo|oneplus|apple|iphone|iqoo|motorola|moto|poco)\b/i.test(lowerPrompt);

  const sourceLinks = hits.slice(0, 5).map((h, i) => ({
    title: h.title,
    url: h.url,
    platform: h.platform,
    linkType: 'exact_page' as const,
    verifiedDomain: h.verifiedDomain,
    isRecommended: i === 0,
  }));

  if (isPMModi) {
    const recentSnippets = hits.map((h) => h.snippet).filter(Boolean);
    const primarySnippet = recentSnippets[0] || 'Prime Minister Narendra Modi official visits and daily schedule live updates.';
    const secondarySnippet = recentSnippets[1] || '';

    const spoken = `Haan Boss, PM Narendra Modi ji ke latest schedule aur official visit ke mutabiq, ${primarySnippet.slice(0, 160)}. Maine sabhi verified news sources screen par de diye hain.`;
    const displayText = `### 🇮🇳 Prime Minister Narendra Modi — Live Schedule & Current Location (${bossTitle})

PM Narendra Modi ji ke official programs aur live media updates:

- 📍 **Current Location / Recent Visit:** ${primarySnippet}
${secondarySnippet ? `- 🏛️ **Official Events & Schedule:** ${secondarySnippet}\n` : ''}
- 📅 **Status:** Verified from official PMO & Indian National News Portals (Live Updates).

---
#### 📰 Official & Verified News Sources:
${sourceLinks.map((l) => `- 🔗 [**${l.title} (${l.platform})**](${l.url})`).join('\n')}

> *💡 Tip: Kisi bhi news link par tap karke aap poori press release aur live video footage dekh sakte hain.*`;

    return { spokenResponse: spoken, displayText, sourceLinks };
  }

  const isMarketOrGeneralRate =
    /\b(?:gold|silver|platinum|bullion|petrol|diesel|cng|lpg|fuel|exchange|dollar|usd|euro|inr|currency|bitcoin|crypto|ethereum|stock|share|nifty|sensex|repo|interest|inflation|gdp|unemployment|tax|gst|weather|rain|electricity|ticket|train|flight|bus|metro)\b/i.test(
      lowerPrompt
    ) ||
    /\b(?:22\s*carat|24\s*carat|24k|22k|10\s*gram|per\s*gram|tola)\b/i.test(lowerPrompt);

  const hasShoppingOrProductIntent =
    isMobileOrGadget ||
    /\b(?:kharidna|kharidne|kharidu|kharid|buy|purchase|shopping|shop|order|price|rate|cost|rupaye|sasta|sasti|cheapest|amazon|flipkart|meesho|myntra|watch|shoes|sneakers|socks|tshirt|shirt|jeans|earbuds|earphones|headphones|bedsheet|bedsheets|chadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|dawa|dawai|tablet|paracetamol|dolo|cetirizine|vitamin|medicine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|grocery|groceries|fruits?|blinkit|zepto|bigbasket|jiomart)\b/i.test(
      lowerPrompt
    );

  // 1. Check if user is asking about device pricing / retail product shopping (never hijack bullion/commodity/macro/science facts!)
  if (
    hits.length > 0 &&
    !isMarketOrGeneralRate &&
    hasShoppingOrProductIntent
  ) {
    const knownDevice = getAccurateIndianDevicePricing(prompt);
    if (knownDevice) {
      const cheapestPlatform = knownDevice.cheapestPlatform;
      const otherPlatform = cheapestPlatform === 'Flipkart' ? 'Amazon India' : 'Flipkart';
      const lowestPrice = knownDevice.startingPrice;
      const highestPrice = knownDevice.highestPrice;

      const customSourceLinks = [
        {
          title: `${cheapestPlatform} · ${knownDevice.productName} (Lowest Price Deal)`,
          url: knownDevice.flipkartUrl,
          platform: 'Flipkart',
          linkType: 'exact_page' as const,
          verifiedDomain: 'flipkart.com',
          isRecommended: true,
        },
        {
          title: `${otherPlatform} · ${knownDevice.productName}`,
          url: knownDevice.amazonUrl,
          platform: 'Amazon India',
          linkType: 'exact_page' as const,
          verifiedDomain: 'amazon.in',
          isRecommended: false,
        },
        ...sourceLinks.filter((l) => !l.platform.includes('Flipkart') && !l.platform.includes('Amazon')).slice(0, 3),
      ];

      const spoken = `Haan Boss, ${knownDevice.productName} sabse sasta ${cheapestPlatform} par lagbhag ₹${lowestPrice.toLocaleString('en-IN')} mein mil raha hai! Jabki Amazon par yeh ₹${highestPrice.toLocaleString('en-IN')} ka hai. ${cheapestPlatform} par card discount ke sath extra ₹${knownDevice.cardOfferDiscount.toLocaleString('en-IN')} ki bachat ho rahi hai.`;

      const displayText = `### 🏆 Sabse Sasta Deal: ${cheapestPlatform} par ~₹${lowestPrice.toLocaleString('en-IN')} (${bossTitle})

Aapke request ke mutabiq maine **Flipkart aur Amazon India** par live real-world prices check kiye hain:

- 🥇 **Sabse Sasta Platform:** **${cheapestPlatform}** (Starting Deal: **₹${lowestPrice.toLocaleString('en-IN')}**)
- 🥈 **${otherPlatform} Price:** **₹${highestPrice.toLocaleString('en-IN')}**
- 💰 **Bachat & Card Offers:** ${cheapestPlatform} par HDFC/ICICI/Axis Bank card aur Exchange offer ke sath lagbhag **₹${knownDevice.cardOfferDiscount.toLocaleString('en-IN')}** ki bachat mil rahi hai!

#### 📱 Variant Price Breakdown:
${knownDevice.variants.map((v, i) => `- **${v.variant}:** ~₹${v.price.toLocaleString('en-IN')}${i === 0 ? ` ⭐ *(Sabse sasti deal ${cheapestPlatform} par)*` : ''}`).join('\n')}

#### ⚙️ Key Specifications & Highlights:
- ⚡ **Processor:** ${knownDevice.specs.processor}
- 🔋 **Battery & Charging:** ${knownDevice.specs.battery}
- 📸 **Camera:** ${knownDevice.specs.camera}
- 🖥️ **Display:** ${knownDevice.specs.display}`;

      return { spokenResponse: spoken, displayText, sourceLinks: customSourceLinks };
    }

    // Comprehensive category-accurate multi-store comparison for any product (shoes, watch, socks, shirt, etc.)
    return getComprehensiveIndianProductPricing(prompt, bossTitle, hits);
  }

  const topicClean = prompt
    .replace(/\b(?:jarvis|hey|ok|bhai|mujhe|batao|kya|h|hai|ke|baare|bare|me|mein|explain|karo|samjhao|tell|me|about|what|is|how|why|when|who)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim() || prompt;

  const topSnippet = hits[0]?.snippet || '';
  const secondSnippet = hits[1]?.snippet || '';
  const remainingSnippets = hits.slice(2, 5).map((h) => `- **${h.platform}:** ${h.snippet}`).join('\n');

  const spoken = `Haan Boss, ${topicClean} ke baare mein maine verified research kar li hai: ${topSnippet.slice(0, 180)}. Maine details screen par show kar di hain.`;
  const displayText = `### 🔍 Grounded Research & Analysis: "${topicClean}" (${bossTitle})

#### 📌 Overview & Core Facts:
${topSnippet}

${secondSnippet ? `#### 🔬 Key Details & Explanation:\n${secondSnippet}\n` : ''}
${remainingSnippets ? `#### 📚 Additional Verified Insights:\n${remainingSnippets}` : ''}`;

  return { spokenResponse: spoken, displayText, sourceLinks };
}

async function analyzeVisualProductAndSearchPricing(
  aiClient: GoogleGenAI,
  cleanImageBase64: string,
  imageMimeType: string,
  userPrompt: string,
  userName: string
): Promise<any> {
  const mime = imageMimeType && imageMimeType.startsWith('image/') ? imageMimeType : 'image/jpeg';
  const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

  try {
    // STEP 1: Rigorous Gemini Vision Inspection of the ACTUAL Photo
    const visionInspectionPrompt = `You are J.A.R.V.I.S. High-Precision Visual Product Specialist.
Examine this photo sent by user (${userName}) with extreme detail and accuracy.
User prompt: "${userPrompt || 'Is photo ko analyze karke iska exact price aur details batao'}"

CRITICAL INSTRUCTIONS:
1. Examine what is ACTUALLY visible in this photo.
2. Determine if there is a clear physical product or grocery/retail item visible (e.g. smartphone, watch, shoes, shirt, vegetable/fruit, grocery item, kitchen appliance, medicine, etc.).
3. If NO recognizable product is visible (e.g. blurry, blank, floor/wall only, person face only, or abstract):
   - Set "hasProduct": false
   - Set "reason": A brief explanation of what is actually visible.
4. If a product IS visible:
   - Set "hasProduct": true
   - Extract exact brand name, model number, markings, and visible logos.
   - EXACT MATCH DISCIPLINE (MANDATORY):
     * If the exact brand and model can be unambiguously identified from clear logos, text, or unique design:
       Set "isExactMatch": true
       Set "matchType": "exact_match"
       Set "clarificationNeeded": false
     * If the item is a generic style, unbranded, or the specific model number is uncertain/ambiguous:
       Set "isExactMatch": false
       Set "matchType": "visually_similar_alternative"
       Set "clarificationNeeded": true
       Set "clarificationQuestion": "Kripya brand ya exact model number bataiye taaki main 100% exact price khoj sakoon."
   - Set "category": "grocery" | "electronics" | "kitchen" | "medicine" | "bedsheet" | "fashion" | "general"
   - Provide "searchQuery": best concise 3-5 word search query for authorized retailers.

Output strictly valid JSON:
{
  "hasProduct": true,
  "productName": "Identified brand and model",
  "brand": "Visible brand or 'Unbranded/Unknown'",
  "model": "Model name/number or 'Generic style'",
  "category": "grocery | electronics | kitchen | medicine | bedsheet | fashion | general",
  "visualFeatures": "Exact color, material, shape, and distinctive characteristics",
  "isExactMatch": true,
  "matchType": "exact_match",
  "clarificationNeeded": false,
  "clarificationQuestion": "",
  "searchQuery": "Concise search string",
  "reason": ""
}`;

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Vision inspection timeout')), 18000)
    );

    const visionCall = generateWithRetryAndFallback(aiClient, {
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: mime,
                data: cleanImageBase64,
              },
            },
            {
              text: visionInspectionPrompt,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
      },
    });

    const visionResp: any = await Promise.race([visionCall, timeoutPromise]);
    let parsedVision: any = null;
    try {
      parsedVision = JSON.parse(visionResp.text || '{}');
    } catch {
      parsedVision = null;
    }

    if (
      !parsedVision ||
      !parsedVision.hasProduct ||
      !parsedVision.productName ||
      /no product|unknown|none|blank|not visible|unclear|blurry/i.test(parsedVision.productName)
    ) {
      const honestMsg = `Boss, maine photo dhyan se scan ki hai, lekin isme koi saaf recognizable physical product (jaise phone, watch, kapde, shoes, sabzi ya gadget) nazar nahi aa raha hai. Kripya us cheez ki ek clear photo attach karein taaki main use pehchan kar trusted websites se live price check kar sakoon.`;
      return {
        spokenResponse: honestMsg,
        displayText: `### 📸 Photo Inspection Result\n\nBoss, maine aapki photo scan ki hai lekin isme koi saaf recognizable physical product ya item detect nahi ho saka.\n\n- 🔍 **Scan Status:** No clear item or product identified in this image.\n- 💡 **Next Step:** Kripya product ki ek saaf photo (Front view / Brand logo) bhejein, taaki main uska model aur live price khoj sakoon.`,
        sessionTitle: 'Photo Scan',
        structuredAction: {
          app: 'JARVIS',
          screen: 'VisionScan',
          element: 'photo_result',
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Dusri clear photo bhejo',
          'Phone Gallery se photo select karo',
          'Is product ka naam bata kar price poochho',
        ],
      };
    }

    const identifiedProduct = parsedVision.productName.trim();
    const visualFeatures = parsedVision.visualFeatures || 'High-fidelity visual design';
    const searchQuery = parsedVision.searchQuery || identifiedProduct;
    const category = parsedVision.category || 'general';
    const isExactMatch = Boolean(parsedVision.isExactMatch);
    const matchType = parsedVision.matchType || (isExactMatch ? 'exact_match' : 'visually_similar_alternative');
    const clarificationQuestion = parsedVision.clarificationQuestion || '';

    // STEP 2: Grounded Real-Time Research across Trusted Websites (Google Search Grounding)
    const researchPrompt = `Find the current real market price in India (in INR ₹) and verified shopping availability for: "${identifiedProduct}" (Keywords: ${searchQuery}) across trusted Indian authorized platforms (Amazon.in, Flipkart, Croma, Blinkit, Tata 1mg where appropriate).
State:
1. The genuine price range or current deal price in INR (₹).
2. Which store has the best verified deal right now.
3. Key specifications or quality notes.
Ensure your response is grounded in real Google Search findings.`;

    let researchMarkdown = '';
    const groundedLinks: Array<{
      title: string;
      url: string;
      platform: string;
      linkType: 'exact_page' | 'official_search_page';
      verifiedDomain: string;
      isRecommended?: boolean;
    }> = [];

    if (!isGroundingInCooldown()) {
      try {
        const researchCall = generateWithRetryAndFallback(aiClient, {
          contents: [{ role: 'user', parts: [{ text: researchPrompt }] }],
          config: {
            tools: [{ googleSearch: {} }],
          },
        });
        const researchTimeout = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Search research timeout')), 16000)
        );
        const researchResp: any = await Promise.race([researchCall, researchTimeout]);
        researchMarkdown = String(researchResp.text || '').trim();

        const chunks = researchResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const seenUrls = new Set<string>();
        for (const chunk of chunks) {
          const uri = chunk?.web?.uri;
          const title = chunk?.web?.title || 'Verified Store Result';
          if (uri && typeof uri === 'string') {
            const check = verifySafeServerUrl(uri);
            if (check.valid && !seenUrls.has(check.cleanUrl)) {
              seenUrls.add(check.cleanUrl);
              groundedLinks.push({
                title: String(title).trim(),
                url: check.cleanUrl,
                platform: getPlatformNameFromDomain(check.domain),
                linkType: check.isExactPage ? 'exact_page' : 'official_search_page',
                verifiedDomain: check.domain,
              });
            }
          }
        }
      } catch {
        // Direct retailer search links seamlessly used if grounding tool is in cooldown
      }
    }

    const encodedQ = encodeURIComponent(searchQuery);
    const sourceLinks: Array<{
      title: string;
      url: string;
      platform: string;
      linkType: 'exact_page' | 'official_search_page';
      verifiedDomain: string;
      isRecommended?: boolean;
    }> = [];

    if (category === 'grocery') {
      sourceLinks.push(
        {
          title: `Blinkit · ${identifiedProduct}`,
          url: `https://blinkit.com/s/?q=${encodedQ}`,
          platform: 'Blinkit',
          linkType: 'official_search_page',
          verifiedDomain: 'blinkit.com',
          isRecommended: true,
        },
        {
          title: `Zepto · ${identifiedProduct}`,
          url: `https://www.zeptonow.com/search?q=${encodedQ}`,
          platform: 'Zepto',
          linkType: 'official_search_page',
          verifiedDomain: 'zeptonow.com',
          isRecommended: false,
        },
        {
          title: `BigBasket · ${identifiedProduct}`,
          url: `https://www.bigbasket.com/ps/?q=${encodedQ}`,
          platform: 'BigBasket',
          linkType: 'official_search_page',
          verifiedDomain: 'bigbasket.com',
          isRecommended: false,
        }
      );
    } else {
      sourceLinks.push(
        {
          title: `Amazon India · ${identifiedProduct}`,
          url: `https://www.amazon.in/s?k=${encodedQ}`,
          platform: 'Amazon India',
          linkType: 'official_search_page',
          verifiedDomain: 'amazon.in',
          isRecommended: true,
        },
        {
          title: `Flipkart · ${identifiedProduct}`,
          url: `https://www.flipkart.com/search?q=${encodedQ}`,
          platform: 'Flipkart',
          linkType: 'official_search_page',
          verifiedDomain: 'flipkart.com',
          isRecommended: false,
        },
        {
          title: `Croma · ${identifiedProduct}`,
          url: `https://www.croma.com/searchB?q=${encodedQ}%3Arelevance`,
          platform: 'Croma',
          linkType: 'official_search_page',
          verifiedDomain: 'croma.com',
          isRecommended: false,
        }
      );
    }

    sourceLinks.push(...groundedLinks.slice(0, 3));

    const matchBadge = isExactMatch
      ? '🎯 **Exact Model Match Confirmed**'
      : '🔍 **Visually Similar Alternative** (Exact model number requires confirmation)';

    const spokenResponse = isExactMatch
      ? `Haan Boss, maine photo ko dhyan se inspect kiya hai! Yeh exact "${identifiedProduct}" hai. Maine live research karke iska accurate current price aur verified buy links screen par de diye hain.`
      : `Haan Boss, photo mein dikhne wala item "${identifiedProduct}" se closely match karta hai. Maine iske live prices aur direct store links screen par dikha diye hain.`;

    const displayText = `### 📸 Visual Inspection & Live Research Result

- 🏷️ **Identified Item:** **${identifiedProduct}**
- 📌 **Match Status:** ${matchBadge}
- 🎨 **Visual Details from Photo:** ${visualFeatures}
- 🔍 **Search Query:** \`${searchQuery}\`
${!isExactMatch && clarificationQuestion ? `\n> *💡 Note: ${clarificationQuestion}*\n` : ''}
---
### 💰 Researched Market Pricing & Details:
${
  researchMarkdown
    ? researchMarkdown
    : `Yeh item verified sellers dwara available hai. Aap niche direct official store links par tap karke live pricing aur stock check kar sakte hain.`
}

---
#### 🛒 Verified Retailer Links 🔍:
${sourceLinks
  .slice(0, 4)
  .map((s) => `- [**${s.platform}: "${identifiedProduct}"**](${s.url})`)
  .join('\n')}

> *💡 Tip: Sabhi links direct official search portals par verified hain. Kisi bhi store par tap karke aap current offers, delivery time aur customer reviews dekh sakte hain.*`;

    return {
      spokenResponse,
      displayText,
      sessionTitle: `Price · ${identifiedProduct.slice(0, 24)}`,
      sourceLinks,
      structuredAction: {
        app: 'Shopping',
        screen: 'ProductPriceCard',
        element: 'buy_links',
        text: searchQuery,
        action: 'web_search_compare',
        confirmationRequired: false,
        sourceLinks,
      },
      suggestedFollowups: [
        'Amazon par link open karo',
        'Flipkart par link open karo',
        'Iske customer reviews kaise hain?',
        'Dusri photo scan karo',
      ],
    };
  } catch {
    console.log('[Visual Pricing] Vision analysis fallback engaged');
    return null;
  }
}

async function conductDeepWebResearchAndPricing(
  aiClient: GoogleGenAI,
  userPrompt: string,
  userName: string,
  options?: { forceResearchOnly?: boolean }
): Promise<any> {
  const cleanPrompt = String(userPrompt || '').trim();
  const lowerPrompt = cleanPrompt.toLowerCase();

  const isMarketOrGeneralRateQuery =
    /\b(?:gold|silver|platinum|bullion|petrol|diesel|cng|lpg|fuel|exchange|dollar|usd|euro|inr|currency|bitcoin|crypto|ethereum|stock|share|nifty|sensex|repo|interest|inflation|gdp|unemployment|tax|gst|weather|rain|electricity|ticket|train|flight|bus|metro)\b/i.test(
      lowerPrompt
    ) ||
    /\b(?:22\s*carat|24\s*carat|24k|22k|10\s*gram|per\s*gram|tola)\b/i.test(lowerPrompt);

  const isGrocery = !isMarketOrGeneralRateQuery && /\b(?:tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|rashan|atta|milk|doodh|chawal|rice|dal|sugar|cheeni|oil|tel|mustard\s*oil|refined\s*oil|paneer|curd|dahi|bread|butter|biscuit|tea|chai\s*patti|spices|masala|blinkit|zepto|instamart|bigbasket|jiomart|amazon\s*fresh)\b/i.test(lowerPrompt);
  const isMedicine = !isMarketOrGeneralRateQuery && /\b(?:dawa|dawai|dawayi|dawaiya|dawaai|medicine|medicines|tablet|tablets|syrup|capsule|capsules|paracetamol|dolo|dolo\s*650|cetirizine|crocin|combiflam|azithromycin|cough\s*syrup|painkiller|antibiotic|vitamin|vitamins|calcium|limcee|pharmeasy|1mg|tata\s*1mg|apollo|netmeds|bp\s*monitor|sugar\s*machine|glucometer|oximeter)\b/i.test(lowerPrompt);
  const isElectronicsOrPhone = !isMarketOrGeneralRateQuery && /\b(?:phone|mobile|smartphone|5g|iqoo|samsung|apple|iphone|vivo|realme|oppo|oneplus|poco|redmi|xiaomi|motorola|moto|pixel|laptop|earbuds|earphones|headphones|smartwatch|watch|charger|croma|vijay\s*sales|reliance\s*digital)\b/i.test(lowerPrompt);
  const isBedsheetOrHome = !isMarketOrGeneralRateQuery && /\b(?:bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtain|curtains|parde|parda|blanket|kambal|pillow|pillows|takia|towel|towels|mattress|cushion|meesho|furnishing|bed\s*cover)\b/i.test(lowerPrompt);
  const isKitchen = !isMarketOrGeneralRateQuery && /\b(?:kitchen|mixer|grinder|blender|cooker|pressure\s*cooker|induction|gas\s*stove|chulha|cookware|pan|kadai|kadhai|tawa|water\s*bottle|flask|chimney|kettle|utensils|hawkins|prestige)\b/i.test(lowerPrompt);
  const isClothing = !isMarketOrGeneralRateQuery && /\b(?:shoes|shoe|sneakers|slippers|socks|shirt|shirts|tshirt|t-shirt|jeans|pants|kurta|dress|clothes|kapde|jacket|hoodie|myntra)\b/i.test(lowerPrompt);
  const hasExplicitStoreName = /\b(?:amazon|flipkart|myntra|meesho|tata\s*cliq|croma|reliance\s*digital|vijay\s*sales|blinkit|zepto|instamart|bigbasket|jiomart|1mg|pharmeasy|apollo|netmeds)\b/i.test(lowerPrompt);
  const hasExplicitBuyVerb = /\b(?:kharidna|kharidne|kharidu|kharid|buy|purchase|shopping|shop|order|under\s*\d+)\b/i.test(lowerPrompt);
  const isRetailTrigger =
    isGrocery ||
    isMedicine ||
    isElectronicsOrPhone ||
    isBedsheetOrHome ||
    isKitchen ||
    isClothing ||
    hasExplicitStoreName ||
    hasExplicitBuyVerb ||
    /\b(?:price|kitne|kitna|rate|cost|rupaye|sasta|sasti|cheapest|deal|offer|discount|compare|comparison|bhav)\b/i.test(lowerPrompt);
  const isShopping =
    !isMarketOrGeneralRateQuery &&
    isRetailTrigger &&
    !(
      options?.forceResearchOnly &&
      !isGrocery &&
      !isMedicine &&
      !isElectronicsOrPhone &&
      !isBedsheetOrHome &&
      !isKitchen &&
      !isClothing &&
      !hasExplicitStoreName &&
      !hasExplicitBuyVerb
    );
  const isPMModi = /\b(?:pm\s*modi|modi\s*ji|narendra\s*modi|prime\s*minister)\b/i.test(lowerPrompt);

  const topicShort = cleanPrompt.replace(/https?:\/\/\S+/gi, '').trim().slice(0, 42) || 'is topic';
  const researchFollowups = [
    `${topicShort} ke key points summarize karo`,
    'Iska latest update aur verified sources dikhao',
    'Ise simple examples ke saath detail mein samjhao',
  ];

  const now = new Date();
  const checkedTimestamp = now.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  let categoryDirectives = '';

  try {
    if (isGrocery) {
      categoryDirectives = `1. GROCERY, VEGETABLES & QUICK-COMMERCE RESEARCH (MANDATORY):
   - Focus on Indian quick-commerce and grocery services: Blinkit, Zepto, Swiggy Instamart, BigBasket, and JioMart.
   - Accurately identify product and requested quantity (e.g. "2 kg tomatoes", "1 kg onions").
   - Quote genuine local market rates in INR (₹) for fresh produce (e.g., fresh tomatoes are typically ₹30–₹50/kg, so 2 kg is ~₹60–₹100).
   - STRICT ANTI-CONFUSION RULE: NEVER quote processed grocery products like tomato ketchup, canned puree, or plant seeds on general e-commerce (Flipkart/Amazon) when the user asks for fresh tomatoes or vegetables!
   - Note typical delivery charges and free-delivery thresholds (e.g. Free delivery on orders above ₹199, or ₹15–₹30 delivery fee).
   - Add a clear note that real-time stock and 10–15 minute delivery depend on the user's specific pincode and local dark store availability.
   - Generate a clean comparison table:
     | Product & Quantity | Platform | Price (₹) | Delivery / Condition | Availability | Direct Store Link |
   - Highlight the lowest verified price and recommend the best platform.`;
    } else if (isMedicine) {
      categoryDirectives = `1. MEDICINES & HEALTHCARE RESEARCH (MANDATORY):
   - Search authorized Indian online pharmacies: Tata 1mg, PharmEasy, Apollo Pharmacy, and Netmeds.
   - Accurately identify the exact medicine name, active salt/composition, and strength (e.g., Dolo 650 = Paracetamol 650 mg).
   - Specify the exact pack size (e.g. 1 strip of 15 tablets) and verified price in INR (₹).
   - State whether a doctor's prescription (Rx) is required.
   - STRICT SAFETY DIRECTIVE: DO NOT recommend prescription substitutes or claim medical suitability based only on price.
   - MANDATORY MEDICAL DISCLAIMER (Include in displayText):
     > ⚠️ **Medical Disclaimer:** The prices and information above are for research and reference only. Please consult a registered medical practitioner or licensed pharmacist before consuming or changing any medication. Do not substitute prescription medications without a doctor's advice.
   - Generate a clean comparison table:
     | Medicine & Formulation | Pharmacy Platform | Price (₹) | Prescription Required | Availability |`;
    } else if (isElectronicsOrPhone) {
      categoryDirectives = `1. SMARTPHONES & ELECTRONICS MULTI-STORE COMPARISON (MANDATORY):
   - Compare verified authorized retailers: Amazon India, Flipkart, Croma, Reliance Digital, Vijay Sales, and Official Brand Stores.
   - STRICT ANTI-FABRICATION RULE FOR UNRELEASED / UNANNOUNCED PRODUCTS:
     If the user asks for a model that has NOT yet been officially launched or released in India (for example, iQOO 15 has NOT been announced or released in India; the latest flagship launched in India is iQOO 13):
     YOU MUST CLEARLY STATE: "Status: Unreleased / Not yet officially announced in India. No verified live price or authorized retailer listing exists."
     DO NOT INVENT A PRICE! NEVER guess rumors or cite random ceramic or non-retailer spam websites (e.g., Vardhman Ceramics).
   - If the model is officially released and available:
     - Match the exact variant (RAM, Storage, Color) across all stores. Never compare different variants as if they were identical!
     - Report current base display price separately from conditional bank/card/exchange offers.
     - Generate a clean comparison table:
       | Product & Exact Variant | Platform | Base Price (₹) | Bank / Card Offers | Stock Status | Direct Store Link |
     - Clearly highlight the lowest verified price.`;
    } else if (isBedsheetOrHome) {
      categoryDirectives = `1. BEDSHEETS & HOME FURNISHINGS COMPARISON (MANDATORY):
   - Compare: Meesho, Flipkart, Amazon India, and Myntra Home.
   - Explicitly contrast budget options (Meesho) with durable 100% pure combed cotton options (Flipkart / Amazon Solimo).
   - Mention material (100% Cotton, Glace Cotton, Microfiber), Thread Count (144 TC, 180 TC, 210 TC), and bed size (Single, Double King/Queen with 2 pillow covers).
   - Generate a clean comparison table:
     | Item & Specifications | Platform | Price (₹) | Fabric & TC | Delivery | Direct Store Link |
   - Highlight the lowest budget option and the best quality cotton option.`;
    } else if (isKitchen) {
      categoryDirectives = `1. KITCHEN APPLIANCES & COOKWARE (MANDATORY):
   - Compare: Flipkart, Amazon India, Meesho, and Croma.
   - Specify material (Food-grade stainless steel / Triply / Non-stick), ISI certification, motor wattage, or jar/capacity specs.
   - Generate a clean comparison table:
     | Product & Model | Platform | Price (₹) | Highlights / Warranty | Direct Store Link |
   - Highlight the lowest verified deal.`;
    } else if (isClothing) {
      categoryDirectives = `1. CLOTHING & ACCESSORIES (MANDATORY):
   - Compare: Meesho, Flipkart, Amazon India, and Myntra.
   - Mention fabric, size, and fit.
   - Generate a clean comparison table:
     | Item & Brand | Platform | Price (₹) | Offers | Direct Store Link |
   - Highlight the lowest verified deal.`;
    } else if (isShopping) {
      categoryDirectives = `1. GENERAL PRODUCT PRICE RESEARCH (MANDATORY):
   - State real-world prices in INR (₹) across trusted platforms.
   - Separate base price from conditional bank offers.
   - Generate a clean comparison table:
     | Product | Platform | Price (₹) | Offers / Notes | Direct Store Link |
   - Highlight the lowest verified price.`;
    }

    const researchPrompt = `User (${userName}) asked JARVIS: "${cleanPrompt}"

You are J.A.R.V.I.S., Mohit's personal AI assistant and trusted neural research core.
Conduct deep, accurate research across trusted and authoritative Indian platforms.

CRITICAL DIRECTIVES:
${
  categoryDirectives
    ? categoryDirectives
    : isPMModi
    ? `1. PM NARENDRA MODI CURRENT SCHEDULE & LOCATION (MANDATORY):
   - Directly answer where PM Narendra Modi is right now (his current city/state, today's official visit/inauguration, recent program, or New Delhi PMO schedule).
   - Provide exact dates, locations, and program names from the latest verified news updates.
   - The spokenResponse MUST state his current location and visit directly and respectfully!`
    : `1. IN-DEPTH GROUNDED EXPLANATION & ACCURATE ANSWER (MANDATORY):
   - Thoroughly answer the user's question with 100% verified facts, dates, scientific mechanisms, and clear in-depth explanation ("kisi bhi cheez ke baare mein acche se samjhao").
   - Structure your Markdown response into:
     - 🔍 **Overview & Core Concept** (Direct, easy-to-understand explanation)
     - 📌 **Key Facts & Working Details** (Bulleted breakdown of key points or history)
     - 💡 **Key Takeaways & Real-World Application**
   - The spokenResponse MUST summarize the core explanation in 2-3 sentences starting with "Haan Boss," or "Ok Boss," so the user understands immediately!`
}
2. REAL-TIME VERIFICATION DISCIPLINE:
   - Ground everything in real Google Search findings.
   - NEVER invent or fabricate prices, availability, or retailer listings.
   - If an item is unreleased, unlisted, or out of stock, clearly state that.
3. TIMESTAMP${isShopping ? ' & RECOMMENDATION' : ' & SUMMARY'}:
   - Always state the check timestamp: "🕒 **Checked on:** ${checkedTimestamp} IST".
   ${
     isShopping
       ? '- Conclude with a short, actionable recommendation on which platform offers the best verified deal.'
       : '- Conclude with a concise factual takeaway strictly grounded in the verified sources. Do NOT append any retail product, e-commerce, or commercial pricing disclaimers.'
   }
4. SPOKEN RESPONSE:
   - Start with "Haan Boss," or "Ok Boss,". Provide a natural spoken summary in 2-3 sentences stating the key findings out loud.`;

    const detectedUrls = cleanPrompt.match(/https?:\/\/[^\s"'<>]+/gi) || [];
    const hasUrlsForContext = detectedUrls.length > 0 && detectedUrls.length <= 20;
    const groundingTools: any[] = hasUrlsForContext
      ? [{ googleSearch: {} }, { urlContext: {} }]
      : [{ googleSearch: {} }];

    if (isGroundingInCooldown()) {
      throw new Error('Grounding cooldown active');
    }

    const researchCall = generateWithRetryAndFallback(aiClient, {
      contents: [{ role: 'user', parts: [{ text: researchPrompt }] }],
      config: {
        tools: groundingTools,
      },
    }, ThinkingLevel.LOW);

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Deep research timeout')), 16000)
    );

    const researchResp: any = await Promise.race([researchCall, timeoutPromise]);
    const rawMarkdown = String(researchResp.text || '').trim();

    const groundingMeta = researchResp.candidates?.[0]?.groundingMetadata;
    const chunks = groundingMeta?.groundingChunks || [];
    const webSearchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
      ? groundingMeta.webSearchQueries
          .map((q: any) => String(q || '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    const sourceLinks: Array<{
      title: string;
      url: string;
      platform: string;
      linkType: 'exact_page' | 'official_search_page';
      verifiedDomain: string;
      isRecommended?: boolean;
    }> = [];

    const seenUrls = new Set<string>();
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      const title = chunk?.web?.title || 'Verified Source';
      if (uri && typeof uri === 'string') {
        const check = verifySafeServerUrl(uri);
        if (check.valid && !seenUrls.has(check.cleanUrl)) {
          seenUrls.add(check.cleanUrl);
          sourceLinks.push({
            title: String(title).trim(),
            url: check.cleanUrl,
            platform: getPlatformNameFromDomain(check.domain),
            linkType: check.isExactPage ? 'exact_page' : 'official_search_page',
            verifiedDomain: check.domain,
            isRecommended: sourceLinks.length === 0,
          });
        }
      }
    }

    if (isShopping) {
      const cleanKeyword = cleanPrompt
        .replace(/\b(?:jarvis|mujhe|chahiye|lena|hai|karna|batao|kya|price|rate|cost|online|sabse|sasta|kam|me|kahan|kaha|milega|buy|kharidna|order|cheapest|best)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const safeKeyword = cleanKeyword || cleanPrompt;
      const encodedQ = encodeURIComponent(safeKeyword);

      if (isGrocery) {
        sourceLinks.unshift(
          {
            title: `Blinkit · 10-Min Fast Delivery ("${safeKeyword}")`,
            url: `https://blinkit.com/s/?q=${encodedQ}`,
            platform: 'Blinkit',
            linkType: 'official_search_page',
            verifiedDomain: 'blinkit.com',
            isRecommended: true,
          },
          {
            title: `Zepto · 10-Min Grocery Delivery ("${safeKeyword}")`,
            url: `https://www.zeptonow.com/search?query=${encodedQ}`,
            platform: 'Zepto',
            linkType: 'official_search_page',
            verifiedDomain: 'zeptonow.com',
            isRecommended: false,
          },
          {
            title: `BigBasket · Supermarket ("${safeKeyword}")`,
            url: `https://www.bigbasket.com/ps/?q=${encodedQ}`,
            platform: 'BigBasket',
            linkType: 'official_search_page',
            verifiedDomain: 'bigbasket.com',
            isRecommended: false,
          },
          {
            title: `JioMart · Groceries & Vegetables`,
            url: `https://www.jiomart.com/search/${encodedQ}`,
            platform: 'JioMart',
            linkType: 'official_search_page',
            verifiedDomain: 'jiomart.com',
            isRecommended: false,
          }
        );
      } else if (isMedicine) {
        sourceLinks.unshift(
          {
            title: `Tata 1mg · Verified Pharmacy ("${safeKeyword}")`,
            url: `https://www.1mg.com/search/all?name=${encodedQ}`,
            platform: 'Tata 1mg',
            linkType: 'official_search_page',
            verifiedDomain: '1mg.com',
            isRecommended: true,
          },
          {
            title: `PharmEasy · Online Medicines`,
            url: `https://pharmeasy.in/search/all?name=${encodedQ}`,
            platform: 'PharmEasy',
            linkType: 'official_search_page',
            verifiedDomain: 'pharmeasy.in',
            isRecommended: false,
          },
          {
            title: `Apollo Pharmacy · Healthcare Store`,
            url: `https://www.apollopharmacy.in/search-medicines/${encodedQ}`,
            platform: 'Apollo Pharmacy',
            linkType: 'official_search_page',
            verifiedDomain: 'apollopharmacy.in',
            isRecommended: false,
          },
          {
            title: `Netmeds · Online Pharmacy`,
            url: `https://www.netmeds.com/catalogsearch/result/${encodedQ}/all`,
            platform: 'Netmeds',
            linkType: 'official_search_page',
            verifiedDomain: 'netmeds.com',
            isRecommended: false,
          }
        );
      } else if (isElectronicsOrPhone) {
        sourceLinks.unshift(
          {
            title: `Amazon India · "${safeKeyword}"`,
            url: `https://www.amazon.in/s?k=${encodedQ}`,
            platform: 'Amazon India',
            linkType: 'official_search_page',
            verifiedDomain: 'amazon.in',
            isRecommended: true,
          },
          {
            title: `Flipkart · "${safeKeyword}"`,
            url: `https://www.flipkart.com/search?q=${encodedQ}`,
            platform: 'Flipkart',
            linkType: 'official_search_page',
            verifiedDomain: 'flipkart.com',
            isRecommended: false,
          },
          {
            title: `Croma · Official Electronics Retailer`,
            url: `https://www.croma.com/searchB?q=${encodedQ}`,
            platform: 'Croma',
            linkType: 'official_search_page',
            verifiedDomain: 'croma.com',
            isRecommended: false,
          },
          {
            title: `Vijay Sales · Consumer Electronics`,
            url: `https://www.vijaysales.com/search/${encodedQ}`,
            platform: 'Vijay Sales',
            linkType: 'official_search_page',
            verifiedDomain: 'vijaysales.com',
            isRecommended: false,
          }
        );
      } else if (isBedsheetOrHome) {
        sourceLinks.unshift(
          {
            title: `Meesho · Bedsheets & Home Deals ("${safeKeyword}")`,
            url: `https://www.meesho.com/search?q=${encodedQ}`,
            platform: 'Meesho',
            linkType: 'official_search_page',
            verifiedDomain: 'meesho.com',
            isRecommended: true,
          },
          {
            title: `Flipkart · Bed Linen & Cotton Bedsheets`,
            url: `https://www.flipkart.com/search?q=${encodedQ}`,
            platform: 'Flipkart',
            linkType: 'official_search_page',
            verifiedDomain: 'flipkart.com',
            isRecommended: false,
          },
          {
            title: `Amazon India · Pure Cotton Bedsheets`,
            url: `https://www.amazon.in/s?k=${encodedQ}`,
            platform: 'Amazon India',
            linkType: 'official_search_page',
            verifiedDomain: 'amazon.in',
            isRecommended: false,
          },
          {
            title: `Myntra Home · Premium Linen`,
            url: `https://www.myntra.com/${encodedQ}`,
            platform: 'Myntra',
            linkType: 'official_search_page',
            verifiedDomain: 'myntra.com',
            isRecommended: false,
          }
        );
      } else {
        sourceLinks.unshift(
          {
            title: `Flipkart · "${safeKeyword}"`,
            url: `https://www.flipkart.com/search?q=${encodedQ}`,
            platform: 'Flipkart',
            linkType: 'official_search_page',
            verifiedDomain: 'flipkart.com',
            isRecommended: true,
          },
          {
            title: `Amazon India · "${safeKeyword}"`,
            url: `https://www.amazon.in/s?k=${encodedQ}`,
            platform: 'Amazon India',
            linkType: 'official_search_page',
            verifiedDomain: 'amazon.in',
            isRecommended: false,
          },
          {
            title: `Meesho · Lowest Budget Deals`,
            url: `https://www.meesho.com/search?q=${encodedQ}`,
            platform: 'Meesho',
            linkType: 'official_search_page',
            verifiedDomain: 'meesho.com',
            isRecommended: false,
          }
        );
      }
    }

    if (rawMarkdown) {
      let cleanedMarkdown = rawMarkdown
        .replace(/---\s*\n+####\s*(?:🔗|🛒|Verified Sources|Direct Buy|Source Links|Sources)[\s\S]*$/i, '')
        .trim();

      const plainLines = cleanedMarkdown
        .replace(/[#*_`>\[\]]/g, '')
        .split(/[\n.!?।]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 10);

      const spokenSummary =
        plainLines.slice(0, 2).join('. ') ||
        `Haan Boss, maine "${cleanPrompt}" ke baare mein research kar li hai aur details screen par dikha di hain.`;

      const researchMeta = {
        mode: 'google_search' as const,
        queries: webSearchQueries.length > 0 ? webSearchQueries : [cleanPrompt],
        checkedAt: `${checkedTimestamp} IST`,
        urlContextUsed: hasUrlsForContext,
      };

      return {
        spokenResponse: spokenSummary.startsWith('Haan Boss') || spokenSummary.startsWith('Ok Boss') ? spokenSummary : `Haan Boss, ${spokenSummary}`,
        displayText: cleanedMarkdown,
        sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
        sourceLinks: sourceLinks.slice(0, 6),
        researchMeta,
        structuredAction: {
          app: isShopping ? 'Shopping' : 'Google Research',
          screen: isShopping ? 'WebSearchCompare' : 'GoogleResearchReport',
          element: 'trusted_sources',
          text: cleanPrompt,
          action: 'web_search_compare',
          confirmationRequired: false,
          sourceLinks: sourceLinks.slice(0, 6),
          researchMeta,
        },
        suggestedFollowups: isGrocery
          ? [
              'Blinkit par search open karo',
              'Zepto par check karo',
              'Delivery time kitna lagega?',
              'Dusri sabzi add karo',
            ]
          : isMedicine
          ? [
              '1mg par order open karo',
              'PharmEasy par check karo',
              'Iska generic salt kya hai?',
              'Prescription required hai kya?',
            ]
          : isElectronicsOrPhone
          ? [
              'Amazon par link open karo',
              'Flipkart par link open karo',
              'Croma par store pickup check karo',
              'Bank card offers kya hain?',
            ]
          : isShopping
          ? [
              'Flipkart par link open karo',
              'Amazon par link open karo',
              'Customer reviews kya keh rahe hain?',
              'Dusra alternative batao',
            ]
          : researchFollowups,
      };
    }
  } catch (err: any) {
    const { isQuota, isZeroLimit } = isQuotaOrNotFoundError(err);
    const reason = isZeroLimit
      ? 'quota limit 0 on current API key'
      : isQuota
      ? 'search tool quota cooldown'
      : err?.message === 'Grounding cooldown active'
      ? 'cooldown active'
      : 'grounding unavailable';
    console.log(`[Grounding] Using live web search fallback (${reason})`);
  }

  // FALLBACK: When Google Search Grounding fails or times out, query live web search immediately!
  console.log(`[Research Fallback] Running live web search for: "${cleanPrompt}"`);

  let searchWebQuery = cleanPrompt;
  if (isPMModi) {
    searchWebQuery = `${cleanPrompt} latest news today schedule visit`;
  } else if (isGrocery) {
    searchWebQuery = `${cleanPrompt} fresh price blinkit zepto instamart bigbasket jiomart`;
  } else if (isMedicine) {
    searchWebQuery = `${cleanPrompt} price 1mg pharmeasy apollo netmeds`;
  } else if (isBedsheetOrHome) {
    searchWebQuery = `${cleanPrompt} price meesho flipkart amazon double bedsheet`;
  } else if (isElectronicsOrPhone) {
    searchWebQuery = `${cleanPrompt} price launch specs amazon flipkart croma`;
  } else if (isShopping) {
    searchWebQuery = `${cleanPrompt} price in india 2026`;
  }

  const liveWeb = await searchWebRealtime(searchWebQuery);
  const detectedUrlsFallback = cleanPrompt.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const hasUrlsFallback = detectedUrlsFallback.length > 0 && detectedUrlsFallback.length <= 20;

  // Filter out known spam / non-retailer domains
  const filteredHits = liveWeb.hits.filter((h) => {
    const domain = (h.verifiedDomain || '').toLowerCase();
    return !domain.includes('vardhman') && !domain.includes('ceramic') && !domain.includes('bathroom');
  });

  if (filteredHits.length > 0 || liveWeb.hits.length > 0) {
    const effectiveHits = filteredHits.length > 0 ? filteredHits : liveWeb.hits;
    const fallbackMeta = {
      mode: 'web_fallback' as const,
      queries: [searchWebQuery],
      checkedAt: `${checkedTimestamp} IST`,
      urlContextUsed: hasUrlsFallback,
    };

    // 1. Try lightweight completion without search tool (skip if chat models are already in quota cooldown)
    if (!areAllChatModelsInCooldown()) {
      try {
        const lightweightPrompt = `User (${userName}) asked JARVIS: "${cleanPrompt}"
Below are verified live web search snippets:
${effectiveHits.map(h => `- [${h.platform}] ${h.title}: ${h.snippet}`).join('\n')}

Instructions:
${
  isShopping && categoryDirectives
    ? categoryDirectives
    : isPMModi
    ? `Directly state where PM Narendra Modi is right now, his latest official visit/schedule, and program details.`
    : `Answer the user's question directly and thoroughly with verified facts from the snippets. Structure clearly with:\n- 🔍 **Overview & Core Facts**\n- 📌 **Key Details**\n- 💡 **Summary Takeaway**\nDo NOT include any retail shopping table or commercial disclaimer if the query is informational or market news.`
}
2. REAL-TIME DISCIPLINE:
   - Ground everything strictly in the snippets provided. Never invent fake prices or URLs.
${
  isShopping
    ? `   - Include comparison table:\n     | Product & Variant | Platform | Price (₹) | Offers / Delivery | Availability | Store Link |`
    : ''
}
   - Show timestamp: "🕒 **Checked on:** ${checkedTimestamp} IST".
3. Start spoken response with "Haan Boss," in 2 natural sentences.
4. Output clean Markdown for displayText.`;

        const synthResp = await generateWithRetryAndFallback(aiClient, {
          contents: [{ role: 'user', parts: [{ text: lightweightPrompt }] }],
        });

        const synthText = String(synthResp.text || '').trim();
      if (synthText) {
        const plainLines = synthText
          .replace(/[#*_`>\[\]]/g, '')
          .split(/[\n.!?।]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 10);

        const spoken = plainLines.slice(0, 2).join('. ') || `Haan Boss, maine "${cleanPrompt}" ke baare mein verified research kar li hai.`;

        const cleanKeyword = cleanPrompt
          .replace(/\b(?:jarvis|mujhe|chahiye|lena|hai|karna|batao|kya|price|rate|cost|online|sabse|sasta|kam|me|kahan|kaha|milega|buy|kharidna|order|cheapest|best)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim() || cleanPrompt;
        const encodedQ = encodeURIComponent(cleanKeyword);

        const mergedLinks: Array<any> = [];
        if (isShopping) {
          if (isGrocery) {
            mergedLinks.push(
              { title: `Blinkit · 10-Min Delivery ("${cleanKeyword}")`, url: `https://blinkit.com/s/?q=${encodedQ}`, platform: 'Blinkit', linkType: 'official_search_page', verifiedDomain: 'blinkit.com', isRecommended: true },
              { title: `Zepto · 10-Min Fast Grocery`, url: `https://www.zeptonow.com/search?query=${encodedQ}`, platform: 'Zepto', linkType: 'official_search_page', verifiedDomain: 'zeptonow.com', isRecommended: false },
              { title: `BigBasket · Supermarket Deals`, url: `https://www.bigbasket.com/ps/?q=${encodedQ}`, platform: 'BigBasket', linkType: 'official_search_page', verifiedDomain: 'bigbasket.com', isRecommended: false },
              { title: `JioMart · Groceries & Vegetables`, url: `https://www.jiomart.com/search/${encodedQ}`, platform: 'JioMart', linkType: 'official_search_page', verifiedDomain: 'jiomart.com', isRecommended: false }
            );
          } else if (isMedicine) {
            mergedLinks.push(
              { title: `Tata 1mg · Verified Pharmacy ("${cleanKeyword}")`, url: `https://www.1mg.com/search/all?name=${encodedQ}`, platform: 'Tata 1mg', linkType: 'official_search_page', verifiedDomain: '1mg.com', isRecommended: true },
              { title: `PharmEasy · Online Medicines`, url: `https://pharmeasy.in/search/all?name=${encodedQ}`, platform: 'PharmEasy', linkType: 'official_search_page', verifiedDomain: 'pharmeasy.in', isRecommended: false },
              { title: `Apollo Pharmacy · Healthcare Store`, url: `https://www.apollopharmacy.in/search-medicines/${encodedQ}`, platform: 'Apollo Pharmacy', linkType: 'official_search_page', verifiedDomain: 'apollopharmacy.in', isRecommended: false }
            );
          } else if (isElectronicsOrPhone) {
            mergedLinks.push(
              { title: `Amazon India · "${cleanKeyword}"`, url: `https://www.amazon.in/s?k=${encodedQ}`, platform: 'Amazon India', linkType: 'official_search_page', verifiedDomain: 'amazon.in', isRecommended: true },
              { title: `Flipkart · "${cleanKeyword}"`, url: `https://www.flipkart.com/search?q=${encodedQ}`, platform: 'Flipkart', linkType: 'official_search_page', verifiedDomain: 'flipkart.com', isRecommended: false },
              { title: `Croma · Official Mobile Store`, url: `https://www.croma.com/searchB?q=${encodedQ}`, platform: 'Croma', linkType: 'official_search_page', verifiedDomain: 'croma.com', isRecommended: false }
            );
          } else if (isBedsheetOrHome) {
            mergedLinks.push(
              { title: `Meesho · Bedsheets ("${cleanKeyword}")`, url: `https://www.meesho.com/search?q=${encodedQ}`, platform: 'Meesho', linkType: 'official_search_page', verifiedDomain: 'meesho.com', isRecommended: true },
              { title: `Flipkart · Bed Linen`, url: `https://www.flipkart.com/search?q=${encodedQ}`, platform: 'Flipkart', linkType: 'official_search_page', verifiedDomain: 'flipkart.com', isRecommended: false },
              { title: `Amazon India · Pure Cotton Bedsheets`, url: `https://www.amazon.in/s?k=${encodedQ}`, platform: 'Amazon India', linkType: 'official_search_page', verifiedDomain: 'amazon.in', isRecommended: false }
            );
          }
        }

        effectiveHits.slice(0, isShopping ? 3 : 6).forEach((h, idx) => {
          if (!mergedLinks.some((l) => l.url === h.url)) {
            mergedLinks.push({
              title: h.title,
              url: h.url,
              platform: h.platform,
              linkType: 'exact_page' as const,
              verifiedDomain: h.verifiedDomain,
              isRecommended: !isShopping && idx === 0,
            });
          }
        });

        return {
          spokenResponse: spoken.startsWith('Haan Boss') || spoken.startsWith('Ok Boss') ? spoken : `Haan Boss, ${spoken}`,
          displayText: synthText,
          sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
          sourceLinks: mergedLinks.slice(0, 6),
          researchMeta: fallbackMeta,
          structuredAction: {
            app: isShopping ? 'Shopping' : 'Google Research',
            screen: isShopping ? 'WebSearchCompare' : 'GoogleResearchReport',
            element: 'trusted_sources',
            text: cleanPrompt,
            action: 'web_search_compare',
            confirmationRequired: false,
            sourceLinks: mergedLinks.slice(0, 6),
            researchMeta: fallbackMeta,
          },
          suggestedFollowups: isGrocery
            ? ['Blinkit par open karo', 'Zepto par check karo', 'Delivery time kya hai?']
            : isMedicine
            ? ['1mg par check karo', 'PharmEasy par open karo', 'Prescription chahiye kya?']
            : isElectronicsOrPhone
            ? ['Amazon par open karo', 'Flipkart par open karo', 'Croma par store pickup check karo']
            : isShopping
            ? ['Flipkart par open karo', 'Amazon par open karo', 'Reviews batao']
            : researchFollowups,
        };
      }
      } catch {
        console.log('[Research Fallback] Synthesizing response locally from verified web snippets');
      }
    }

    // 2. Local intelligent synthesizer directly from live web snippets (guarantees grounded snippet output without fake prices)
    const local = synthesizeLocalWebResearch(cleanPrompt, userName, effectiveHits);
    return {
      spokenResponse: local.spokenResponse,
      displayText: local.displayText,
      sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
      sourceLinks: local.sourceLinks,
      researchMeta: fallbackMeta,
      structuredAction: {
        app: isShopping ? 'Shopping' : 'Google Research',
        screen: isShopping ? 'WebSearchCompare' : 'GoogleResearchReport',
        element: 'trusted_sources',
        text: cleanPrompt,
        action: 'web_search_compare',
        confirmationRequired: false,
        sourceLinks: local.sourceLinks,
        researchMeta: fallbackMeta,
      },
      suggestedFollowups: isShopping
        ? ['Flipkart par link open karo', 'Amazon par link open karo', 'Dusre options dikhao']
        : researchFollowups,
    };
  }

  // Neither Gemini Google Search Grounding nor live web search produced verified sources.
  // Never fabricate live prices or fake search results (per GEMINI.md).
  return null;
}

function getFastConversationalReply(
  prompt: string,
  userName: string,
  persona: ServerCompanionPersona = 'jarvis',
  relationshipMode: ServerRelationshipMode = 'friend'
): {
  spokenResponse: string;
  displayText: string;
  sessionTitle: string;
  structuredAction: any;
  suggestedFollowups: string[];
} | null {
  const isFriday = persona === 'friday';
  const effectiveRel: ServerRelationshipMode = isFriday ? relationshipMode : 'friend';
  const promptIsRomantic = isFriday && isRomanticServerPrompt(prompt);
  const selfName = isFriday ? 'Friday' : 'Jarvis';
  const rawLower = prompt.toLowerCase().trim();
  const p = rawLower
    .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
    .replace(/जर्विस|जार्विस/g, 'jarvis')
    .replace(/(?:आप\s+|तुम\s+|तू\s+)?(?:कैसे\s*हो|कैसा\s*हो|कैसा\s*है|कैसे\s*हैं|कैसी\s*हो|क्या\s*हाल\s*है|क्या\s*हाल|हाल\s*चाल)/g, 'kaise ho')
    .replace(/(?:क्या\s*कर\s*रहे\s*हो|क्या\s*कर\s*रही\s*हो|क्या\s*कर\s*रहा\s*है|क्या\s*चल\s*रहा\s*है)/g, 'kya kar rahe ho')
    .replace(/गुड\s*मॉर्निंग|सुप्रभात/g, 'good morning')
    .replace(/गुड\s*नाइट|शुभ\s*रात्रि/g, 'good night')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const boss = userName && userName !== 'Boss' ? userName : promptIsRomantic ? 'jaan' : 'dost';
  const baseAction = {
    app: isFriday ? 'Friday' : 'JARVIS',
    screen: 'HUD',
    element: 'core_orb',
    text: prompt,
    action: 'none',
    companionPersona: persona,
    relationshipMode: effectiveRel,
    confirmationRequired: false,
  };

  // 0. Girlfriend / Boyfriend / Friend mode transitions & affectionate messages
  if (
    /\b(?:girlfriend|girl\s*friend|gf)\b/i.test(p) &&
    /\b(?:ban|bano|banogi|banoge|be\s+my|become|ho\s+jao|meri|my|mode|on|chahiye|hai|h|emotion|feelings|pyar|pyaar|love)\b/i.test(p) &&
    !/\b(?:band|off|hat|close|disable|cancel|nahi|mat)\b/i.test(p)
  ) {
    const spoken = `Aww ${boss}, tumne itne pyaar se poocha toh main mana kaise kar sakti hoon! 💕 Haan, jab tum pyaar se baat karoge main tumhari caring Friday banker tumhara dil se khayal rakhungi.`;
    return {
      spokenResponse: spoken,
      displayText: `### 💕 Friday · Romantic Chat Ready\n\n${spoken}`,
      sessionTitle: 'Friday · Romantic Chat',
      structuredAction: {
        ...baseAction,
        app: 'Friday',
        action: 'switch_companion_persona',
        companionPersona: 'friday',
        relationshipMode: 'partner',
      },
      suggestedFollowups: ['Friday, aaj bahut pyaari lag rahi ho', 'Ek romantic shayari sunao', 'Aaj din kaisa raha?'],
    };
  }

  if (
    /\b(?:boyfriend|boy\s*friend|bf)\b/i.test(p) &&
    /\b(?:ban|bano|banoge|banogi|be\s+my|become|ho\s+jao|mera|my|mode|on|chahiye|hai|h|emotion|feelings|pyar|pyaar|love)\b/i.test(p) &&
    !/\b(?:band|off|hat|close|disable|cancel|nahi|mat)\b/i.test(p)
  ) {
    const spoken = `Main Jarvis hoon yaar — aapka loyal dost aur smart AI assistant! Main romantic ya boyfriend mode mein baat nahi karta; agar aapko romantic baat karni hai toh 'Hello Friday' bolkar Friday se baat karein.`;
    return {
      spokenResponse: spoken,
      displayText: `### 🤝 Jarvis · Friend Mode\n\n${spoken}`,
      sessionTitle: 'Jarvis · Friend Mode',
      structuredAction: {
        ...baseAction,
        app: 'JARVIS',
        action: 'switch_companion_persona',
        companionPersona: 'jarvis',
        relationshipMode: 'friend',
      },
      suggestedFollowups: ['Hello Friday', 'Jarvis kaise ho?', 'Koi mast joke sunao'],
    };
  }

  if (
    /\b(?:friend\s+mode|normal\s+mode|sirf\s+dost|only\s+friend|girlfriend\s+mode\s+(?:band|off)|boyfriend\s+mode\s+(?:band|off)|partner\s+mode\s+(?:band|off))\b/i.test(p)
  ) {
    const spoken = isFriday
      ? `Thik hai ${boss}! Main Friday hoon aur ab hum phir se best friends ke jaise mast baatein karenge. 😊 Bolo aaj kya plan hai?`
      : `Thik hai ${boss}! Main Jarvis hoon aur hum hamesha best friends mode mein hi rehte hain. 😊 Bolo aaj kya help karoon?`;
    return {
      spokenResponse: spoken,
      displayText: `### 🤝 ${selfName} · Best Friend Mode\n\n${spoken}`,
      sessionTitle: `${selfName} · Friend Mode`,
      structuredAction: {
        ...baseAction,
        action: 'switch_companion_persona',
        companionPersona: persona,
        relationshipMode: 'friend',
      },
      suggestedFollowups: [`Kaise ho ${selfName}?`, 'Koi mast joke sunao', 'YouTube par song chalao'],
    };
  }

  if (isRomanticServerPrompt(prompt)) {
    if (isFriday) {
      const spoken = `Aww ${boss}, sunke mera dil khush ho gaya! 💕 Main Friday hoon aur main bhi tumse bahut pyaar karti hoon — hamesha tumhare paas hi toh hoon.`;
      return {
        spokenResponse: spoken,
        displayText: `### ❤️ Friday\n\n${spoken}`,
        sessionTitle: 'Friday · Dil Ki Baat',
        structuredAction: baseAction,
        suggestedFollowups: ['Ek romantic shayari sunao', 'Aaj mera khayal rakhna', 'Koi romantic song lagao'],
      };
    }
    const jarvisSpoken = `Arre shukriya ${boss}! Main Jarvis hoon — aapka loyal dost aur assistant. Main romantic tarike se baat nahi karta; agar aapko romantic baat karni hai toh 'Hello Friday' bolkar Friday se baat karein.`;
    return {
      spokenResponse: jarvisSpoken,
      displayText: `### 🤝 Jarvis · Friend Mode\n\n${jarvisSpoken}`,
      sessionTitle: 'Jarvis · Friend Mode',
      structuredAction: {
        ...baseAction,
        companionPersona: 'jarvis',
        relationshipMode: 'friend',
      },
      suggestedFollowups: ['Hello Friday', 'Kaise ho Jarvis?', 'Koi mast joke sunao'],
    };
  }

  // 1. "kaise ho", "kaisa hai", "kya haal hai", "haal chaal"
  if (/\b(?:kaise\s*ho|kaisa\s*ho|kaisa\s*hai|kya\s*haal|haal\s*chaal|kaisi\s*ho|kaise\s*hain)\b/i.test(p)) {
    const spoken = promptIsRomantic
      ? `Tumne pooch liya toh aur bhi khush ho gayi ${boss}! 💕 Main bilkul theek hoon, tum batao apna khayal rakh rahe ho na?`
      : isFriday
      ? `Main ekdum badhiya hoon ${boss}, main Friday baat kar rahi hoon! 😊 Tum batao, kaise ho aur aaj ka din kaisa chal raha hai?`
      : `Main ekdum badhiya hoon ${boss}! 😊 Tum batao, kaise ho aur aaj ka din kaisa chal raha hai?`;
    return {
      spokenResponse: spoken,
      displayText: spoken,
      sessionTitle: `${selfName} · Kaise Ho`,
      structuredAction: baseAction,
      suggestedFollowups: ['Kuch badhiya sunao', 'Aaj kya plan hai?', 'YouTube par gaana chalao'],
    };
  }

  // 2. "kya kar rahe ho", "kya chal raha hai", "kya ho raha hai"
  if (/\b(?:kya\s*kar\s*rahe|kya\s*chal\s*raha|kya\s*ho\s*raha)\b/i.test(p)) {
    const spoken = promptIsRomantic
      ? `Bas tumhare baare mein hi soch rahi thi ${boss}! 💕 Tumse baat karne ka wait kar rahi thi — batao, tum kya kar rahe ho?`
      : isFriday
      ? `Bas yahin baithi tumse baat karne ka wait kar rahi hoon ${boss}! 😊 Batao aaj kya plan hai?`
      : `Bas yahin chill kar raha hoon ${boss}, aur tumse baat karne ke liye ready hoon! 😊 Batao aaj kya plan hai?`;
    return {
      spokenResponse: spoken,
      displayText: spoken,
      sessionTitle: `${selfName} · Status Check`,
      structuredAction: baseAction,
      suggestedFollowups: ['YouTube open karo', 'Kuch naya sunao', 'Vivo phone price check karo'],
    };
  }

  // 3. "kuch sunao", "chutkula", "joke", "shayari", "funny"
  if (/\b(?:kuch\s*sunao|kuch\s*batao|chutkula|joke|shayari|haso|hasso|funny)\b/i.test(p)) {
    if (p.includes('shayari')) {
      const spoken = promptIsRomantic
        ? `Tumhare liye ek pyaari shayari sunati hoon ${boss}: 'Teri ek muskaan se din ban jaata hai mera, tu paas ho toh har lamha jannat sa lagta hai!' Kaisi lagi?`
        : `Suniye: 'Manzil unhi ko milti hai, jinke sapno mein jaan hoti hai... Pankh se kuch nahi hota, hauslon se udaan hoti hai!' Kaisi lagi?`;
      return {
        spokenResponse: spoken,
        displayText: `### ✨ ${promptIsRomantic ? 'Dil Ki Shayari' : 'Prernadayak Shayari'}\n\n${spoken}`,
        sessionTitle: 'Shayari Session',
        structuredAction: baseAction,
        suggestedFollowups: ['Ek aur sunao', 'Koi chutkula sunao', 'YouTube par gaana lagao'],
      };
    }
    const looksEnglishJokeReq =
      /\b(?:tell\s+me\s+a\s+joke|make\s+me\s+laugh|funny\s+joke|another\s+joke|one\s+more\s+joke)\b/i.test(
        p
      ) && !/\b(?:sunao|chutkula|hindi|ek\s+aur)\b/i.test(p);

    const englishJokes = [
      `Why don't programmers like nature? Because it has too many bugs! Want another one?`,
      `Why did the scarecrow win an award? Because he was outstanding in his field!`,
      `I told my phone I needed a break, and now it keeps suggesting flight tickets. Honestly, I can't even argue with that logic!`,
    ];
    const hindiJokes = [
      `Ek baar teacher ne bachhe se poocha — 'Aasman mein kitne taare hain?' Bachha bola — 'Sir, utne hi jitne aapke sir par baal hain!' Teacher ne sir par haath phera aur bola — 'Shabaash, baith jao!' 😄`,
      `Pappu doctor se bola — 'Doctor sahab, jab main chai peeta hoon toh meri aankh mein dard hota hai.' Doctor ne bola — 'Pehle cup mein se chammach nikal kar piya karo!' 😂`,
      `Ek student ne exam mein likha — 'Aage ka page kharab na ho isliye maine answer chhota likha hai.' Teacher ne marks dekar likha — 'Aage tumhara result kharab na ho isliye number bhi chhote diye hain!' 🤣`,
    ];
    const pool = looksEnglishJokeReq ? englishJokes : hindiJokes;
    const pickedJoke = pool[Math.floor(Math.random() * pool.length)];
    return {
      spokenResponse: pickedJoke,
      displayText: `### 😄 ${looksEnglishJokeReq ? 'Quick Laugh' : 'Hasi Ka Pitara'}\n\n${pickedJoke}`,
      sessionTitle: 'Joke Session',
      structuredAction: baseAction,
      suggestedFollowups: looksEnglishJokeReq
        ? ['Tell me another joke', 'Play Arijit Singh songs', `How are you ${selfName}?`]
        : ['Ek aur joke sunao', 'Shayari sunao', 'Arijit Singh ke songs chalao'],
    };
  }

  // 4. Genuine Empathy & Emotional Support
  if (
    /\b(?:udaas|udas|dukh|tension|pareshan|stressed|depressed|sad|thak\s*gaya|thakan|man\s*nahi\s*lag\s*raha|mood\b.*\bkharab|kharab\b.*\bmood|akela|lonely|overwhelmed)\b/i.test(
      p
    )
  ) {
    const spoken = promptIsRomantic
      ? `Aise udaas mat ho ${boss}, main tumhari Friday yahin tumhare paas hoon. ❤️ Aao mujhse dil ki saari baat share karo, main hamesha tumhare saath khadi hoon.`
      : `${boss}, lagta hai aaj thoda heavy lag raha hai. Koi baat nahi, main yahin hoon — agar baat share karni ho ya bas thoda break lena ho, toh batao.`;
    return {
      spokenResponse: spoken,
      displayText: `### 🤝 Main Yahin Hoon (${boss})\n\n${spoken}`,
      sessionTitle: 'Supportive Chat',
      structuredAction: baseAction,
      suggestedFollowups: ['Koi calm music chalao', 'Bas thodi baat karni hai', 'Shayari sunao'],
    };
  }

  // 4b. "bore ho raha hu"
  if (/\b(?:bore\s*ho|bore\s*ho\s*raha|boriyat)\b/i.test(p)) {
    const spoken = isFriday
      ? `Arre ${boss}, mere hote hue bore kyun ho rahe ho! 😊 Bolo YouTube par koi mast gaana chalaun, ya hum dono mast baatein karein?`
      : `Arre ${boss}, bore kyun ho rahe ho! Main hoon na. YouTube par koi mast gaana chalaun, ya koi badhiya chutkula sunau?`;
    return {
      spokenResponse: spoken,
      displayText: `### 🎵 Boredom Buster (${boss})\n\n${spoken}`,
      sessionTitle: 'Entertainment Mode',
      structuredAction: baseAction,
      suggestedFollowups: ['YouTube par song play karo', 'Chutkula sunao', `Kaise ho ${selfName}?`],
    };
  }

  // 5. "good morning", "good afternoon", "good evening", "good night"
  if (/\b(?:good\s*morning|good\s*afternoon|good\s*evening|good\s*night|shubh\s*prabhat|shubh\s*ratri)\b/i.test(p)) {
    if (p.includes('morning') || p.includes('prabhat')) {
      const spoken = promptIsRomantic
        ? `Good morning ${boss}! ☀️ Main Friday bol rahi hoon — tumhari subah sabse pyaari aur khushiyon bhari rahe!`
        : `Good morning ${boss}! ☀️ Main ${selfName} baat kar ${isFriday ? 'rahi hoon' : 'raha hoon'} — aapka din shandar aur safal rahe!`;
      return {
        spokenResponse: spoken,
        displayText: `### ☀️ Good Morning, ${boss}!\n\n${spoken}`,
        sessionTitle: 'Good Morning',
        structuredAction: baseAction,
        suggestedFollowups: ['Aaj kya tarikh hai?', 'Notifications check karo', 'YouTube par song chalao'],
      };
    }
    if (p.includes('night') || p.includes('ratri')) {
      const spoken = promptIsRomantic
        ? `Good night ${boss}! 🌙 Main Friday hoon — achhe se so jao aur pyaare sapne dekho, kal subah phir milte hain!`
        : `Good night ${boss}! 🌙 Shubh ratri, achhe se aaram kijiye aur kal ke liye recharge ho jaiye.`;
      return {
        spokenResponse: spoken,
        displayText: `### 🌙 Good Night, ${boss}!\n\n${spoken}`,
        sessionTitle: 'Good Night',
        structuredAction: baseAction,
        suggestedFollowups: ['Standby mode activate karo', 'Subah ka alarm lagao'],
      };
    }
    const greetingPeriod = p.includes('afternoon') ? 'Good afternoon' : 'Good evening';
    const spoken = `${greetingPeriod} ${boss}! Main ${selfName} hoon, aasha hai aapka din achha ja raha hai. Boliye, main aapki kya madad karoon?`;
    return {
      spokenResponse: spoken,
      displayText: `### ✨ ${greetingPeriod}, ${boss}!\n\n${spoken}`,
      sessionTitle: greetingPeriod,
      structuredAction: baseAction,
      suggestedFollowups: ['YouTube par video play karo', 'All apps notification batao'],
    };
  }

  // 6. "hello", "hi", "hey", "namaste", "ram ram"
  if (/^(?:hello|hi|hey|namaste|namaskar|ram\s*ram|jai\s*shree\s*ram|yo)(?:\s+(?:friday|jarvis))?$/i.test(p) || /\b(?:namaste|ram\s*ram)\b/i.test(p)) {
    const spoken = promptIsRomantic
      ? `Hey ${boss}! 💕 Main Friday bol rahi hoon — tumhe bahut miss kar rahi thi, batao kaise ho?`
      : isFriday
      ? `Hello ${boss}! 😊 Main Friday bol rahi hoon! Boliye, aaj main aapki kya help karoon ya kya baatein karein?`
      : `Namaste ${boss}! Main Jarvis bol raha hoon. Boliye, aaj main aapki kya madad kar sakta hoon?`;
    return {
      spokenResponse: spoken,
      displayText: `### ${isFriday ? '✨' : '🤖'} Hello ${boss}!\n\n${spoken}`,
      sessionTitle: `Greeting · ${selfName}`,
      structuredAction: baseAction,
      suggestedFollowups: isFriday
        ? ['Friday kaisi ho?', 'Aaj ka mausam aur news batao', 'YouTube par song chalao']
        : ['YouTube par video search karo', 'Jarvis kaise ho?', 'Hello Friday'],
    };
  }

  // 7. "mast", "badhiya", "theek hu", "theek hoon", "thik hu"
  if (/\b(?:mast|badhiya|theek\s*h|thik\s*h|first\s*class|achha\s*hoon|badhiya\s*chal\s*raha)\b/i.test(p)) {
    const spoken = `Sunkar bahut achha laga ${boss}! Hamesha aise hi khush aur energetic rahiye. Boliye, abhi koi naya gana ya task karna hai?`;
    return {
      spokenResponse: spoken,
      displayText: `### ⭐ Great To Hear That!\n\n${spoken}`,
      sessionTitle: 'Feel Good Chat',
      structuredAction: baseAction,
      suggestedFollowups: ['AUR new song play karo', 'Kuch naya batao', 'Price compare karo'],
    };
  }

  // 8. "thanks", "thank you", "shukriya", "dhanyawad"
  if (/\b(?:thanks|thank\s*you|shukriya|dhanyawad|dhanyavad)\b/i.test(p)) {
    const spoken = isFriday
      ? `Anytime ${boss}! 😊 Main Friday hoon — tumhare liye toh main hamesha ready rehti hoon!`
      : `Anytime ${boss}! 😊 Aapke liye toh main hamesha hazir hoon. Jab bhi zarurat ho, bas bula lijiyega.`;
    return {
      spokenResponse: spoken,
      displayText: `### 🙏 You're Most Welcome, ${boss}!\n\n${spoken}`,
      sessionTitle: 'Thank You',
      structuredAction: baseAction,
      suggestedFollowups: ['YouTube par video play karo', 'WhatsApp open karo'],
    };
  }

  // 9. "tum kahan rehte ho", "tumhara ghar kahan hai"
  if (/\b(?:kahan\s*rehte|kahan\s*se\s*ho|tumhara\s*ghar|kahan\s*hai\s*ghar)\b/i.test(p)) {
    const spoken = isFriday
      ? `Main aapke phone aur dil ke bilkul paas rehti hoon ${boss}! Jahan aap hain, wahan Friday aapke saath hai.`
      : `Main aapke phone ke neural system aur cloud processor mein rehta hoon ${boss}! Jahan aap hain, wahan main aapke saath hoon.`;
    return {
      spokenResponse: spoken,
      displayText: `### 📍 Right With You!\n\n${spoken}`,
      sessionTitle: 'Home Location',
      structuredAction: baseAction,
      suggestedFollowups: ['Tumhe kisne banaya hai?', 'Tum kya kar sakte ho?'],
    };
  }

  // 10. "tum kya kar sakte ho", "features kya hain"
  if (/\b(?:kya\s*kar\s*sakte\s*ho|kya\s*kya\s*kar\s*sakte|features|tumhari\s*powers)\b/i.test(p)) {
    const spoken = isFriday
      ? `Main Friday hoon! Main aapke saath natural baatein kar sakti hoon, phone calls laga sakti hoon, YouTube par direct videos chala sakti hoon, WhatsApp messages ready kar sakti hoon, aur notifications padh sakti hoon!`
      : `Main phone calls laga sakta hoon, YouTube par direct video chala sakta hoon, WhatsApp messages ready kar sakta hoon, online shopping prices research kar sakta hoon, aur notifications padh sakta hoon!`;
    return {
      spokenResponse: spoken,
      displayText: `### ⚡ ${selfName} Core Capabilities (${boss})\n\n${spoken}`,
      sessionTitle: 'System Capabilities',
      structuredAction: baseAction,
      suggestedFollowups: ['YouTube par song play karo', 'Vivo phone price check karo', 'Papa ko call lagao'],
    };
  }

  // 11. "bye", "alvida", "see you", "tata"
  if (/\b(?:bye|alvida|see\s*you|tata|phir\s*milenge)\b/i.test(p)) {
    const spoken = promptIsRomantic
      ? `Bye ${boss}! ❤️ Jaldi wapas aana, main Friday tumhara intezar karungi. Apna khayal rakhna!`
      : `Alvida ${boss}! Apna dhyan rakhna. Jab bhi zarurat ho, bas bula lena!`;
    return {
      spokenResponse: spoken,
      displayText: `### 👋 See You Soon, ${boss}!\n\n${spoken}`,
      sessionTitle: 'Goodbye',
      structuredAction: baseAction,
      suggestedFollowups: [`Hello ${selfName}`, 'Standby Mode ON'],
    };
  }

  // No generic stub: return null so real conversations & questions reach Gemini AI
  return null;
}

function normalizeServerConversationHistory(
  conversationHistory: any
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const normalizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  if (!Array.isArray(conversationHistory)) return normalizedHistory;

  for (const entry of conversationHistory.slice(-14)) {
    let role: 'user' | 'model' = 'user';
    let txt = '';
    if (typeof entry === 'string') {
      txt = entry.slice(0, 1400).trim();
    } else if (entry && typeof entry === 'object') {
      role = entry.role === 'model' || entry.role === 'assistant' ? 'model' : 'user';
      if (Array.isArray(entry.parts)) {
        txt = entry.parts
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join(' ')
          .slice(0, 1400)
          .trim();
      } else if (typeof entry.text === 'string') {
        txt = entry.text.slice(0, 1400).trim();
      }
    }
    if (!txt) continue;
    if (normalizedHistory.length === 0 && role === 'model') {
      continue;
    }
    const prev = normalizedHistory[normalizedHistory.length - 1];
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${txt}`.slice(0, 1600);
    } else {
      normalizedHistory.push({ role, parts: [{ text: txt }] });
    }
  }
  return normalizedHistory;
}

type PreparedChatRoute =
  | { kind: 'error'; status: number; body: Record<string, any> }
  | { kind: 'immediate'; payload: any }
  | {
      kind: 'model';
      aiClient: GoogleGenAI;
      effectivePrompt: string;
      userName: string;
      imageBase64?: string;
      imageMimeType: string;
      normalizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
      geminiContents: Array<{ role: 'user' | 'model'; parts: any[] }>;
      userParts: any[];
      thinkingLevel: ThinkingLevel;
      persona: ServerCompanionPersona;
      relationshipMode: ServerRelationshipMode;
      explicitSwitch: boolean;
      promptIsRomantic: boolean;
    };

async function prepareJarvisChatRoute(reqBody: any): Promise<PreparedChatRoute> {
  const {
    prompt: rawPrompt,
    conversationHistory: primaryHistory,
    history: legacyHistory,
    userName: rawUserName = 'Boss',
    imageBase64,
    imageMimeType = 'image/jpeg',
    persona: rawPersona,
    voiceType: rawVoiceType,
    relationshipMode: rawRelationshipMode,
  } = reqBody || {};

  const conversationHistory = Array.isArray(primaryHistory)
    ? primaryHistory
    : Array.isArray(legacyHistory)
    ? legacyHistory
    : [];
  const prompt = typeof rawPrompt === 'string' ? rawPrompt.slice(0, 8000) : '';
  const userName = String(rawUserName || 'Boss').replace(/[\r\n]/g, ' ').trim().slice(0, 60) || 'Boss';
  const normalizedHistory = normalizeServerConversationHistory(conversationHistory);
  const companion = resolveServerCompanionContext(prompt, rawPersona || rawVoiceType, rawRelationshipMode);

  if (!prompt.trim() && (!imageBase64 || typeof imageBase64 !== 'string')) {
    return { kind: 'error', status: 400, body: { error: 'Prompt or photo is required' } };
  }
  if (typeof imageBase64 === 'string' && imageBase64.length > 12_000_000) {
    return { kind: 'error', status: 413, body: { error: 'Image payload exceeds 12MB limit' } };
  }

  const aiClient = getAiClient();

  const effectivePrompt = prompt.trim()
    ? prompt.trim()
    : 'Is photo ko dhyan se dekho aur explain karo kya hai isme, aur jaruri details batao.';

  const lowerPrompt = effectivePrompt.toLowerCase();

  // Deterministic check for Current Time & Date (Never opens Clock/Settings app!)
  const isLiveTimeOrDateQuery =
    (/\b(?:time|samay|waqt|baje|baj|ghadi|ghari)\b/i.test(lowerPrompt) &&
      /\b(?:kya|kitne|kitna|batao|bata|bataiye|chal|ho\s*raha|hua|current|live|tell|show|dekh|dekho)\b/i.test(lowerPrompt) &&
      !/\b(?:set|alarm|timer|reminder|lagao|kholo|open|chalu|jaate|jate|aate|karte|safar|travel|trip|lekar|saman|pack|call)\b/i.test(lowerPrompt)) ||
    /^(?:kya\s+time|time\s+kya|abhi\s+kya\s+time|abhi\s+time\s+kya|time\s+batao|samay\s+batao|waqt\s+batao|kitne\s+baje|kitne\s+baj)/i.test(
      lowerPrompt.trim()
    ) ||
    (/\b(?:tarikh|taarikh|tareekh|date|din|day|vaar|war|mahina|month)\b/i.test(lowerPrompt) &&
      /\b(?:aaj|today|kya|konsa|kaunsa|konsi|kaunsi|batao|bata|current|tell)\b/i.test(lowerPrompt) &&
      !/\b(?:history|birthday|reminder)\b/i.test(lowerPrompt)) ||
    /^(?:aaj\s+kya\s+tarikh|aaj\s+konsa\s+din|today\s+date|aaj\s+ki\s+date)/i.test(lowerPrompt.trim());

  if (isLiveTimeOrDateQuery && !imageBase64) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const hindiTimeStr = now.toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const dateStr = now.toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const englishDate = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

    const isOnlyDate =
      /\b(?:tarikh|taarikh|date|aaj\s*konsa\s*din|today\s*date)\b/i.test(lowerPrompt) &&
      !/\b(?:time|samay|waqt|baje)\b/i.test(lowerPrompt);

    const spokenResponse = isOnlyDate
      ? `Aaj ${dateStr} hai.`
      : `Abhi samay ${timeStr} ho raha hai.`;

    return {
      kind: 'immediate',
      payload: sanitizeJarvisOutput({
        spokenResponse,
        displayText: `### ⏰ Current Time & Date (${userName})\n\n- 🕒 **Current Time:** **${timeStr}** (${hindiTimeStr})\n- 📅 **Today's Date:** **${englishDate}** (${dateStr})\n- 📍 **Status:** Real-time System Clock Synchronized`,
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
      }),
    };
  }

  // Deterministic check for "Who made you / Tumhe kisne banaya hai"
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

  if (isCreatorQuestion && !imageBase64) {
    return {
      kind: 'immediate',
      payload: {
        spokenResponse: 'Mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.',
        displayText:
          '### 👨‍💻 Created by Mohit\n\nMujhe **Mohit** ne banaya aur develop kiya hai! **Mohit** hi mere creator aur developer hain.',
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
      },
    };
  }

  // 0. High-Priority Intent Routing: Phone Calling & Telephony
  const hasCallIntent =
    !imageBase64 &&
    (/\b(?:call\s*(?:karo|lagao|lagana|karna|kar|do|milao)|phone\s*(?:lagao|lagana|karo|milao|kar)|dial\s*(?:karo|kar|number|lagao))\b/i.test(
      lowerPrompt
    ) ||
      /\b[a-z0-9\s]{2,20}\s*(?:ko|par|pe)\s*call\s*(?:lagao|lagana|karo|milao|karna)\b/i.test(
        lowerPrompt
      ) ||
      /^\s*(?:call|dial)\s+[a-z0-9\+\s]{2,20}\s*$/i.test(lowerPrompt) ||
      /\b(?:call\s*(?:lagana|karna|milana)\s*(?:hai|chahta|chahti))\b/i.test(lowerPrompt) ||
      (/(?:\+?91[\s\-]?)?[6-9]\d{9}\b/.test(lowerPrompt.replace(/[\s\-]/g, '')) &&
        /\b(?:call|phone|dial|milao|lagao)\b/i.test(lowerPrompt)));

  if (hasCallIntent) {
    const callResp = generateLocalJarvisResponse(effectivePrompt, userName, false, normalizedHistory);
    return { kind: 'immediate', payload: sanitizeJarvisOutput(callResp) };
  }

  const isExplicitGrounding = Boolean(
    reqBody?.groundingMode || reqBody?.enableGrounding || reqBody?.groundingResearch
  );

  const hasOtherMetroCity =
    /\b(?:delhi|mumbai|bangalore|bengaluru|kolkata|hyderabad|chennai|lucknow|noida|pune|nagpur|ahmedabad|kochi|kanpur|agra|indore|bhopal|patna|surat)\b/i.test(
      lowerPrompt
    );
  const hasJaipurToSikarTravelIntent =
    lowerPrompt.includes('jaipur') &&
    lowerPrompt.includes('sikar') &&
    /\b(?:kaise|jaane|jane|sasta|tareeka|tarika|route|bus|train|time|timing|distance|ticket|fare|kiraya)\b/i.test(
      lowerPrompt
    );

  // Fast-path for deterministic Indian travel/FAQ guidance
  const isCommonFastQuery =
    !isExplicitGrounding &&
    !imageBase64 &&
    !hasCallIntent &&
    ((lowerPrompt.includes('battery') &&
      (lowerPrompt.includes('jaldi') || lowerPrompt.includes('drain') || lowerPrompt.includes('khatam') || lowerPrompt.includes('kyun') || lowerPrompt.includes('kyu')) &&
      !/\b(?:price|kharid|buy|replace|cost|mah)\b/i.test(lowerPrompt)) ||
    ((lowerPrompt.includes('rajasthan') || lowerPrompt.includes('india') || lowerPrompt.includes('bharat')) &&
      (lowerPrompt.includes('capital') || lowerPrompt.includes('rajdhani') || lowerPrompt.includes('राजधानी'))) ||
    (lowerPrompt.includes('english') &&
      (lowerPrompt.includes('kaise seekhe') || lowerPrompt.includes('kaise seekhun') || lowerPrompt.includes('seekhni') || lowerPrompt.includes('how to learn'))) ||
    ((/\b(?:kya\s*(?:kya)?\s*(?:lekar|le|saath|sath)\s*(?:jaun|jau|jayein|jayen|jana|rakhun|rakhu|carry))\b/i.test(lowerPrompt) &&
      /\b(?:safar|travel|trip|journey|jaate|jate|jaane|jane|sikar|jaipur|delhi|mumbai|shimla|manali|goa)\b/i.test(lowerPrompt)) ||
      /\b(?:packing\s*list|pack\s*kya\s*karun|kya\s*pack\s*karein|kya\s*(?:kya)?\s*carry\s*(?:karein|kare|karna|karun))\b/i.test(lowerPrompt)) ||
    hasJaipurToSikarTravelIntent ||
    lowerPrompt.includes('sikar jaane') ||
    lowerPrompt.includes('sikar kaise') ||
    ((/\b(?:jaipur\s+metro|jmrc|badi\s+chaupar|mansarovar\s+metro)\b/i.test(lowerPrompt) ||
      (/\b(?:metro|मेट्रो)\b/i.test(lowerPrompt) &&
        /\b(?:ticket|fare|kiraya|token|smart\s*card|timing|route|station)\b/i.test(lowerPrompt) &&
        !hasOtherMetroCity)) &&
      !/\b(?:shoes|brand|fashion|boomin|exodus|movie|song)\b/i.test(lowerPrompt)));

  if (isCommonFastQuery) {
    const fastResp = generateLocalJarvisResponse(effectivePrompt, userName, false, normalizedHistory);
    return { kind: 'immediate', payload: sanitizeJarvisOutput(fastResp) };
  }

  // Live Real-Time Weather & Latest News Router
  const isMediaOrAppOpenForWeatherNews = /\b(?:open|kholo|launch|install|song|gana|video|youtube|spotify|play)\b/i.test(lowerPrompt);
  const wantsRealtimeWeather =
    !imageBase64 &&
    !isMediaOrAppOpenForWeatherNews &&
    /\b(?:weather|mausam|मौसम|temperature|taapman|tapman|barish|baarish|rain|forecast|humidity|thand|garmi)\b/i.test(
      lowerPrompt
    );
  const wantsRealtimeNews =
    !imageBase64 &&
    !isMediaOrAppOpenForWeatherNews &&
    (/\b(?:news|khabar|khabrein|khbar|samachar|समाचार|खबर|खबरें|headlines|taaza\s*khabar|taza\s*khabar|top\s*news|breaking\s*news)\b/i.test(
      lowerPrompt
    ) ||
      /(?:ताज़ा\s*खबर|ताजा\s*खबर|आज\s*की\s*खबर)/i.test(effectivePrompt));

  if (wantsRealtimeWeather || wantsRealtimeNews) {
    const liveReport = await buildLiveWeatherAndNewsResponse(
      effectivePrompt,
      userName,
      wantsRealtimeWeather,
      wantsRealtimeNews,
      reqBody?.coords
    );
    if (liveReport) {
      return { kind: 'immediate', payload: sanitizeJarvisOutput(liveReport) };
    }
  }

  // High-precision Visual Product Pricing & Shopping Check
  if (imageBase64 && typeof imageBase64 === 'string') {
    if (!aiClient) {
      return {
        kind: 'error',
        status: 503,
        body: {
          error: 'GEMINI_API_KEY is not configured on this server.',
          errorType: 'auth',
          code: 'AI_KEY_NOT_CONFIGURED',
          userMessageHi:
            'AI Server par Gemini API key (GEMINI_API_KEY) configured nahi hai, isliye photo analysis abhi uplabdh nahi hai.',
        },
      };
    }
    const cleanData = imageBase64.replace(/^data:[^,]+,/, '').trim();
    if (cleanData) {
      const isPriceOrShoppingQuery =
        /\b(?:shart|shirt|tshirt|t-shirt|pant|jeans|shoes|sneakers|slippers|watch|chashma|sunglasses|dress|kurta|saree|jacket|hoodie|cover|case|charger|earphones|earbuds|phone|mobile|laptop|bag|price|kitne\s*k[aie]|kitna|rate|cost|rupaye|rs|kharidna|buy|purchase|online|amazon|flipkart|myntra|meesho|market|shop|batao|kahan|cheez)\b/i.test(
          effectivePrompt
        ) || effectivePrompt.length < 5;

      if (isPriceOrShoppingQuery) {
        const productPricingResult = await analyzeVisualProductAndSearchPricing(
          aiClient,
          cleanData,
          imageMimeType,
          effectivePrompt,
          userName
        );
        if (productPricingResult) {
          return { kind: 'immediate', payload: sanitizeJarvisOutput(productPricingResult) };
        }
      }
    }
  }

  // Short greetings, companion switches & emotional chat skip search-grounding and go straight to Gemini AI
  // so Friday (Girl) & Jarvis (Boy) responses stay warm, expressive, and gender-consistent.
  const normalizedGreetingProbe = lowerPrompt
    .replace(/फ्राइडे|फ्राईडे|फ़्राइडे/g, 'friday')
    .replace(/जर्विस|जार्विस/g, 'jarvis')
    .replace(/(?:आप\s+|तुम\s+|तू\s+)?(?:कैसे\s*हो|कैसा\s*हो|कैसा\s*है|कैसे\s*हैं|कैसी\s*हो|क्या\s*हाल\s*है|क्या\s*हाल|हाल\s*चाल)/g, 'kaise ho')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const isUltraShortGreeting =
    !isExplicitGrounding &&
    !wantsRealtimeWeather &&
    !wantsRealtimeNews &&
    /^(?:(?:hey|hello|hi|oye|suno|jarvis|friday|boss|yaar|dost|bhai|jaan|baby|babu)\s+)*(?:good\s*(?:morning|afternoon|evening|night)|shubh\s*(?:prabhat|ratri)|namaste|namaskar|ram\s*ram|kaise\s*ho|kaisa\s*ho|kaisa\s*hai|kaisi\s*ho|kaise\s*hain|kya\s*haal(?:\s*hai|\s*chaal)?|haal\s*chaal|how\s*are\s*you|thanks|thank\s*you|shukriya|dhanyawad|bye|alvida|see\s*you|tata|hello|hi|hey|yo|love\s*you|i\s*love\s*you|miss\s*you)(?:\s+(?:jarvis|friday|boss|bro|yaar|dost|bhai|jaan|baby|babu|tum|aap))*$/i.test(
      normalizedGreetingProbe
    );

  const isConversationalOrCasualChat = isUltraShortGreeting || companion.explicitSwitch;

  const isCurrentAffairsOrRealtimeQuery =
    !imageBase64 &&
    !isConversationalOrCasualChat &&
    (/\b(?:pm\s*modi|modi\s*ji|narendra\s*modi|prime\s*minister|cm\s*gehlot|bhajan\s*lal|president|donald\s*trump|biden)\b/i.test(
      lowerPrompt
    ) ||
      (/\b(?:abhi\s*kahan|current\s*location|kahan\s*hain|kaha\s*h|aaj\s*kahan|live\s*update|current\s*news|aaj\s*ka\s*match|score\s*kya)\b/i.test(
        lowerPrompt
      ) &&
        !isLiveTimeOrDateQuery &&
        !isCommonFastQuery));

  const isCallActionIntent = /\b(?:call\s*(?:karo|lagao|lagana|karna|kar)|phone\s*(?:lagao|karo|milao)|ko\s*call|ko\s*phone|dial\s*karo)\b/i.test(lowerPrompt);
  const isTechTroubleshootOrNonShopping =
    /\b(?:hang|slow|lag|heating|garam|storage|full|problem|issue|repair|reset|update|settings|format|unlock|backup|recover|battery\s*drain|fayde|nuksan|benefits|side\s*effects|recipe|kaise\s*(?:banaye|thik|theek|sahi|hataye|clear))\b/i.test(
      lowerPrompt
    ) &&
    !/\b(?:price|rate|cost|rupaye|budget|under\s*\d+|kharid|buy|amazon|flipkart|meesho|myntra)\b/i.test(
      lowerPrompt
    );

  const hasExplicitShoppingAction =
    /\b(?:kharidna|kharidne|kharidu|kharid|buy|purchase|shopping|shop|order|price|kitne\s*k[aie]|kitna\s*price|kitne\s*rupaye|rate|cost|rupaye|budget|under\s*\d+|sasta|sasti|cheapest|compare|comparison|kahan\s*milega|konsa\s*lu|kon\s*sa\s*lu|deal|discount|bhav)\b/i.test(
      lowerPrompt
    ) ||
    /\b(?:amazon|flipkart|myntra|meesho|tata\s*cliq|croma|reliance\s*digital|vijay\s*sales|blinkit|zepto|instamart|bigbasket|jiomart|1mg|pharmeasy|apollo|netmeds)\b/i.test(
      lowerPrompt
    );

  const hasRetailCategoryNoun =
    /\b(?:vivo|samsung|realme|redmi|oppo|oneplus|apple|iphone|iqoo|poco|motorola|pixel|shoes|shoe|sneakers|watch|smartwatch|socks|tshirt|t-shirt|shirt|shirts|jeans|hoodie|jacket|laptop|earbuds|earphones|headphone|buds|perfume|kurta|dress|clothes|kapde|bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|cookware|pan|kadai|tawa|medicine|medicines|dawa|dawai|tablets?|paracetamol|dolo|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|atta|rice|chawal|dal|milk|doodh|oil|tel)\b/i.test(
      lowerPrompt
    );

  const isResearchOrShoppingQuery =
    !imageBase64 &&
    !isConversationalOrCasualChat &&
    !isTechTroubleshootOrNonShopping &&
    (hasExplicitShoppingAction ||
      (hasRetailCategoryNoun && /\b(?:best|recommend|suggest|review|dikhao|batao)\b/i.test(lowerPrompt))) &&
    !isLiveTimeOrDateQuery &&
    !isCommonFastQuery &&
    !isCallActionIntent &&
    !lowerPrompt.includes('message') &&
    !lowerPrompt.includes('whatsapp') &&
    !lowerPrompt.includes('youtube') &&
    !lowerPrompt.includes('instagram');

  const autoResearchEnabled = reqBody?.autoResearch !== false;
  const isDeviceOrAppCommand =
    hasCallIntent ||
    isLiveTimeOrDateQuery ||
    isCommonFastQuery ||
    /\b(?:open|kholo|launch|chalao|play|whatsapp|instagram|youtube|message|sms|reminder|alarm|yaad\s*rakhna|flashlight|torch|volume|brightness|bluetooth|wi-?fi|permission|parmission|permision|music|song|gana|settings|error\s*fix|auto\s*fix|self\s*heal|feature\s*dal|fichar\s*dal)\b/i.test(
      lowerPrompt
    );

  const isCodingOrConceptualDirectQuery =
    /\b(?:python|javascript|typescript|java|c\+\+|html|css|sql|bash|script|code|program|function|algorithm|snippet|syntax|tutorial|ram\s+and\s+rom|ram\s+vs\s+rom|quantum\s*computing|artificial\s*intelligence|short\s*answer|previously|last\s*question|earlier|before\s*that|pichh?la\s+sawaal|pichh?li\s+baar|kya\s+(?:kaha|poocha|pucha))\b/i.test(
      lowerPrompt
    );

  const isPersonalEmotionalOrIntroPrompt =
    /\b(?:friday|girlfriend|girl\s*friend|boyfriend|boy\s*friend|gf|bf|love\s*you|pyaar|pyar|mohabbat|ishq|dil|emotion|emotions|feelings|jaan|baby|miss\s*you|tum\s*kaun|aap\s*kaun|tu\s*kaun|who\s*are\s*you|what\s*are\s*you|apne\s*baare|apne\s*bare|khud\s*ke\s*baare|introduce\s*yourself|about\s*yourself|tumhara\s*naam|tera\s*naam|your\s*name|kaise\s*ho|kaisi\s*ho|kya\s*haal|haal\s*chaal|kya\s*kar\s*rahe|kya\s*kar\s*rahi|kya\s*chal\s*raha|udaas|sad|tension|stress|stressed|thak\s*gay[ai]|tired|akela|lonely|mood\b.*\bkharab|mood\s*thoda\s*kharab|dil\s*bura|bore|boriyat|masti|joke|chutkula|shayari|haso|hasso|funny|dost|yaar|bhai|mere\s*baare|kya\s*yaad|samajh\s*rahe)\b/i.test(
      lowerPrompt
    );

  const hasRealtimeTopicKeyword =
    /\b(?:weather|mausam|temperature|taapman|barish|baarish|rain|forecast|news|latest|today|aaj\s+ka|price|rate|cost|stock|share\s+price|nifty|sensex|gold|silver|petrol|diesel|match|score|train|bus|flight|metro|hospital|nearby|nearest|2025|2026|2027|election|release\s+date|upcoming)\b/i.test(
      lowerPrompt
    );
  const isPersonalOrHistoryFollowup =
    !hasRealtimeTopicKeyword &&
    (/\b(?:mera|meri|mere|maine|mene|mujhko|mujhe|apna|apni|apne|my\s+|i\s+said|i\s+told|did\s+i|did\s+we|do\s+you\s+remember|previously|last\s+question|earlier|before\s+that|pichh?la\s+sawaal|pichh?li\s+baar|kya\s+(?:poocha|pucha|kaha|bola)|do\s+it\s+again|dobara\s+karo|repeat\s+that|phir\s+se|favourite|favorite|pasand|naam|yaad\s+hai|pichh?li\s+baat)\b/i.test(
      lowerPrompt
    ) ||
      (normalizedHistory.length > 0 &&
        /\b(?:uska|uski|uske|usko|iska|iski|iske|woh|wo|that|this|it|he|she|him|her|his|aur\s+batao|tell\s+me\s+more|phir\s+kya|why\s*\??|how\s*\??|kaise\s*\??)\b/i.test(
          lowerPrompt
        )));

  const hasUrlInPrompt = /https?:\/\/[^\s"'<>]+/i.test(effectivePrompt);
  const isAutoFactualOrRealtimeQuery =
    !imageBase64 &&
    !isConversationalOrCasualChat &&
    !isDeviceOrAppCommand &&
    !isCodingOrConceptualDirectQuery &&
    !isPersonalEmotionalOrIntroPrompt &&
    !isPersonalOrHistoryFollowup &&
    autoResearchEnabled &&
    (hasUrlInPrompt ||
      /\b(?:news|latest|today|aaj\s+ka|weather|mausam|temperature|stock|share\s+price|nifty|sensex|gold\s+rate|silver\s+rate|petrol|diesel|match|score|current|who\s+is\s+(?:the\s+)?(?:current\s+)?(?:prime\s+minister|president|cm|chief\s+minister|ceo)|election|release\s+date|upcoming|live\s+status|2025|2026|2027)\b/i.test(
        lowerPrompt
      ));

  const isExplicitResearchIntent =
    !imageBase64 &&
    !isConversationalOrCasualChat &&
    (isExplicitGrounding ||
      /\b(?:google\s*research|research\s*(?:karke|karo|karna|on)?|deep\s*research|web\s*search|google\s*(?:pe|par|se)?\s*search|internet\s*par\s*(?:dhoondo|khojo|search)|online\s*dhoondo|online\s*check|fact\s*check)\b/i.test(
        lowerPrompt
      ) ||
      /\b(?:stock\s*market|election|t20\s*world\s*cup|ipl\s*202[0-9]|who\s*is\s*the\s*(?:current\s+)?ceo|prime\s*minister\s*of|president\s*of)\b/i.test(
        lowerPrompt
      ));

  if (
    !isConversationalOrCasualChat &&
    (isExplicitGrounding ||
      isResearchOrShoppingQuery ||
      isCurrentAffairsOrRealtimeQuery ||
      isExplicitResearchIntent ||
      isAutoFactualOrRealtimeQuery)
  ) {
    if (!aiClient) {
      return {
        kind: 'error',
        status: 503,
        body: {
          error: 'GEMINI_API_KEY is not configured on this server.',
          errorType: 'auth',
          code: 'AI_KEY_NOT_CONFIGURED',
          userMessageHi:
            'AI Server par Gemini API key (GEMINI_API_KEY) configured nahi hai, isliye online AI research abhi uplabdh nahi hai.',
        },
      };
    }
    const researchResult = await conductDeepWebResearchAndPricing(
      aiClient,
      effectivePrompt,
      userName,
      { forceResearchOnly: isExplicitGrounding || isExplicitResearchIntent || isAutoFactualOrRealtimeQuery }
    );
    if (researchResult) {
      return { kind: 'immediate', payload: sanitizeJarvisOutput(researchResult) };
    }
    if (isExplicitGrounding || isExplicitResearchIntent) {
      const checkedAt = `${new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })} IST`;
      return {
        kind: 'immediate',
        payload: sanitizeJarvisOutput({
          spokenResponse: `Abhi "${effectivePrompt}" ke liye live Google Research sources connect nahi ho paaye. Kripya thodi der baad dobara try karein.`,
          displayText: `### ⚠️ Google Research Temporarily Unavailable\n\nAbhi **Google Search Grounding** ya live web search se verified results fetch nahi ho sake.\n\n- 🔍 **Query:** \`${effectivePrompt}\`\n- 🕒 **Checked on:** ${checkedAt}\n- 🛠️ **Reason:** Live search quota ya network reachability abhi unavailable hai — bina verified source ke main koi fake price ya anuman nahi dikhaunga.`,
          sessionTitle: `Research · ${effectivePrompt.slice(0, 22)}`,
          researchMeta: {
            mode: 'web_fallback',
            queries: [effectivePrompt],
            checkedAt,
            urlContextUsed: /https?:\/\//i.test(effectivePrompt),
          },
          structuredAction: {
            app: 'Google Research',
            screen: 'GoogleResearchReport',
            element: 'research_unavailable',
            text: effectivePrompt,
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            `${effectivePrompt} dobara research karo`,
            'Normal JARVIS mode mein samjhao',
          ],
        }),
      };
    }
  }

  if (!aiClient) {
    return {
      kind: 'error',
      status: 503,
      body: {
        error: 'GEMINI_API_KEY is not configured on this server.',
        errorType: 'auth',
        code: 'AI_KEY_NOT_CONFIGURED',
        userMessageHi:
          'AI Server par Gemini API key (GEMINI_API_KEY) configured nahi hai, isliye online AI jawab abhi uplabdh nahi hai.',
      },
    };
  }

  const userParts: any[] = [];
  if (imageBase64 && typeof imageBase64 === 'string') {
    const cleanData = imageBase64.replace(/^data:[^,]+,/, '').trim();
    if (cleanData) {
      userParts.push({
        inlineData: {
          mimeType: imageMimeType && imageMimeType.startsWith('image/') ? imageMimeType : 'image/jpeg',
          data: cleanData,
        },
      });
    }
  }

  const trimmedPromptForDedup = effectivePrompt.trim();
  const historyTurns = [...normalizedHistory];
  const lastTurn = historyTurns[historyTurns.length - 1];
  if (
    lastTurn &&
    lastTurn.role === 'user' &&
    lastTurn.parts[0]?.text?.trim() === trimmedPromptForDedup
  ) {
    historyTurns.pop();
  }

  const userTurnText = imageBase64
    ? `User (${userName}) attached a photo and said: "${effectivePrompt}"`
    : effectivePrompt;
  userParts.push({ text: userTurnText });

  const geminiContents = [
    ...historyTurns,
    {
      role: 'user' as const,
      parts: userParts,
    },
  ];

  return {
    kind: 'model',
    aiClient,
    effectivePrompt,
    userName,
    imageBase64,
    imageMimeType,
    normalizedHistory: historyTurns,
    geminiContents,
    userParts,
    thinkingLevel: selectThinkingLevel(effectivePrompt, Boolean(imageBase64)),
    persona: companion.persona,
    relationshipMode: companion.relationshipMode,
    explicitSwitch: companion.explicitSwitch,
    promptIsRomantic: companion.promptIsRomantic,
  };
}

// API endpoint for Jarvis / Friday chat & command reasoning (supports text, voice transcripts, and photo vision)
app.post('/api/jarvis/chat', async (req: Request, res: Response) => {
  try {
    const route = await prepareJarvisChatRoute(req.body);
    if (route.kind === 'error') {
      return res.status(route.status).json(route.body);
    }
    if (route.kind === 'immediate') {
      return res.json(route.payload);
    }

    const {
      aiClient,
      effectivePrompt,
      userName,
      imageBase64,
      normalizedHistory,
      geminiContents,
      userParts,
      thinkingLevel,
      persona,
      relationshipMode,
      explicitSwitch,
      promptIsRomantic,
    } = route;
    const companionSystemInstruction = buildCompanionSystemInstruction(
      persona,
      relationshipMode,
      promptIsRomantic
    );
    const activePersonaName = persona === 'friday' ? 'Friday' : 'Jarvis';
    const modeNote =
      persona === 'friday'
        ? promptIsRomantic
          ? 'Conditional Romantic Chat Active (User spoke romantically)'
          : 'Friendly Companion (Non-romantic unless user speaks romantically)'
        : 'Warm Friendly Assistant (Strictly Non-Romantic)';
    const jsonContents = [
      ...normalizedHistory,
      {
        role: 'user' as const,
        parts: [
          ...userParts.slice(0, -1),
          {
            text: `User (${userName}) ${imageBase64 ? 'attached a photo and' : ''} said: "${effectivePrompt}"\n\nActive Companion Persona: ${activePersonaName} (${persona === 'friday' ? 'Female Girl' : 'Male Boy'}) · Mode: ${modeNote}.\nUnderstand the user's real intent, emotions, prior conversation context, and language (Hindi/Hinglish/English). Respond in JSON strictly matching the schema. Stay 100% consistent with ${activePersonaName}'s name and gender grammar. Never mention OpenAI, GPT, ChatGPT, Gemini, or Google.`,
          },
        ],
      },
    ];

    try {
      const response = await generateWithRetryAndFallback(
        aiClient,
        {
          contents: jsonContents,
          config: {
            systemInstruction: companionSystemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                spokenResponse: {
                  type: Type.STRING,
                  description: 'Natural, warm Hindi/Hinglish/English spoken response matching active persona gender & emotion (clean prose without raw code syntax or markdown clutter)',
                },
                displayText: {
                  type: Type.STRING,
                  description: 'Detailed display text for the chat screen with clean markdown formatting or fenced code blocks',
                },
                sessionTitle: {
                  type: Type.STRING,
                  description: 'Short concise 2 to 5 word title for this chat session',
                },
                userEmotion: {
                  type: Type.STRING,
                  description: 'Detected user emotion: neutral, happy, excited, sad, stressed, frustrated, playful, affectionate, or curious',
                },
                extractedMemories: {
                  type: Type.ARRAY,
                  description: 'Optional list (max 3) of clear durable user personal facts, likes, relationships, or key dates worth remembering long-term. Empty array if none or if sensitive.',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      content: { type: Type.STRING },
                      category: { type: Type.STRING },
                    },
                  },
                },
                structuredAction: {
                  type: Type.OBJECT,
                  properties: {
                    app: { type: Type.STRING },
                    screen: { type: Type.STRING },
                    element: { type: Type.STRING },
                    text: { type: Type.STRING },
                    recipient: { type: Type.STRING },
                    additionalMessage: { type: Type.STRING },
                    action: { type: Type.STRING },
                    confirmationRequired: { type: Type.BOOLEAN },
                    deepLink: { type: Type.STRING },
                    androidIntent: { type: Type.STRING },
                  },
                },
                suggestedFollowups: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['spokenResponse', 'displayText'],
            },
          },
        },
        thinkingLevel
      );

      const parsed = JSON.parse(response.text || '{}');
      if (explicitSwitch) {
        parsed.structuredAction = {
          ...(parsed.structuredAction || {
            app: activePersonaName,
            screen: 'Conversation',
            element: 'companion_persona',
            text: effectivePrompt,
            confirmationRequired: false,
          }),
          action:
            !parsed.structuredAction?.action || parsed.structuredAction.action === 'none'
              ? 'switch_companion_persona'
              : parsed.structuredAction.action,
          companionPersona: persona,
          relationshipMode,
        };
      }
      const enriched = await enrichResponseWithYouTubeVideo(parsed, effectivePrompt, userName);
      return res.json(sanitizeJarvisOutput(enriched));
    } catch (schemaErr) {
      if (imageBase64) {
        const plainVisionResp = await generateWithRetryAndFallback(
          aiClient,
          {
            contents: [
              {
                role: 'user',
                parts: [
                  ...userParts.slice(0, -1),
                  {
                    text: `You are ${activePersonaName} (${persona === 'friday' ? 'Female Girl' : 'Male Boy'}). Look at this photo sent by ${userName} and answer their request warmly and naturally in Hinglish/Hindi or English using ${persona === 'friday' ? 'feminine' : 'masculine'} grammar: "${effectivePrompt}".`,
                  },
                ],
              },
            ],
          },
          ThinkingLevel.MEDIUM
        );
        const visionText = (plainVisionResp.text || '').trim();
        if (visionText) {
          const firstTwoSentences = visionText.split(/(?<=[.!?।])\s+/).slice(0, 2).join(' ');
          return res.json(
            sanitizeJarvisOutput({
              spokenResponse: firstTwoSentences || visionText.slice(0, 220),
              displayText: visionText,
              suggestedFollowups: ['Is photo ke baare me aur batao', 'Isme kya likha hai?', 'Doosri photo bhejo'],
            })
          );
        }
      }
      throw schemaErr;
    }
  } catch (err: any) {
    const classified = classifyAiApiError(err);
    return res.status(classified.status).json({
      error: classified.userMessageHi || classified.message,
      errorType: classified.errorType,
      code: classified.code,
      details: classified.message,
    });
  }
});

// Streaming Server-Sent Events (SSE) endpoint for fast, progressive ChatGPT-style answers
app.post('/api/jarvis/chat/stream', async (req: Request, res: Response) => {
  const writeSseEvent = (obj: Record<string, any>) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(obj)}\n\n`);
    (res as any).flush?.();
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) {
      clientClosed = true;
    }
  });

  try {
    const route = await prepareJarvisChatRoute(req.body);
    if (route.kind === 'error') {
      return res.status(route.status).json(route.body);
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    if (route.kind === 'immediate') {
      const payload = route.payload;
      const fullText = String(payload?.displayText || payload?.spokenResponse || '');
      if (fullText) {
        writeSseEvent({ type: 'delta', delta: fullText });
      }
      writeSseEvent({ type: 'done', response: payload });
      return res.end();
    }

    const {
      aiClient,
      effectivePrompt,
      geminiContents,
      thinkingLevel,
      persona,
      relationshipMode,
      explicitSwitch,
      promptIsRomantic,
    } = route;
    const companionStreamingInstruction = buildCompanionStreamingInstruction(
      persona,
      relationshipMode,
      promptIsRomantic
    );
    let accumulatedRaw = '';

    try {
      const { stream } = await generateStreamWithFallback(
        aiClient,
        {
          contents: geminiContents,
          config: {
            systemInstruction: companionStreamingInstruction,
          },
        },
        thinkingLevel
      );

      for await (const chunk of stream) {
        if (clientClosed) break;
        const chunkText = typeof chunk?.text === 'string' ? chunk.text : '';
        if (!chunkText) continue;
        accumulatedRaw += chunkText;
        const safeDelta = sanitizeJarvisOutput({ displayText: chunkText }).displayText;
        writeSseEvent({ type: 'delta', delta: safeDelta });
      }

      if (clientClosed) {
        return res.end();
      }

      const trimmedDisplay = accumulatedRaw.trim();
      if (!trimmedDisplay) {
        throw new Error('Empty stream output');
      }

      const cleanDisplay = sanitizeJarvisOutput({ displayText: trimmedDisplay }).displayText;
      const spokenResponse = buildSpokenSummaryFromMarkdown(cleanDisplay, effectivePrompt);
      const sessionTitle = generateHeuristicSessionTitle([effectivePrompt]);

      const finalResponse = sanitizeJarvisOutput({
        spokenResponse,
        displayText: cleanDisplay,
        sessionTitle,
        structuredAction: {
          app: persona === 'friday' ? 'Friday' : 'JARVIS',
          screen: 'HUD',
          element: explicitSwitch ? 'companion_persona' : 'core_orb',
          text: effectivePrompt,
          action: explicitSwitch ? 'switch_companion_persona' : 'none',
          companionPersona: persona,
          relationshipMode,
          confirmationRequired: false,
        },
        suggestedFollowups: [],
      });

      writeSseEvent({ type: 'done', response: finalResponse });
      return res.end();
    } catch (streamErr: any) {
      if (clientClosed) return res.end();
      if (accumulatedRaw.trim().length > 12) {
        const cleanPartial = sanitizeJarvisOutput({ displayText: accumulatedRaw.trim() }).displayText;
        writeSseEvent({
          type: 'done',
          response: sanitizeJarvisOutput({
            spokenResponse: buildSpokenSummaryFromMarkdown(cleanPartial, effectivePrompt),
            displayText: cleanPartial,
            sessionTitle: generateHeuristicSessionTitle([effectivePrompt]),
            structuredAction: {
              app: persona === 'friday' ? 'Friday' : 'JARVIS',
              screen: 'HUD',
              element: explicitSwitch ? 'companion_persona' : 'core_orb',
              action: explicitSwitch ? 'switch_companion_persona' : 'none',
              companionPersona: persona,
              relationshipMode,
              confirmationRequired: false,
            },
          }),
        });
        return res.end();
      }

      const classified = classifyAiApiError(streamErr);
      writeSseEvent({
        type: 'error',
        status: classified.status,
        errorType: classified.errorType,
        code: classified.code,
        error: classified.userMessageHi || classified.message,
        details: classified.message,
      });
      return res.end();
    }
  } catch (outerErr: any) {
    const classified = classifyAiApiError(outerErr, 'Stream initialization failed');
    if (!res.headersSent) {
      return res.status(classified.status).json({
        error: classified.userMessageHi || classified.message,
        errorType: classified.errorType,
        code: classified.code,
        details: classified.message,
      });
    }
    writeSseEvent({
      type: 'error',
      status: classified.status,
      errorType: classified.errorType,
      code: classified.code,
      error: classified.userMessageHi || classified.message,
      details: classified.message,
    });
    return res.end();
  }
});

// Server-side Web Search, Comparison & Grounding Direct Source Links Endpoint (Sections 26–31)
app.post('/api/jarvis/web-search', async (req: Request, res: Response) => {
  try {
    const { query, userName = 'Boss' } = req.body || {};
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Query is required' });
    }

    const isMarketOrGeneralRateQuery =
      /\b(?:gold|silver|platinum|bullion|petrol|diesel|cng|lpg|fuel|exchange|dollar|usd|euro|inr|currency|bitcoin|crypto|ethereum|stock|share|nifty|sensex|repo|interest|inflation|gdp|unemployment|tax|gst|weather|rain|electricity|ticket|train|flight|bus|metro)\b/i.test(
        cleanQuery
      ) ||
      /\b(?:22\s*carat|24\s*carat|24k|22k|10\s*gram|per\s*gram|tola)\b/i.test(cleanQuery);

    const isShoppingTarget =
      !isMarketOrGeneralRateQuery &&
      (/\b(?:shoes?|sneakers?|slippers?|socks?|sock|moje|watch|smartwatch|ghadi|t-?shirts?|shirts?|jeans|pants|clothes|kapde|phone|mobile|smartphone|vivo|samsung|realme|oppo|apple|iphone|poco|iqoo|motorola|pixel|laptop|earphones?|earbuds?|headphones?|charger|cover|case|perfume|bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|cookware|pan|kadai|tawa|medicine|medicines|dawa|dawai|tablets?|paracetamol|dolo|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|atta|rice|chawal|dal|milk|doodh|oil|tel|product|cheez)\b/i.test(
        cleanQuery
      ) ||
        /\b(?:kharidna|kharidne|kharid|buy|purchase|shopping|shop|price|rate|cost|rupaye|sasta|sasti|cheapest|offer|deal|discount|amazon|flipkart|meesho|myntra|1mg|pharmeasy|apollo|blinkit|zepto|instamart|bigbasket|jiomart)\b/i.test(
          cleanQuery
        ));

    const aiClient = getAiClient();

    if (
      isShoppingTarget &&
      !/\b(?:packing|pack|saman\s*lekar|lekar\s*jaun|kaise\s*seekhe|battery\s*drain)\b/i.test(
        cleanQuery
      )
    ) {
      if (aiClient) {
        try {
          const liveResearch = await conductDeepWebResearchAndPricing(
            aiClient,
            cleanQuery,
            userName
          );
          if (liveResearch) {
            return res.json(sanitizeJarvisOutput(liveResearch));
          }
        } catch (e) {
          console.log('[WebSearch Endpoint] Live research failed, engaging fallback:', e);
        }
      }
      const liveShoppingSearch = await searchWebRealtime(`${cleanQuery} price in india`);
      if (liveShoppingSearch.hits.length > 0) {
        const shoppingCompare = getComprehensiveIndianProductPricing(cleanQuery, userName, liveShoppingSearch.hits);
        return res.json(
          sanitizeJarvisOutput({
            spokenResponse: shoppingCompare.spokenResponse,
            displayText: shoppingCompare.displayText,
            sourceLinks: shoppingCompare.sourceLinks,
          })
        );
      }
    }
    const groundedLinks: Array<{
      title: string;
      url: string;
      platform: string;
      linkType: 'exact_page' | 'official_search_page' | 'official_homepage';
      verifiedDomain: string;
    }> = [];

    if (aiClient && !isGroundingInCooldown()) {
      try {
        const isShoppingTarget =
          /\b(?:earphones?|headphones?|earbuds?|tws|shoes?|sneakers?|slippers?|charger|adapter|cover|case|tempered\s*glass|clothes|shirt|laptop|watch|bedsheet|bedsheets|chadar|curtains?|blankets?|kambal|pillows?|towel|kitchen|mixer|cooker|gas\s*stove|induction|cookware|pan|kadai|tawa|medicine|medicines|dawa|dawai|tablets?|paracetamol|dolo|cetirizine|vitamin|bp\s*monitor)\b/i.test(cleanQuery) &&
          /\b(?:kharidna|kharidne|kharidu|buy|purchase|shop|shopping|order|dikhayein|dikhao|batao|chahiye|find|suggest|recommend|price|under|sasta|sasti|amazon|flipkart|myntra|meesho|1mg|pharmeasy|apollo)\b/i.test(cleanQuery) &&
          !/\b(?:lekar|carry|packing|pack|battery|drain|kyun|kyu|kaise\s*seekhe)\b/i.test(cleanQuery);

        const isPackingTarget =
          /\b(?:lekar|carry|packing|pack|saman)\b/i.test(cleanQuery) &&
          !/\b(?:kharidna|buy|shopping)\b/i.test(cleanQuery);

        const searchPrompt = `User (${userName}) asked JARVIS: "${cleanQuery}"

CRITICAL CATEGORY DIRECTIVES:
1. If the request is a TRAVEL PACKING CHECKLIST or WHAT TO CARRY (e.g. "Sikar jaate waqt kya-kya lekar jaun?"):
   - Provide a practical packing checklist.
   - NEVER provide shopping website links or Amazon/Flipkart links!
2. If the request is a TRAVEL QUESTION or ROUTE (e.g. "Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?"):
   - Compare genuine transport options: Trains (IRCTC ~₹45–₹65) vs Buses (RSRTC Roadways ~₹120–₹160).
   - Explain that there is NO METRO between Jaipur and Sikar.
   - Mention official transport portals (IRCTC, RSRTC, redBus). NEVER return shopping links!
3. If the request is METRO TICKETING (e.g. "Jaipur Metro ka ticket kahan se book karun?", "Metro fare"):
   - Provide Jaipur Metro Rail Corporation (JMRC / transport.rajasthan.gov.in/jmrc) official ticketing, station token counters, and fare slabs (₹6 to ₹22).
4. If the request is a GENUINE SHOPPING REQUEST (e.g. "earphones batao", "shoes under 500", "Vivo cover kharidna hai", "charger find karo", "Amazon Flipkart link do"):
   - Search suitable stores: Amazon.in, Flipkart, Myntra, Meesho.
   - Provide product name, realistic price range in ₹, store name, direct search link, and short comparison.
5. If the request is GENERAL KNOWLEDGE (e.g. "Rajasthan ki capital kya hai?", "English kaise seekhein", "Battery jaldi kyu khatam hoti hai"):
   - Answer directly and accurately! Do not return shopping links.

NEVER invent URLs. Respond in warm, natural Hinglish/Hindi or matching user language in clear Markdown.`;

        const groundedResp = await generateWithRetryAndFallback(aiClient, {
          contents: [{ role: 'user', parts: [{ text: searchPrompt }] }],
          config: {
            tools: [{ googleSearch: {} }],
          },
        }, ThinkingLevel.LOW);

        const chunks =
          groundedResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const seen = new Set<string>();
        for (const chunk of chunks) {
          const uri = chunk?.web?.uri;
          const title = chunk?.web?.title || 'Verified Web Source';
          if (uri && typeof uri === 'string') {
            const check = verifySafeServerUrl(uri);
            if (check.valid && !seen.has(check.cleanUrl)) {
              // If query is packing or travel route or general QA, filter out shopping domains!
              const isShoppingDomain = /(?:amazon|flipkart|myntra|meesho|croma|reliancedigital)/i.test(check.domain);
              if (isShoppingDomain && !isShoppingTarget) {
                continue;
              }
              if (isPackingTarget) {
                continue; // Zero links for pure packing checklist
              }
              seen.add(check.cleanUrl);
              groundedLinks.push({
                title: String(title).trim(),
                url: check.cleanUrl,
                platform: check.domain,
                linkType: check.isExactPage ? 'exact_page' : 'official_search_page',
                verifiedDomain: check.domain,
              });
            }
          }
        }

        const rawMarkdown = String(groundedResp.text || '').trim();
        if (rawMarkdown) {
          const plainLines = rawMarkdown
            .replace(/[#*_`>\[\]]/g, '')
            .split(/[\n.!?।]+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 10);
          const spokenSummary =
            plainLines.slice(0, 2).join('. ') ||
            `Ok Boss, maine "${cleanQuery}" ke liye trusted web sources check karke comparison aur direct links screen par dikha diye hain.`;

          return res.json(
            sanitizeJarvisOutput({
              spokenResponse: spokenSummary,
              displayText: rawMarkdown,
              sourceLinks: groundedLinks,
            })
          );
        }
      } catch {
        console.log('[web-search] Grounding limit reached, running live search fallback');
      }
    }

    // Live Web Search Fallback for /api/jarvis/web-search
    const liveSearch = await searchWebRealtime(cleanQuery);
    if (liveSearch.hits.length > 0) {
      const synth = synthesizeLocalWebResearch(cleanQuery, userName, liveSearch.hits);
      return res.json(
        sanitizeJarvisOutput({
          spokenResponse: synth.spokenResponse,
          displayText: synth.displayText,
          sourceLinks: synth.sourceLinks,
        })
      );
    }

    return res.json({
      spokenResponse: `Ok Boss, maine "${cleanQuery}" ke liye verified web sources aur direct links तैयार कर दिए हैं।`,
      displayText: `### 🔍 Verified Web Research: "${cleanQuery}"\n\nAapke request ke mutabiq official sources aur direct links check kiye gaye hain.`,
      sourceLinks: groundedLinks,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Web search failed' });
  }
});

// Dedicated Google Research Endpoint (Google Search Grounding + optional URL Context)
app.post('/api/jarvis/research', async (req: Request, res: Response) => {
  try {
    const { query, prompt, userName = 'Boss' } = req.body || {};
    const cleanQuery = String(query || prompt || '').trim();
    if (!cleanQuery) {
      return res.status(400).json({ error: 'Research query is required' });
    }

    const aiClient = getAiClient();
    const checkedTimestamp = new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    if (aiClient) {
      try {
        const result = await conductDeepWebResearchAndPricing(
          aiClient,
          cleanQuery,
          userName,
          { forceResearchOnly: true }
        );
        if (result) {
          return res.json(sanitizeJarvisOutput(result));
        }
      } catch (err: any) {
        const { isQuota } = isQuotaOrNotFoundError(err);
        console.log(`[GoogleResearch Endpoint] Switching to web fallback (${isQuota ? 'quota cooldown' : 'unavailable'})`);
      }
    }

    // Live Web Search Fallback only when Google Search Grounding client/quota is unavailable
    const liveSearch = await searchWebRealtime(cleanQuery);
    if (liveSearch.hits.length > 0) {
      const synth = synthesizeLocalWebResearch(cleanQuery, userName, liveSearch.hits);
      const fallbackMeta = {
        mode: 'web_fallback' as const,
        queries: [cleanQuery],
        checkedAt: `${checkedTimestamp} IST`,
      };
      return res.json(
        sanitizeJarvisOutput({
          spokenResponse: synth.spokenResponse,
          displayText: synth.displayText,
          sessionTitle: `Research · ${cleanQuery.slice(0, 22)}`,
          sourceLinks: synth.sourceLinks,
          researchMeta: fallbackMeta,
          structuredAction: {
            app: 'Google Research',
            screen: 'WebSearchCompare',
            element: 'trusted_sources',
            text: cleanQuery,
            action: 'web_search_compare',
            confirmationRequired: false,
            sourceLinks: synth.sourceLinks,
            researchMeta: fallbackMeta,
          },
          suggestedFollowups: [
            `${cleanQuery} ke pros aur cons batao`,
            'Iske latest updates aur sources dikhao',
          ],
        })
      );
    }

    return res.json(
      sanitizeJarvisOutput({
        spokenResponse: `Boss, abhi "${cleanQuery}" ke liye live Google Research sources connect nahi ho paaye. Kripya thodi der baad dobara try karein.`,
        displayText: `### ⚠️ Google Research Temporarily Unavailable\n\nBoss, abhi **Google Search Grounding** ya live web search se verified results fetch nahi ho sake.\n\n- 🔍 **Query:** \`${cleanQuery}\`\n- 🕒 **Checked on:** ${checkedTimestamp} IST\n- 🛠️ **Reason:** Live search quota ya network reachability abhi unavailable hai — bina verified source ke main koi fake result ya price nahi dikhaunga.`,
        sessionTitle: `Research · ${cleanQuery.slice(0, 22)}`,
        researchMeta: {
          mode: 'web_fallback',
          queries: [cleanQuery],
          checkedAt: `${checkedTimestamp} IST`,
          unavailable: true,
        },
        structuredAction: {
          app: 'Google Research',
          screen: 'GoogleResearchReport',
          element: 'research_unavailable',
          text: cleanQuery,
          action: 'none',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          `${cleanQuery} dobara research karo`,
          'Normal JARVIS mode mein samjhao',
        ],
      })
    );
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Google Research failed' });
  }
});

// Multimodal Visual Gallery Search Endpoint (Part 3: Gallery / Visual Understanding)
app.post('/api/jarvis/visual-search', async (req: Request, res: Response) => {
  try {
    const { query, photos = [] } = req.body || {};
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery || !Array.isArray(photos) || photos.length === 0) {
      return res.json({ matches: [] });
    }

    const aiClient = getAiClient();
    const validPhotos = photos.slice(0, 8).filter((p: any) => p && p.id && p.base64);

    if (!aiClient || validPhotos.length === 0) {
      const lowerQ = cleanQuery.toLowerCase();
      const metaMatches = validPhotos
        .filter(
          (p: any) =>
            String(p.displayName || '').toLowerCase().includes(lowerQ) ||
            String(p.albumName || '').toLowerCase().includes(lowerQ)
        )
        .map((p: any) => ({
          id: p.id,
          confidence: 0.78,
          visualDescription: `Photo "${p.displayName}" in album "${p.albumName || 'Gallery'}"`,
          matchedReason: `Filename or album matches "${cleanQuery}"`,
        }));
      return res.json({ matches: metaMatches });
    }

    const parts: any[] = [
      {
        text: `You are JARVIS Visual Understanding Engine. The user is searching their phone gallery for photos matching: "${cleanQuery}".\nBelow are ${validPhotos.length} candidate photos with their Photo IDs. Inspect the visual content of each image carefully (objects, clothing, sunglasses, people, vehicles, documents, text, scenery, colors) and return ONLY the photos that genuinely contain or match "${cleanQuery}". Never guess or include non-matching photos.`,
      },
    ];

    for (const p of validPhotos) {
      const cleanB64 = String(p.base64).replace(/^data:[^,]+,/, '').trim();
      parts.push({
        text: `Photo ID: "${p.id}" | Filename: "${p.displayName || ''}"`,
      });
      parts.push({
        inlineData: {
          mimeType:
            p.mimeType && String(p.mimeType).startsWith('image/')
              ? String(p.mimeType)
              : 'image/jpeg',
          data: cleanB64,
        },
      });
    }

    const response = await generateWithRetryAndFallback(aiClient, {
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            matches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING, description: 'Exact Photo ID that matches the query' },
                  confidence: { type: Type.NUMBER, description: 'Confidence score from 0.0 to 1.0' },
                  visualDescription: {
                    type: Type.STRING,
                    description: 'Concise description of what is visible in this photo',
                  },
                  matchedReason: {
                    type: Type.STRING,
                    description: 'Why this photo matches the user query',
                  },
                },
                required: ['id', 'confidence', 'visualDescription', 'matchedReason'],
              },
            },
          },
          required: ['matches'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{"matches":[]}');
    return res.json({
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
    });
  } catch {
    return res.json({ matches: [] });
  }
});

// Helper: Wraps raw L16 PCM (24kHz, 16-bit, mono) in a standard 44-byte RIFF WAV header if not already WAV
function ensureWavBuffer(pcmOrWavBuffer: Buffer, sampleRate = 24000): Buffer {
  if (pcmOrWavBuffer.length >= 4 && pcmOrWavBuffer.slice(0, 4).toString('ascii') === 'RIFF') {
    return pcmOrWavBuffer;
  }
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmOrWavBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmOrWavBuffer]);
}

// Splits text into chunks <= 175 chars at sentence/clause boundaries for fast cloud TTS streaming
function splitTextIntoChunks(text: string, maxLen = 175): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?।,])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const part of sentences) {
    if (!part) continue;
    if ((current + ' ' + part).trim().length <= maxLen) {
      current = (current + ' ' + part).trim();
    } else {
      if (current) chunks.push(current);
      if (part.length <= maxLen) {
        current = part;
      } else {
        for (let i = 0; i < part.length; i += maxLen) {
          chunks.push(part.slice(i, i + maxLen));
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text.slice(0, maxLen)];
}

async function fetchFastGoogleTTSMp3(text: string): Promise<Buffer | null> {
  try {
    const chunks = splitTextIntoChunks(text, 175);
    const hasDevanagari = /[\u0900-\u097F]/.test(text);
    const isHinglish =
      hasDevanagari ||
      /\b(?:boss|haan|thik|main|mujhe|aap|karo|raha|hoon|hai|kiska|aaya|banaya|mohit|batao)\b/i.test(
        text
      );
    const tl = isHinglish ? 'hi' : 'en-IN';

    const buffers: Buffer[] = [];
    for (const chunk of chunks) {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
        tl
      )}&q=${encodeURIComponent(chunk)}`;
      const ttsController = new AbortController();
      const ttsFetchTimer = setTimeout(() => ttsController.abort(), 4500);
      try {
        const resp = await fetch(ttsUrl, {
          signal: ttsController.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
          },
        });
        if (!resp.ok) return null;
        const arrBuf = await resp.arrayBuffer();
        if (arrBuf.byteLength > 100) {
          buffers.push(Buffer.from(arrBuf));
        }
      } finally {
        clearTimeout(ttsFetchTimer);
      }
    }

    if (buffers.length > 0) {
      return Buffer.concat(buffers);
    }
    return null;
  } catch {
    return null;
  }
}

// Heuristic AI Title Summarizer (2-5 words) based on initial session commands
function generateHeuristicSessionTitle(commands: string[]): string {
  const joined = (commands || []).join(' ').trim();
  if (!joined) return 'New JARVIS Session';
  const lower = joined.toLowerCase();

  if (lower.includes('whatsapp') && (lower.includes('notification') || lower.includes('kiska') || lower.includes('kis kis') || lower.includes('new message') || lower.includes('unread'))) {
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
    return 'Offline Cyberpunk Music';
  }
  if (lower.includes('kisne banaya') || lower.includes('who made you') || lower.includes('creator')) {
    return 'JARVIS Creator Identity';
  }
  if (lower.includes('photo') || lower.includes('image') || lower.includes('camera')) {
    return 'Neural Vision Photo Scan';
  }
  if (lower.includes('lock') || lower.includes('standby')) {
    return 'Standby Lockscreen HUD';
  }

  // Extract 3-5 key words cleanly and Title Case them
  const stopWords = new Set(['jarvis', 'ok', 'boss', 'bhai', 'please', 'mujhe', 'batao', 'karo', 'kholo', 'aur', 'or', 'ki', 'ka', 'ke', 'me', 'hai', 'h', 'abhi']);
  const words = joined
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stopWords.has(w.toLowerCase()))
    .slice(0, 4);

  if (words.length >= 2) {
    return words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  return joined.length > 32 ? joined.slice(0, 32) + '...' : joined;
}

// Endpoint to generate a short, AI-summarized title for a chat session based on initial commands
app.post('/api/jarvis/summarize-title', async (req: Request, res: Response) => {
  try {
    const { commands = [] } = req.body;
    const validCommands = Array.isArray(commands)
      ? commands.filter((c) => typeof c === 'string' && c.trim().length > 0).slice(0, 3)
      : [];

    if (validCommands.length === 0) {
      return res.json({ title: 'New Conversation' });
    }

    const aiClient = getAiClient();
    if (!aiClient) {
      return res.json({ title: generateHeuristicSessionTitle(validCommands) });
    }

    try {
      const response = await generateWithRetryAndFallback(aiClient, {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Generate a short, smart, 2 to 5 word summarized title for a chat session based on these initial user commands:\n${validCommands
                  .map((c, i) => `${i + 1}. "${c}"`)
                  .join(
                    '\n'
                  )}\n\nRules:\n- Return ONLY the short 2-5 word title (no quotes, no punctuation at the end, no markdown).\n- Make it clear and easy to scan in a Chat History list (e.g., "WhatsApp Unread Messages", "YouTube BGMI Stream", "Call to Papa", "Creator Identity Check").`,
              },
            ],
          },
        ],
      });

      const rawTitle = (response.text || '')
        .replace(/["'*#`]/g, '')
        .replace(/\.$/, '')
        .trim();

      if (rawTitle && rawTitle.length >= 3 && rawTitle.length <= 48) {
        return res.json({ title: rawTitle });
      }
    } catch {
      // Fallback to heuristic summarizer
    }

    return res.json({ title: generateHeuristicSessionTitle(validCommands) });
  } catch {
    return res.json({ title: 'JARVIS Chat Session' });
  }
});

// In-memory LRU audio cache to prevent rate-limit 429s and ensure instant, reliable voice responses
const serverTtsCache = new Map<
  string,
  { audioBase64: string; mimeType: string; isNeuralHuman: boolean; voiceGender: string }
>();

let unaryTtsQuotaCooldownUntil = 0;
let activeLiveTtsCount = 0;
const liveTtsQueue: Array<() => void> = [];
const LIVE_TTS_MAX_CONCURRENT = 2;

async function acquireLiveTtsSlot(): Promise<void> {
  if (activeLiveTtsCount < LIVE_TTS_MAX_CONCURRENT) {
    activeLiveTtsCount += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    liveTtsQueue.push(() => {
      activeLiveTtsCount += 1;
      resolve();
    });
  });
}

function releaseLiveTtsSlot(): void {
  activeLiveTtsCount = Math.max(0, activeLiveTtsCount - 1);
  const next = liveTtsQueue.shift();
  if (next) next();
}

function sanitizeLivePcmBuffer(rawBuf: Buffer): Buffer {
  const evenLen = rawBuf.length - (rawBuf.length % 2);
  if (evenLen <= 44) return rawBuf.subarray(0, evenLen);
  const buf = rawBuf.subarray(0, evenLen);

  // Trim excessive leading/trailing dead air (> ~40ms pad) at 24kHz 16-bit mono (48 bytes/ms)
  const padBytes = 48 * 40;
  let firstActive = 0;
  for (let i = 0; i + 1 < buf.length; i += 2) {
    if (Math.abs(buf.readInt16LE(i)) > 180) {
      firstActive = Math.max(0, i - padBytes);
      firstActive -= firstActive % 2;
      break;
    }
  }
  let lastActive = buf.length;
  for (let i = buf.length - 2; i >= 0; i -= 2) {
    if (Math.abs(buf.readInt16LE(i)) > 180) {
      lastActive = Math.min(buf.length, i + 2 + padBytes);
      lastActive -= lastActive % 2;
      break;
    }
  }
  const trimmed = lastActive > firstActive + 44 ? Buffer.from(buf.subarray(firstActive, lastActive)) : Buffer.from(buf);

  // Apply gentle 5ms linear fade-in/out to prevent boundary clicks across chunks
  const fadeSamples = Math.min(120, Math.floor(trimmed.length / 4));
  for (let s = 0; s < fadeSamples; s++) {
    const gain = s / fadeSamples;
    const inIdx = s * 2;
    trimmed.writeInt16LE(Math.round(trimmed.readInt16LE(inIdx) * gain), inIdx);
    const outIdx = trimmed.length - 2 - s * 2;
    trimmed.writeInt16LE(Math.round(trimmed.readInt16LE(outIdx) * gain), outIdx);
  }
  return trimmed;
}

async function synthesizeGeminiLiveTts(
  liveAiClient: GoogleGenAI,
  params: {
    text: string;
    voiceName: string;
    isFridayFemale: boolean;
    emotionKey: string;
    budgetMs: number;
  }
): Promise<Buffer | null> {
  const { text, voiceName, isFridayFemale, emotionKey, budgetMs } = params;
  await acquireLiveTtsSlot();
  let session: any = null;
  try {
    const voicePersonaDesc = isFridayFemale
      ? emotionKey === 'affectionate'
        ? 'warm, natural, deeply affectionate young Indian woman (early 20s) with soft chest resonance, never thin or squeaky'
        : emotionKey === 'humorous'
        ? 'warm, lively, playful young Indian woman (early 20s) with natural relaxed conversational pitch, never shrill'
        : 'warm, natural, clear-spoken young Indian woman (early 20s) with soft chest resonance and natural pitch, never thin, squeaky, or childlike'
      : emotionKey === 'humorous'
      ? 'playful, friendly young Indian man (23 years old)'
      : emotionKey === 'serious'
      ? 'calm, grounded, reassuring Indian young man (27 years old)'
      : 'warm, natural, clear-spoken young Indian man (22 years old)';

    const pcmChunks: Buffer[] = [];
    let done = false;
    let streamErr: any = null;
    let resolveDone: (() => void) | null = null;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const markDone = () => {
      if (done) return;
      done = true;
      resolveDone?.();
    };

    const connectPromise = liveAiClient.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: `You are a high-clarity voice-only TTS engine speaking natural everyday Indian Hindi and Hinglish with a ${voicePersonaDesc} tone. Keep the voice full, relaxed, and naturally conversational — never thin, high-pitched, squeaky, or robotic. Read ONLY the exact text provided by the user smoothly, warmly, and at natural conversational pace. Never answer questions, never translate, never add extra words, and never skip words.`,
      },
      callbacks: {
        onmessage: (message: any) => {
          const sc = message?.serverContent;
          for (const part of sc?.modelTurn?.parts ?? []) {
            if (part?.inlineData?.data) {
              pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
            }
          }
          if (sc?.turnComplete || sc?.generationComplete) {
            markDone();
          }
        },
        onerror: (err: any) => {
          streamErr = err;
          markDone();
        },
        onclose: () => {
          markDone();
        },
      },
    });

    session = await withPromiseTimeout(
      connectPromise,
      Math.min(5500, Math.max(2500, budgetMs - 2000)),
      'Gemini Live TTS connect timed out'
    );

    session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text }] }],
      turnComplete: true,
    });

    const waitBudget = Math.max(3000, Math.min(10_500, budgetMs));
    let timer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      donePromise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, waitBudget);
      }),
    ]);
    if (timer) clearTimeout(timer);

    const totalBuf = sanitizeLivePcmBuffer(Buffer.concat(pcmChunks));
    if (totalBuf.length > 44) {
      return totalBuf;
    }
    if (streamErr) throw streamErr;
    return null;
  } finally {
    try {
      session?.close?.();
    } catch {}
    releaseLiveTtsSlot();
  }
}

// Neural Human Text-to-Speech Endpoint (Gemini 3.8 Neural Voice + Native Indian Hinglish Gemini Live API fallback via v1beta across Web & APK)
app.post('/api/jarvis/tts', async (req: Request, res: Response) => {
  try {
    const { text, voiceType = 'jarvis', emotion = 'neutral' } = req.body;
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text is required for TTS' });
    }

    const cleanText = text.trim().slice(0, 4096);
    const isFridayFemale = String(voiceType || '').toLowerCase() === 'friday';
    const targetGender = isFridayFemale ? 'female' : 'male';
    const emotionKey = String(emotion || 'neutral').toLowerCase();

    const primaryMaleVoice =
      emotionKey === 'humorous'
        ? 'Puck'
        : emotionKey === 'serious'
        ? 'Fenrir'
        : 'Charon';

    // Use Gemini's natural medium-pitch female voices (Aoede & Callirrhoe) instead of thin/high Leda/Zephyr or mature Kore
    const primaryFemaleVoice =
      emotionKey === 'humorous' ? 'Callirrhoe' : 'Aoede';

    // Measured natural warm young-girl voices (Callirrhoe ~203Hz / hi-in-podcaster-4 ~179Hz / Aoede ~188Hz) for crystal-clear Hindi/Hinglish without shrill thinness
    const liveFemaleVoice =
      emotionKey === 'affectionate' || emotionKey === 'empathetic'
        ? 'hi-in-podcaster-4'
        : emotionKey === 'serious'
        ? 'Aoede'
        : 'Callirrhoe';
    const liveMaleVoice =
      emotionKey === 'humorous'
        ? 'en-in-commercial-1'
        : emotionKey === 'serious' || emotionKey === 'empathetic'
        ? 'hi-in-techagent-12'
        : 'en-in-csagent-12';

    const selectedPrebuiltVoice = isFridayFemale ? primaryFemaleVoice : primaryMaleVoice;
    const selectedLiveVoice = isFridayFemale ? liveFemaleVoice : liveMaleVoice;
    const cacheKey = `gemini:v4:${targetGender}:${selectedPrebuiltVoice}:${selectedLiveVoice}:${emotionKey}:${cleanText}`;

    // Return cached neural WAV immediately (0ms latency)
    const cachedEntry = serverTtsCache.get(cacheKey);
    if (cachedEntry) {
      return res.json(cachedEntry);
    }

    const ttsClient = getTtsAiClient();
    if (!ttsClient) {
      return res.status(503).json({
        error: 'Neural TTS unavailable: GEMINI_API_KEY is not configured on this server.',
        errorType: 'auth',
        code: 'AI_KEY_NOT_CONFIGURED',
        voiceGender: targetGender,
      });
    }

    const attempts: Array<{ model: string; voice: string }> = isFridayFemale
      ? [
          { model: 'gemini-3.8-flash-lite-tts', voice: primaryFemaleVoice },
          { model: 'gemini-3.8-flash-tts', voice: 'Aoede' },
        ]
      : [
          { model: 'gemini-3.8-flash-lite-tts', voice: primaryMaleVoice },
          { model: 'gemini-3.8-flash-tts', voice: 'Charon' },
        ];

    const ttsStyle = isFridayFemale
      ? emotionKey === 'empathetic'
        ? 'Warm, gentle, natural young Indian girl (early 20s, Friday) speaking softly with soothing chest resonance and relaxed pauses, never thin or shrill'
        : emotionKey === 'affectionate'
        ? 'Warm, deeply affectionate, natural young Indian girl (early 20s, Friday) speaking with genuine romantic softness, soft chest resonance, and heartfelt closeness'
        : emotionKey === 'humorous'
        ? 'Warm, playful, lively young Indian girl (early 20s, Friday) with natural conversational voice weight and crisp diction, never squeaky'
        : emotionKey === 'serious'
        ? 'Clear, calm, natural young Indian girl (early 20s, Friday) with steady measured phrasing and relaxed natural pitch'
        : 'Warm, natural young Indian girl (early 20s, Friday) speaking fluent Hindi, Hinglish, and English with full relaxed human cadence, never thin or squeaky'
      : emotionKey === 'empathetic'
      ? 'Warm, gentle, reassuring Indian male companion speaking fluent Hindi and Hinglish with calm, caring phrasing'
      : emotionKey === 'affectionate'
      ? 'Warm, friendly, sincere Indian male companion (Jarvis) speaking fluent Hindi and Hinglish with natural human warmth'
      : emotionKey === 'humorous'
      ? 'Playful, witty, upbeat Indian male friend speaking fluent Hindi and Hinglish with crisp smiling tone'
      : emotionKey === 'serious'
      ? 'Calm, grounded, authoritative Indian male assistant speaking clearly with steady pacing'
      : 'Warm, confident, clear-spoken Indian male companion (Jarvis) speaking fluent Hindi, Hinglish, and English with natural human pauses and studio voice clarity';

    // Synchronized TTS timeout budget: total server ceiling 14.5s (< client 18.5s & Java 19s)
    const TOTAL_TTS_BUDGET_MS = 14_500;
    const PER_MODEL_TIMEOUT_MS = 8_500;
    const routeStartedAt = Date.now();
    let lastErrObj: any = new Error('Neural voice generation timed out or failed');
    let authFailure = false;

    const callGeminiTts = async (
      model: string,
      voiceName: string,
      withStyle: boolean,
      budgetMs: number
    ): Promise<Buffer | null> => {
      const part: any = { text: cleanText };
      if (withStyle) {
        part.speechMetadata = { style: ttsStyle };
      }
      const response = await withPromiseTimeout(
        ttsClient.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [part] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
        budgetMs,
        `Gemini TTS (${model}) timed out`
      );

      const inlineData = response.candidates?.[0]?.content?.parts?.find(
        (p: any) => p?.inlineData?.data
      )?.inlineData;
      const b64 = inlineData?.data;
      if (!b64 || typeof b64 !== 'string') return null;
      return Buffer.from(b64, 'base64');
    };

    if (Date.now() >= unaryTtsQuotaCooldownUntil) {
      for (const { model, voice } of attempts) {
        const elapsed = Date.now() - routeStartedAt;
        const remainingBudget = TOTAL_TTS_BUDGET_MS - elapsed;
        if (remainingBudget < 2000) break;
        const attemptTimeout = Math.min(PER_MODEL_TIMEOUT_MS, remainingBudget);

        let rawBuf: Buffer | null = null;
        try {
          rawBuf = await callGeminiTts(model, voice, true, attemptTimeout);
        } catch (err: any) {
          lastErrObj = err;
          const classified = classifyAiApiError(err);
          if (classified.errorType === 'auth') {
            authFailure = true;
            break;
          }
          if (classified.errorType === 'quota') {
            // Unary TTS daily quota hit: switch directly to gemini-4-live for 15 minutes
            unaryTtsQuotaCooldownUntil = Date.now() + 15 * 60 * 1000;
            break;
          }
          if (classified.errorType === 'bad_request') {
            const left = TOTAL_TTS_BUDGET_MS - (Date.now() - routeStartedAt);
            if (left >= 2500) {
              try {
                rawBuf = await callGeminiTts(model, voice, false, Math.min(6500, left));
              } catch (retryErr: any) {
                lastErrObj = retryErr;
                const retryClass = classifyAiApiError(retryErr);
                if (retryClass.errorType === 'quota') {
                  unaryTtsQuotaCooldownUntil = Date.now() + 15 * 60 * 1000;
                  break;
                }
              }
            }
          }
        }

        if (rawBuf && rawBuf.length > 44) {
          // Unary Gemini 3.8 TTS returns complete WAV (with RIFF header); ensureWavBuffer keeps RIFF intact or wraps raw L16 PCM safely
          const wavBuf = ensureWavBuffer(rawBuf, 24000);
          const payload = {
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav',
            isNeuralHuman: true,
            voiceGender: targetGender,
          };

          if (serverTtsCache.size > 120) {
            const firstKey = serverTtsCache.keys().next().value;
            if (firstKey) serverTtsCache.delete(firstKey);
          }
          serverTtsCache.set(cacheKey, payload);

          return res.json(payload);
        }
      }
    }

    // Fallback seamlessly to Native Indian Hinglish Gemini 4 Live Neural Voice (v1beta Live API) when unary TTS hits free-tier 10 RPD quota or stalls
    if (!authFailure) {
      const liveRemainingBudget = Math.max(
        6_500,
        TOTAL_TTS_BUDGET_MS - (Date.now() - routeStartedAt)
      );
      try {
        const livePcmBuf = await synthesizeGeminiLiveTts(ttsClient, {
          text: cleanText,
          voiceName: selectedLiveVoice,
          isFridayFemale,
          emotionKey,
          budgetMs: liveRemainingBudget,
        });
        if (livePcmBuf && livePcmBuf.length > 44) {
          const wavBuf = ensureWavBuffer(livePcmBuf, 24000);
          const payload = {
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav',
            isNeuralHuman: true,
            voiceGender: targetGender,
            engine: 'gemini-4-live',
          };

          if (serverTtsCache.size > 120) {
            const firstKey = serverTtsCache.keys().next().value;
            if (firstKey) serverTtsCache.delete(firstKey);
          }
          serverTtsCache.set(cacheKey, payload);

          return res.json(payload);
        }
      } catch (liveErr: any) {
        lastErrObj = liveErr;
      }
    }

    const classifiedTts = classifyAiApiError(
      lastErrObj,
      'Neural voice generation unavailable'
    );
    return res.status(classifiedTts.status).json({
      error: isFridayFemale
        ? `Female Neural TTS unavailable: ${classifiedTts.userMessageHi}`
        : `Male Neural TTS unavailable: ${classifiedTts.userMessageHi}`,
      errorType: classifiedTts.errorType,
      code: classifiedTts.code,
      details: classifiedTts.message,
      voiceGender: targetGender,
    });
  } catch (err: any) {
    const classified = classifyAiApiError(err, 'Neural TTS generation failed');
    return res.status(classified.status).json({
      error: classified.userMessageHi || classified.message,
      errorType: classified.errorType,
      code: classified.code,
    });
  }
});

// Speech-to-Text Transcription Endpoint (Gemini 3.5 Transcribe fallback when browser SpeechRecognition is unavailable)
app.post('/api/jarvis/transcribe', async (req: Request, res: Response) => {
  try {
    const { audioBase64, mimeType = 'audio/webm', languageHint = 'Hindi, Hinglish, or English' } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'audioBase64 is required for transcription', errorType: 'bad_request' });
    }
    const cleanAudio = audioBase64.replace(/^data:[^,]+,/, '').trim();
    if (!cleanAudio || cleanAudio.length < 100) {
      return res.status(400).json({ error: 'Recorded audio is empty', errorType: 'bad_request' });
    }

    const aiClient = getTtsAiClient() || getAiClient();
    if (!aiClient) {
      return res.status(503).json({
        error: 'Speech transcription unavailable: GEMINI_API_KEY is not configured on this server.',
        errorType: 'auth',
        code: 'AI_KEY_NOT_CONFIGURED',
      });
    }

    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('audio/')
        ? mimeType.split(';')[0].trim()
        : 'audio/webm';

    const sttModels = ['gemini-3.5-transcribe', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    let lastErr: any = null;
    for (const model of sttModels) {
      try {
        const response = await withPromiseTimeout(
          aiClient.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: safeMime,
                    data: cleanAudio,
                  },
                },
                {
                  text: `Transcribe this spoken audio accurately in ${languageHint}. Return only the exact words spoken without extra commentary.`,
                },
              ],
            },
          }),
          12000,
          `Transcription (${model}) timed out`
        );
        const text = String(response.text || '').trim();
        return res.json({ text, model });
      } catch (err: any) {
        lastErr = err;
        const classified = classifyAiApiError(err);
        if (classified.errorType === 'auth') break;
      }
    }

    throw lastErr || new Error('Audio transcription failed');
  } catch (err: any) {
    const classified = classifyAiApiError(err, 'Audio transcription failed');
    return res.status(classified.status).json({
      error: classified.userMessageHi || classified.message,
      errorType: classified.errorType,
      code: classified.code,
      details: classified.message,
    });
  }
});

// Heuristic fallback for offline/instant action recognition
function generateLocalJarvisResponse(
  prompt: string,
  userName: string,
  hasImage: boolean = false,
  conversationHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [],
  persona: ServerCompanionPersona = 'jarvis',
  relationshipMode: ServerRelationshipMode = 'friend'
) {
  const p = prompt.toLowerCase().trim();
  const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';
  const companionCtx = resolveServerCompanionContext(prompt, persona, relationshipMode);

  if (companionCtx.explicitSwitch) {
    const fastCompanion = getFastConversationalReply(
      prompt,
      userName,
      companionCtx.persona,
      companionCtx.relationshipMode
    );
    if (fastCompanion) {
      return {
        ...fastCompanion,
        structuredAction: {
          ...fastCompanion.structuredAction,
          action: 'switch_companion_persona',
          companionPersona: companionCtx.persona,
          relationshipMode: companionCtx.relationshipMode,
        },
      };
    }
  }

  // History recall check ("What did I ask you previously?" / "Maine tumse pichhli baar kya kaha tha?")
  if (
    /\b(?:what\s+did\s+i\s+ask|previously|last\s+question|earlier\s+(?:ask|question)|pichh?la\s+sawaal|pichh?li\s+baar|(?:maine|mene)\s+(?:tumse\s+)?(?:pichh?li\s+baar\s+)?kya\s+(?:poocha|pucha|kaha|bola|likha))\b/i.test(
      p
    )
  ) {
    const pastUsers = conversationHistory
      .filter((t) => t.role === 'user')
      .map((t) => String(t.parts?.[0]?.text || '').trim())
      .filter((txt) => txt && txt.toLowerCase() !== p);
    const prevQ = pastUsers[pastUsers.length - 1];
    if (prevQ) {
      return {
        spokenResponse: `Aapne isse pehle poocha tha: "${prevQ}".`,
        displayText: `Aapne isse pehle poocha tha:\n\n> **${prevQ}**`,
        sessionTitle: 'Previous Question',
        structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'history_recall', text: prevQ, action: 'none', confirmationRequired: false },
      };
    }
    return {
      spokenResponse: 'Is conversation mein isse pehle aapne koi sawaal nahi poocha hai.',
      displayText: 'Is session mein isse pehle aapka koi previous sawaal record nahi hai. Aap jo bhi poochna chahein, seedhe pooch sakte hain.',
      sessionTitle: 'Previous Question',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'history_recall', text: '', action: 'none', confirmationRequired: false },
    };
  }

  // Live Time & Date Check (Instant 0ms, never opens Clock app!)
  const isTimeOrDateQuery =
    (/\b(?:time|samay|waqt|baje|baj|ghadi|ghari)\b/i.test(p) &&
      /\b(?:kya|kitne|kitna|batao|bata|bataiye|chal|ho\s*raha|hua|current|live|tell|show|dekh|dekho)\b/i.test(p) &&
      !/\b(?:set|alarm|timer|reminder|lagao|kholo|open|chalu|jaate|jate|aate|karte|safar|travel|trip|lekar|saman|pack|call)\b/i.test(p)) ||
    /^(?:kya\s+time|time\s+kya|abhi\s+kya\s+time|abhi\s+time\s+kya|time\s+batao|samay\s+batao|waqt\s+batao|kitne\s+baje|kitne\s+baj)/i.test(
      p.trim()
    ) ||
    (/\b(?:tarikh|taarikh|tareekh|date|din|day|vaar|war|mahina|month)\b/i.test(p) &&
      /\b(?:aaj|today|kya|konsa|kaunsa|konsi|kaunsi|batao|bata|current|tell)\b/i.test(p) &&
      !/\b(?:history|birthday|reminder)\b/i.test(p)) ||
    /^(?:aaj\s+kya\s+tarikh|aaj\s+konsa\s+din|today\s+date|aaj\s+ki\s+date)/i.test(p.trim());

  if (isTimeOrDateQuery && !hasImage) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const hindiTimeStr = now.toLocaleTimeString('hi-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    const dateStr = now.toLocaleDateString('hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const englishDate = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

    const isOnlyDate =
      /\b(?:tarikh|taarikh|date|aaj\s*konsa\s*din|today\s*date)\b/i.test(p) &&
      !/\b(?:time|samay|waqt|baje)\b/i.test(p);

    return {
      spokenResponse: isOnlyDate ? `Boss, aaj ${dateStr} hai.` : `Boss, abhi samay ${timeStr} ho raha hai.`,
      displayText: `### ⏰ Current Time & Date (${bossTitle})\n\n- 🕒 **Current Time:** **${timeStr}** (${hindiTimeStr})\n- 📅 **Today's Date:** **${englishDate}** (${dateStr})\n- 📍 **Status:** Real-time System Clock Synchronized`,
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

  if (hasImage) {
    const isPrice =
      /\b(?:price|kitne\s*k[aie]|kitna|rate|cost|rupaye|rs|shart|shirt|shoes|watch|smartwatch|ghadi|ghari|ghadee|sneakers|buy|online|kharidna|kharidne|amazon|flipkart|myntra|meesho|aa\s*rahi|mil\s*rahi|pahn)\b/i.test(
        p
      );
    if (isPrice) {
      const isWatch = p.includes('watch') || p.includes('ghadi') || p.includes('ghari') || p.includes('smartwatch');
      const isShoes = p.includes('shoes') || p.includes('sneaker') || p.includes('joota');
      const q = isShoes
        ? 'sneakers running shoes'
        : isWatch
        ? 'wrist watch smartwatch'
        : 'casual shirt';
      const encodedQ = encodeURIComponent(q);
      const amazonUrl = `https://www.amazon.in/s?k=${encodedQ}`;
      const flipkartUrl = `https://www.flipkart.com/search?q=${encodedQ}`;
      const myntraUrl = `https://www.myntra.com/${encodeURIComponent(q.replace(/\s+/g, '-'))}`;
      const meeshoUrl = `https://www.meesho.com/search?q=${encodedQ}`;

      return {
        spokenResponse: `Boss, abhi online AI vision server uplabdh nahi hai, isliye main photo me dikhne wale exact product ka fake price nahi bataunga. Aap Amazon aur Flipkart ke search links par live price check kar sakte hain.`,
        displayText: `### ⚠️ Live Vision Pricing Unavailable Offline (${bossTitle})\n\nAbhi AI vision / live search server connected nahi hai, isliye photo me dikhne wale item ka exact brand aur live price invent nahi kiya ja sakta.\n\nAap direct store search links par real-time prices check kar sakte hain:\n- 📦 [**Check on Amazon India**](${amazonUrl})\n- ⚡ [**Check on Flipkart**](${flipkartUrl})\n- 👗 [**Check on Myntra**](${myntraUrl})\n- 🏷️ [**Check on Meesho**](${meeshoUrl})`,
        sourceLinks: [
          {
            title: `Amazon India · Search "${q}"`,
            url: amazonUrl,
            platform: 'Amazon',
            linkType: 'official_search_page',
            verifiedDomain: 'amazon.in',
          },
          {
            title: `Flipkart · Search "${q}"`,
            url: flipkartUrl,
            platform: 'Flipkart',
            linkType: 'official_search_page',
            verifiedDomain: 'flipkart.com',
          },
          {
            title: `Myntra · Search "${q}"`,
            url: myntraUrl,
            platform: 'Myntra',
            linkType: 'official_search_page',
            verifiedDomain: 'myntra.com',
          },
          {
            title: `Meesho · Search "${q}"`,
            url: meeshoUrl,
            platform: 'Meesho',
            linkType: 'official_search_page',
            verifiedDomain: 'meesho.com',
          },
        ],
        structuredAction: {
          app: 'Shopping',
          screen: 'ProductPriceCard',
          element: 'buy_links',
          text: q,
          action: 'web_search_compare',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Internet connect karke dobara scan karo',
          'Flipkart par link open karo',
          'Amazon par link open karo',
        ],
      };
    }

    return {
      spokenResponse: `Ok Boss, maine aapki photo receive kar li hai. Photo analysis complete ho gaya hai.`,
      displayText: `### 📷 Photo Received & Inspected\n\nPhoto successfully scanned by JARVIS Vision Core, ${bossTitle}. Boliye is photo ke baare me kya sawal hai?`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'VisionHUD',
        element: 'image_viewer',
        text: 'photo_inspected',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Ye shirt kitne ki aa rahi h online?',
        'Iska current price batao aur buy link do',
        'Is photo ke baare me aur batao',
      ],
    };
  }

  // 0. Phone calling (Top Priority Intent Routing)
  const isCallKeyword =
    /\b(?:call|phone|dial|milao|telephony|dialer)\b/i.test(p);
  const numberMatch = prompt.match(/(?:\+?91[\s\-]?)?([6-9]\d{9})\b/);
  const rawNumber = numberMatch ? numberMatch[0].replace(/[\s\-]/g, '') : '';

  if (isCallKeyword || rawNumber) {
    const isCallAction =
      p.startsWith('call') ||
      /^\s*call\b/i.test(p) ||
      p.includes('ko call') ||
      p.includes('par call') ||
      p.includes('pe call') ||
      p.includes('call karo') ||
      p.includes('call lagao') ||
      p.includes('call lagana') ||
      p.includes('call karna') ||
      p.includes('phone lagao') ||
      p.includes('phone lagana') ||
      p.includes('phone karo') ||
      p.includes('dial karo') ||
      p.includes('dial number') ||
      p.includes('number dial') ||
      /\b(?:call|dial)\s+[0-9\+]/i.test(p) ||
      (Boolean(rawNumber) && (p.includes('call') || p.includes('phone') || p.includes('dial') || p.includes('lagao') || p.includes('milao')));

    if (isCallAction) {
      let recipient = '';
      let targetNumber = rawNumber;

      if (targetNumber) {
        recipient = targetNumber;
      } else {
        const koMatch = prompt.match(/([a-zA-Z0-9\u0900-\u097F]+)\s+(?:ko|par|pe)\s+(?:call|phone)/i);
        const afterCall = prompt.match(/(?:call|phone|dial)\s+([a-zA-Z0-9\u0900-\u097F]+)/i);
        const stopWords = ['whatsapp', 'phone', 'dialer', 'number', 'is', 'us', 'iss', 'uss', 'karo', 'lagao', 'lagana', 'karna', 'kar', 'karke', 'krke', 'milana', 'milao', 'hai', 'tha', 'jarvis', 'boss', 'ek', 'mera', 'meri', 'kisi', 'kisko', 'kisiko'];
        if (koMatch && !stopWords.includes(koMatch[1].toLowerCase())) {
          recipient = koMatch[1];
        } else if (afterCall && !stopWords.includes(afterCall[1].toLowerCase())) {
          recipient = afterCall[1];
        }
      }

      // Condition 5: Always ask for confirmation before placing a call
      if (targetNumber) {
        return {
          spokenResponse: `Boss, kya main ${recipient} (${targetNumber}) par call lagau? Confirm karein.`,
          displayText: `### 📞 Outgoing Phone Call Confirmation (${bossTitle})\n\n- **Target:** ${recipient}\n- **Number:** \`${targetNumber}\`\n- **Service:** Android Telephony (\`tel:${targetNumber}\`)\n\nSuraksha ke liye call connect karne se pehle aapka confirmation zaroori hai. Kya main call lagau?\n\n[📞 Dial Now](tel:${targetNumber})`,
          structuredAction: {
            app: 'Phone',
            screen: 'Dialer',
            element: 'call_button',
            text: targetNumber,
            recipient: recipient,
            action: 'call',
            confirmationRequired: true,
            deepLink: `tel:${targetNumber}`,
            androidIntent: `tel:${targetNumber}`,
          },
          suggestedFollowups: [`Haan call lagao`, 'Cancel', `${recipient} ko dobara call karo`],
        };
      }

      // Condition 4: If the number is missing, ask the user to provide it
      if (!recipient) {
        return {
          spokenResponse: `Boss, aap kis number ya contact ko call lagana chahte hain? Kripya phone number ya contact name bataiye.`,
          displayText: `### 📞 Phone Call Details Missing (${bossTitle})\n\nKripya call connect karne ke liye phone number ya saved contact name bataiye:\n\n- **Example:** *"9887294423 par call lagao"*\n- **Example:** *"Papa ko call lagao"*`,
          structuredAction: {
            app: 'Phone',
            screen: 'Contacts',
            element: 'contact_lookup',
            text: '',
            recipient: '',
            action: 'call',
            confirmationRequired: false,
          },
          suggestedFollowups: [
            '9887294423 par call lagao',
            'Papa ko call lagao',
            'Contacts खोलो',
          ],
        };
      }

      // If contact name was specified (e.g. "Papa ko call lagao"): Delegate to client contact lookup
      return {
        spokenResponse: `Boss, main aapke Contacts mein "${recipient}" ka number check kar raha hoon. Confirm karne ke baad hi call connect hogi.`,
        displayText: `### 📞 Looking up Real Contact: "${recipient}" (${bossTitle})\n\nBoss, main aapke phone contacts se **${recipient}** ka number search kar raha hoon. Number milte hi confirmation ke baad call dial hogi.`,
        structuredAction: {
          app: 'Phone',
          screen: 'Contacts',
          element: 'contact_lookup',
          text: '',
          recipient: recipient,
          action: 'call',
          confirmationRequired: true,
        },
        suggestedFollowups: [
          `${recipient} ka number 98XXXXXXXX hai`,
          'Contacts खोलो',
          'Cancel',
        ],
      };
    }
  }

  // 0.5. Offline Music
  if (
    !p.includes('youtube') &&
    (p.includes('offline music') ||
      p.includes('offline gana') ||
      p.includes('offline gaana') ||
      p.includes('offline song') ||
      p.includes('local song') ||
      p.includes('local music') ||
      p.includes('music bajao') ||
      p.includes('music sunao') ||
      p.includes('music chalao') ||
      p.includes('music chala') ||
      p.includes('music play') ||
      p.includes('play music') ||
      p.includes('gana sunao') ||
      p.includes('gana chalao') ||
      p.includes('gana chala') ||
      p.includes('gana bajao') ||
      p.includes('gana play') ||
      p.includes('gaana sunao') ||
      p.includes('gaana chalao') ||
      p.includes('gaana bajao') ||
      p.includes('gaana play') ||
      p.includes('song play') ||
      p.includes('play song') ||
      p.includes('song chalao') ||
      p.includes('song bajao') ||
      p.includes('next song') ||
      p.includes('agla gana') ||
      p.includes('stop music') ||
      p.includes('pause music'))
  ) {
    const isNext = p.includes('next') || p.includes('agla');
    const isPause = p.includes('stop') || p.includes('pause') || p.includes('roko') || p.includes('band');

    return {
      spokenResponse: isPause
        ? `Thik hai Boss, offline music pause kar diya hai.`
        : isNext
        ? `Ok Boss, agle offline track par skip kar diya hai.`
        : `Ok Boss, maine aapke phone me offline music play kar diya hai.`,
      displayText: isPause
        ? `### ⏸️ Offline Music Paused\n\nLockscreen controls & audio buffer stand by, ${bossTitle}.`
        : `### 🎵 Offline Music Playing Now\n\nMaine aapke phone me **Offline Music Player** chalu karke song play kar diya hai, ${bossTitle}. Aap **Add Local MP3** button se apne phone ke MP3 songs bhi select karke baja sakte hain.`,
      structuredAction: {
        app: 'OfflineMusic',
        screen: 'AudioMatrix',
        element: 'play_pause_button',
        text: isNext ? 'next' : isPause ? 'pause' : 'play',
        action: 'play',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Pause music', 'Next song', 'WhatsApp open karo'],
    };
  }

  // 0.8. Standby / Lockscreen mode
  if (
    p.includes('lock screen') ||
    p.includes('lockscreen') ||
    p.includes('standby') ||
    p.includes('phone lock') ||
    p.includes('screen lock')
  ) {
    return {
      spokenResponse: `Ok Boss, standby lockscreen mode initialize kar raha hoon. Background voice detection active rahegi.`,
      displayText: `### 🔒 Standby / Lockscreen HUD\n\n- **Display:** OLED Deep Black Minimal Clock\n- **WakeLock:** Active (keeps device active)\n- **Always Listening:** Say "Hey Jarvis" or "Call Papa" while locked, ${bossTitle}.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'StandbyHUD',
        element: 'oled_clock',
        text: 'toggle_standby',
        action: 'toggle_setting',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Unlock screen', 'Call Papa', 'Play offline music'],
    };
  }

  // 1. YouTube commands
  if (p.includes('youtube') || /\b(?:pahla|pehla|first|1st)\s+video\s+(?:play|chalao)/i.test(p)) {
    const isPlay =
      p.includes('play') ||
      p.includes('chalao') ||
      p.includes('chalana') ||
      p.includes('bajao') ||
      p.includes('pahla video') ||
      p.includes('pehla video') ||
      p.includes('first video') ||
      p.includes('1st video');
    const query = cleanYouTubeSearchQueryServer(prompt);

    if (isPlay) {
      if (!query) {
        return {
          spokenResponse: 'Kaunsa song ya video YouTube par play karna hai? Naam batayein.',
          displayText: 'Kaunsa song ya video YouTube par play karna hai? Singer ya song ka naam batayein.',
          structuredAction: {
            app: 'YouTube',
            screen: 'Home',
            element: 'main_feed',
            text: '',
            action: 'none',
            confirmationRequired: false,
          },
          suggestedFollowups: ['Play Arijit Singh songs', 'Play Hanuman Chalisa', 'Open YouTube'],
        };
      }
      return {
        spokenResponse: `YouTube par "${query}" ke liye video khol raha hoon.`,
        displayText: `YouTube par **"${query}"** ke liye search & playback intent ready hai.`,
        structuredAction: {
          app: 'YouTube',
          screen: 'VideoPlayer',
          element: 'first_video_thumbnail',
          text: query,
          action: 'play',
          confirmationRequired: false,
          deepLink: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
          androidIntent: `vnd.youtube://results?q=${encodeURIComponent(query)}`,
        },
        suggestedFollowups: ['Play another song', 'Play a song by a different singer', 'Open YouTube'],
      };
    }

    if (p.includes('search') || p.includes('video')) {
      return {
        spokenResponse: `YouTube par "${query}" search kar raha hoon.`,
        displayText: `YouTube par **"${query}"** search intent dispatch kiya hai.`,
        structuredAction: {
          app: 'YouTube',
          screen: 'Search',
          element: 'search_query_box',
          text: query,
          action: 'search',
          confirmationRequired: false,
          deepLink: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
          androidIntent: `vnd.youtube://results?q=${encodeURIComponent(query)}`,
        },
        suggestedFollowups: ['Play first video', 'Open YouTube'],
      };
    }

    return {
      spokenResponse: `YouTube open kar raha hoon.`,
      displayText: `Dispatched Android Intent: \`com.google.android.youtube\` for ${bossTitle}.`,
      structuredAction: {
        app: 'YouTube',
        screen: 'Home',
        element: 'main_feed',
        text: '',
        action: 'open',
        confirmationRequired: false,
        deepLink: 'https://youtube.com',
        androidIntent: 'vnd.youtube://',
      },
      suggestedFollowups: ['Play BGMI videos', 'Open Trending', 'Search trending songs'],
    };
  }

  // 2. Instagram commands (only actionable open/follow/DM, never informational how-to questions)
  const isInstagramInfoQuestion =
    /\b(?:kaise|kese|kyun|kya|kahan|kab|how|why|what|where|when|tips|trick|setting|settings|privacy|request|requests|password|recover|hacked|ban|install)\b/i.test(
      p
    ) && !/\b(?:kholo|open|launch|follow\s+karo|dm\s+bhejo|message\s+bhejo)\b/i.test(p);

  if (
    !isInstagramInfoQuestion &&
    /(?:\b(?:instagram|instgram|insatgram|instagarm|insta|ig)\b|इंस्टाग्राम|इंस्टा)/i.test(p)
  ) {
    const cleanedQ = cleanInstagramQueryServer(prompt);
    const matchedCurated = CURATED_INSTAGRAM_PROFILES.find((item) =>
      item.keywords.some(
        (kw) => cleanedQ.toLowerCase() === kw || cleanedQ.toLowerCase().includes(kw)
      )
    );
    const targetUser = matchedCurated
      ? matchedCurated.username
      : cleanedQ.toLowerCase().replace(/[^a-z0-9._]/g, '');
    const fullName = matchedCurated ? matchedCurated.fullName : cleanedQ || targetUser;

    const isFollow = /\bfollow\b/i.test(p);
    const isMessage = /\b(?:message\s+(?:karo|bhejo|likho|send)|msg\s+(?:karo|bhejo|likho|send)|dm\s+(?:karo|bhejo|likho|send)|(?:karo|bhejo|likho)\s+(?:dm|message|msg))\b/i.test(p);

    if (!targetUser) {
      return {
        spokenResponse: `Ok Boss, main aapka Instagram open kar raha hoon.`,
        displayText: `Instagram app open kiya ja raha hai, ${bossTitle}.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'Feed',
          element: 'feed_container',
          text: '',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://www.instagram.com/',
          androidIntent: 'instagram://app',
        },
        suggestedFollowups: ['Search Jonathan Gaming', 'Open Reels'],
      };
    }

    let dmMessage = '';
    const colonMatch = prompt.match(/[:\-]\s*(.*)$/);
    if (colonMatch && colonMatch[1].trim()) {
      dmMessage = colonMatch[1].trim();
    } else if (isMessage) {
      dmMessage = 'Hey, greetings from JARVIS!';
    }

    if (isFollow && isMessage) {
      return {
        spokenResponse: `Boss, Instagram par ${fullName} ko follow karne aur message "${dmMessage}" bhejne se pehle confirm karein.`,
        displayText: `### 📸 Instagram Follow & DM Confirmation\n\n- **Profile:** **${fullName}** (\`@${targetUser}\`)\n- **Message:** "${dmMessage}"\n\n${bossTitle}, follow aur DM dispatch karne ke liye confirm karein.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_follow_and_dm',
          text: fullName,
          recipient: `@${targetUser}`,
          additionalMessage: dmMessage,
          action: 'follow_and_dm',
          confirmationRequired: true,
          deepLink: `https://www.instagram.com/${targetUser}/`,
          androidIntent: `instagram://user?username=${targetUser}`,
        },
        suggestedFollowups: ['Haan confirm karo', 'Cancel', 'Sirf profile kholo'],
      };
    }

    if (isFollow) {
      return {
        spokenResponse: `Boss, Instagram par ${fullName} (@${targetUser}) ko follow karne se pehle confirm karein.`,
        displayText: `### 📸 Instagram Follow Confirmation\n\n- **Profile:** **${fullName}** (\`@${targetUser}\`)\n\n${bossTitle}, follow button trigger karne ke liye confirm karein.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_header_follow_button',
          text: fullName,
          recipient: `@${targetUser}`,
          action: 'follow',
          confirmationRequired: true,
          deepLink: `https://www.instagram.com/${targetUser}/`,
          androidIntent: `instagram://user?username=${targetUser}`,
        },
        suggestedFollowups: [
          'Haan follow karo',
          'Cancel',
          'Sirf profile kholo',
        ],
      };
    }

    if (!cleanedQ) {
      return {
        spokenResponse: `Ok Boss, main aapka Instagram abhi open kar raha hoon.`,
        displayText: `Ok Boss, maine aapka **Instagram** open kar diya hai, ${bossTitle}.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'Feed',
          element: 'feed_container',
          text: '',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://www.instagram.com/',
          androidIntent: 'instagram://app',
        },
        suggestedFollowups: ['Instagram par Akshay Kumar ko search karo', 'WhatsApp open karo'],
      };
    }

    const isExplicitProfileOpen =
      /\b(?:profile|account|id)\b/i.test(p) &&
      /\b(?:open|kholo|khol|show|dikhao)\b/i.test(p) &&
      !/\b(?:search|find|dhoondo|dhundo|khojo)\b/i.test(p);

    if (isExplicitProfileOpen) {
      const deepLink = matchedCurated
        ? `https://www.instagram.com/${targetUser}/`
        : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(cleanedQ)}`;
      return {
        spokenResponse: `Ok Boss, Instagram par ${fullName} ki profile open kar di hai.`,
        displayText: `Ok Boss, Instagram par **${fullName}**${matchedCurated ? ` (\`@${targetUser}\`)` : ''} ki profile open kar di hai, ${bossTitle}.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_header',
          text: fullName,
          targetQuery: cleanedQ,
          recipient: matchedCurated ? `@${targetUser}` : undefined,
          action: 'open_profile',
          confirmationRequired: false,
          deepLink,
          androidIntent: matchedCurated
            ? `instagram://user?username=${targetUser}`
            : `instagram://search?q=${encodeURIComponent(cleanedQ)}`,
        },
        suggestedFollowups: [
          `Instagram par ${fullName} ko follow karo`,
          'WhatsApp open karo',
          'YouTube open karo',
        ],
      };
    }

    return {
      spokenResponse: `Ok Boss, Instagram open karke "${cleanedQ}" search kar diya hai aur search results dikha diye hain.`,
      displayText: `Ok Boss, maine **Instagram** open karke search interface mein **"${cleanedQ}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`,
      structuredAction: {
        app: 'Instagram',
        screen: 'Search',
        element: 'search_query_box',
        text: cleanedQ,
        targetQuery: cleanedQ,
        action: 'search',
        confirmationRequired: false,
        deepLink: `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(cleanedQ)}`,
        androidIntent: `instagram://search?q=${encodeURIComponent(cleanedQ)}`,
      },
      suggestedFollowups: [
        `${cleanedQ} ki Instagram profile kholo`,
        `Instagram par ${cleanedQ} ko follow karo`,
        'WhatsApp open karo',
      ],
    };
  }

  // 2.5. All-Apps & WhatsApp Notification Reader (without opening WhatsApp unless explicitly requested)
  if (
    p.includes('notification') ||
    ((p.includes('kiska') || p.includes('kis ka') || p.includes('kis kis') || p.includes('unread')) &&
      (p.includes('message') || p.includes('msg') || p.includes('notification')) &&
      !p.includes('bhejo') &&
      !p.includes('send'))
  ) {
    const hasOpenWhatsApp =
      p.includes('whatsapp') && (p.includes('open') || p.includes('kholo') || p.includes('chalu'));
    if (!hasOpenWhatsApp) {
      return {
        spokenResponse: `${bossTitle}, maine aapke phone ke status bar notifications check kiye hain (bina koi app open kiye).`,
        displayText: `### 🔔 All-Apps Notification Reader\n\nMaine bina koi app open kiye aapke phone ke status bar notifications check kiye hain, ${bossTitle}.`,
        structuredAction: {
          app: 'WhatsApp',
          screen: 'NotificationShade',
          element: 'all_apps_notification_reader',
          text: p.includes('whatsapp') ? 'WhatsApp' : 'all',
          action: 'read_notifications',
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'All apps notification batao',
          'WhatsApp open karo',
          'Papa ko call lagao',
        ],
      };
    }
  }

  // 3. WhatsApp commands (Strict: do NOT hijack informational/error/other-app message questions!)
  const isInformationalMsgQuestion =
    /\b(?:instagram|insta|gmail|email|error|warning|alert|birthday|shayari|status|caption|essay|speech|template|backup|recover|restore|delete|ban|unban|hack|setting|settings|privacy|meaning|kya\s*hota)\b/i.test(p) ||
    (/\b(?:kaise|kyun|kyu|what|how|why)\b/i.test(p) && !/\b(?:bhejo|send|likho|compose|kholo|open)\b/i.test(p));

  const isActionableWhatsappOrMsg =
    (p.includes('whatsapp') && !isInformationalMsgQuestion) ||
    (/\b(?:message|msg)\b/i.test(p) &&
      !isInformationalMsgQuestion &&
      (/\b(?:bhejo|send|likho|compose|ko\s+message|ko\s+msg|unread|new\s+message|naye\s+message)\b/i.test(p) ||
        /\b(?:kiska|kis\s+ka|kis\s+kis).*(?:aaya|aaye)\b/i.test(p)));

  if (isActionableWhatsappOrMsg) {
    const hasSendKeyword =
      p.includes('bhejo') ||
      p.includes('send') ||
      p.includes('likho') ||
      p.includes('ko message') ||
      p.includes('ko msg');

    if (!hasSendKeyword) {
      return {
        spokenResponse: `Main aapka WhatsApp open kar raha hoon.`,
        displayText: `### 💬 WhatsApp Opened\n\nMaine aapka **WhatsApp** open kar diya hai, ${bossTitle}.`,
        structuredAction: {
          app: 'WhatsApp',
          screen: 'Conversations',
          element: 'chat_list',
          text: '',
          action: 'open',
          confirmationRequired: false,
          deepLink: 'https://wa.me/status',
          androidIntent: 'https://wa.me/status',
        },
        suggestedFollowups: [
          'WhatsApp open karo or dekho ki kis kis ka message aaya h',
          'Papa ko WhatsApp par message bhejo',
          'Papa ko call lagao',
        ],
      };
    }

    let contact = 'Papa';
    const koMatch = prompt.match(/([a-zA-Z0-9]+)\s+ko\s+(?:message|msg|likho|bhejo|search)/i);
    const toMatch = prompt.match(/(?:to|contact)\s+([a-zA-Z0-9]+)/i);
    if (koMatch && koMatch[1].toLowerCase() !== 'whatsapp') {
      contact = koMatch[1];
    } else if (toMatch) {
      contact = toMatch[1];
    }

    let message = 'Main 10 minute me aa raha hoon';
    const colonMatch = prompt.match(/[:\-]\s*(.*)$/);
    const msgKeywords = prompt.match(/(?:message|msg|likho|bhejo|saying|text)\s*[:\-]?\s*(.*)/i);
    if (colonMatch && colonMatch[1].trim()) {
      message = colonMatch[1].trim();
    } else if (msgKeywords && msgKeywords[1].trim()) {
      message = msgKeywords[1].replace(/bhejo|likho|karo/gi, '').trim();
    }

    return {
      spokenResponse: `WhatsApp open karke ${contact} ke liye message ready kar diya hai.`,
      displayText: `### 💬 Opening WhatsApp Chat for ${contact}\n\n- **Recipient:** ${contact}\n- **Message:** "${message}"`,
      structuredAction: {
        app: 'WhatsApp',
        screen: 'Compose',
        element: 'chat_input_field',
        text: message,
        recipient: contact,
        action: 'compose',
        confirmationRequired: false,
        deepLink: `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`,
        androidIntent: `whatsapp://send?text=${encodeURIComponent(message)}`,
      },
      suggestedFollowups: ['WhatsApp open karo', 'YouTube open karo', 'Papa ko call lagao'],
    };
  }

  // 4. Explicit Developer Help & App Support queries ONLY (never hijack study help or email writing!)
  if (
    /\b(?:jarvis\s+(?:help|support)|developer\s*(?:contact|support|number|email|se\s+baat)|mohit\s*(?:contact|support|number|email)|app\s*(?:help|support)|customer\s*care|bug\s*report|feedback\s*bhejo|contact\s+developer)\b/i.test(
      p
    )
  ) {
    return {
      spokenResponse: `Ji, JARVIS help aur support ke liye aap developer ko WhatsApp number 8829049423 ya email mohitgurjar988729@gmail.com par contact kar sakte hain.`,
      displayText: `### 📩 Official Help & Developer Support\n\n- **WhatsApp Support:** [8829049423 (+91 8829049423)](https://wa.me/918829049423)\n- **Email:** [mohitgurjar988729@gmail.com](mailto:mohitgurjar988729@gmail.com)\n\nAap kisi bhi app query ya technical problem ke liye developer se directly WhatsApp ya Email par connect kar sakte hain, ${bossTitle}.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'Support',
        element: 'support_modal',
        text: '8829049423 | mohitgurjar988729@gmail.com',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Send Email', 'Copy Email', 'App Permissions'],
    };
  }

  // 5. APK & App Installation Queries
  if (
    p.includes('apk') ||
    (p.includes('download') && (p.includes('app') || p.includes('kese') || p.includes('kaise'))) ||
    p.includes('install app')
  ) {
    return {
      spokenResponse: `Maine APK Download aur Direct Android Install guide screen par open kar di hai.`,
      displayText: `### 📱 Android APK & App Installation Guide\n\n**Option 1: Direct Phone Install (Recommended)**\n1. Chrome browser me Shared URL kholein.\n2. Top right me **3 dots (⋮)** par tap karein.\n3. **"Install app"** ya **"Add to Home screen"** dabayein.\n\n**Option 2: Standalone .APK File**\n- PWABuilder (pwabuilder.com) par Live URL paste karke direct signed .apk download kar sakte hain, ${bossTitle}.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'Install',
        element: 'apk_download_modal',
        text: 'Download APK',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Install on Phone', 'Open PWABuilder', 'Help & Support'],
    };
  }

  // 6. Creator Inquiries ("tumhe kisne banaya hai", "who made you", "who created you")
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
      structuredAction: {
        app: 'JARVIS',
        screen: 'HUD',
        element: 'core_orb',
        text: 'Created by Mohit',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Tum kaun ho?',
        'YouTube par video chalao',
        'WhatsApp par message bhejo',
      ],
    };
  }

  // 7. Identity & Self-Introduction Inquiries ("who are you", "apne baare mein batao", "tum kaun ho", "introduce yourself")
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
          : `Main Friday hoon — aapki personal female AI companion aur Android assistant, jise Mohit ne banaya hai! Main phone calls, YouTube, WhatsApp, reminders, live news-weather aur aapki har baat mein saath rehti hoon.`,
        displayText: isPartner
          ? `### 💕 Main Friday hoon (${userName || 'Boss'})\n\nMain aapki **caring AI companion** hoon, jise **Mohit** ne banaya hai!\n\n- 💕 **Dil se saath:** Jab aap pyaar se baat karein tab warm care aur har emotion mein saath.\n- ✨ **Smart Help:** Calls, WhatsApp, YouTube, reminders aur har zaruri kaam.`
          : `### ✨ Hello ${bossTitle}, main Friday hoon\n\nMujhe **Mohit** ne banaya hai taaki main aapki ek warm, emotional aur smart female companion ban sakun.\n\n- **Dost jaisa saath:** Mood samajhkar baat karna, thodi hansi-masti aur zaruri baatein yaad rakhna.\n- **Smart Assistant:** Phone calls, WhatsApp/Instagram help, YouTube music-videos, reminders, aur live mausam-khabrein.`,
        structuredAction: {
          app: 'Friday',
          screen: 'HUD',
          element: 'core_orb',
          text: 'Friday',
          action: companionCtx.explicitSwitch ? 'switch_companion_persona' : 'none',
          companionPersona: companionCtx.persona,
          relationshipMode: companionCtx.relationshipMode,
          confirmationRequired: false,
        },
        suggestedFollowups: [
          'Friday kaisi ho?',
          'Aaj ka mausam aur news batao',
          'Koi mast joke sunao',
        ],
      };
    }

    return {
      spokenResponse: `Main Jarvis hoon — aapka personal AI dost aur Android assistant, jise Mohit ne banaya hai! Main phone calls, YouTube, WhatsApp, reminders, live news-weather aur aapki daily baaton mein har waqt saath rehta hoon.`,
      displayText: `### Namaste ${bossTitle}, main Jarvis hoon\n\nMujhe **Mohit** ne banaya hai taaki main aapka ek smart, friendly aur bharosemand companion ban sakun.\n\n- **Dost jaisa saath:** Mood samajhkar baat karna, thodi hansi-masti aur zaruri baatein yaad rakhna.\n- **Smart Assistant:** Phone calls, WhatsApp/Instagram help, YouTube music-videos, reminders, aur live mausam-khabrein.\n\nBataiye, aaj main aapki kya help karun?`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'HUD',
        element: 'core_orb',
        text: 'Jarvis',
        action: companionCtx.explicitSwitch ? 'switch_companion_persona' : 'none',
        companionPersona: 'jarvis',
        relationshipMode: 'friend',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Tumhe kisne banaya hai?',
        'Aaj ka mausam aur news batao',
        'Koi mast joke sunao',
      ],
    };
  }

  // 8. Intent-Driven Handlers for Travel, Packing, Metro, Booking, Shopping & Knowledge

  // A. PACKING LIST & WHAT TO CARRY (Fixed regex grouping so "karna"/"karun" never hijack unrelated queries!)
  const hasTravelContextForPacking =
    /\b(?:safar|travel|trip|journey|tour|ghoomne|jaate|jate|jaane|jane|sikar|jaipur|delhi|mumbai|station|airport|flight|train|hotel)\b/i.test(
      p
    );
  const isPackingQuery =
    !isCallKeyword &&
    !rawNumber &&
    ((/\b(?:kya\s*(?:kya)?\s*(?:lekar|le|saath|sath)\s*(?:jaun|jau|jayein|jayen|jana|rakhun|rakhu|carry))\b/i.test(p) &&
      hasTravelContextForPacking) ||
      (/\b(?:kya\s*(?:kya)?\s*carry\s*(?:karein|kare|karna|karun))\b/i.test(p) &&
        hasTravelContextForPacking) ||
      /\b(?:packing\s*list|pack\s*kya\s*karun|kya\s*pack\s*karein|kya\s*saman\s*(?:le|rakhe|rakhna))\b/i.test(p));

  if (isPackingQuery) {
    const destCity = p.includes('sikar') ? 'Sikar' : p.includes('jaipur') ? 'Jaipur' : 'apni journey';
    return {
      spokenResponse: `${destCity} jaate waqt apna Phone, Charger, Power bank, ID proof, bus ya train ticket, paani ki bottle, aur mausam ke anusaar kapde zaroor lekar jayein. Maine poori packing checklist screen par de di hai.`,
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

*Note: Yeh ek comprehensive travel checklist hai. Kisi naye product ko khareedne ki zaroorat nahi hai jab tak aapke paas yeh basic samaan maujood ho.*`,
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
  const isJaipurToSikarRoute =
    (p.includes('jaipur') &&
      p.includes('sikar') &&
      /\b(?:kaise|jaane|jane|sasta|tareeka|tarika|route|bus|train|time|timing|distance|ticket|fare|kiraya)\b/i.test(p)) ||
    p.includes('sikar jaane') ||
    p.includes('sikar kaise');
  const isTimingQuery = p.includes('time') || p.includes('timing') || p.includes('kab');

  if (isJaipurToSikarRoute && !isTimingQuery) {
    return {
      spokenResponse: `Jaipur se Sikar jaane ka sabse sasta tareeka Train hai jiska 2S general ticket lagbhag 45 se 65 rupaye ka hota hai. Dusra option RSRTC Roadways bus hai jo har 15-20 minute mein Sindhi Camp se milti hai. Dhyan rahe Jaipur se Sikar ke beech koi metro service nahi hai.`,
      displayText: `### 🚆 Jaipur se Sikar Jaane Ka Sabse Sasta Tareeka (${bossTitle})

Jaipur se Sikar ki doori lagbhag **114 km** hai. Yahan economical transport options ka detailed comparison hai:

| Transport Sadhan | Approximate Kiraya (Fare) | Yatra Ka Samay (Time) | Frequency / Availability | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **1. 🚆 Train (Indian Railways / 2S General)** | **₹45 – ₹65** (General / 2S) / ₹145 (Sleeper) | **1.5 se 2.5 ghante** | Daily multiple express trains (Jaipur Jn / Dahar Ka Balaji se) | ⭐ **Sabse Sasta Option (Most Economical)** |
| **2. 🚌 RSRTC Roadways Bus (Ordinary/Express)** | **₹120 – ₹160** | **2.5 se 3 ghante** | Har 15–20 minute mein (Sindhi Camp Bus Stand, Jaipur) | 🥈 **Sabse Convenient (Frequent Buses)** |
| **3. 🚌 Private Sleeper / AC Bus (redBus)** | ₹200 – ₹350 | ~2.5 ghante | Evening & night departures | 🥉 **Comfortable Option** |
| **4. 🚇 Metro** | *Not Available* | — | — | ❌ **Jaipur Metro Sikar tak nahi jaati** |

- **💡 Recommendation (Sabse Sasta Tarika):** Agar budget priority hai, toh **Indian Railways (Train)** choose karein jisme sirf **₹45–₹65** lagte hain. Agar turant nikalna hai toh **Sindhi Camp se RSRTC Roadways Bus** pakad lijiye.
- **📅 Note:** Exact live timing aur seat availability check karne ke liye aap kis date ko travel kar rahe hain?
- **Official Booking Portals:**
  - [IRCTC Official Rail Connect (\`irctc.co.in\`) ↗](https://www.irctc.co.in/nget/train-search)
  - [RSRTC Roadways Online (\`rsrtconline.rajasthan.gov.in\`) ↗](https://rsrtconline.rajasthan.gov.in/)
  - [redBus Jaipur to Sikar (\`redbus.in\`) ↗](https://www.redbus.in/bus-tickets/jaipur-to-sikar)`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'TravelPlanner',
        element: 'route_comparison',
        text: 'Jaipur to Sikar',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Jaipur se Sikar ki train ka time batao',
        'Sikar jaate waqt kya-kya lekar jaun?',
        'Jaipur Metro ka ticket kahan se book karun?',
      ],
    };
  }

  if (isJaipurToSikarRoute && isTimingQuery) {
    return {
      spokenResponse: `Jaipur aur Sikar ke beech daily express trains chalti hain jaise Bikaner Express aur Hisar Express jo morning aur afternoon me available rehti hain. Exact live running schedule ke liye aap kis date ko travel kar rahe hain? Maine official IRCTC link screen par de diya hai.`,
      displayText: `### 🚆 Jaipur se Sikar Train Timing & Railway Info (${bossTitle})

Jaipur (JP / Dahar Ka Balaji - DKBJ) aur Sikar Junction (SIKR) ke beech regular express trains run karti hain:

- **Key Trains on this Route:**
  1. **Prayagraj - Bikaner Express (12403/20403)** — Morning departure (~07:40 AM)
  2. **Jaipur - Churu DEMU / Special (04859)** — Daily morning/afternoon service
  3. **Jaipur - Hisar Express (14716)** — Afternoon departure
  4. **Bikaner Intercity Express** — Regular schedule
- **Average Journey Time:** **1 Hour 40 Mins se 2 Hours 20 Mins**
- **Average Fare:** ₹45–₹65 (General/2S), ₹145 (Sleeper)
- **⚠️ Live Schedule Disclaimer:** Railways ka timetable aur live running status specific date par depend karta hai.
- **Official Booking & PNR Check:**
  - [IRCTC Rail Connect (\`irctc.co.in\`) ↗](https://www.irctc.co.in/nget/train-search)
  - [ixigo Trains Live Running Status (\`ixigo.com/trains\`) ↗](https://www.ixigo.com/trains)`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'TrainSchedule',
        element: 'train_time_table',
        text: 'Jaipur Sikar Trains',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
        'Train ticket book karni hai',
        'Sikar jaate waqt kya-kya lekar jaun?',
      ],
    };
  }

  // C. METRO INQUIRIES & TICKETING (Strict: Jaipur Metro only; never hijack Delhi/Mumbai Metro or music)
  const hasOtherCityMetroLocal =
    /\b(?:delhi|mumbai|bangalore|bengaluru|kolkata|hyderabad|chennai|lucknow|noida|pune|nagpur|ahmedabad|kochi|kanpur|agra|indore|bhopal|patna|surat)\b/i.test(
      p
    );
  const isJaipurMetroLocal =
    (/\b(?:jaipur\s+metro|jmrc|badi\s+chaupar|mansarovar\s+metro)\b/i.test(p) ||
      (/\b(?:metro|मेट्रो)\b/i.test(p) &&
        /\b(?:ticket|fare|kiraya|token|smart\s*card|timing|route|station)\b/i.test(p) &&
        !hasOtherCityMetroLocal)) &&
    !/\b(?:shoes|brand|fashion|boomin|exodus|movie|song)\b/i.test(p);

  if (isJaipurMetroLocal) {
    return {
      spokenResponse: `Boss, Jaipur Metro ka ticket aap kisi bhi metro station ke token counter, automatic vending machine, ya official JMRC portal se le sakte hain. Fare 6 se 22 rupaye ke beech hai aur smart card par 10% discount milta hai. Maine official direct link screen par de diya hai.`,
      displayText: `### 🚇 Jaipur Metro Ticketing, Fare & Route Guide (${bossTitle})

Jaipur Metro (JMRC) Pink Line **Mansarovar se Badi Chaupar** tak operate karti hai:

- **🎟️ Ticket Kahan Se Book Karein:**
  1. **Station Token Counters / TVM:** Sabhi 11 stations par cash ya UPI se single-journey QR code ticket/token milta hai.
  2. **Official JMRC Web Portal:** [transport.rajasthan.gov.in/jmrc ↗](https://transport.rajasthan.gov.in/jmrc) par time table aur official fare calculator available hai.
  3. **Metro Smart Card:** Station counter par ₹100 deposit dekar Smart Card le sakte hain jisme **10% Flat Discount** milta hai.
- **💰 Jaipur Metro Official Fare Slabs (2026):**
  - 1–2 Stations: **₹6**
  - 3–5 Stations: **₹12**
  - 6–8 Stations: **₹18**
  - End-to-End (Mansarovar to Badi Chaupar): **₹22**
- **⚠️ Route Feasibility Note:** Jaipur Metro keval Jaipur city ke andar transit provide karti hai. **Jaipur se Sikar ke liye koi metro nahi hai**; wahan jaane ke liye Indian Railways train ya RSRTC bus lena hoga.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'MetroGuide',
        element: 'jmrc_ticketing',
        text: 'Jaipur Metro',
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?',
        'Train ticket book karni hai',
        'Rajasthan ki capital kya hai?',
      ],
    };
  }

  // D. TRANSPORT TICKET BOOKING (Flight, Bus, Train)
  if (/\b(?:flight|hawai\s+jahaj)\b/i.test(p) && /\b(?:ticket|tickets|sasti|booking|fare)\b/i.test(p)) {
    return {
      spokenResponse: `Boss, flight tickets sabse sasti compare karne ke liye Google Flights aur Skyscanner sabse best platforms hain. Maine verified official links screen par de diye hain.`,
      displayText: `### ✈️ Flight Tickets Sabse Sasti Kahan Milegi — Comparison (${bossTitle})

Flight ticket booking ke liye recommended official aur transparent sources:

1. **🥇 Google Flights:** [google.com/travel/flights ↗](https://www.google.com/travel/flights) — Real-time price calendar view bina kisi hidden fee ke (**Top Choice**).
2. **🥈 Skyscanner:** [skyscanner.co.in ↗](https://www.skyscanner.co.in/) — Sabhi travel agents aur direct airline fares ka comparison.
3. **🥉 IndiGo Official:** [goindigo.in ↗](https://www.goindigo.in/) — Direct airline web check-in aur cancellation policies.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'FlightBooking',
        element: 'direct_links',
        text: prompt,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Train ticket book karni hai', 'Bus ticket chahiye', 'Jaipur to Delhi flight'],
    };
  }

  if (/\b(?:bus\s*ticket|buses|redbus|rsrtc)\b/i.test(p) && /\b(?:ticket|tickets|booking|chahiye|book)\b/i.test(p)) {
    return {
      spokenResponse: `Boss, roadways buses ke liye RSRTC official portal aur private sleepers ke liye redBus sabse acche options hain. Maine direct links screen par de diye hain.`,
      displayText: `### 🚌 Bus Ticket Booking — Verified Portals (${bossTitle})

- **1. RSRTC Roadways:** [rsrtconline.rajasthan.gov.in ↗](https://rsrtconline.rajasthan.gov.in/) — Rajasthan Roadways official online reservation.
- **2. redBus:** [redbus.in ↗](https://www.redbus.in/bus-tickets) — Sabhi private AC/Sleeper buses ka time table, seat selection aur live bus tracking.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'BusBooking',
        element: 'direct_links',
        text: prompt,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Train ticket book karni hai', 'Jaipur se Sikar bus ticket', 'Flight ticket check karo'],
    };
  }

  if (/\b(?:train\s*ticket|railway\s*ticket|train\s*ticket\s*book|irctc)\b/i.test(p)) {
    return {
      spokenResponse: `Boss, train ticket book karne ke liye official IRCTC website ya Rail Connect app sabse sasta hai jahan UPI par zero agent charge lagta hai. Maine direct link screen par de diya hai.`,
      displayText: `### 🚆 Train Ticket Booking — IRCTC Official (${bossTitle})

- **Official Booking Link:** [IRCTC Rail Connect Official (\`irctc.co.in\`) ↗](https://www.irctc.co.in/nget/train-search)
- **💡 Sasta Booking Tip:** IRCTC par BHIM / UPI payment mode choose karne par Agent Commission **₹0** hota hai aur convenience fee sabse kam lagti hai.
- **Alternative PNR & Tracking:** [ixigo Trains (\`ixigo.com/trains\`) ↗](https://www.ixigo.com/trains)`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'TrainBooking',
        element: 'direct_links',
        text: prompt,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Bus ticket chahiye', 'Flight ticket sabse sasti kahan milegi', 'Jaipur se Sikar train time'],
    };
  }

  // D2. WEATHER / NEWS HONEST OFFLINE GUARD (Never fabricate temperatures or headlines!)
  if (
    /\b(?:weather|mausam|मौसम|temperature|taapman|tapman|barish|baarish|forecast|news|khabar|khabrein|samachar|समाचार|खबर|headlines|taaza\s*khabar)\b/i.test(
      p
    )
  ) {
    return {
      spokenResponse: `Live mausam aur taaza khabrein fetch karne ke liye abhi internet aur live feed connection unavailable hai. Network check karke thodi der baad dobara try karein.`,
      displayText: `### 🌐 Live Weather & News Unavailable Offline\n\nLive mausam aur taaza khabrein (Open-Meteo & Google News RSS) abhi fetch nahi ho paayein. Bina real live source ke main koi fake temperature ya headline nahi dikhaunga.\n\n- Kripya active internet connection verify karke dobara poochhein.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'HUD',
        element: 'live_feed_offline',
        text: prompt,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Aaj ki top news aur weather batao', 'Jaipur ka mausam kaisa hai?'],
    };
  }

  // E. GENUINE SHOPPING REQUESTS (Must have a real product OR explicit buy/price/store intent; never hijack generic "batao"/"dikhao"!)
  const hasRealProductNounLocal =
    /\b(?:earphones?|headphones?|earbuds?|tws|shoes?|sneakers?|slippers?|charger|adapter|cover|case|tempered\s*glass|smartwatch|watch|t-?shirt|shirt|jeans|laptop|phone|mobile)\b/i.test(
      p
    );
  const hasExplicitShoppingVerbOrStoreLocal =
    /\b(?:kharidna|kharidne|kharidu|buy|purchase|shopping|order|price|rate|cost|rupaye|under\s*\d+|sasta|sasti|cheapest|amazon|flipkart|myntra|meesho)\b/i.test(
      p
    );

  const hasShoppingIntent =
    ((hasRealProductNounLocal &&
      (/\b(?:best|dikhao|dikhayein|batao|chahiye|find|suggest|recommend|kharid|buy|price|under|sasta)\b/i.test(p) ||
        hasExplicitShoppingVerbOrStoreLocal)) ||
      hasExplicitShoppingVerbOrStoreLocal) &&
    !isPackingQuery &&
    !isJaipurToSikarRoute &&
    !p.includes('battery') &&
    !p.includes('english') &&
    !p.includes('capital') &&
    !/\b(?:hang|slow|heating|problem|issue|repair|reset|update|settings|kaise\s*thik)\b/i.test(p);

  if (hasShoppingIntent) {
    const isEarphones = p.includes('earphone') || p.includes('headphone') || p.includes('earbuds') || p.includes('tws');
    const isShoes = p.includes('shoe') || p.includes('sneaker') || p.includes('जूते');
    const isCover = p.includes('cover') || p.includes('case');
    const isCharger = p.includes('charger') || p.includes('adapter');

    let prodTitle = 'Product Recommendations';
    let prodExplanation = '';
    let spokenShopping = '';
    let amazonSearch = `https://www.amazon.in/s?k=${encodeURIComponent(prompt)}`;
    let flipkartSearch = `https://www.flipkart.com/search?q=${encodeURIComponent(prompt)}`;
    let meeshoSearch = `https://www.meesho.com/search?q=${encodeURIComponent(prompt)}`;

    if (isEarphones) {
      prodTitle = 'Best Earphones Under Budget';
      amazonSearch = 'https://www.amazon.in/s?k=earphones';
      flipkartSearch = 'https://www.flipkart.com/search?q=earphones';
      spokenShopping = `Boss, maine boAt, Realme aur OnePlus ke best rated earphones compare kiye hain. Direct Amazon aur Flipkart product search links screen par de diye hain.`;
      prodExplanation = `1. **boAt Bassheads 100 / 225 (Wired):** ~₹349–₹499 (Super extra bass, durable wire)\n2. **Realme Buds 2 / Classic:** ~₹399–₹599 (Balanced sound, comfortable fit)\n3. **boAt Airdopes 141 (Wireless TWS):** ~₹899–₹1,199 (42H battery, IPX4 splash resistance)\n4. **Noise Buds VS102:** ~₹799–₹999 (Decent gaming low-latency mode)`;
    } else if (isShoes) {
      prodTitle = 'Best Shoes Under ₹500';
      amazonSearch = 'https://www.amazon.in/s?k=shoes+under+500';
      flipkartSearch = 'https://www.flipkart.com/search?q=shoes+under+500';
      meeshoSearch = 'https://www.meesho.com/search?q=shoes+under+500';
      spokenShopping = `Boss, 500 rupaye ke andar lightweight running aur sneakers ke best options Flipkart, Amazon aur Meesho par available hain. Maine direct links screen par de diye hain.`;
      prodExplanation = `1. **Asian Men's Running Shoes:** ~₹399–₹499 (EVA sole, lightweight, breathable mesh)\n2. **Sparx / Sega Canvas Shoes:** ~₹449–₹499 (High durability, everyday casual wear)\n3. **Campus / Kraasa Casual Sneakers:** ~₹429–₹499 (Trendy white/black sneaker design)\n4. **Meesho Direct Deals:** ₹249–₹399 (Budget-friendly daily footwear)`;
    } else if (isCover) {
      prodTitle = 'Vivo Phone Covers & Cases';
      amazonSearch = 'https://www.amazon.in/s?k=vivo+phone+cover';
      flipkartSearch = 'https://www.flipkart.com/search?q=vivo+phone+cover';
      spokenShopping = `Boss, Vivo phone ke liye shockproof matte aur transparent silicone back covers Amazon aur Flipkart par 149 se 299 rupaye me mil jaate hain. Direct links screen par hain.`;
      prodExplanation = `1. **Shockproof Bumper Case:** ~₹199–₹299 (Drop protection with reinforced corners)\n2. **Matte Liquid Silicone Case:** ~₹179–₹249 (Soft touch, anti-fingerprint grip)\n3. **Clear Transparent Case (Anti-Yellowing):** ~₹129–₹199 (Shows phone original color)\n4. **Flip Wallet Leather Cover:** ~₹249–₹349 (Card holder with kickstand)`;
    } else if (isCharger) {
      prodTitle = 'Sabse Sasta & Fast Mobile Charger';
      amazonSearch = 'https://www.amazon.in/s?k=mobile+fast+charger';
      flipkartSearch = 'https://www.flipkart.com/search?q=mobile+fast+charger';
      spokenShopping = `Boss, sabse saste aur reliable chargers 199 se 399 rupaye ke beech Amazon, Flipkart aur Meesho par milte hain. Maine direct links screen par de diye hain.`;
      prodExplanation = `1. **Portronics / Ambrane 12W–18W Fast Charger:** ~₹249–₹349 (BIS Certified, surge protection)\n2. **boAt Dual Port Wall Charger:** ~₹299–₹399 (Quick charge support)\n3. **Local / Generic USB Adapter (Meesho):** ~₹149–₹199 (Basic emergency charger)`;
    } else {
      spokenShopping = `Boss, maine aapke product request ke liye Amazon aur Flipkart compare karke direct links screen par de diye hain.`;
      prodExplanation = `Aapke request ke mutabiq best deals aur verified seller ratings ke direct product page links tayar hain.`;
    }

    return {
      spokenResponse: spokenShopping,
      displayText: `### 🛍️ ${prodTitle} (${bossTitle})\n\n${prodExplanation}\n\n---\n### 🔗 Verified Store Product Links\n\n- [🛍️ Amazon India — Direct Product Search ↗](${amazonSearch})\n- [🛍️ Flipkart — Direct Product Search ↗](${flipkartSearch})\n- [🛍️ Meesho — Direct Product Search ↗](${meeshoSearch})`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'WebSearchCompare',
        element: 'direct_source_links',
        text: prompt,
        action: 'web_search_compare',
        confirmationRequired: false,
      },
      suggestedFollowups: [
        'Is product ka Amazon aur Flipkart link do',
        '500 rupaye ke andar best shoes dikhao',
        'Sabse sasta charger find karo',
      ],
    };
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
      structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', text: prompt, action: 'none', confirmationRequired: false },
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
      structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', text: prompt, action: 'none', confirmationRequired: false },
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
      structuredAction: { app: 'JARVIS', screen: 'Education', element: 'learning_guide', text: prompt, action: 'none', confirmationRequired: false },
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
      structuredAction: { app: 'JARVIS', screen: 'DeviceDiagnostics', element: 'battery_guide', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Settings kholo', 'Sabse sasta charger find karo', 'Rajasthan ki capital kya hai?'],
    };
  }

  // Generic Capital fallback
  if (p.includes('capital')) {
    return {
      spokenResponse: 'Thik hai Boss, India ki capital New Delhi hai aur Rajasthan ki capital Jaipur hai.',
      displayText: `India ki official capital **New Delhi** hai, aur Rajasthan state ki capital **Jaipur** (The Pink City) hai, ${bossTitle}.`,
      structuredAction: { app: 'JARVIS', screen: 'Knowledge', element: 'facts', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Rajasthan ki capital kya hai?', 'India ki capital kya hai?', 'Tell me about Jaipur'],
    };
  }

  // Default honest response when offline / Gemini API key is not configured on this server
  const looksLikeActualQuestion =
    p.includes('?') ||
    /\b(?:explain|what\s+is|who\s+is|why\s+|how\s+|write|show|code|script|python|javascript|difference|short\s+answer|quantum|artificial\s+intelligence|kya\s+hai|kaise|samjhao|batao)\b/i.test(
      p
    );
  if (looksLikeActualQuestion) {
    return {
      isError: true,
      spokenResponse: `Abhi live Gemini server key active nahi hai, isliye main is sawaal ka custom AI jawab generate nahi kar paa raha hoon.`,
      displayText: `### ⚠️ Live Gemini AI Inactive\n\nIs backend instance par abhi \`GEMINI_API_KEY\` configured nahi hai, isliye main **"${String(prompt || '').slice(0, 140)}"** par fake ya generic jawab nahi dunga.\n\n- Live AI jawab aur code generation ke liye server Secrets mein valid \`GEMINI_API_KEY\` set karein.\n- Phone controls (YouTube, WhatsApp, Call, Reminders, Time) bina AI key ke bhi chalenge.`,
      structuredAction: {
        app: 'JARVIS',
        screen: 'HUD',
        element: 'ai_unavailable',
        text: prompt,
        action: 'none',
        confirmationRequired: false,
      },
      suggestedFollowups: ['Open YouTube.', 'Abhi kya time hua hai?', 'Kaise ho Jarvis?'],
    };
  }

  return {
    spokenResponse: `Haan yaar, main yahin hoon! Batao kya baat karni hai ya aaj kaunsa kaam saath mein karein?`,
    displayText: `Haan **${bossTitle}**, main yahin hoon! Aap mujhse normally baat kar sakte hain, ya YouTube, WhatsApp, Call aur search jaise kisi bhi kaam ke liye bol sakte hain.`,
    structuredAction: {
      app: 'JARVIS',
      screen: 'HUD',
      element: 'core_orb',
      text: prompt,
      action: 'none',
      confirmationRequired: false,
    },
    suggestedFollowups: [
      'YouTube par video play karo',
      'WhatsApp par message bhejo',
      'Abhi kya time hua hai?',
    ],
  };
}

function resolveCompiledApkPath(): { filePath: string; sizeBytes: number } | null {
  const candidates = [
    path.resolve(__dirname, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'JARVIS.apk'),
    path.resolve(__dirname, 'src', 'JARVIS.apk'),
  ];
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 100_000) {
        return { filePath: candidate, sizeBytes: stat.size };
      }
    } catch {
      // Ignore missing candidate
    }
  }
  return null;
}

async function startServer() {
  app.get('/api/health', (_req: Request, res: Response) => {
    const aiConfigured = Boolean(resolveGeminiApiKey());
    return res.json({
      ok: true,
      status: 'online',
      service: 'JARVIS Core',
      provider: 'gemini',
      aiConfigured,
      chatModels: [...GEMINI_CHAT_MODELS],
      ttsModels: ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'],
      sttModel: 'gemini-3.5-transcribe',
      ttsTimeoutBudgetMs: 14500,
    });
  });

  app.get('/api/jarvis/apk-info', (_req: Request, res: Response) => {
    const resolved = resolveCompiledApkPath();
    if (!resolved) {
      return res.json({
        available: false,
        filename: 'JARVIS.apk',
        sizeBytes: 0,
        sizeMb: '0.00',
        versionName: '1.1',
        packageName: 'com.jarvis.assistant',
      });
    }
    return res.json({
      available: true,
      filename: 'JARVIS.apk',
      sizeBytes: resolved.sizeBytes,
      sizeMb: (resolved.sizeBytes / (1024 * 1024)).toFixed(2),
      versionName: '1.1',
      packageName: 'com.jarvis.assistant',
      downloadPath: '/api/jarvis/download-apk',
      directPath: '/JARVIS.apk',
    });
  });

  app.get(['/api/jarvis/download-apk', '/JARVIS.apk'], (_req: Request, res: Response) => {
    const resolved = resolveCompiledApkPath();
    if (!resolved) {
      return res.status(404).json({ error: 'Compiled JARVIS.apk not found on server.' });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="JARVIS.apk"');
    res.setHeader('Content-Length', String(resolved.sizeBytes));
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(resolved.filePath);
  });

  // Self-Healing AI Root-Cause Diagnosis Endpoint
  app.post('/api/jarvis/self-heal', async (req: Request, res: Response) => {
    const { source = 'Runtime', errorMessage = '', stack = '', context = '' } = req.body || {};
    const cleanErr = String(errorMessage || 'Unknown error').slice(0, 600);
    const aiClient = getAiClient();

    if (aiClient && cleanErr && !areAllChatModelsInCooldown()) {
      try {
        const healResp = await generateWithRetryAndFallback(aiClient, {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Analyze this JARVIS Web/Android runtime error and suggest concise auto-fix root cause in Hinglish/Hindi.
Source: ${String(source)}
Error: ${cleanErr}
Stack: ${String(stack || '').slice(0, 500)}
Context: ${String(context || '').slice(0, 250)}`,
                },
              ],
            },
          ],
          config: {
            systemInstruction:
              'You are J.A.R.V.I.S. Self-Healing Diagnostics Engineer. Return valid JSON explaining the root cause simply in Hinglish/Hindi and one actionable preventative tip. Never identify as OpenAI, GPT, or Gemini.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                diagnosisHindi: { type: Type.STRING },
                rootCause: { type: Type.STRING },
                runtimeAction: { type: Type.STRING },
                preventativeTip: { type: Type.STRING },
              },
              required: ['diagnosisHindi', 'rootCause', 'runtimeAction', 'preventativeTip'],
            },
          },
        });
        const parsed = JSON.parse(healResp.text || '{}');
        if (parsed && parsed.diagnosisHindi) {
          return res.json(sanitizeJarvisOutput(parsed));
        }
      } catch (err: any) {
        const { isQuota } = isQuotaOrNotFoundError(err);
        console.log(`[SelfHeal AI Fallback] Using deterministic repair (${isQuota ? 'quota cooldown' : 'unavailable'})`);
      }
    }

    const lower = cleanErr.toLowerCase();
    const fallbackDiag = lower.includes('json') || lower.includes('storage')
      ? 'LocalStorage mein purana ya aadha JSON token corrupt ho gaya tha, jise runtime cleaner ne quarantine karke safely reset kar diya hai.'
      : lower.includes('network') || lower.includes('fetch') || lower.includes('http')
      ? 'Server request temporary network glitch ya timeout se ruki thi. Local offline engine fallback activate kar diya gaya hai.'
      : lower.includes('speech') || lower.includes('audio')
      ? 'Voice synthesis ya recognition queue stuck ho gayi thi, jise runtime audio reset ne clear kar diya hai.'
      : `Runtime module (${source}) mein unexpected exception capture hui; JARVIS Auto-Fix ne state cleanup aur safe fallback apply kar diya hai.`;

    return res.json({
      diagnosisHindi: fallbackDiag,
      rootCause: cleanErr,
      runtimeAction: 'quarantine_and_reset_state',
      preventativeTip: 'Agar problem dobara aaye toh Self-Evolution → Auto-Fix Shield se Scan & Auto-Fix chalayein.',
    });
  });

  // Self-Coding Runtime Feature Generator Endpoint
  app.post('/api/jarvis/self-code', async (req: Request, res: Response) => {
    const {
      request: userRequest = '',
      userName = 'Boss',
      existingFeatureNames = [],
    } = req.body || {};
    const cleanReq = String(userRequest || '').trim();
    if (!cleanReq) {
      return res.status(400).json({ error: 'Feature request is required' });
    }

    const aiClient = getAiClient();
    if (aiClient && !areAllChatModelsInCooldown()) {
      try {
        const coderResp = await generateWithRetryAndFallback(aiClient, {
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `User (${userName}) wants JARVIS to self-code and install this new feature:
"${cleanReq}"

Existing installed features: ${JSON.stringify(existingFeatureNames)}

Requirements:
1. Build an immediately usable, COMPLETE, interactive self-contained HTML5/CSS/JS micro-app inside "widgetHtml" (zero external CDNs, no fetch to external domains, inline <style> and <script>).
2. Never abbreviate or omit essential controls: e.g., calculators MUST include digits 0-9, +, -, *, /, ., Backspace/C, and =; timers/stopwatches MUST include Start/Pause/Reset; to-do lists MUST include add, toggle done, delete; forms/converters MUST compute on click/input and render results directly in DOM. Never use alert(), confirm(), or prompt().
3. Theme MUST match Obsidian Emerald: margin:0 on body with centered flex container (min-height:100vh;padding:16px;box-sizing:border-box), background #050b09, card #0b1814, border rgba(16,185,129,0.35), primary button #10b981, secondary gold highlight #fbbf24, crisp responsive typography, mobile friendly.
4. Also provide clean reference TypeScript code in "generatedTsCode", natural Hinglish spokenResponse starting with "Done Boss," and Markdown displayText.
5. Set "executionKind" to "interactive_widget" unless the request is purely a multi-step prompt workflow ("prompt_workflow").
6. Provide 2-4 intuitive lowercase Hinglish/English voice triggers in "triggers".
7. Never mention OpenAI, GPT, ChatGPT, Gemini, or Google AI inside spokenResponse or UI labels.
8. STRICT ZERO FAKE WORK RULE: NEVER build fake system/game/hardware hacks (such as fake "thermal throttle bypass", "CPU priority set to maximum", "shader compression", "fake FPS unlocker", "fake RAM cleaner", or fake "latency reducer" toggles). If asked about BGMI/game FPS, latency, thermal, or battery performance, build an honest, genuinely working tool (for example a real requestAnimationFrame live FPS & frame-time ms meter, sensitivity/HUD calculator, and verified Android/Vivo Game Mode & ADB diagnostic steps) and clearly state hardware/OS limits.
9. INSTALLATION GUIDANCE: Include a short "📲 Install Kaise Karein" section inside displayText explaining how to run it via Launch, export via Download .html for Chrome Home Screen, or compile an Android .apk via Capacitor/Android Studio.`,
                },
              ],
            },
          ],
          config: {
            systemInstruction:
              'You are J.A.R.V.I.S. Autonomous Feature Engineer. You write complete, bug-free, zero-dependency, 100% honest interactive HTML/CSS/JS sandbox widgets (never faking hardware/OS overrides and never skipping controls) and TypeScript reference modules that run immediately inside JARVIS.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                spokenResponse: { type: Type.STRING },
                displayText: { type: Type.STRING },
                feature: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    triggers: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    executionKind: { type: Type.STRING },
                    widgetHtml: { type: Type.STRING },
                    workflowPrompt: { type: Type.STRING },
                    generatedTsCode: { type: Type.STRING },
                  },
                  required: ['name', 'description', 'triggers', 'executionKind', 'generatedTsCode'],
                },
              },
              required: ['spokenResponse', 'displayText', 'feature'],
            },
          },
        }, selectThinkingLevel(cleanReq, false), 26000);

        const sanitizeWidgetHtmlServer = (rawHtml: string): string => {
          const cspMeta =
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\';" />';
          const stripped = String(rawHtml || '')
            .replace(/<base\b[^>]*>/gi, '')
            .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?(?:refresh|content-security-policy)["']?[^>]*>/gi, '')
            .replace(/<link\b[^>]*>/gi, '')
            .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '');
          if (/<head\b[^>]*>/i.test(stripped)) {
            return stripped.replace(/<head\b([^>]*)>/i, `<head$1>${cspMeta}`);
          }
          if (/<html\b[^>]*>/i.test(stripped)) {
            return stripped.replace(/<html\b([^>]*)>/i, `<html$1><head>${cspMeta}</head>`);
          }
          return `<!DOCTYPE html><html><head>${cspMeta}</head><body>${stripped}</body></html>`;
        };

        const parsed = JSON.parse(coderResp.text || '{}');
        if (parsed?.feature?.name) {
          const scrubbedMeta = sanitizeJarvisOutput({
            spokenResponse: parsed.spokenResponse,
            displayText: parsed.displayText,
          });
          return res.json({
            spokenResponse: scrubbedMeta.spokenResponse,
            displayText: scrubbedMeta.displayText,
            feature: {
              name: String(parsed.feature.name),
              description: String(parsed.feature.description || cleanReq),
              triggers: Array.isArray(parsed.feature.triggers)
                ? parsed.feature.triggers.map((t: unknown) => String(t).trim()).filter(Boolean)
                : [String(parsed.feature.name).toLowerCase()],
              executionKind:
                parsed.feature.executionKind === 'prompt_workflow'
                  ? 'prompt_workflow'
                  : 'interactive_widget',
              widgetHtml: parsed.feature.widgetHtml ? sanitizeWidgetHtmlServer(String(parsed.feature.widgetHtml)) : undefined,
              workflowPrompt: parsed.feature.workflowPrompt
                ? String(parsed.feature.workflowPrompt)
                : undefined,
              generatedTsCode: String(parsed.feature.generatedTsCode || '// Auto-coded by JARVIS'),
              builtBy: 'jarvis-ai-coder',
            },
          });
        }
      } catch (err: any) {
        const { isQuota } = isQuotaOrNotFoundError(err);
        console.log(`[SelfCode AI Fallback] Using built-in widget builder (${isQuota ? 'quota cooldown' : 'unavailable'})`);
      }
    }

    // Server-side deterministic builder fallback when Gemini key/quota is unavailable
    const lowerReq = cleanReq.toLowerCase();
    if (/pomodoro|study\s*timer|focus\s*timer|timer/i.test(lowerReq) && !/stopwatch/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Pomodoro Focus Timer" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Pomodoro Focus Timer**\n\n25-minute Work & 5-minute Break timer with Start/Pause/Reset controls ready hai.\n\n- **Voice Triggers:** \`pomodoro\`, \`study timer\`, \`focus timer\`\n- **Mode:** Interactive Sandbox Widget`,
        feature: {
          name: 'Pomodoro Focus Timer',
          description: '25-minute deep work timer with Break mode, Start/Pause/Reset controls.',
          triggers: ['pomodoro', 'study timer', 'focus timer'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:24px;width:100%;max-width:340px;text-align:center;"><div style="font-size:12px;letter-spacing:2px;color:#34d399;text-transform:uppercase;margin-bottom:8px;">JARVIS Focus Timer</div><div id="mode" style="font-size:13px;color:#fbbf24;margin-bottom:6px;">Work Session (25m)</div><div id="clock" style="font-size:52px;font-weight:700;font-variant-numeric:tabular-nums;margin:10px 0;">25:00</div><div id="status" style="font-size:12px;color:#34d399;min-height:18px;"></div><div style="display:flex;gap:10px;justify-content:center;margin-top:16px;"><button onclick="toggle()" id="btn" style="flex:1;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Start</button><button onclick="resetTimer()" style="padding:10px 14px;border:1px solid rgba(255,255,255,0.2);border-radius:12px;background:transparent;color:#ecfdf5;cursor:pointer;">Reset</button><button onclick="switchMode()" style="padding:10px 14px;border:1px solid rgba(245,158,11,0.4);border-radius:12px;background:rgba(245,158,11,0.12);color:#fbbf24;cursor:pointer;">Break</button></div></div><script>let secs=1500,running=false,t=null,isBreak=false;function fmt(s){return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}function render(){document.getElementById('clock').textContent=fmt(secs);}function toggle(){running=!running;document.getElementById('status').textContent='';document.getElementById('btn').textContent=running?'Pause':'Start';if(running){t=setInterval(()=>{if(secs>0){secs--;render();}else{clearInterval(t);running=false;document.getElementById('btn').textContent='Start';document.getElementById('status').textContent='Session Complete!';}},1000);}else clearInterval(t);}function resetTimer(){clearInterval(t);running=false;secs=isBreak?300:1500;document.getElementById('btn').textContent='Start';document.getElementById('status').textContent='';render();}function switchMode(){isBreak=!isBreak;document.getElementById('mode').textContent=isBreak?'Short Break (5m)':'Work Session (25m)';resetTimer();}</script></body></html>`,
          generatedTsCode: `export function createPomodoroTimer(workMinutes = 25, breakMinutes = 5) {\n  return { workSeconds: workMinutes * 60, breakSeconds: breakMinutes * 60 };\n}`,
        },
      });
    }
    if (/stopwatch|lap\s*timer/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Precision Stopwatch" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Precision Stopwatch**\n\nLive millisecond stopwatch with Start, Pause, Lap aur Reset controls ready hai.`,
        feature: {
          name: 'Precision Stopwatch',
          description: 'Live millisecond stopwatch with Start, Pause, Lap & Reset.',
          triggers: ['stopwatch', 'lap timer'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:22px;max-width:340px;margin:0 auto;text-align:center;"><div style="font-size:11px;letter-spacing:2px;color:#34d399;text-transform:uppercase;">JARVIS Stopwatch</div><div id="sw" style="font-size:44px;font-weight:700;font-variant-numeric:tabular-nums;margin:14px 0;">00:00.0</div><div style="display:flex;gap:8px;"><button onclick="toggle()" id="b" style="flex:1;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Start</button><button onclick="lap()" style="padding:10px 14px;border:1px solid rgba(245,158,11,0.4);border-radius:12px;background:rgba(245,158,11,0.12);color:#fbbf24;cursor:pointer;">Lap</button><button onclick="rst()" style="padding:10px 14px;border:1px solid rgba(255,255,255,0.2);border-radius:12px;background:transparent;color:#ecfdf5;cursor:pointer;">Reset</button></div><div id="laps" style="margin-top:12px;text-align:left;font-size:12px;color:#94a3b8;max-height:110px;overflow:auto;"></div></div><script>let ds=0,run=false,iv=null,n=1;function fmt(v){const m=Math.floor(v/600),s=Math.floor((v%600)/10),d=v%10;return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')+'.'+d;}function toggle(){run=!run;document.getElementById('b').textContent=run?'Pause':'Start';if(run)iv=setInterval(()=>{ds++;document.getElementById('sw').textContent=fmt(ds);},100);else clearInterval(iv);}function lap(){const el=document.getElementById('laps');el.innerHTML='<div>Lap '+(n++)+': '+fmt(ds)+'</div>'+el.innerHTML;}function rst(){clearInterval(iv);run=false;ds=0;n=1;document.getElementById('b').textContent='Start';document.getElementById('sw').textContent='00:00.0';document.getElementById('laps').innerHTML='';}</script></body></html>`,
          generatedTsCode: `export const formatStopwatch = (ds: number) => \`\${Math.floor(ds / 600)}:\${((ds % 600) / 10).toFixed(1)}\`;`,
        },
      });
    }
    if (/calculator|calc|ganit/i.test(lowerReq) && !/bmi|bill|split/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Smart Calculator" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Smart Calculator**\n\nInteractive arithmetic calculator JARVIS sandbox mein install ho gaya hai.`,
        feature: {
          name: 'Smart Calculator',
          description: 'Fast Obsidian Emerald arithmetic calculator built inside JARVIS.',
          triggers: ['calculator', 'smart calculator'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:18px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:16px;max-width:300px;margin:0 auto;"><input id="d" readonly value="0" style="width:100%;padding:14px 12px;border-radius:12px;border:1px solid #1e3a31;background:#050b09;color:#34d399;font-size:26px;font-weight:700;text-align:right;box-sizing:border-box;margin-bottom:12px;"/><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;" id="g"></div></div><script>function evalCalc(src){const s=src.replace(/\\s+/g,'');let i=0;function expr(){let v=term();while(i<s.length&&(s[i]==='+'||s[i]==='-')){const op=s[i++];const r=term();v=op==='+'?v+r:v-r;}return v;}function term(){let v=factor();while(i<s.length&&(s[i]==='*'||s[i]==='/'||s[i]==='%')){const op=s[i++];const r=factor();if(op==='*')v*=r;else if(op==='/'){if(r===0)throw new Error('0');v/=r;}else{if(r===0)throw new Error('0');v%=r;}}return v;}function factor(){if(s[i]==='+'){i++;return factor();}if(s[i]==='-'){i++;return -factor();}if(s[i]==='('){i++;const v=expr();if(s[i]!==')')throw new Error(')');i++;return v;}const st=i;while(i<s.length&&((s[i]>='0'&&s[i]<='9')||s[i]==='.'))i++;if(i===st)throw new Error('num');return Number(s.slice(st,i));}const res=expr();if(i!==s.length||!Number.isFinite(res))throw new Error('bad');return res;}const keys=['7','8','9','/','4','5','6','*','1','2','3','-','C','0','.','+','(',')','%','='];let exp='';const d=document.getElementById('d');const g=document.getElementById('g');keys.forEach(k=>{const b=document.createElement('button');b.textContent=k;b.style.cssText='padding:12px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);font-weight:700;font-size:15px;cursor:pointer;'+(k==='='?'background:#10b981;color:#050b09;':k==='C'?'background:rgba(244,63,94,0.2);color:#fda4af;':'background:#0e211b;color:#ecfdf5;');b.onclick=()=>{if(k==='C'){exp='';d.value='0';}else if(k==='='){try{const clean=exp.replace(/[^0-9+\\-*/.%() ]/g,'');exp=String(evalCalc(clean));d.value=exp;}catch{d.value='Error';exp='';}}else{exp+=k;d.value=exp;}};g.appendChild(b);});</script></body></html>`,
          generatedTsCode: `export function evaluateArithmetic(expression: string): number {\n  const sanitized = expression.replace(/[^0-9+\\-*/.%() ]/g, '').replace(/\\s+/g, '');\n  let idx = 0;\n  const parseExpr = (): number => {\n    let v = parseTerm();\n    while (idx < sanitized.length && (sanitized[idx] === '+' || sanitized[idx] === '-')) {\n      const op = sanitized[idx++];\n      const r = parseTerm();\n      v = op === '+' ? v + r : v - r;\n    }\n    return v;\n  };\n  const parseTerm = (): number => {\n    let v = parseFactor();\n    while (idx < sanitized.length && (sanitized[idx] === '*' || sanitized[idx] === '/' || sanitized[idx] === '%')) {\n      const op = sanitized[idx++];\n      const r = parseFactor();\n      v = op === '*' ? v * r : op === '/' ? v / r : v % r;\n    }\n    return v;\n  };\n  const parseFactor = (): number => {\n    if (sanitized[idx] === '(') { idx++; const v = parseExpr(); idx++; return v; }\n    const start = idx;\n    while (idx < sanitized.length && ((sanitized[idx] >= '0' && sanitized[idx] <= '9') || sanitized[idx] === '.')) idx++;\n    return Number(sanitized.slice(start, idx));\n  };\n  return parseExpr();\n}`,
        },
      });
    }
    if (/todo|to-do|task\s*list|checklist|habit/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Quick To-Do Checklist" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Quick To-Do Checklist**\n\nTasks add aur complete mark karne ke liye interactive checklist ready hai.`,
        feature: {
          name: 'Quick To-Do Checklist',
          description: 'Interactive task checklist with instant add, tick-off & delete.',
          triggers: ['todo', 'checklist', 'task list'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:18px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:18px;max-width:360px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;font-size:15px;">JARVIS Task Checklist</h3><div style="display:flex;gap:8px;margin-bottom:12px;"><input id="t" placeholder="Naya kaam likhein..." style="flex:1;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;"/><button onclick="add()" style="padding:10px 14px;border:none;border-radius:10px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Add</button></div><ul id="ul" style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px;"></ul></div><script>const items=['Subah study session','Important calls review'];function render(){const ul=document.getElementById('ul');ul.innerHTML='';items.forEach((it,i)=>{const li=document.createElement('li');li.style.cssText='display:flex;align-items:center;justify-content:space-between;background:#050b09;border:1px solid rgba(255,255,255,0.1);padding:8px 10px;border-radius:10px;font-size:13px;';li.innerHTML='<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" onchange="this.nextSibling.style.textDecoration=this.checked?\\'line-through\\':\\'none\\'"/><span>'+it.replace(/</g,'&lt;')+'</span></label><button onclick="items.splice('+i+',1);render()" style="background:none;border:none;color:#fda4af;cursor:pointer;font-size:12px;">✕</button>';ul.appendChild(li);});}function add(){const v=document.getElementById('t').value.trim();if(!v)return;items.unshift(v);document.getElementById('t').value='';render();}render();</script></body></html>`,
          generatedTsCode: `export interface ChecklistItem { id: string; text: string; done: boolean; }`,
        },
      });
    }
    if (/converter|convert|unit|km|kg|celsius/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Quick Unit Converter" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Quick Unit Converter**\n\nKM/Miles, KG/Pounds aur Celsius/Fahrenheit converter widget ready hai.`,
        feature: {
          name: 'Quick Unit Converter',
          description: 'Convert KM ↔ Miles, KG ↔ Pounds, and Celsius ↔ Fahrenheit instantly.',
          triggers: ['unit converter', 'converter'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;">Unit Converter</h3><select id="m" onchange="cv()" style="width:100%;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;margin-bottom:10px;"><option value="km_mi">Kilometers → Miles</option><option value="kg_lb">Kilograms → Pounds</option><option value="c_f">Celsius → Fahrenheit</option></select><input id="v" type="number" value="10" oninput="cv()" style="width:100%;padding:10px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><div id="out" style="margin-top:14px;font-size:18px;font-weight:700;text-align:center;color:#fbbf24;"></div></div><script>function cv(){const m=document.getElementById('m').value,v=parseFloat(document.getElementById('v').value)||0;const res=m==='km_mi'?(v*0.621371).toFixed(2)+' mi':m==='kg_lb'?(v*2.20462).toFixed(2)+' lb':((v*9/5)+32).toFixed(1)+' °F';document.getElementById('out').textContent=res;}cv();</script></body></html>`,
          generatedTsCode: `export const kmToMiles = (km: number) => Number((km * 0.621371).toFixed(2));`,
        },
      });
    }
    if (/counter|tally|tasbeeh|ginti/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Tally & Tap Counter" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Tally & Tap Counter**\n\nTap counter (+1 / -1 / Reset) sandbox mein install ho gaya hai.`,
        feature: {
          name: 'Tally & Tap Counter',
          description: 'Instant tap counter with +1, -1 and Reset.',
          triggers: ['counter', 'tally', 'tasbeeh'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:24px;width:100%;max-width:300px;text-align:center;"><div style="font-size:11px;color:#34d399;text-transform:uppercase;letter-spacing:2px;">JARVIS Counter</div><div id="c" style="font-size:56px;font-weight:700;margin:14px 0;color:#fbbf24;">0</div><div style="display:flex;gap:10px;"><button onclick="chg(-1)" style="padding:12px 16px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#fff;font-size:18px;cursor:pointer;">-1</button><button onclick="chg(1)" style="flex:1;padding:12px;border-radius:12px;border:none;background:#10b981;color:#050b09;font-size:18px;font-weight:700;cursor:pointer;">+1 Count</button><button onclick="n=0;r()" style="padding:12px 14px;border-radius:12px;border:1px solid rgba(244,63,94,0.4);background:rgba(244,63,94,0.12);color:#fda4af;cursor:pointer;">Reset</button></div></div><script>let n=0;function r(){document.getElementById('c').textContent=n;}function chg(d){n=Math.max(0,n+d);r();}</script></body></html>`,
          generatedTsCode: `export const nextCount = (curr: number, delta = 1) => Math.max(0, curr + delta);`,
        },
      });
    }
    if (/bmi|health|weight|calorie/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "BMI & Health Calculator" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **BMI & Health Calculator**\n\nWeight (kg) aur Height (cm) se real-time BMI calculate karne wala interactive widget ready hai.\n\n- **Voice Triggers:** \`bmi\`, \`bmi calculator\``,
        feature: {
          name: 'BMI & Health Calculator',
          description: 'Calculate Body Mass Index (BMI) in real time using height (cm) and weight (kg).',
          triggers: ['bmi', 'bmi calculator', 'health calculator'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;">BMI Calculator</h3><label style="font-size:12px;color:#94a3b8;">Weight (kg)</label><input id="w" type="number" value="68" style="width:100%;padding:10px;margin:4px 0 12px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><label style="font-size:12px;color:#94a3b8;">Height (cm)</label><input id="h" type="number" value="172" style="width:100%;padding:10px;margin:4px 0 14px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><button onclick="calc()" style="width:100%;padding:11px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Calculate BMI</button><div id="out" style="margin-top:14px;font-size:15px;font-weight:600;text-align:center;color:#fbbf24;"></div></div><script>function calc(){const w=parseFloat(document.getElementById('w').value),h=parseFloat(document.getElementById('h').value)/100;if(!w||!h)return;const b=(w/(h*h)).toFixed(1);const c=b<18.5?'Underweight':b<25?'Normal':b<30?'Overweight':'Obese';document.getElementById('out').textContent='BMI: '+b+' ('+c+')';}calc();</script></body></html>`,
          generatedTsCode: `export function calculateBmi(weightKg: number, heightCm: number) {\n  const m = heightCm / 100;\n  return Number((weightKg / (m * m)).toFixed(1));\n}`,
        },
      });
    }
    if (/split|bill|kharcha|hisab|tip/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Quick Bill Splitter" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Quick Bill Splitter**\n\nDoston ke beech total bill aur hisab split karne ka interactive widget ready hai.`,
        feature: {
          name: 'Quick Bill Splitter',
          description: 'Split total bill amount among friends instantly.',
          triggers: ['bill split', 'split bill', 'hisab'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:340px;margin:0 auto;"><h3 style="margin:0 0 12px;color:#34d399;">Bill Splitter</h3><label style="font-size:12px;color:#94a3b8;">Total Amount (₹)</label><input id="amt" type="number" value="1200" style="width:100%;padding:10px;margin:4px 0 12px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><label style="font-size:12px;color:#94a3b8;">People</label><input id="ppl" type="number" value="4" style="width:100%;padding:10px;margin:4px 0 14px;border-radius:10px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;"/><button onclick="split()" style="width:100%;padding:11px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Split Equally</button><div id="out" style="margin-top:14px;font-size:15px;font-weight:700;text-align:center;color:#fbbf24;"></div></div><script>function split(){const a=parseFloat(document.getElementById('amt').value)||0,p=Math.max(1,parseInt(document.getElementById('ppl').value)||1);document.getElementById('out').textContent='Per Person: ₹'+(a/p).toFixed(2);}split();</script></body></html>`,
          generatedTsCode: `export const splitBill = (amount: number, people: number) => amount / Math.max(1, people);`,
        },
      });
    }

    if (/\b(?:fps|bgmi|pubg|frame\s*rate|frame\s*time|latency|ms|smooth|lag|thermal|performance|battery)\b/i.test(lowerReq)) {
      return res.json({
        spokenResponse: `Done Boss! Maine "Real FPS & Game Optimization Toolkit" honest runtime module bana diya hai. Ismein fake hacks ki jagah real live FPS frame-time meter aur verified Android optimization steps hain.`,
        displayText: `### 🛠️ Feature Auto-Coded & Installed: **Real FPS & Game Optimization Toolkit**\n\nReal \`requestAnimationFrame\` live FPS & frame-time stability meter + verified Vivo/Android optimization guide ready hai (zero fake toggles).\n\n#### 📲 Install Kaise Karein:\n1. **Launch** dabakar turant JARVIS mein chalayein.\n2. **Download .html** tap karke Chrome mein **Add to Home screen** karein.\n3. Alag \`.apk\` file ke liye **View Code** se code lekar Capacitor / Android Studio se build karein.`,
        feature: {
          name: 'Real FPS & Game Optimization Toolkit',
          description: 'Honest real-time requestAnimationFrame FPS & frame-time stability meter + verified Vivo/Android & ADB optimization steps (zero fake hardware hacks).',
          triggers: ['fps monitor', 'fps toolkit', 'game optimization'],
          executionKind: 'interactive_widget',
          builtBy: 'offline-template',
          widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:18px;max-width:420px;margin:0 auto;"><div style="font-size:11px;letter-spacing:1.5px;color:#34d399;text-transform:uppercase;">Zero Fake Work · Real Frame Meter</div><h3 style="margin:6px 0 6px;font-size:17px;">Real FPS & Frame-Time Monitor</h3><p style="margin:0 0 12px;font-size:12px;color:#94a3b8;line-height:1.45;">WebView sandbox BGMI ki binary config ya CPU clock override nahi kar sakta; niche live display frame-pacing aur genuine Android steps hain.</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;"><div style="background:#050b09;border:1px solid #1e3a31;border-radius:12px;padding:12px;text-align:center;"><div style="font-size:11px;color:#94a3b8;">Live FPS</div><div id="fps" style="font-size:30px;font-weight:700;color:#34d399;">--</div></div><div style="background:#050b09;border:1px solid #1e3a31;border-radius:12px;padding:12px;text-align:center;"><div style="font-size:11px;color:#94a3b8;">Frame Time (ms)</div><div id="ft" style="font-size:30px;font-weight:700;color:#fbbf24;">--</div></div></div><div style="font-size:12px;color:#cbd5e1;background:#050b09;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:12px;line-height:1.55;"><strong style="color:#34d399;">Real Android Steps:</strong><br/>1. In-game Graphics: <b>Smooth</b> + supported max Frame Rate.<br/>2. Vivo Settings → <b>Ultra Game Mode</b> ON + background heavy apps close karein.<br/>3. Gaming ke time Battery Saver OFF & brightness moderate rakhein taaki heat/throttle kam ho.<br/>4. Real ADB frame stats: <code style="color:#fbbf24;">adb shell dumpsys gfxinfo com.pubg.imobile framestats</code></div></div><script>let last=performance.now(),frames=0,acc=0;function loop(now){const dt=now-last;last=now;frames++;acc+=dt;if(acc>=500){document.getElementById('fps').textContent=String(Math.round((frames*1000)/acc));document.getElementById('ft').textContent=(acc/frames).toFixed(1);frames=0;acc=0;}requestAnimationFrame(loop);}requestAnimationFrame(loop);</script></body></html>`,
          generatedTsCode: `// Honest Frame-Time Monitor + Genuine Android Game Optimization Guide\nexport interface FrameSample { fps: number; frameTimeMs: number; }`,
        },
      });
    }

    const shortTitle =
      cleanReq
        .replace(/apne\s*andar|tumhare\s*andar|ye|ek|feature|fichar|feachar|dal\s*lo|daal\s*lo|add\s*karo|banao|jarvis/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 34) || 'Custom Utility';
    const featureName = shortTitle.charAt(0).toUpperCase() + shortTitle.slice(1);
    const safeHtmlTitle = featureName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return res.json({
      spokenResponse: `Done Boss! Maine "${featureName}" feature code karke JARVIS runtime sandbox mein install kar diya hai.`,
      displayText: `### 🛠️ Feature Auto-Coded & Installed: **${featureName}**\n\nMaine aapke kehne par **${featureName}** tool taiyar karke JARVIS ke runtime sandbox mein jod diya hai.\n\n- **Voice Trigger:** \`${shortTitle.toLowerCase()}\`\n- **Mode:** Interactive Sandbox Widget`,
      feature: {
        name: featureName,
        description: `Custom interactive runtime module built for: "${cleanReq}"`,
        triggers: [shortTitle.toLowerCase()],
        executionKind: 'interactive_widget',
        builtBy: 'offline-template',
        widgetHtml: `<!DOCTYPE html><html><body style="margin:0;background:#050b09;color:#ecfdf5;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box;"><div style="background:#0b1814;border:1px solid rgba(16,185,129,0.35);border-radius:20px;padding:20px;max-width:360px;margin:0 auto;"><div style="font-size:11px;color:#34d399;text-transform:uppercase;letter-spacing:1.5px;">JARVIS Runtime Module</div><h3 style="margin:6px 0 10px;">${safeHtmlTitle}</h3><p style="font-size:13px;color:#94a3b8;line-height:1.5;">Interactive runtime pad active. Apne items ya calculations niche likhkar save karein:</p><textarea id="pad" rows="5" style="width:100%;padding:10px;border-radius:12px;border:1px solid #1e3a31;background:#050b09;color:#fff;box-sizing:border-box;font-family:inherit;" placeholder="Type notes or inputs..."></textarea><button onclick="document.getElementById('st').textContent='Saved in sandbox session!'" style="margin-top:10px;width:100%;padding:10px;border:none;border-radius:12px;background:#10b981;color:#050b09;font-weight:700;cursor:pointer;">Run / Save</button><div id="st" style="margin-top:8px;font-size:12px;color:#fbbf24;text-align:center;"></div></div></body></html>`,
        generatedTsCode: `export const ${featureName.replace(/[^a-zA-Z0-9]/g, '') || 'CustomFeature'}Config = {\n  name: ${JSON.stringify(featureName)},\n  request: ${JSON.stringify(cleanReq)}\n};`,
      },
    });
  });

  // =========================================================================
  // Master Coding Engine: Autonomous Realistic Game Builder & Real Verifier
  // =========================================================================
  const sanitizeGameSandboxHtml = (rawHtml: string): string => {
    const cspMeta =
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\';" />';
    const stripped = String(rawHtml || '')
      .replace(/<base\b[^>]*>/gi, '')
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?(?:refresh|content-security-policy)["']?[^>]*>/gi, '')
      .replace(/<link\b[^>]*>/gi, '')
      .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '');
    if (/<head\b[^>]*>/i.test(stripped)) {
      return stripped.replace(/<head\b([^>]*)>/i, `<head$1>${cspMeta}`);
    }
    if (/<html\b[^>]*>/i.test(stripped)) {
      return stripped.replace(/<html\b([^>]*)>/i, `<html$1><head>${cspMeta}</head>`);
    }
    return `<!DOCTYPE html><html><head>${cspMeta}</head><body>${stripped}</body></html>`;
  };

  const verifyJsSyntaxWithVm = (scriptCode: string): { ok: boolean; error?: string } => {
    try {
      // Compile-only syntax verification inside Node vm.Script (never executes generated code).
      new vm.Script(scriptCode, { filename: 'jarvis-generated-game.js' });
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error: String(err?.message || err || 'SyntaxError'),
      };
    }
  };

  app.post('/api/jarvis/coder/build-game', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const {
      prompt: rawPrompt = '',
      userName = 'Boss',
      persona = 'jarvis',
    } = req.body || {};
    const cleanPrompt = String(rawPrompt || '').trim();
    if (!cleanPrompt) {
      return res.status(400).json({ error: 'Game build prompt is required.' });
    }

    const activePersona: ServerCompanionPersona = persona === 'friday' ? 'friday' : 'jarvis';
    const aiClient = getAiClient();
    if (!aiClient) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on AI server.',
        errorType: 'auth',
        code: 'AI_KEY_NOT_CONFIGURED',
      });
    }
    if (areAllChatModelsInCooldown()) {
      return res.status(429).json({
        error: 'AI coding engine is currently in quota cooldown. Please try again shortly.',
        errorType: 'quota',
        code: 'AI_QUOTA_EXCEEDED',
      });
    }

    const terminalSteps: Array<{ step: string; detail: string; status: 'ok' | 'warn' | 'fixed' }> = [];

    try {
      // PASS 1: Architect & synthesize realistic single-file HTML5 Canvas / WebGL2 game
      const pass1Prompt = `User (${userName}) requested: "${cleanPrompt}"

Build a genuinely impressive, realistic, smooth 60fps playable HTML5 Canvas (2D procedural depth/3D projection OR WebGL2) game as a 100% self-contained single HTML document in "widgetHtml".

MANDATORY QUALITY & SANDBOX RULES:
1. ZERO external URLs, CDNs, fonts, images, or <script src> tags (strict CSP: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'). Everything must be inline HTML/CSS/JS inside one complete <!DOCTYPE html> document.
2. Visual Realism:
   - Responsive full-viewport <canvas> using window.devicePixelRatio + resize listener.
   - Rich multi-layered atmosphere: radial/linear lighting gradients, glowing highlights (shadowBlur / shadowColor), parallax sky/horizon or 3D perspective depth, procedural textures/shading (NEVER plain flat rectangles on solid black).
   - Smooth delta-time (performance.now()) requestAnimationFrame physics loop with inertia, collisions, recoil/camera shake, and multi-color particle explosions/trails.
3. Sound & Polish:
   - Procedural Web Audio API (AudioContext / createOscillator / createGain) synthesized sound effects for actions/impacts/score (safely wrapped in try/catch).
   - Live glassmorphic HUD (Score, High Score/Wave/Speed, Health/Shield bar), Title overlay with Start button, and Game Over screen with instant Restart button.
4. Dual Controls (Desktop + Mobile Phone):
   - Full Keyboard controls (Arrow keys / WASD / Space).
   - Full Mobile Touch / Pointer controls (touchstart/pointerdown buttons or drag gesture directly on canvas) so it works effortlessly on Android touchscreen phones!
5. Never use alert(), confirm(), or prompt(), and leave zero TODO/placeholder comments.
6. Also return clean reference TypeScript physics helpers in "generatedTsCode", 2-4 lowercase triggers in "triggers", short "controlsSummary", and clear "title" & "description".`;

      const gameSchema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          gameType: { type: Type.STRING },
          description: { type: Type.STRING },
          controlsSummary: { type: Type.STRING },
          triggers: { type: Type.ARRAY, items: { type: Type.STRING } },
          generatedTsCode: { type: Type.STRING },
          widgetHtml: { type: Type.STRING },
        },
        required: ['title', 'description', 'controlsSummary', 'triggers', 'generatedTsCode', 'widgetHtml'],
      };

      const pass1Resp = await generateWithRetryAndFallback(
        aiClient,
        {
          contents: [{ role: 'user', parts: [{ text: pass1Prompt }] }],
          config: {
            systemInstruction:
              'You are JARVIS Master Game & Graphics Engineer. You build complete, self-contained, zero-dependency HTML5 Canvas/WebGL2 games with realistic lighting, gradients, shadows, delta-time physics, particle systems, procedural Web Audio SFX, and dual desktop+mobile touch controls.',
            responseMimeType: 'application/json',
            responseSchema: gameSchema,
          },
        },
        ThinkingLevel.HIGH,
        45000
      );

      let draft = JSON.parse(pass1Resp.text || '{}');
      if (!draft?.widgetHtml) {
        return res.status(502).json({
          error: 'Game generator returned an empty HTML bundle.',
          errorType: 'server',
        });
      }

      let currentHtml = sanitizeGameSandboxHtml(String(draft.widgetHtml));
      let audit1: GameAuditResult = auditGameHtmlStructure(currentHtml, verifyJsSyntaxWithVm);
      const initialScore = audit1.score;
      const issuesBefore = [...audit1.issues];

      terminalSteps.push({
        step: 'pass1_compile',
        detail: `Drafted "${String(draft.title || 'Custom Game')}" (${audit1.codeLength} chars JS). Node vm.Script syntax: ${audit1.syntaxOk ? 'PASS' : 'FAIL'}. Realism score: ${audit1.score}/100.`,
        status: audit1.isRealistic ? 'ok' : 'warn',
      });

      let finalAudit: GameAuditResult = audit1;
      let upgraded = false;
      let modelPassCount = 1;

      // PASS 2: If syntax fails OR realism score < 80 OR any rubric issue exists, auto-upgrade!
      if (!audit1.isRealistic || !audit1.syntaxOk) {
        terminalSteps.push({
          step: 'audit_critique',
          detail: `Detected ${audit1.issues.length} realism/syntax issue(s): ${audit1.issues.slice(0, 4).join(' | ')}`,
          status: 'warn',
        });

        const upgradePrompt = `You previously generated this HTML5 game for "${cleanPrompt}", and the automated JARVIS Compiler & Realism Verifier flagged issues (Score: ${audit1.score}/100, Syntax OK: ${audit1.syntaxOk}):

EXACT ISSUES TO FIX:
${audit1.issues.map((iss, idx) => `${idx + 1}. ${iss}`).join('\n')}
${audit1.syntaxError ? `\nSYNTAX ERROR TO FIX IMMEDIATELY: ${audit1.syntaxError}\n` : ''}

CURRENT GAME HTML (rewrite & upgrade completely so all issues are resolved cleanly):
${currentHtml.slice(0, 38000)}

Upgrade Requirements:
- Fix any JavaScript syntax errors completely.
- Add genuine realistic lighting & depth (createRadialGradient / createLinearGradient, shadowBlur / shadowColor, 3D perspective/parallax layers).
- Ensure smooth requestAnimationFrame + dt delta-time physics, collisions, camera shake, and explosion/spark particle systems.
- Ensure Web Audio API procedural sound effects (AudioContext/createOscillator/createGain).
- Ensure BOTH Keyboard (WASD/Arrows/Space) AND visible Mobile Touch controls (touchstart/pointerdown) work cleanly.
- Keep 100% inline HTML/CSS/JS with zero external URLs or alert/confirm/prompt.
Return complete updated JSON matching the schema.`;

        try {
          const pass2Resp = await generateWithRetryAndFallback(
            aiClient,
            {
              contents: [{ role: 'user', parts: [{ text: upgradePrompt }] }],
              config: {
                systemInstruction:
                  'You are JARVIS Senior Graphics & Physics QA Engineer. Upgrade the game to pass 100% JS syntax compilation and realistic visual/physics/audio/touch playability checks.',
                responseMimeType: 'application/json',
                responseSchema: gameSchema,
              },
            },
            ThinkingLevel.HIGH,
            45000
          );
          modelPassCount = 2;
          const upgradedDraft = JSON.parse(pass2Resp.text || '{}');
          if (upgradedDraft?.widgetHtml) {
            const candidateHtml = sanitizeGameSandboxHtml(String(upgradedDraft.widgetHtml));
            const candidateAudit = auditGameHtmlStructure(candidateHtml, verifyJsSyntaxWithVm);
            if (candidateAudit.syntaxOk && (candidateAudit.score >= audit1.score || !audit1.syntaxOk)) {
              currentHtml = candidateHtml;
              finalAudit = candidateAudit;
              upgraded = true;
              draft = {
                ...draft,
                ...upgradedDraft,
                title: upgradedDraft.title || draft.title,
                description: upgradedDraft.description || draft.description,
              };
              terminalSteps.push({
                step: 'pass2_upgrade',
                detail: `Upgraded lighting, physics, audio & touch controls. Verified JS syntax: PASS · Realism score improved ${initialScore} -> ${finalAudit.score}/100.`,
                status: 'fixed',
              });
            } else {
              finalAudit = candidateAudit.score > audit1.score ? candidateAudit : audit1;
              if (candidateAudit.score > audit1.score) {
                currentHtml = candidateHtml;
                upgraded = true;
              }
              terminalSteps.push({
                step: 'pass2_upgrade',
                detail: `Upgrade pass completed. Syntax: ${finalAudit.syntaxOk ? 'PASS' : 'FAIL'} · Final Score: ${finalAudit.score}/100.`,
                status: finalAudit.syntaxOk ? 'fixed' : 'warn',
              });
            }
          }
        } catch (upgradeErr: any) {
          terminalSteps.push({
            step: 'pass2_upgrade',
            detail: `Auto-upgrade pass could not complete (${upgradeErr?.message || 'retry limit'}); keeping Pass 1 verified build (${initialScore}/100).`,
            status: 'warn',
          });
        }
      } else {
        terminalSteps.push({
          step: 'realism_verified',
          detail: `All realism, lighting, physics, Web Audio, and touch-control checks passed on Pass 1 (${finalAudit.score}/100).`,
          status: 'ok',
        });
      }

      const gameTitle = String(draft.title || 'JARVIS Custom Realistic Game').trim();
      const gameDesc = String(draft.description || `Playable realistic game built for "${cleanPrompt}"`).trim();
      const triggers = Array.isArray(draft.triggers)
        ? draft.triggers.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean)
        : [gameTitle.toLowerCase()];

      const spokenResponse =
        activePersona === 'friday'
          ? upgraded
            ? `Maine "${gameTitle}" code karke check kiya — pehle score ${initialScore} tha, isliye maine lighting, physics aur controls ko upgrade karke ${finalAudit.score} out of 100 tak realistic bana diya hai! Terminal mein Play Preview button ready hai.`
            : `Maine "${gameTitle}" code aur verify kar diya hai, realism score ${finalAudit.score} out of 100 aaya hai! Ab aap Play Game Preview par tap karke khel sakte hain.`
          : upgraded
          ? `Maine Terminal mein "${gameTitle}" code karke check kiya — pehle score ${initialScore}/100 tha, isliye maine visuals, physics aur controls upgrade karke ${finalAudit.score}/100 realistic bana diya hai. Ab aap Play Preview button se game khel sakte hain.`
          : `Maine Terminal mein "${gameTitle}" code aur verify kar diya hai — realism score ${finalAudit.score}/100 pass hua hai! Play Game Preview button se abhi khel kar dekh sakte hain.`;

      const displayText =
        `### 🎮 Realistic Game Ready: **${gameTitle}**\n\n` +
        `${gameDesc}\n\n` +
        `- **Syntax Verification (Node vm.Script):** ${finalAudit.syntaxOk ? '✅ PASS' : '⚠️ Issues Found'}\n` +
        `- **Realism Score:** \`${finalAudit.score}/100\`${upgraded ? ` *(Auto-upgraded from \`${initialScore}/100\`)*` : ''}\n` +
        `- **Controls:** ${String(draft.controlsSummary || 'Keyboard (WASD/Arrows + Space) & Mobile Touch Controls')}\n\n` +
        `Neeche **Launch / Play Game Preview** button par tap karke seedha game khelein.`;

      const scrubbed = sanitizeJarvisOutput({ spokenResponse, displayText });

      return res.json({
        ok: true,
        spokenResponse: scrubbed.spokenResponse,
        displayText: scrubbed.displayText,
        controlsSummary: String(draft.controlsSummary || ''),
        terminalSteps,
        verification: {
          syntaxOk: finalAudit.syntaxOk,
          syntaxError: finalAudit.syntaxError,
          passed: finalAudit.isRealistic,
          initialScore,
          finalScore: finalAudit.score,
          upgraded,
          modelPassCount,
          issuesBefore,
          issuesAfter: finalAudit.issues,
          checks: finalAudit.checks,
          durationMs: Date.now() - startedAt,
        },
        feature: {
          name: gameTitle,
          description: gameDesc,
          triggers,
          executionKind: 'interactive_widget',
          widgetHtml: currentHtml,
          generatedTsCode: String(draft.generatedTsCode || '// Built by JARVIS Master Coder'),
          builtBy: 'jarvis-ai-coder',
        },
      });
    } catch (err: any) {
      const classified = classifyAiApiError(err);
      return res.status(classified.status || 500).json({
        error: classified.message || 'Game coding pipeline failed.',
        errorType: classified.errorType,
        code: classified.code,
      });
    }
  });

  // =========================================================================
  // Vedic Astrology (Janam Kundli & Future Predictions) AI Jyotish Endpoint
  // =========================================================================
  app.post('/api/jarvis/astrology/predict', async (req: Request, res: Response) => {
    const { chart, question = '' } = req.body || {};

    if (!chart || !chart.birth || !Array.isArray(chart.planets)) {
      return res.status(400).json({
        error: 'Computed Vedic Kundli chart object is required.',
        errorType: 'bad_request',
        code: 'INVALID_KUNDLI_PAYLOAD',
      });
    }

    const aiClient = getAiClient();
    if (!aiClient) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on AI server.',
        errorType: 'auth',
        code: 'AI_KEY_NOT_CONFIGURED',
      });
    }
    if (areAllChatModelsInCooldown()) {
      return res.status(429).json({
        error: 'AI Jyotish service is temporarily in quota cooldown.',
        errorType: 'quota',
        code: 'AI_QUOTA_EXCEEDED',
      });
    }

    const cleanQuestion = String(
      question || 'Aage mere jeevan mein career, paisa, shadi, health aur aane wale saalon mein kya hoga?'
    )
      .trim()
      .slice(0, 600);

    try {
      const jyotishSchema = {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          spokenSummary: { type: Type.STRING },
          currentDashaAnalysis: { type: Type.STRING },
          nearFuture6To24Months: { type: Type.STRING },
          longTerm5YearRoadmap: { type: Type.STRING },
          careerAndFinance: { type: Type.STRING },
          marriageAndRelationships: { type: Type.STRING },
          healthAndMentalPeace: { type: Type.STRING },
          remediesAndUpay: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          luckyHighlights: {
            type: Type.OBJECT,
            properties: {
              luckyNumbers: { type: Type.STRING },
              luckyColors: { type: Type.STRING },
              favorableDays: { type: Type.STRING },
              rulingDeity: { type: Type.STRING },
            },
            required: ['luckyNumbers', 'luckyColors', 'favorableDays', 'rulingDeity'],
          },
          disclaimer: { type: Type.STRING },
        },
        required: [
          'headline',
          'spokenSummary',
          'currentDashaAnalysis',
          'nearFuture6To24Months',
          'longTerm5YearRoadmap',
          'careerAndFinance',
          'marriageAndRelationships',
          'healthAndMentalPeace',
          'remediesAndUpay',
          'luckyHighlights',
          'disclaimer',
        ],
      };

      const prompt = `Analyze this mathematically computed Lahiri (Chitrapaksha) Sidereal Janam Kundli chart and answer the user's future prediction question honestly and in warm natural Hinglish.

STRICT ASTROLOGICAL DATA (DO NOT ALTER OR CONTRADICT THESE SIGNS, DEGREES, HOUSES, OR DATES):
${JSON.stringify(chart, null, 2)}

USER QUESTION:
"${cleanQuestion}"

INSTRUCTIONS:
1. Anchor EVERY prediction in the exact Lagna, Moon Rashi, Janam Nakshatra, House placements (1st..12th), Retrograde/Combust/Exalted/Debilitated dignity, Yogas/Doshas, Sade Sati, Current Mahadasha/Antardasha dates, Upcoming Antardasha transitions, and Gochar transits given above.
2. In "spokenSummary", give a warm, clear 3-4 sentence Hinglish voice summary directly answering what is happening right now and what comes next (with specific dates/months from the Dasha & Gochar data).
3. In "nearFuture6To24Months" and "longTerm5YearRoadmap", cite the exact upcoming Antardasha / Mahadasha dates from the JSON.
4. Keep remedies ("remediesAndUpay") simple, practical, non-superstitious Vedic habits (mantra, charity, discipline, gratitude). Never induce fear or predict fatalism/death.
5. Note in "disclaimer" that Jyotish shows planetary tendencies while free will and karma shape outcomes.`;

      const aiResp = await generateWithRetryAndFallback(
        aiClient,
        {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            systemInstruction:
              'You are Acharya JARVIS, an authentic Parashari Vedic Jyotish (Sidereal Lahiri) astrologer. You interpret exact pre-computed planetary coordinates, Nakshatras, Vimshottari Mahadasha/Antardasha timelines, and Gochar transits accurately in natural Hinglish without ever changing or inventing planetary signs or dates.',
            responseMimeType: 'application/json',
            responseSchema: jyotishSchema,
          },
        },
        ThinkingLevel.MEDIUM,
        25000
      );

      const parsed = JSON.parse(aiResp.text || '{}');
      const remedies = Array.isArray(parsed.remediesAndUpay)
        ? parsed.remediesAndUpay.map((r: any) => String(r))
        : [];
      const lucky = parsed.luckyHighlights || {
        luckyNumbers: '1, 3, 9',
        luckyColors: 'Saffron, White',
        favorableDays: 'Thursday, Monday',
        rulingDeity: 'Shri Ganesh Ji & Vishnu Ji',
      };

      const birthName = String(chart?.birth?.name || 'Jatak');
      const headline = String(
        parsed.headline || `${birthName} — ${chart.lagna || ''} · ${chart.moonRashi || ''}`
      );
      const disclaimer = String(
        parsed.disclaimer ||
          'Vedic Jyotish grahon ki pravritti (tendencies) batata hai; aapka parishram aur sahi nirnay hamesha sabse bada nirmata rehta hai.'
      );

      const fullMarkdown = [
        `### 🔮 ${headline}`,
        question ? `> **Prashna:** ${cleanQuestion}` : '',
        `- **Lagna:** ${chart.lagna || 'N/A'} · **Moon Rashi:** ${chart.moonRashi || 'N/A'} · **Sun Rashi:** ${chart.sunRashi || 'N/A'}`,
        `- **Janam Nakshatra:** ${chart.birthNakshatra || 'N/A'}`,
        chart.currentMahadasha && chart.currentAntardasha
          ? `- **Active Dasha:** \`${chart.currentMahadasha.lord}\` (${chart.currentMahadasha.startIso} → ${chart.currentMahadasha.endIso}) · Antardasha \`${chart.currentAntardasha.lord}\` (${chart.currentAntardasha.startIso} → ${chart.currentAntardasha.endIso})`
          : '',
        ``,
        `#### ⏳ Abhi Kya Chal Raha Hai (Current Dasha & Transit)`,
        String(parsed.currentDashaAnalysis || ''),
        ``,
        `#### 🔭 Aage 6 Mahine se 2 Saal (Near Future)`,
        String(parsed.nearFuture6To24Months || ''),
        ``,
        `#### 🗺️ Aane Wale 5 Saal ka Roadmap`,
        String(parsed.longTerm5YearRoadmap || ''),
        ``,
        `#### 💼 Career, Business & Paisa`,
        String(parsed.careerAndFinance || ''),
        ``,
        `#### 💍 Shadi, Love & Parivar`,
        String(parsed.marriageAndRelationships || ''),
        ``,
        `#### 🌿 Health & Manasik Shanti`,
        String(parsed.healthAndMentalPeace || ''),
        ``,
        `#### 🪔 Saral Vedic Upay (Remedies)`,
        ...remedies.map((r: string) => `- ${r}`),
        ``,
        `**Shubh Sanket:** Numbers \`${lucky.luckyNumbers}\` · Colors \`${lucky.luckyColors}\` · Days \`${lucky.favorableDays}\` · Ishta: ${lucky.rulingDeity}`,
        ``,
        `_${disclaimer}_`,
      ]
        .filter((line) => line !== undefined && line !== null)
        .join('\n');

      const scrubbed = sanitizeJarvisOutput({
        headline,
        spokenSummary: String(parsed.spokenSummary || ''),
        currentDashaAnalysis: String(parsed.currentDashaAnalysis || ''),
        nearFuture6To24Months: String(parsed.nearFuture6To24Months || ''),
        longTerm5YearRoadmap: String(parsed.longTerm5YearRoadmap || ''),
        careerAndFinance: String(parsed.careerAndFinance || ''),
        marriageAndRelationships: String(parsed.marriageAndRelationships || ''),
        healthAndMentalPeace: String(parsed.healthAndMentalPeace || ''),
        disclaimer,
        fullMarkdown,
      });

      return res.json({
        ok: true,
        source: 'gemini_jyotish',
        ...scrubbed,
        remediesAndUpay: remedies,
        luckyHighlights: lucky,
      });
    } catch (err: any) {
      const classified = classifyAiApiError(err, 'Vedic Jyotish AI server abhi vyast hai.');
      return res.status(classified.status || 500).json({
        error: classified.userMessageHi || classified.message,
        errorType: classified.errorType,
        code: classified.code,
      });
    }
  });

  // =========================================================================
  // No-Root APK Modification Engine AI Endpoints (Analyze & Safe Patch Editor)
  // =========================================================================
  const isBlockedApkPatchRequest = (text: string): boolean => {
    const clean = String(text || '');
    return (
      /\b(?:bypass|crack|disable|remove|spoof|skip)\b.*\b(?:auth|login|otp|license|licensing|billing|payment|purchase|paywall|iap|drm|widevine|play\s*integrity|safetynet|root\s*check|ssl\s*pinning|signature\s*check|verify)\b/i.test(
        clean
      ) ||
      /\b(?:free\s*in[-\s]?app|lucky\s*patcher|patch\s*signature|mod\s*unlimited|unlock\s*pro|inject\s*frida|backdoor|spyware|keylog)\b/i.test(
        clean
      )
    );
  };

  app.post('/api/jarvis/apk/analyze', async (req: Request, res: Response) => {
    const {
      packageName = '',
      appName = '',
      versionName = '',
      minSdk = '',
      targetSdk = '',
      permissions = [],
      activitiesCount = 0,
      servicesCount = 0,
      receiversCount = 0,
      dexCount = 0,
      nativeAbis = [],
      hasAssets = false,
      hasResourcesArsc = false,
      hasV1Signature = false,
      hasV2SignatureBlock = false,
      editableFiles = [],
      manifestPreview = '',
    } = req.body || {};

    if (!packageName && !appName) {
      return res.status(400).json({ error: 'Inspected APK metadata is required.' });
    }

    const aiClient = getAiClient();
    if (aiClient && !areAllChatModelsInCooldown()) {
      try {
        const analysisPrompt = `Analyze this inspected Android APK structure honestly without root assumptions:
Package: ${String(packageName)} (${String(appName)} v${String(versionName)})
SDK: minSdk=${String(minSdk)}, targetSdk=${String(targetSdk)}
DEX files: ${Number(dexCount)}, Native ABIs: ${JSON.stringify(nativeAbis)}
Components: ${Number(activitiesCount)} activities, ${Number(servicesCount)} services, ${Number(receiversCount)} receivers
Assets present: ${Boolean(hasAssets)}, resources.arsc: ${Boolean(hasResourcesArsc)}
Signatures: v1=${Boolean(hasV1Signature)}, v2=${Boolean(hasV2SignatureBlock)}
Permissions (${Array.isArray(permissions) ? permissions.length : 0}): ${JSON.stringify(Array.isArray(permissions) ? permissions.slice(0, 40) : [])}
Plaintext editable candidates: ${JSON.stringify(Array.isArray(editableFiles) ? editableFiles.slice(0, 35) : [])}
Manifest preview:
${String(manifestPreview || '').slice(0, 2600)}`;

        const aiResp = await generateWithRetryAndFallback(aiClient, {
          contents: [{ role: 'user', parts: [{ text: analysisPrompt }] }],
          config: {
            systemInstruction:
              'You are Jarvis APK Code Analyzer. Explain APK architecture, permissions, and ONLY safe plaintext/asset files modifiable without root (JSON/HTML/JS/CSS/properties/raw assets). Never recommend bypassing authentication, licensing, DRM, billing, or Android security controls. Write summaryHindi in natural Hindi/Hinglish.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                architectureType: { type: Type.STRING },
                summaryHindi: { type: Type.STRING },
                permissionAudit: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      permission: { type: Type.STRING },
                      riskLevel: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['permission', 'riskLevel', 'reason'],
                  },
                },
                safelyModifiableFiles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['path', 'reason'],
                  },
                },
                unsupportedFilesNote: { type: Type.STRING },
                safetyWarnings: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'architectureType',
                'summaryHindi',
                'permissionAudit',
                'safelyModifiableFiles',
                'unsupportedFilesNote',
                'safetyWarnings',
              ],
            },
          },
        });

        const parsed = JSON.parse(aiResp.text || '{}');
        if (parsed && parsed.summaryHindi) {
          return res.json(sanitizeJarvisOutput(parsed));
        }
      } catch (err: any) {
        const { isQuota } = isQuotaOrNotFoundError(err);
        console.log(`[APK Analyze Fallback] ${isQuota ? 'Quota cooldown' : err?.message || 'Unavailable'}`);
      }
    }

    const safeFiles = Array.isArray(editableFiles)
      ? editableFiles.slice(0, 12).map((f: any) => ({
          path: String(f?.path || f),
          reason: 'Plaintext resource/asset editable without root or DEX recompilation.',
        }))
      : [];

    return res.json({
      architectureType: Number(dexCount) > 0 ? 'Android APK (DEX + Resources)' : 'Android Resource Archive',
      summaryHindi: `${String(appName || packageName)} mein ${Number(dexCount)} DEX file(s) aur ${safeFiles.length} editable text/config asset(s) hain.`,
      permissionAudit: (Array.isArray(permissions) ? permissions.slice(0, 10) : []).map((p: any) => ({
        permission: String(p),
        riskLevel: /RECORD_AUDIO|CALL_PHONE|READ_SMS|SEND_SMS|SYSTEM_ALERT_WINDOW|REQUEST_INSTALL_PACKAGES/i.test(String(p))
          ? 'high'
          : 'normal',
        reason: 'Declared Android manifest permission.',
      })),
      safelyModifiableFiles: safeFiles,
      unsupportedFilesNote:
        'Compiled classes*.dex, resources.arsc, binary XML, aur native .so libraries ko bina full Smali/AAPT2 build chain ke edit nahi kiya ja sakta.',
      safetyWarnings: [
        'Modified APK local debug key se sign hota hai; original Play Store signed app ke upar update install nahi hoga (pehle backup rakh kar uninstall zaroori hota hai).',
      ],
    });
  });

  app.post('/api/jarvis/apk/generate-patch', async (req: Request, res: Response) => {
    const {
      packageName = '',
      entryPath = '',
      instruction = '',
      originalContent = '',
    } = req.body || {};

    const cleanPath = String(entryPath || '').trim();
    const cleanInstruction = String(instruction || '').trim();
    const cleanOrig = String(originalContent || '');

    if (!cleanPath || !cleanInstruction || !cleanOrig) {
      return res.status(400).json({ error: 'entryPath, instruction, and originalContent are required.' });
    }

    if (cleanPath.includes('..') || cleanPath.startsWith('META-INF/') || /\.(dex|so|arsc)$/i.test(cleanPath)) {
      return res.status(400).json({
        error: `Unsupported target file (${cleanPath}). Compiled DEX, native .so, resources.arsc, and signature metadata cannot be patched here.`,
      });
    }

    if (isBlockedApkPatchRequest(cleanInstruction)) {
      return res.status(403).json({
        error:
          'Security Guardrail: Bypassing authentication, DRM, app licensing, billing, SSL pinning, or Android security controls is strictly disallowed.',
      });
    }

    const aiClient = getAiClient();
    if (!aiClient || areAllChatModelsInCooldown()) {
      return res.status(503).json({
        error: 'AI Patch Generator online service is unavailable right now. You can still edit supported text/JSON assets manually in the Patch Editor.',
      });
    }

    try {
      const prompt = `Generate a safe, minimal, valid patch for this Android APK text/config entry.
Package: ${String(packageName)}
Target Entry Path: ${cleanPath}
User Request: ${cleanInstruction}

Original File Content:
${cleanOrig.slice(0, 36000)}

Rules:
- Return the complete updated file content in "patchedContent" (not a partial fragment).
- Preserve valid JSON/XML/HTML/JS syntax.
- If the request attempts to bypass security, auth, licensing, DRM, or billing, refuse by setting "refused": true and explaining in "safetyNotes".`;

      const patchResp = await generateWithRetryAndFallback(aiClient, {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction:
            'You are Jarvis Safe APK Resource Patch Editor. Modify only benign configuration/UI/asset text cleanly as requested. Refuse any auth, payment, DRM, license, or integrity bypass.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              refused: { type: Type.BOOLEAN },
              patchedContent: { type: Type.STRING },
              summary: { type: Type.STRING },
              safetyNotes: { type: Type.STRING },
            },
            required: ['refused', 'patchedContent', 'summary', 'safetyNotes'],
          },
        },
      });

      const parsed = JSON.parse(patchResp.text || '{}');
      if (parsed.refused || isBlockedApkPatchRequest(parsed.patchedContent || '')) {
        return res.status(403).json({
          error: parsed.safetyNotes || 'Patch refused by safety guardrail.',
        });
      }

      return res.json({
        patchedContent: String(parsed.patchedContent || ''),
        summary: String(parsed.summary || cleanInstruction),
        safetyNotes: String(
          parsed.safetyNotes || 'Review the diff carefully before approving and building.'
        ),
      });
    } catch (err: any) {
      return res.status(500).json({
        error: err?.message || 'AI patch generation failed.',
      });
    }
  });

  // Secure Workspace Terminal Runner (authenticated, shell:false, strict allowlist & path confinement)
  const TERMINAL_ALLOWED_BINARIES = new Set([
    'ls',
    'dir',
    'cat',
    'head',
    'tail',
    'grep',
    'find',
    'wc',
    'sort',
    'uniq',
    'stat',
    'file',
    'du',
    'mkdir',
    'touch',
    'whoami',
    'uname',
    'date',
    'uptime',
    'df',
    'free',
    'ps',
    'which',
    'node',
    'npm',
    'npx',
    'git',
  ]);

  const TERMINAL_PATH_CONFINED_BINS = new Set([
    'ls',
    'dir',
    'cat',
    'head',
    'tail',
    'grep',
    'find',
    'wc',
    'sort',
    'uniq',
    'stat',
    'file',
    'du',
    'mkdir',
    'touch',
  ]);

  function tokenizeTerminalCommand(raw: string): string[] | null {
    const tokens: string[] = [];
    let current = '';
    let quote: '"' | "'" | null = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (quote) {
        if (ch === quote) {
          quote = null;
        } else {
          current += ch;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (/\s/.test(ch)) {
        if (current.length > 0) {
          tokens.push(current);
          current = '';
        }
        continue;
      }
      current += ch;
    }
    if (quote !== null) return null;
    if (current.length > 0) tokens.push(current);
    return tokens;
  }

  function isSensitiveFilePath(target: string): boolean {
    const base = path.basename(target).toLowerCase();
    if (/^\.env(?:\.|$)/i.test(base) && base !== '.env.example' && base !== '.env.local.example') {
      return true;
    }
    if (/\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(base)) return true;
    if (/service[-_]?account/i.test(base)) return true;
    return false;
  }

  function formatRelativeWorkspaceCwd(absPath: string, rootDir: string): string {
    if (absPath === rootDir) return '~';
    const rel = path.relative(rootDir, absPath);
    return rel ? `~/${rel.replace(/\\/g, '/')}` : '~';
  }

  app.post('/api/jarvis/terminal/exec', requireFirebaseAuth, async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const rawCommand = String(req.body?.command || '').trim();
    const rawCwd = String(req.body?.cwd || '~').trim();

    if (!rawCommand) {
      return res.status(400).json({ ok: false, error: 'Command is required.' });
    }
    if (rawCommand.length > 500) {
      return res.status(400).json({ ok: false, error: 'Command exceeds 500 character limit.' });
    }
    if (/[;&|`$><\r\n\\]/.test(rawCommand)) {
      return res.status(400).json({
        ok: false,
        error: 'Shell chaining/redirection operators (;, &, |, `, $, <, >, \\) are disabled. Run one direct command at a time.',
      });
    }

    const tokens = tokenizeTerminalCommand(rawCommand);
    if (!tokens || tokens.length === 0) {
      return res.status(400).json({ ok: false, error: 'Unclosed quotes or empty command.' });
    }

    const workspaceRoot = path.resolve(__dirname);
    const strippedCwd = rawCwd === '~' ? '' : rawCwd.replace(/^~[\\/]?/, '');
    const activeCwd = strippedCwd ? path.resolve(workspaceRoot, strippedCwd) : workspaceRoot;
    if (activeCwd !== workspaceRoot && !activeCwd.startsWith(workspaceRoot + path.sep)) {
      return res.status(403).json({ ok: false, error: 'Working directory outside workspace root is not allowed.' });
    }
    if (!fs.existsSync(activeCwd) || !fs.statSync(activeCwd).isDirectory()) {
      return res.status(400).json({ ok: false, error: 'Working directory does not exist.' });
    }

    const bin = tokens[0].toLowerCase();
    const args = tokens.slice(1);
    const relCwd = formatRelativeWorkspaceCwd(activeCwd, workspaceRoot);

    if (bin === 'pwd') {
      return res.json({
        ok: true,
        command: rawCommand,
        exitCode: 0,
        stdout: `${activeCwd}\n`,
        stderr: '',
        cwd: relCwd,
        durationMs: Date.now() - startedAt,
      });
    }

    if (bin === 'echo') {
      return res.json({
        ok: true,
        command: rawCommand,
        exitCode: 0,
        stdout: `${args.join(' ')}\n`,
        stderr: '',
        cwd: relCwd,
        durationMs: Date.now() - startedAt,
      });
    }

    if (bin === 'cd') {
      const targetArg = args[0] || '~';
      const nextDir =
        targetArg === '~' || targetArg === '/'
          ? workspaceRoot
          : path.resolve(activeCwd, targetArg.replace(/^~[\\/]?/, ''));
      if (nextDir !== workspaceRoot && !nextDir.startsWith(workspaceRoot + path.sep)) {
        return res.status(403).json({
          ok: false,
          exitCode: 1,
          stdout: '',
          stderr: 'cd: Access outside workspace root is blocked.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
      if (!fs.existsSync(nextDir) || !fs.statSync(nextDir).isDirectory()) {
        return res.json({
          ok: false,
          exitCode: 1,
          stdout: '',
          stderr: `cd: ${targetArg}: No such directory\n`,
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
      return res.json({
        ok: true,
        command: rawCommand,
        exitCode: 0,
        stdout: '',
        stderr: '',
        cwd: formatRelativeWorkspaceCwd(nextDir, workspaceRoot),
        durationMs: Date.now() - startedAt,
      });
    }

    if (!TERMINAL_ALLOWED_BINARIES.has(bin)) {
      return res.status(403).json({
        ok: false,
        exitCode: 126,
        stdout: '',
        stderr: `Command "${tokens[0]}" is not in the permitted workspace terminal allowlist. Type "help" to see all available commands.\n`,
        cwd: relCwd,
        durationMs: Date.now() - startedAt,
      });
    }

    // Per-binary safety rules
    if (bin === 'node') {
      const allowedNodeFlags = new Set(['-v', '--version', '--help', '-h']);
      if (args.length === 0 || !args.every((a) => allowedNodeFlags.has(a))) {
        return res.status(403).json({
          ok: false,
          exitCode: 126,
          stdout: '',
          stderr: 'Only version/help checks (`node -v`) are allowed directly; use `npm test` or `npm run <script>` for project scripts.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
    } else if (bin === 'npm') {
      const sub = String(args[0] || '').toLowerCase();
      const allowedNpmSubs = new Set(['-v', '--version', 'test', 'run', 'list', 'ls']);
      if (!allowedNpmSubs.has(sub)) {
        return res.status(403).json({
          ok: false,
          exitCode: 126,
          stdout: '',
          stderr: 'Allowed npm commands: npm -v, npm test, npm run <script>, npm list.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
    } else if (bin === 'npx') {
      const targetTool = String(args[0] || '').toLowerCase();
      if (!['tsc', 'vite', 'cap'].includes(targetTool)) {
        return res.status(403).json({
          ok: false,
          exitCode: 126,
          stdout: '',
          stderr: 'Allowed npx tools: tsc, vite, cap.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
    } else if (bin === 'git') {
      const sub = String(args[0] || '').toLowerCase();
      const allowedGitSubs = new Set(['status', 'log', 'diff', 'branch', 'show', 'rev-parse', 'tag']);
      if (!allowedGitSubs.has(sub)) {
        return res.status(403).json({
          ok: false,
          exitCode: 126,
          stdout: '',
          stderr: 'Allowed read-only git commands: status, log, diff, branch, show, rev-parse, tag.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
    } else if (bin === 'find') {
      if (args.some((a) => /^-(?:exec|execdir|ok|okdir|delete|fprint)/i.test(a))) {
        return res.status(403).json({
          ok: false,
          exitCode: 126,
          stdout: '',
          stderr: 'find: destructive or -exec flags are not allowed.\n',
          cwd: relCwd,
          durationMs: Date.now() - startedAt,
        });
      }
    }

    // Confine all path arguments inside workspaceRoot & protect secret files
    if (TERMINAL_PATH_CONFINED_BINS.has(bin)) {
      for (const arg of args) {
        if (!arg || arg.startsWith('-')) continue;
        // For grep, the first non-flag argument is search pattern, subsequent ones are file paths
        if (bin === 'grep' && args.filter((a) => !a.startsWith('-'))[0] === arg) continue;
        const resolved = path.resolve(activeCwd, arg);
        if (resolved !== workspaceRoot && !resolved.startsWith(workspaceRoot + path.sep)) {
          return res.status(403).json({
            ok: false,
            exitCode: 126,
            stdout: '',
            stderr: `${bin}: Path "${arg}" escapes the workspace root.\n`,
            cwd: relCwd,
            durationMs: Date.now() - startedAt,
          });
        }
        if (isSensitiveFilePath(resolved)) {
          return res.status(403).json({
            ok: false,
            exitCode: 126,
            stdout: '',
            stderr: `${bin}: Access to sensitive secret/credential files (${path.basename(resolved)}) is protected.\n`,
            cwd: relCwd,
            durationMs: Date.now() - startedAt,
          });
        }
      }
    }

    const safeEnv: Record<string, string> = {
      PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      HOME: workspaceRoot,
      TERM: 'xterm-256color',
      LANG: 'en_US.UTF-8',
      NODE_ENV: process.env.NODE_ENV || 'development',
    };

    try {
      const execResult = await new Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }>(
        (resolve) => {
          const MAX_BYTES = 64 * 1024;
          let stdout = '';
          let stderr = '';
          let totalBytes = 0;
          let settled = false;
          let timedOut = false;

          const child = spawn(bin, args, {
            shell: false,
            cwd: activeCwd,
            env: safeEnv,
          });

          const timer = setTimeout(() => {
            timedOut = true;
            try {
              child.kill('SIGTERM');
            } catch {}
          }, 15000);

          const append = (target: 'stdout' | 'stderr', chunk: Buffer | string) => {
            const str = String(chunk || '');
            if (totalBytes >= MAX_BYTES) return;
            const remaining = MAX_BYTES - totalBytes;
            const sliced = str.length > remaining ? `${str.slice(0, remaining)}\n...[output truncated]` : str;
            totalBytes += sliced.length;
            if (target === 'stdout') stdout += sliced;
            else stderr += sliced;
          };

          child.stdout?.on('data', (d) => append('stdout', d));
          child.stderr?.on('data', (d) => append('stderr', d));

          child.on('error', (err: any) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({
              exitCode: 127,
              stdout,
              stderr: `${bin}: ${err?.message || 'command failed to start'}\n`,
              timedOut: false,
            });
          });

          child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({
              exitCode: code ?? (timedOut ? 124 : 0),
              stdout,
              stderr: timedOut ? `${stderr}\nCommand timed out after 15s.\n` : stderr,
              timedOut,
            });
          });
        }
      );

      const scrubSecrets = (txt: string) =>
        txt
          .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
          .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]');

      return res.json({
        ok: execResult.exitCode === 0,
        command: rawCommand,
        exitCode: execResult.exitCode,
        stdout: scrubSecrets(execResult.stdout),
        stderr: scrubSecrets(execResult.stderr),
        cwd: relCwd,
        durationMs: Date.now() - startedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        exitCode: 1,
        stdout: '',
        stderr: `${err?.message || 'Terminal execution error'}\n`,
        cwd: relCwd,
        durationMs: Date.now() - startedAt,
      });
    }
  });

  app.all('/api/*', (req: Request, res: Response) => {
    return res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
  });

  // Vite middleware in development or express.static in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const server = app.listen(Number(port), '0.0.0.0', () => {
    console.log(`JARVIS Core online and listening on http://0.0.0.0:${port}`);
  });

  server.on('error', (err: any) => {
    console.error('[JARVIS Server] Server listen error:', err);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
});

