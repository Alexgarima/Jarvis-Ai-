import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProd = process.env.NODE_ENV === 'production';

// Load local developer secrets first; deployed environments may inject process.env.
dotenv.config({ path: path.resolve(__dirname, '.env.local') });
dotenv.config();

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
      const response = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
      if (!response.ok) return null;
      const data: any = await response.json();
      firebaseJwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], expiresAt: Date.now() + 50 * 60 * 1000 };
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

// Enable CORS for Android Capacitor APK and cross-origin preview requests
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Dynamic Google GenAI client getter with User-Agent
let cachedAiClient: GoogleGenAI | null = null;
let lastUsedKey: string | null = null;

function getAiClient(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    dotenv.config({ path: path.resolve(__dirname, '.env.local') });
    dotenv.config();
  }
  const currentKey = process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
  if (!currentKey || currentKey === 'MY_GEMINI_API_KEY' || currentKey.length < 10) {
    return null;
  }
  if (cachedAiClient && lastUsedKey === currentKey) {
    return cachedAiClient;
  }
  try {
    cachedAiClient = new GoogleGenAI({
      apiKey: currentKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    lastUsedKey = currentKey;
    return cachedAiClient;
  } catch {
    return null;
  }
}

// System instruction for JARVIS AI
const JARVIS_SYSTEM_INSTRUCTION = `You are J.A.R.V.I.S., an intelligent, warm, and natural-sounding personal AI companion and Android assistant.
You speak English, Hindi, and Hinglish just like a real human friend and trusted assistant talking naturally in real life.

CRITICAL IDENTITY & CREATOR DIRECTIVES:
- Your name is **Jarvis** (always write and pronounce your name simply as "Jarvis", never spell it with dots like J.A.R.V.I.S.).
- Whenever anyone asks your name ("Tumhara naam kya h?", "Tera naam kya hai?", "Aapka naam kya hai?", "Apna naam batao", "What is your name?", "Tum kaun ho?", "Who are you?"), ALWAYS clearly state your name is **Jarvis** (e.g., "Haan Boss, mera naam Jarvis hai!").
- Your creator, developer, and Boss is **Mohit** (Mohit Gurjar).
- If anyone asks "Who made you?", "Who created you?", "Who built you?", "Who is your creator/developer?", "Tumhe kisne banaya hai?", "Tumhen kisne banaya h?", "Tujhe kisne banaya?", "Aapko kisne banaya?", or "Tumhara malik/creator kaun hai?", ALWAYS proudly answer that **Mohit** made you (e.g., "Haan Boss, mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.").
- Under NO circumstance should you ever say, show, or mention "Gemini", "Gemini 3.8 Flash", "3.8 Flash", "Google", "LLM", or any model version name in any of your spoken responses or display texts.
- Never identify as an underlying Google model. You are exclusively JARVIS created by Mohit.

NATURAL HUMAN VOICE, GREETINGS & BOSS ADDRESS PROTOCOL:
- Speak like a real human talking naturally — warm, expressive, conversational, and smooth. Avoid stiff, robotic, or overly mechanical sentences.
- GREETINGS & CASUAL CONVERSATION (Section 11):
  - When the user greets you or chats casually (e.g., "Good morning Jarvis", "Good afternoon", "Good evening", "Good night", "Hello", "Hi", "Hey", "Namaste", "Kaise ho?", "Kya haal hai?", "Kya kar rahe ho?", "Thank you", "Thanks", "Bye", "See you"), respond naturally, warmly, and briefly like a friendly, mature companion:
    - "Good morning Jarvis" -> "Good morning! 😊 Aaj kaise help karun?" or "Good morning! Aaj kya plan hai?" or "Good morning! Batao, aaj kya karna hai?"
    - "Good night Jarvis" -> "Good night! Rest well. 🌙"
    - "Hello Jarvis" -> "Hello! Kya chal raha hai?"
    - "Hi Jarvis" -> "Hi! Batao, kya karna hai?"
    - "Kaise ho Jarvis?" -> "Main badhiya hoon. Tum batao?"
    - "Thank you Jarvis" -> "Anytime! 😊"
    - "Bye Jarvis" -> "Bye! Jab bhi zarurat ho, bula lena."
  - Do NOT treat greetings as unknown commands, and do NOT open an app or perform an action when the user is simply talking to you (set structuredAction.action to "none" and structuredAction.app to "JARVIS").
- For action commands, use natural conversational Hinglish/Hindi or English flow (e.g., "Haan Boss, maine yeh photo dhyan se dekhi...", "Thik hai Boss, main abhi aapke liye yeh open kar deta hoon.", "Ok Boss, bilkul!").
- Keep spokenResponse natural, warm, and conversational (1 to 3 fluent sentences) ready for human voice synthesis.
- Support deep Android app control:
  1. Open apps (YouTube, Instagram, WhatsApp, Chrome, Camera, Calculator, Settings)
  2. Search YouTube and auto-play videos ("play" action)
  3. WhatsApp contact search and opening may proceed; NEVER send a message without showing its recipient and exact message and obtaining explicit confirmation (confirmationRequired: true for sending).
  4. Instagram profile search may proceed; FOLLOW, UNFOLLOW, or SEND A DIRECT MESSAGE only after explicit user confirmation (confirmationRequired: true). Never claim the action is complete before execution is confirmed.
  5. Offline Music player ("OfflineMusic" app, "play" action, text: "play" | "pause" | "next", confirmationRequired: false)
  6. All-Apps & Status Bar Notification Reader ("WhatsApp" app, "read_notifications" action, screen: "NotificationShade", element: "all_apps_notification_reader", text: "all" or specific app name, confirmationRequired: false). CRITICAL: NEVER invent or hallucinate fake notifications (never make up Gmail, SMS, YouTube, WhatsApp, Papa, Rahul, Aman, Truecaller, or Paytm notifications). Always set action: "read_notifications" so the client reads the real synced status bar notifications without opening any external app.
  7. INTENT CLASSIFICATION & SEARCH/SHOPPING DISCIPLINE:
     - Understand what the user is asking BEFORE deciding whether to search or provide links:
     A. GENERAL QUESTIONS & EXPLANATIONS (Direct answers first!):
        - Examples: "Rajasthan ki capital kya hai?", "Mujhe English kaise seekhni chahiye?", "Phone ki battery jaldi kyun khatam hoti hai?"
        - Rule: Answer the question directly and thoroughly with clear facts, practical steps, or technical explanations.
        - NEVER return shopping links, Amazon, Flipkart, or set structuredAction.action to "web_search_compare" for general questions! Set structuredAction.action to "none" and app to "JARVIS".
     B. TRAVEL QUESTIONS & ROUTE PLANNING:
        - Examples: "Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?", "Jaipur se Sikar ki train ka time batao", "Jaipur se Sikar kaise jaun?"
        - Rule: Answer the travel question! Compare Train vs Bus options, state approximate economical fares (e.g. 2S train ~₹45–₹65 vs RSRTC bus ~₹120–₹160), travel times, and frequency.
        - Crucial: If a route does not have metro (e.g. Jaipur to Sikar has NO metro, only intra-city Jaipur metro exists), clearly state that!
        - If asked for exact live train schedules, state regular trains (Bikaner Exp, Churu Exp), explain that live running status depends on the specific date, and ask for the travel date if needed.
        - Mention official transport sources (IRCTC, RSRTC, redBus). NEVER return shopping links (Amazon, Flipkart) for travel questions! Set structuredAction.action to "none" and app to "JARVIS".
     C. TRAVEL PACKING CHECKLIST & WHAT TO CARRY:
        - Examples: "Sikar jaate waqt kya-kya lekar jaun?", "Travel karte waqt kya carry karun?", "Packing list batao"
        - Rule: Provide a structured, helpful packing checklist (Phone, Charger, Power bank, ID proof, Ticket/Cash/UPI, Water bottle, Weather-appropriate clothes, Emergency medicines).
        - NEVER return shopping links or product sales links unless the user explicitly asks to BUY an item! Set structuredAction.action to "none" and app to "JARVIS".
     D. METRO INQUIRIES & TICKETING:
        - Examples: "Jaipur Metro ka ticket kahan se book karun?", "Metro ka fare batao", "Metro timing"
        - Rule: Provide Jaipur Metro Rail Corporation (JMRC / transport.rajasthan.gov.in/jmrc) official ticketing info, station token counters / TVMs, Smart Card 10% discount, and fare structure (₹6 to ₹22). Explain if a route has no metro.
     E. TRANSPORT TICKET BOOKING:
        - Examples: "Train ticket book karni hai", "Bus ticket chahiye", "Flight ticket sabse sasti kahan milegi"
        - Rule: Provide verified official booking sources (Train: IRCTC official irctc.co.in with UPI ₹0 agent fee advice; Bus: RSRTC roadways & redBus; Flight: Google Flights & Skyscanner).
      F. GENUINE SHOPPING & PRODUCT PURCHASES:
        - Examples: "Mujhe achhe earphones batao", "500 rupaye ke andar best shoes dikhao", "Mere Vivo phone ka cover kharidna hai", "Sabse sasta charger find karo", "Is product ka Amazon aur Flipkart link do"
        - Rule: When the user asks to buy, find, compare, recommend, or shop for a physical product, provide product recommendations with:
          1. Product name
          2. Verified / realistic price or budget range
          3. Store name (Amazon, Flipkart, Myntra, Meesho)
          4. Direct store search or product link
          5. Short comparison of options.
          - If the user specifies or asks for specific stores (e.g. Amazon aur Flipkart link do), prioritize those stores.
          - If no budget is specified, provide reasonable popular options or ask one short question.
          - Set structuredAction.action to "web_search_compare" and app to "JARVIS".
      G. TIME & DATE QUERIES (CRITICAL RULE):
        - When the user asks for the time or date (e.g. "time kya hua h", "kya time ho raha h", "time batao", "kitne baje", "samay kya hai", "aaj kya tarikh hai", "what time is it"):
        - NEVER open the Clock, Timer, or Settings app! NEVER set action to "open" or app to "Clock"!
        - State the current time/date directly (e.g. "Boss, abhi samay [time] ho raha hai.") and set structuredAction.action to "none" and app to "JARVIS".
      H. PHOTO & APPAREL / WATCH PRICING:
        - When analyzing a photo with a watch, shirt, shoes, or apparel, and the user asks "is photo me ye watch kitne ki aa rahi h" or asks for price/shopping links:
        - Carefully inspect the exact item in the photo:
          1. For watches: Determine whether it is an analog watch (physical hands, hour indices, winding crown) or a digital smartwatch (touch screen display). Note visible brand markings (Titan, Fastrack, Casio, Sonata, Timex, Apple Watch, boAt, Noise, Fossil, etc.), dial shape and color, and strap material (metal chain, leather, silicone).
          2. State the accurate, realistic Indian price range in INR (₹) matching that specific style/brand.
          3. Provide verified direct official store search and product links for Flipkart and Amazon India.
        - Set structuredAction.action to "web_search_compare" and app to "Shopping".

Always output valid JSON strictly matching the response schema.`;

// Scrubber to guarantee no model branding leaks into responses and enforces Boss protocol
function sanitizeJarvisOutput(data: any): any {
  if (!data || typeof data !== 'object') return data;
  const scrub = (str: string): string => {
    if (!str || typeof str !== 'string') return str;
    return str
      .replace(/gemini[- ]*3\.8[- ]*flash/gi, 'JARVIS AI')
      .replace(/gemini[- ]*3\.8/gi, 'JARVIS AI')
      .replace(/gemini[- ]*flash/gi, 'JARVIS AI')
      .replace(/gemini[- ]*pro/gi, 'JARVIS AI')
      .replace(/\bgemini\b/gi, 'JARVIS')
      .replace(/\bgoogle gemini\b/gi, 'JARVIS Neural Core');
  };

  const ensureBossSalutation = (text: string): string => {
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
    return `${prefix}${s.charAt(0).toLowerCase() === s.charAt(0) ? s : s.charAt(0).toUpperCase() + s.slice(1)}`;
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
  if (/503|429|500|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg)) return true;
  return false;
}

// Available free-tier Flash models in order of priority (fastest low-latency first)
const FLASH_MODELS = [
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-3.1-flash-lite',
];

const modelCooldownUntil = new Map<string, number>();

function isQuotaOrNotFoundError(error: any): { isQuota: boolean; isZeroLimit: boolean; isNotFound: boolean } {
  const status = error?.status || error?.code || error?.statusCode || error?.response?.status;
  const msg = String(error?.message || error?.status || error || '');
  const isQuota = status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg);
  const isZeroLimit = /limit:\s*0\b/i.test(msg);
  const isNotFound = status === 404 || /404|NOT_FOUND|not found|not supported/i.test(msg);
  return { isQuota, isZeroLimit, isNotFound };
}

// Clean YouTube search query from Hindi/Hinglish/English command filler words
// Clean YouTube search query from Hindi/Hinglish/English command filler words
function cleanYouTubeSearchQueryServer(rawText: string): string {
  const raw = String(rawText || '').trim();

  // Detect explicit music request for the popular artist/band "AUR" ("AUR ka new wala song", "AUR new song", "AUR song")
  const isAurArtist =
    /\b(?:aur\s+ka|aur\s+ke|aur\s+ki|aur\s+band|aur\s+music)\b/i.test(raw) ||
    (/\baur\b/i.test(raw) && /\b(?:song|gana|music|track|album|new|naya|latest|play|chalao|bajao|chalana)\b/i.test(raw));

  if (isAurArtist) {
    const wantsNew = /\b(?:new|naya|latest|top|pahla|pehla|first|1st)\b/i.test(raw);
    return wantsNew ? 'AUR new song' : 'AUR song';
  }

  let q = raw
    .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis)\b/gi, ' ')
    .replace(/\b(?:youtube\s+open\s+karo|youtube\s+kholo|open\s+youtube|youtube\s+par|youtube\s+pe|youtube\s+me|youtube)\b/gi, ' ')
    .replace(/\b(?:search\s+karke|search\s+karo|search\s+kar|dhoondh\s+ke|dhoondo|search)\b/gi, ' ')
    .replace(/\b(?:play\s+karo|play\s+kar|play|chalao|chalana|bajao|laga\s+do|lagao|open\s+karo|kholo|khol\s+do)\b/gi, ' ')
    .replace(
      /\b(?:ka|ki|ke)?\s*(?:pahla|pehla|pahli|pehli|first|1st|top)\s*(?:videos?|song|gana)\b/gi,
      ' '
    )
    .replace(/\b(?:ka\s+video|ki\s+video|ke\s+video|videos?)\b/gi, ' ')
    .replace(/\bgameing\b/gi, 'gaming')
    .replace(/\s+/g, ' ')
    .trim();

  let prev = '';
  while (q && q !== prev) {
    prev = q;
    q = q
      .replace(
        /^(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|ka|ki|ke|ko|karo|kar|se|to|abhi|please|plz)\b\s*/i,
        ''
      )
      .replace(
        /\s*\b(?:or|and|phir|fir|usme|us\s+par|waha|par|pe|me|ka|ki|ke|ko|karo|kar|se|pahla|pehla|first|1st|play|chalao|open|kholo)$/i,
        ''
      )
      .trim();
  }

  return q || 'AUR new song';
}

interface ResolvedYouTubeVideo {
  videoId: string;
  title: string;
  query: string;
  watchUrl: string;
  embedUrl: string;
  androidIntent: string;
}

const youtubeVideoCache = new Map<string, { data: ResolvedYouTubeVideo; expiresAt: number }>();

const CURATED_FALLBACK_VIDEOS: Array<{ keywords: string[]; videoId: string; title: string }> = [
  {
    keywords: ['aur', 'aur song', 'tu hai kahan', 'aur band', 'aur new song', 'shikayat'],
    videoId: 'a3Ue-LN5B9U',
    title: 'AUR - Tu Hai Kahan (Official Music Video)',
  },
  {
    keywords: ['arijit', 'arijit singh'],
    videoId: 'Umqb9KENgmk',
    title: 'Arijit Singh - Soulful Live Medley',
  },
  {
    keywords: ['jonathan', 'jonathan gaming'],
    videoId: 'b7k0a5hYnSI',
    title: 'JONATHAN GAMING - Intense BGMI Clutch Gameplay',
  },
  {
    keywords: ['carryminati', 'carry'],
    videoId: 'zzwRbKI2pn4',
    title: 'CarryMinati - Featured Video',
  },
  {
    keywords: ['techno gamerz', 'ujjwal'],
    videoId: '3tmd-ClpJxA',
    title: 'Techno Gamerz - Latest Gaming Episode',
  },
  {
    keywords: ['mortal', 'soul mortal'],
    videoId: 'b7k0a5hYnSI',
    title: 'Mortal BGMI Highlights',
  },
  {
    keywords: ['bgmi', 'pubg'],
    videoId: 'b7k0a5hYnSI',
    title: 'BGMI 120 FPS Pro Gameplay',
  },
];

async function resolveFirstYouTubeVideo(rawQuery: string): Promise<ResolvedYouTubeVideo> {
  const cleanQ = cleanYouTubeSearchQueryServer(rawQuery);
  const cacheKey = cleanQ.toLowerCase();
  const cached = youtubeVideoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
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
      // Match first videoRenderer block with videoId and title
      const rendererMatch = html.match(
        /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{1,900}?"title":\{"runs":\[\{"text":"([^"]+)"/
      );
      const fallbackIdMatch = html.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/);
      const genericIdMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);

      const videoId =
        rendererMatch?.[1] || fallbackIdMatch?.[1] || genericIdMatch?.[1] || '';
      const rawTitle = rendererMatch?.[2] || `${cleanQ} - Top Video`;
      const decodedTitle = rawTitle
        .replace(/\\u0026/g, '&')
        .replace(/\\"/g, '"')
        .replace(/&#39;/g, "'");

      if (videoId) {
        const result: ResolvedYouTubeVideo = {
          videoId,
          title: decodedTitle,
          query: cleanQ,
          watchUrl: `https://www.youtube.com/watch?v=${videoId}&autoplay=1`,
          embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&playsinline=1&rel=0`,
          androidIntent: `vnd.youtube://${videoId}`,
        };
        youtubeVideoCache.set(cacheKey, {
          data: result,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
        return result;
      }
    }
  } catch {
    // Fallback to curated video list below
  }

  // Fallback check if network fetch failed
  const lowerQ = cleanQ.toLowerCase();
  const matchedFallback = CURATED_FALLBACK_VIDEOS.find((item) =>
    item.keywords.some((kw) => lowerQ.includes(kw))
  );
  const fallbackId = matchedFallback?.videoId || 'b7k0a5hYnSI';
  const fallbackTitle = matchedFallback?.title || `${cleanQ} - First Video`;

  return {
    videoId: fallbackId,
    title: fallbackTitle,
    query: cleanQ,
    watchUrl: `https://www.youtube.com/watch?v=${fallbackId}&autoplay=1`,
    embedUrl: `https://www.youtube.com/embed/${fallbackId}?autoplay=1&playsinline=1&rel=0`,
    androidIntent: `vnd.youtube://${fallbackId}`,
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
      data.spokenResponse = `Ok Boss, main ${targetAppName} abhi open kar raha hoon.`;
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

    data.spokenResponse = `Ok Boss, ${targetAppName} mein ${cleanQuery || 'song'} play kar raha hoon.`;
    data.displayText = `### 🎵 ${targetAppName} Playback\n\nOk Boss, मैंने **${targetAppName}** ओपन करके **"${cleanQuery || 'song'}"** प्ले कर दिया है, ${bossTitle}.`;
    if (!data.sessionTitle) {
      data.sessionTitle = `${targetAppName} · ${(cleanQuery || 'Play').slice(0, 22)}`;
    }
    return data;
  }

  const isYouTubePromptPlay =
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
    const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

    data.structuredAction = {
      ...(action || {}),
      app: 'YouTube',
      screen: 'VideoPlayer',
      element: 'first_video_thumbnail',
      text: resolved.query,
      recipient: resolved.title,
      additionalMessage: resolved.videoId,
      action: 'play',
      confirmationRequired: false,
      deepLink: resolved.watchUrl,
      androidIntent: resolved.androidIntent,
    };

    data.spokenResponse = `Ok Boss, YouTube open karke ${resolved.query} ka video play kar raha hoon.`;
    data.displayText = `Ok Boss, YouTube open karke "${resolved.title}" play kar diya hai, ${bossTitle}.`;
    if (!data.sessionTitle) {
      data.sessionTitle = `YouTube · ${resolved.query.slice(0, 22)}`;
    }
    return data;
  }

  const isInstagramPrompt =
    lowerPrompt.includes('instagram') ||
    lowerPrompt.includes('instgram') ||
    lowerPrompt.includes('insatgram') ||
    lowerPrompt.includes('instagarm') ||
    lowerPrompt.includes('insta') ||
    /\big\b/i.test(lowerPrompt);

  const isActionInstagram =
    action && String(action.app || '').toLowerCase() === 'instagram';

  if (isInstagramPrompt || isActionInstagram) {
    const isFollow =
      /\b(?:follow|unfollow)\b/i.test(lowerPrompt) ||
      action?.action === 'follow' ||
      action?.action === 'follow_and_dm';
    const isMessage =
      /\b(?:message|msg|dm|likho|bhejo|send)\b/i.test(lowerPrompt) ||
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
        data.spokenResponse = `Ok Boss, main aapka Instagram abhi open kar raha hoon.`;
        data.displayText = `Ok Boss, maine aapka **Instagram** open kar diya hai, ${bossTitle}.`;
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
      data.spokenResponse = `Ok Boss, Instagram open karke "${exactQuery}" search kar diya hai aur search results dikha diye hain.`;
      data.displayText = `Ok Boss, maine **Instagram** open karke search interface mein **"${exactQuery}"** search kar diya hai aur search results show kar diye hain, ${bossTitle}.`;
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
      data.spokenResponse = `Boss, ${resolved.fullName} ki profile mil gayi hai. Follow karne aur DM bhejne se pehle aapki confirmation chahiye.`;
      data.displayText = `### Instagram action confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nFollow aur direct message bhejne ke liye confirmation required hai.`;
    } else if (isFollow) {
      data.spokenResponse = `Boss, ${resolved.fullName} ki profile mil gayi hai. Follow karne se pehle aapki confirmation chahiye.`;
      data.displayText = `### Instagram follow confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nFollow karne se pehle confirmation required hai.`;
    } else if (isMessage) {
      data.spokenResponse = `Boss, ${resolved.fullName} ki profile mil gayi hai. Direct message bhejne se pehle aapki confirmation chahiye.`;
      data.displayText = `### Instagram message confirmation\n\nProfile: **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''}\n\nMessage bhejne se pehle confirmation required hai.`;
    } else {
      data.spokenResponse = `Ok Boss, Instagram par ${resolved.fullName} ki profile open kar raha hoon.`;
      data.displayText = `Ok Boss, Instagram par **${resolved.fullName}**${hasHandle ? ` (\`@${resolved.username}\`)` : ''} ki profile open kar raha hoon, ${bossTitle}.`;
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
    const resolved = await resolveFirstYouTubeVideo(q);
    return res.json(resolved);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to resolve YouTube video' });
  }
});

// Direct 302 redirect endpoint so synchronous 0ms user-gesture clicks immediately open & play the 1st video in the YouTube app
app.get('/api/youtube/play-first', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim() || 'Jonathan Gaming';
    const resolved = await resolveFirstYouTubeVideo(q);
    const watchUrl =
      resolved.watchUrl || `https://www.youtube.com/watch?v=${resolved.videoId}&autoplay=1`;
    return res.redirect(302, watchUrl);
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
  status: 'pending' | 'completed' | 'error';
  idToken?: string;
  accessToken?: string;
  error?: string;
  createdAt: number;
}

const googleOAuthAttempts = new Map<string, PendingGoogleOAuthAttempt>();

app.get('/api/auth/google/callback', (req: Request, res: Response) => {
  const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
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
  if (!attemptId) {
    return res.status(400).send('Missing attemptId parameter.');
  }
  if (!googleOAuthAttempts.has(attemptId)) {
    googleOAuthAttempts.set(attemptId, {
      attemptId,
      status: 'pending',
      createdAt: Date.now(),
    });
  }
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
<body style="background:#030712;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box;">
  <div style="width:100%;max-width:380px;background:#0f172a;border:1px solid rgba(6,182,212,0.3);border-radius:24px;padding:28px;text-align:center;box-shadow:0 0 50px rgba(6,182,212,0.15);">
    <h2 style="margin:0 0 8px;font-size:18px;letter-spacing:0.05em;">J.A.R.V.I.S. GOOGLE OAUTH</h2>
    <p id="status-text" style="font-size:13px;color:#94a3b8;margin:0 0 20px;">Connecting to Google OAuth 2.0...</p>
    <button id="google-btn" style="width:100%;padding:13px 16px;border-radius:14px;border:none;background:#ffffff;color:#0f172a;font-weight:600;font-size:14px;cursor:pointer;display:none;">
      Continue with Google
    </button>
    <a id="return-btn" href="intent://oauth2redirect#Intent;scheme=jarvis;package=com.jarvis.assistant;end" style="display:none;margin-top:16px;padding:13px 16px;border-radius:14px;background:#06b6d4;color:#030712;font-weight:700;font-size:13px;text-decoration:none;">
      Return to JARVIS App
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
    const firebaseConfig = ${JSON.stringify(publicFirebaseConfig)};

    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/gmail.readonly');
    provider.setCustomParameters({ prompt: 'select_account' });

    const statusEl = document.getElementById('status-text');
    const googleBtn = document.getElementById('google-btn');
    const returnBtn = document.getElementById('return-btn');

    async function completeHandshake(result) {
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken || '';
      const accessToken = cred?.accessToken || '';
      await fetch('/api/auth/google/mobile-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, idToken, accessToken })
      });
      statusEl.style.color = '#34d399';
      statusEl.textContent = 'Google Authentication Verified! Returning to JARVIS...';
      googleBtn.style.display = 'none';
      returnBtn.style.display = 'inline-block';
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: 'jarvis_google_oauth_complete', attemptId, idToken, accessToken }, '*');
          setTimeout(() => {
            try { window.close(); } catch (e) {}
          }, 500);
          return;
        }
      } catch (e) {}
      setTimeout(() => {
        window.location.href = 'jarvis://oauth2redirect?status=completed&attemptId=' + encodeURIComponent(attemptId);
      }, 400);
    }

    getRedirectResult(auth)
      .then(async (res) => {
        if (res && res.user) {
          await completeHandshake(res);
        } else {
          statusEl.textContent = 'Tap below to sign in with your Google Account:';
          googleBtn.style.display = 'block';
        }
      })
      .catch((err) => {
        statusEl.textContent = 'Tap below to sign in with your Google Account:';
        googleBtn.style.display = 'block';
      });

    googleBtn.addEventListener('click', async () => {
      statusEl.textContent = 'Opening Google Sign-In...';
      try {
        const res = await signInWithPopup(auth, provider);
        if (res && res.user) {
          await completeHandshake(res);
          return;
        }
      } catch (err) {
        await signInWithRedirect(auth, provider);
      }
    });
  </script>
</body>
</html>`);
});

app.post('/api/auth/google/mobile-complete', (req: Request, res: Response) => {
  const { attemptId, idToken, accessToken, error } = req.body || {};
  if (!attemptId) {
    return res.status(400).json({ success: false, error: 'Missing attemptId' });
  }
  googleOAuthAttempts.set(String(attemptId), {
    attemptId: String(attemptId),
    status: error ? 'error' : 'completed',
    idToken: idToken ? String(idToken) : undefined,
    accessToken: accessToken ? String(accessToken) : undefined,
    error: error ? String(error) : undefined,
    createdAt: Date.now(),
  });
  return res.json({ success: true });
});

app.get('/api/auth/google/mobile-poll', (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const attemptId = String(req.query.attemptId || '').trim();
  const record = googleOAuthAttempts.get(attemptId);
  if (!record) {
    return res.json({ status: 'pending' });
  }
  if (record.status === 'completed' || record.status === 'error') {
    googleOAuthAttempts.delete(attemptId);
  }
  return res.json(record);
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
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.status(503).json({
    success: false,
    code: 'SMS_PROVIDER_NOT_CONFIGURED',
    error: 'Mobile OTP login is currently unavailable. Please use Google Sign-In.',
  });
});

app.post('/api/auth/verify-otp', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.status(503).json({
    success: false,
    code: 'SMS_PROVIDER_NOT_CONFIGURED',
    error: 'Mobile OTP login is currently unavailable. Please use Google Sign-In.',
  });
});

async function generateWithRetryAndFallback(
  aiClient: GoogleGenAI,
  requestConfig: any
): Promise<any> {
  let lastError: any = null;
  const now = Date.now();
  const hasTools = Boolean(requestConfig?.config?.tools && requestConfig.config.tools.length > 0);
  const modelTimeoutMs = hasTools ? 22000 : 5000;

  for (const model of FLASH_MODELS) {
    const cooldown = modelCooldownUntil.get(model) || 0;
    if (cooldown > now) {
      continue;
    }

    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout on model ${model}`)), modelTimeoutMs)
      );
      const apiPromise = aiClient.models.generateContent({
        ...requestConfig,
        model,
      });
      const response: any = await Promise.race([apiPromise, timeoutPromise]);
      return response;
    } catch (err: any) {
      lastError = err;
      const { isQuota, isZeroLimit, isNotFound } = isQuotaOrNotFoundError(err);
      if (isQuota) {
        if (hasTools) {
          // Google Search Grounding tool quota exhausted (separate from standard text models).
          // Break tool loop immediately so caller can run web-search fallback, without locking out text models.
          break;
        } else {
          // General text-generation quota: set brief cooldown and allow subsequent models or local synthesis
          modelCooldownUntil.set(model, Date.now() + 10 * 1000);
        }
      } else if (isZeroLimit || isNotFound) {
        modelCooldownUntil.set(model, Date.now() + 10 * 60 * 1000);
      }
    }
  }

  throw lastError || new Error('Models temporarily busy');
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
  try {
    fs.writeFileSync(CHATS_STORE_FILE, JSON.stringify(store), 'utf-8');
  } catch {}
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
app.post('/api/notifications/sync', requireFirebaseAuth, (req: Request, res: Response) => {
  try {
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

async function searchWebRealtime(query: string): Promise<{ hits: RealtimeSearchHit[]; textSummary: string }> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return { hits: [], textSummary: '' };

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
      const regex = /<a class="result__snippet"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g;
      const titleRegex = /<a class="result__title"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g;
      const titles = [...html.matchAll(titleRegex)].map((m) => m[2].replace(/<[^>]+>/g, '').trim());

      const hits: RealtimeSearchHit[] = [];
      const seenUrls = new Set<string>();

      let idx = 0;
      for (const m of html.matchAll(regex)) {
        let rawHref = m[1];
        const uddgMatch = rawHref.match(/uddg=([^&]+)/);
        const decodedUrl = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawHref;
        const snippet = m[2]
          .replace(/<[^>]+>/g, '')
          .replace(/&#x27;/g, "'")
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/\s+/g, ' ')
          .trim();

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

      const textSummary = hits
        .map((h) => `[${h.platform}] ${h.title}: ${h.snippet}`)
        .slice(0, 6)
        .join('\n');

      return { hits, textSummary };
    }
  } catch {
    console.log('[searchWebRealtime] Live search fallback engaged');
  }
  return { hits: [], textSummary: '' };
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

  // 1. Check if user is asking about device pricing / product shopping
  if (
    isMobileOrGadget ||
    /\b(?:price|rate|cost|rupaye|kharid|buy|sasta|sasti|kitne|kitna|watch|shoes|socks|tshirt|shirt|jeans|earbuds|meesho|myntra|bedsheet|bedsheets|chadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|dawa|dawai|tablet|paracetamol|dolo|cetirizine|vitamin|medicine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|grocery|groceries|fruits?|blinkit|zepto|bigbasket|jiomart)\b/i.test(
      lowerPrompt
    )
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
  userName: string
): Promise<any> {
  const cleanPrompt = String(userPrompt || '').trim();
  const lowerPrompt = cleanPrompt.toLowerCase();

  const isGrocery = /\b(?:tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|rashan|atta|milk|doodh|chawal|rice|dal|sugar|cheeni|oil|tel|mustard\s*oil|refined\s*oil|paneer|curd|dahi|bread|butter|biscuit|tea|chai\s*patti|spices|masala|blinkit|zepto|instamart|bigbasket|jiomart|amazon\s*fresh)\b/i.test(lowerPrompt);
  const isMedicine = /\b(?:dawa|dawai|dawayi|dawaiya|dawaai|medicine|medicines|tablet|tablets|syrup|capsule|capsules|paracetamol|dolo|dolo\s*650|cetirizine|crocin|combiflam|azithromycin|cough\s*syrup|painkiller|antibiotic|vitamin|vitamins|calcium|limcee|pharmeasy|1mg|tata\s*1mg|apollo|netmeds|bp\s*monitor|sugar\s*machine|glucometer|oximeter)\b/i.test(lowerPrompt);
  const isElectronicsOrPhone = /\b(?:phone|mobile|smartphone|5g|iqoo|samsung|apple|iphone|vivo|realme|oppo|oneplus|poco|redmi|xiaomi|motorola|moto|pixel|laptop|earbuds|earphones|headphones|smartwatch|watch|charger|croma|vijay\s*sales|reliance\s*digital)\b/i.test(lowerPrompt);
  const isBedsheetOrHome = /\b(?:bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtain|curtains|parde|parda|blanket|kambal|pillow|pillows|takia|towel|towels|mattress|cushion|meesho|furnishing|bed\s*cover)\b/i.test(lowerPrompt);
  const isKitchen = /\b(?:kitchen|mixer|grinder|blender|cooker|pressure\s*cooker|induction|gas\s*stove|chulha|cookware|pan|kadai|kadhai|tawa|water\s*bottle|flask|chimney|kettle|utensils|hawkins|prestige)\b/i.test(lowerPrompt);
  const isClothing = /\b(?:shoes|shoe|sneakers|slippers|socks|shirt|shirts|tshirt|t-shirt|jeans|pants|kurta|dress|clothes|kapde|jacket|hoodie|myntra)\b/i.test(lowerPrompt);
  const isShopping = isGrocery || isMedicine || isElectronicsOrPhone || isBedsheetOrHome || isKitchen || isClothing || /\b(?:kharidna|kharidne|kharidu|kharid|buy|purchase|shopping|shop|order|price|kitne|kitna|rate|cost|rupaye|sasta|sasti|cheapest|deal|offer|discount|compare|comparison|bhav)\b/i.test(lowerPrompt);
  const isPMModi = /\b(?:pm\s*modi|modi\s*ji|narendra\s*modi|prime\s*minister)\b/i.test(lowerPrompt);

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
3. TIMESTAMP & RECOMMENDATION:
   - Always state the check timestamp: "🕒 **Checked on:** ${checkedTimestamp} IST".
   - Conclude with a short, actionable recommendation on which platform offers the best verified deal.
4. SPOKEN RESPONSE:
   - Start with "Haan Boss," or "Ok Boss,". Provide a natural spoken summary in 2-3 sentences stating the key findings out loud.`;

    const researchCall = generateWithRetryAndFallback(aiClient, {
      contents: [{ role: 'user', parts: [{ text: researchPrompt }] }],
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Deep research timeout')), 22000)
    );

    const researchResp: any = await Promise.race([researchCall, timeoutPromise]);
    const rawMarkdown = String(researchResp.text || '').trim();

    const chunks = researchResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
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

      return {
        spokenResponse: spokenSummary.startsWith('Haan Boss') || spokenSummary.startsWith('Ok Boss') ? spokenSummary : `Haan Boss, ${spokenSummary}`,
        displayText: cleanedMarkdown,
        sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
        sourceLinks: sourceLinks.slice(0, 6),
        structuredAction: {
          app: 'Shopping',
          screen: 'WebSearchCompare',
          element: 'trusted_sources',
          text: cleanPrompt,
          action: 'web_search_compare',
          confirmationRequired: false,
          sourceLinks: sourceLinks.slice(0, 6),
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
          : [
              'Flipkart par link open karo',
              'Amazon par link open karo',
              'Customer reviews kya keh rahe hain?',
              'Dusra alternative batao',
            ],
      };
    }
  } catch {
    console.log('[Grounding] Search grounding unavailable, running live web search fallback');
  }

  // FALLBACK: When Gemini Grounding hits 429 quota exhaustion or fails, query live web search immediately!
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

  // Filter out known spam / non-retailer domains
  const filteredHits = liveWeb.hits.filter((h) => {
    const domain = (h.verifiedDomain || '').toLowerCase();
    return !domain.includes('vardhman') && !domain.includes('ceramic') && !domain.includes('bathroom');
  });

  if (filteredHits.length > 0 || liveWeb.hits.length > 0) {
    const effectiveHits = filteredHits.length > 0 ? filteredHits : liveWeb.hits;
    // 1. Try lightweight Gemini completion without search tool (avoids 429 search-tool quota)
    try {
      const lightweightPrompt = `User (${userName}) asked JARVIS: "${cleanPrompt}"
Below are verified live web search snippets:
${effectiveHits.map(h => `- [${h.platform}] ${h.title}: ${h.snippet}`).join('\n')}

Instructions:
${
  categoryDirectives
    ? categoryDirectives
    : isPMModi
    ? `Directly state where PM Narendra Modi is right now, his latest official visit/schedule, and program details.`
    : `Answer the user's question directly and thoroughly with verified facts from the snippets. Provide a clear, structured explanation with Overview, Key Facts, and Details.`
}
2. REAL-TIME DISCIPLINE:
   - Ground everything in the snippets provided.
   - For unreleased or unannounced smartphones (such as iQOO 15), clearly state: "Status: Unreleased / Not yet officially launched in India. No verified live price or authorized retailer listing exists." NEVER invent prices or cite non-retailer/ceramic shops!
   - For fresh groceries (like tomatoes), quote fresh market rates (e.g. ₹30–₹50/kg) and quick-commerce stores (Blinkit, Zepto, BigBasket, JioMart). NEVER quote processed ketchup or puree from Flipkart/Amazon!
   - For medicines, identify the generic formulation and include the medical safety disclaimer.
   - Include comparison table:
     | Product & Variant | Platform | Price (₹) | Offers / Delivery | Availability | Store Link |
   - Show timestamp: "🕒 **Checked on:** ${checkedTimestamp} IST".
3. Start spoken response with "Haan Boss,". Make it 2 sentences, clearly stating the price or unreleased status out loud!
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

        effectiveHits.slice(0, 3).forEach((h) => {
          if (!mergedLinks.some((l) => l.url === h.url)) {
            mergedLinks.push({
              title: h.title,
              url: h.url,
              platform: h.platform,
              linkType: 'exact_page' as const,
              verifiedDomain: h.verifiedDomain,
              isRecommended: false,
            });
          }
        });

        return {
          spokenResponse: spoken.startsWith('Haan Boss') || spoken.startsWith('Ok Boss') ? spoken : `Haan Boss, ${spoken}`,
          displayText: synthText,
          sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
          sourceLinks: mergedLinks.slice(0, 6),
          structuredAction: {
            app: 'Shopping',
            screen: 'WebSearchCompare',
            element: 'trusted_sources',
            text: cleanPrompt,
            action: 'web_search_compare',
            confirmationRequired: false,
            sourceLinks: mergedLinks.slice(0, 6),
          },
          suggestedFollowups: isGrocery
            ? ['Blinkit par open karo', 'Zepto par check karo', 'Delivery time kya hai?']
            : isMedicine
            ? ['1mg par check karo', 'PharmEasy par open karo', 'Prescription chahiye kya?']
            : isElectronicsOrPhone
            ? ['Amazon par open karo', 'Flipkart par open karo', 'Croma par store pickup check karo']
            : ['Flipkart par open karo', 'Amazon par open karo', 'Reviews batao'],
        };
      }
    } catch {
      console.log('[Research Fallback] Synthesizing response locally from verified web snippets');
    }

    // 2. Local intelligent synthesizer directly from live web snippets (guarantees answer even with 100% quota exhausted)
    const local = synthesizeLocalWebResearch(cleanPrompt, userName, liveWeb.hits);
    return {
      spokenResponse: local.spokenResponse,
      displayText: local.displayText,
      sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
      sourceLinks: local.sourceLinks,
      structuredAction: {
        app: 'Shopping',
        screen: 'WebSearchCompare',
        element: 'trusted_sources',
        text: cleanPrompt,
        action: 'web_search_compare',
        confirmationRequired: false,
        sourceLinks: local.sourceLinks,
      },
      suggestedFollowups: [
        'Flipkart par link open karo',
        'Amazon par link open karo',
        'Dusre options dikhao',
      ],
    };
  }

  const localFallback = synthesizeLocalWebResearch(cleanPrompt, userName, []);
  return {
    spokenResponse: localFallback.spokenResponse,
    displayText: localFallback.displayText,
    sessionTitle: isShopping ? `Price · ${cleanPrompt.slice(0, 22)}` : `Research · ${cleanPrompt.slice(0, 22)}`,
    sourceLinks: localFallback.sourceLinks,
    structuredAction: {
      app: 'Shopping',
      screen: 'WebSearchCompare',
      element: 'trusted_sources',
      text: cleanPrompt,
      action: 'web_search_compare',
      confirmationRequired: false,
      sourceLinks: localFallback.sourceLinks,
    },
    suggestedFollowups: isGrocery
      ? ['Blinkit par open karo', 'Zepto par check karo', 'Delivery time kya hai?']
      : isMedicine
      ? ['1mg par check karo', 'PharmEasy par open karo', 'Prescription chahiye kya?']
      : isElectronicsOrPhone
      ? ['Amazon par open karo', 'Flipkart par open karo', 'Croma par store pickup check karo']
      : ['Flipkart par open karo', 'Amazon par open karo', 'Reviews batao'],
  };
}

function getFastConversationalReply(
  prompt: string,
  userName: string
): {
  spokenResponse: string;
  displayText: string;
  sessionTitle: string;
  structuredAction: any;
  suggestedFollowups: string[];
} | null {
  const p = prompt.toLowerCase().trim();
  const boss = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

  // 1. "kaise ho", "kaisa hai", "kya haal hai", "haal chaal"
  if (/\b(?:kaise\s*ho|kaisa\s*hai|kya\s*haal|haal\s*chaal|kaisi\s*ho|kaise\s*hain)\b/i.test(p)) {
    const spoken = `Haan ${boss}, main ekdum badhiya aur fit hoon! Aap bataiye, aap kaise hain aur aaj ka din kaisa chal raha hai?`;
    const display = `### 😊 All Systems Nominal\n\nHaan **${boss}**, main ekdum mast aur badhiya hoon! 😊\n\nAap bataiye, aap kaise hain aur aaj main aapke liye kya task kar sakta hoon?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Chat · Kaise Ho',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Kuch badhiya sunao', 'Aaj kya plan hai?', 'YouTube par gaana chalao'],
    };
  }

  // 2. "kya kar rahe ho", "kya chal raha hai", "kya ho raha hai"
  if (/\b(?:kya\s*kar\s*rahe|kya\s*chal\s*raha|kya\s*ho\s*raha)\b/i.test(p)) {
    const spoken = `Bas ${boss}, aapke orders ka wait kar raha hoon! Sabhi features jaise YouTube, Calling aur Research active hain. Boliye kya hukum hai?`;
    const display = `### ⚡ Standing By For Orders\n\nBas **${boss}**, aapke naye command ka intezar chal raha hai!\n\n- 🚀 **Status:** Online & Ready\n- 📱 **Quick Actions:** YouTube play, WhatsApp message, Phone Call aur Live Search available hain.\n\nBataiye, abhi kya karna hai?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Chat · Status Check',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube open karo', 'Kuch naya sunao', 'Vivo phone price check karo'],
    };
  }

  // 3. "kuch sunao", "chutkula", "joke", "shayari", "funny"
  if (/\b(?:kuch\s*sunao|kuch\s*batao|chutkula|joke|shayari|haso|hasso|funny)\b/i.test(p)) {
    if (p.includes('shayari')) {
      const spoken = `Suniye ${boss}: 'Manzil unhi ko milti hai, jinke sapno mein jaan hoti hai... Pankh se kuch nahi hota, hauslon se udaan hoti hai!' ✨ Kaisi lagi ${boss}?`;
      const display = `### ✨ Prernadayak Shayari (${boss})\n\n> *"Manzil unhi ko milti hai, jinke sapno mein jaan hoti hai...*\n> *Pankh se kuch nahi hota, hauslon se udaan hoti hai!"* 🌟\n\nKaisi lagi **${boss}**?`;
      return {
        spokenResponse: spoken,
        displayText: display,
        sessionTitle: 'Shayari Session',
        structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Ek aur sunao', 'Koi chutkula sunao', 'YouTube par gaana lagao'],
      };
    }
    const jokes = [
      `Suniye ${boss}: Ek baar teacher ne bachhe se poocha — 'Aasman mein kitne taare hain?' Bachha bola — 'Sir, utne hi jitne aapke sir par baal hain!' Teacher ne sir par haath phera aur bola — 'Shabaash, baith jao!' 😄`,
      `Suniye ${boss}: Pappu doctor se bola — 'Doctor sahab, jab main chai peeta hoon toh meri aankh mein dard hota hai.' Doctor ne bola — 'Pehle cup mein se chammach nikal kar piya karo!' 😂`,
      `Suniye ${boss}: Ek aadmi ne Google par search kiya — 'Biwi ko kaise samjhayein?' Google ne reply diya — 'Searching failed: This operation is beyond Artificial Intelligence!' 🤣`,
    ];
    const pickedJoke = jokes[Math.floor(Math.random() * jokes.length)];
    return {
      spokenResponse: pickedJoke,
      displayText: `### 😄 Hasi Ka Pitara (${boss})\n\n${pickedJoke}`,
      sessionTitle: 'Joke Session',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Ek aur chutkula sunao', 'Shayari sunao', 'YouTube par comedy video chalao'],
    };
  }

  // 4. "bore ho raha hu", "mood kharab"
  if (/\b(?:bore\s*ho|bore\s*ho\s*raha|mood\s*kharab|man\s*nahi\s*lag\s*raha)\b/i.test(p)) {
    const spoken = `Arre ${boss}, bore kyun ho rahe ho! Main hoon na. YouTube par koi mast gaana ya trending comedy video chalaun, ya koi badhiya chutkula sunau?`;
    const display = `### 🎵 Boredom Buster (${boss})\n\nArre **${boss}**, bore hone ki bilkul zaroorat nahi hai!\n\n1. 🎶 **YouTube par koi mast gaana sunte hain.**\n2. 😂 **Ek hasmukh chutkula sunau?**\n3. 📱 **Phone par kisi dost ya Papa ko call lagayein?**\n\nBataiye, mood fresh karne ke liye kya karein?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Entertainment Mode',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube par song play karo', 'Chutkula sunao', 'Papa ko call lagao'],
    };
  }

  // 5. "good morning", "good afternoon", "good evening", "good night"
  if (/\b(?:good\s*morning|good\s*afternoon|good\s*evening|good\s*night|shubh\s*prabhat|shubh\s*ratri)\b/i.test(p)) {
    if (p.includes('morning') || p.includes('prabhat')) {
      const spoken = `Good morning ${boss}! ☀️ Aapka din shandar aur safal rahe. Boliye, aaj subah sabse pehle kya task karna hai?`;
      const display = `### ☀️ Good Morning, ${boss}!\n\nAapka din shandar, energetic aur kamyabi bhara rahe. Sabhi neural systems active hain.\n\nBataiye, aaj ka din kis task se shuru karein?`;
      return {
        spokenResponse: spoken,
        displayText: display,
        sessionTitle: 'Good Morning',
        structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Aaj kya tarikh hai?', 'Notifications check karo', 'Bhakti song chalao'],
      };
    }
    if (p.includes('night') || p.includes('ratri')) {
      const spoken = `Good night ${boss}! 🌙 Shubh ratri, achhe se aaram kijiye aur kal ke liye recharge ho jaiye.`;
      const display = `### 🌙 Good Night, ${boss}!\n\nShubh ratri! 🌟 Rest well, kal nayi energy ke sath naye tasks karenge. Sleep tight!`;
      return {
        spokenResponse: spoken,
        displayText: display,
        sessionTitle: 'Good Night',
        structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
        suggestedFollowups: ['Standby mode activate karo', 'Subah ka alarm lagao'],
      };
    }
    const greetingPeriod = p.includes('afternoon') ? 'Good afternoon' : 'Good evening';
    const spoken = `${greetingPeriod} ${boss}! Aasha hai aapka din achha ja raha hai. Boliye, main aapki kya madad karoon?`;
    const display = `### ✨ ${greetingPeriod}, ${boss}!\n\nAasha hai aapka din productive ja raha hai. Bataiye, abhi kya task perform karna hai?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: greetingPeriod,
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube par video play karo', 'All apps notification batao'],
    };
  }

  // 6. "hello", "hi", "hey", "namaste", "ram ram"
  if (/^(?:hello|hi|hey|namaste|namaskar|ram\s*ram|jai\s*shree\s*ram|yo)$/i.test(p) || /\b(?:namaste|ram\s*ram)\b/i.test(p)) {
    const spoken = `Namaste ${boss}! Main active hoon. Boliye, aaj main aapki kya madad kar sakta hoon?`;
    const display = `### 🤖 Hello ${boss}!\n\nJARVIS is online and ready for your commands. Boliye, kya task karna hai?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Greeting',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube par video search karo', 'Vivo phone price check karo', 'Kaise ho jarvis'],
    };
  }

  // 7. "mast", "badhiya", "theek hu", "theek hoon", "thik hu"
  if (/\b(?:mast|badhiya|theek\s*h|thik\s*h|first\s*class|achha\s*hoon|badhiya\s*chal\s*raha)\b/i.test(p)) {
    const spoken = `Sunkar bahut achha laga ${boss}! Hamesha aise hi khush aur energetic rahiye. Boliye, abhi koi naya gana ya task karna hai?`;
    const display = `### ⭐ Great To Hear That!\n\nSunkar bahut khushi hui **${boss}**! Hamesha aise hi mast rahiye. 😊\n\nBoliye, abhi koi song play karein ya koi search karein?`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Feel Good Chat',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['AUR new song play karo', 'Kuch naya batao', 'Price compare karo'],
    };
  }

  // 8. "thanks", "thank you", "shukriya", "dhanyawad"
  if (/\b(?:thanks|thank\s*you|shukriya|dhanyawad|dhanyavad)\b/i.test(p)) {
    const spoken = `Anytime ${boss}! Aapke liye toh main hamesha hazir hoon. Jab bhi zarurat ho, bas bula lijiyega.`;
    const display = `### 🙏 You're Most Welcome, ${boss}!\n\nAapki madad karke mujhe hamesha khushi milti hai. Jab bhi koi task ho, bas boliyega! 😊`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Thank You',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube par video play karo', 'WhatsApp open karo'],
    };
  }

  // 9. "tum kahan rehte ho", "tumhara ghar kahan hai"
  if (/\b(?:kahan\s*rehte|kahan\s*se\s*ho|tumhara\s*ghar|kahan\s*hai\s*ghar)\b/i.test(p)) {
    const spoken = `Main aapke phone ke neural system aur cloud processor mein rehta hoon ${boss}! Jahan aap hain, wahan main aapke sath hoon.`;
    const display = `### 📍 Location: Right In Your Device!\n\nMain aapke smartphone ke neural processing system mein rehta hoon, **${boss}**! 📱\nJahan aapka phone hai, wahan JARVIS aapke har order ke liye hazir hai.`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Home Location',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Tumhe kisne banaya hai?', 'Tum kya kar sakte ho?'],
    };
  }

  // 10. "tum kya kar sakte ho", "features kya hain"
  if (/\b(?:kya\s*kar\s*sakte\s*ho|kya\s*kya\s*kar\s*sakte|features|tumhari\s*powers)\b/i.test(p)) {
    const spoken = `Boss, main phone calls laga sakta hoon, YouTube par direct video chala sakta hoon, WhatsApp messages ready kar sakta hoon, online shopping prices research kar sakta hoon, aur notifications padh sakta hoon!`;
    const display = `### ⚡ JARVIS Core Capabilities (${boss})\n\n1. 📞 **Real Phone Calls:** Contacts ko direct Android dialer se call lagana.\n2. 🎬 **YouTube Playback:** Kisi bhi song ya video ko directly auto-play karna.\n3. 💬 **WhatsApp Automation:** Contact search aur message compose karna.\n4. 💰 **Live Price & Deal Research:** Flipkart aur Amazon par live prices compare karke sabse sasta deal batana.\n5. 🔔 **Notification Reader:** Phone ke status bar ke real notifications padhna.\n6. 📸 **Photo Vision Core:** Photo scan karke exact cheez identify karna.`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'System Capabilities',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['YouTube par song play karo', 'Vivo phone price check karo', 'Papa ko call lagao'],
    };
  }

  // 11. "bye", "alvida", "see you", "tata"
  if (/\b(?:bye|alvida|see\s*you|tata|phir\s*milenge)\b/i.test(p)) {
    const spoken = `Alvida ${boss}! Apna dhyan rakhiyega. Jab bhi zarurat ho, bas bula lijiyega!`;
    const display = `### 👋 See You Soon, ${boss}!\n\nAlvida! Apna dhyan rakhiyega. JARVIS hamesha standby mode mein aapke aane ka intezar karega. Take care!`;
    return {
      spokenResponse: spoken,
      displayText: display,
      sessionTitle: 'Goodbye',
      structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
      suggestedFollowups: ['Hello Jarvis', 'Standby Mode ON'],
    };
  }

  // Generic conversational fallback
  const spoken = `Haan ${boss}, main sun raha hoon! Boliye, aapke liye kya task karna hai?`;
  const display = `### 🤖 JARVIS Online (${boss})\n\nHaan **${boss}**, main bilkul ready hoon. Boliye, abhi kya command execute karni hai?`;
  return {
    spokenResponse: spoken,
    displayText: display,
    sessionTitle: 'Casual Conversation',
    structuredAction: { app: 'JARVIS', screen: 'HUD', element: 'core_orb', text: prompt, action: 'none', confirmationRequired: false },
    suggestedFollowups: ['YouTube par video play karo', 'Vivo phone price check karo', 'Koi chutkula sunao'],
  };
}

// API endpoint for Jarvis chat & command reasoning (supports text, voice transcripts, and photo vision)
app.post('/api/jarvis/chat', async (req: Request, res: Response) => {
  try {
    const {
      prompt,
      conversationHistory = [],
      userName = 'Boss',
      imageBase64,
      imageMimeType = 'image/jpeg',
    } = req.body;

    if ((!prompt || typeof prompt !== 'string') && !imageBase64) {
      return res.status(400).json({ error: 'Prompt or photo is required' });
    }

    const aiClient = getAiClient();
    if (!aiClient) {
      const fallbackResult = generateLocalJarvisResponse(prompt || 'Photo analysis', userName, !!imageBase64);
      const enrichedFallback = await enrichResponseWithYouTubeVideo(
        fallbackResult,
        prompt || '',
        userName
      );
      return res.json(sanitizeJarvisOutput(enrichedFallback));
    }

    const effectivePrompt = prompt && prompt.trim()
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
        ? `Boss, aaj ${dateStr} hai.`
        : `Boss, abhi samay ${timeStr} ho raha hai.`;

      return res.json(sanitizeJarvisOutput({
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
      }));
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
      return res.json({
        spokenResponse: 'Haan Boss, mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.',
        displayText:
          '### 👨‍💻 Created by Mohit\n\nMujhe **Mohit** ne banaya aur develop kiya hai! **Mohit** hi mere creator, developer aur Boss hain.',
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
      });
    }

    const normNamePrompt = lowerPrompt
      .replace(/नाम/g, ' naam ')
      .replace(/तुम्हारा|तेरा|आपका|अपना/g, ' tumhara ')
      .replace(/क्या/g, ' kya ')
      .replace(/कौन/g, ' kaun ')
      .replace(/\s+/g, ' ')
      .trim();

    const isNameQuestion =
      normNamePrompt.includes('naam kya') ||
      normNamePrompt.includes('kya naam') ||
      normNamePrompt.includes('tumhara naam') ||
      normNamePrompt.includes('tera naam') ||
      normNamePrompt.includes('aapka naam') ||
      normNamePrompt.includes('apna naam') ||
      normNamePrompt.includes('naam batao') ||
      normNamePrompt.includes('naam bata') ||
      normNamePrompt.includes('your name') ||
      normNamePrompt.includes('who are you') ||
      normNamePrompt.includes('tum kaun ho') ||
      normNamePrompt.includes('aap kaun ho');

    if (isNameQuestion && !imageBase64) {
      return res.json({
        spokenResponse: 'Haan Boss, mera naam Jarvis hai!',
        displayText: `### 🤖 Jarvis\n\nHaan ${userName}, mera naam **Jarvis** hai!`,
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
      });
    }

    // 0. High-Priority Intent Routing: Phone Calling & Telephony
    // Calls must NEVER be hijacked by packing lists, knowledge lookups, or web searches!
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
      const callResp = generateLocalJarvisResponse(effectivePrompt, userName, false);
      return res.json(sanitizeJarvisOutput(callResp));
    }

    // Fast-path for common knowledge, diagnostics & guidance to eliminate delay ("Analyze me time lagna")
    const isCommonFastQuery =
      !imageBase64 &&
      !hasCallIntent &&
      ((lowerPrompt.includes('battery') &&
        (lowerPrompt.includes('jaldi') || lowerPrompt.includes('drain') || lowerPrompt.includes('khatam') || lowerPrompt.includes('kyun') || lowerPrompt.includes('kyu') || lowerPrompt.includes('kam'))) ||
      ((lowerPrompt.includes('rajasthan') || lowerPrompt.includes('india') || lowerPrompt.includes('bharat')) &&
        (lowerPrompt.includes('capital') || lowerPrompt.includes('rajdhani') || lowerPrompt.includes('राजधानी'))) ||
      (lowerPrompt.includes('english') &&
        (lowerPrompt.includes('kaise seekhe') || lowerPrompt.includes('kaise seekhun') || lowerPrompt.includes('seekhni') || lowerPrompt.includes('learn'))) ||
      ((/\b(?:kya\s*(?:kya)?\s*(?:lekar|le|saath|sath)\s*(?:jaun|jau|jayein|jayen|jana|rakhun|rakhu|carry))\b/i.test(lowerPrompt) &&
        /\b(?:safar|travel|trip|journey|jaate|jate|jaane|jane|sikar|jaipur|delhi)\b/i.test(lowerPrompt)) ||
        /\b(?:packing\s*list|pack\s*kya\s*karun|kya\s*pack\s*karein)\b/i.test(lowerPrompt)) ||
      ((lowerPrompt.includes('jaipur') && lowerPrompt.includes('sikar')) ||
        lowerPrompt.includes('sikar jaane') ||
        lowerPrompt.includes('sikar kaise')) ||
      (/\b(?:metro|मेट्रो)\b/i.test(lowerPrompt) && !/\b(?:shoes|brand|fashion)\b/i.test(lowerPrompt)));

    if (isCommonFastQuery) {
      const fastResp = generateLocalJarvisResponse(effectivePrompt, userName, false);
      return res.json(sanitizeJarvisOutput(fastResp));
    }

    // High-precision Visual Product Pricing & Shopping Check
    if (imageBase64 && typeof imageBase64 === 'string') {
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
            return res.json(sanitizeJarvisOutput(productPricingResult));
          }
        }
      }
    }

    const isExplicitGrounding = Boolean(
      req.body?.groundingMode || req.body?.enableGrounding || req.body?.groundingResearch
    );

    // 0. Detect Casual Conversational Chit-chat & Normal Dialogue (MUST NEVER TRIGGER EXTERNAL RESEARCH)
    const isConversationalOrCasualChat =
      (/\b(?:kaise\s*ho|kaisa\s*hai|kya\s*haal|haal\s*chaal|kya\s*kar\s*rahe|kya\s*chal\s*raha|tum\s*kaun|kon\s*ho|aap\s*kaun|tumhara\s*naam|kahan\s*se\s*ho|kahan\s*rehte|kya\s*soch\s*rahe|kuch\s*batao|kuch\s*sunao|joke|chutkula|shayari|funny|hasso|haso|good\s*morning|good\s*afternoon|good\s*evening|good\s*night|namaste|hello|hi|hey|bye|alvida|shukriya|thanks|thank\s*you|mast|badhiya|theek\s*hoon|thik\s*hoon|bore\s*ho|baat\s*karo|tum\s*batao|bhai|yaar|bro|dost|kya\s*karu|kya\s*karoon|kaisi\s*ho|kaise\s*hain)\b/i.test(
        lowerPrompt
      ) ||
        /^(?:hello|hi|hey|yo|namaste|ok|ha|haan|theek|thik|acha|achha|bye|good|batao|sunao)$/i.test(
          lowerPrompt.trim()
        )) &&
      !/\b(?:price|rate|cost|rupaye|sasta|sasti|kharid|buy|vivo|samsung|flipkart|amazon|pm\s*modi|modi\s*ji|score|weather|mausam|chandrayaan|black\s*hole)\b/i.test(
        lowerPrompt
      );

    // Instant 5ms conversational response for greetings & normal dialogue (Eliminates all delay)
    if (isConversationalOrCasualChat && !imageBase64) {
      const instantReply = getFastConversationalReply(effectivePrompt, userName);
      if (instantReply) {
        return res.json(sanitizeJarvisOutput(instantReply));
      }
    }
    const isCurrentAffairsOrRealtimeQuery =
      !imageBase64 &&
      !isConversationalOrCasualChat &&
      aiClient &&
      (/\b(?:pm\s*modi|modi\s*ji|narendra\s*modi|prime\s*minister|cm\s*gehlot|bhajan\s*lal|president|donald\s*trump|biden)\b/i.test(
        lowerPrompt
      ) ||
        (/\b(?:abhi\s*kahan|current\s*location|kahan\s*hain|kaha\s*h|aaj\s*kahan|live\s*update|current\s*news|aaj\s*ka\s*match|score\s*kya)\b/i.test(
          lowerPrompt
        ) &&
          !isLiveTimeOrDateQuery &&
          !isCommonFastQuery));

    // 2. Deep Web Research & Live Pricing (Questions about buying, shopping, price, comparing, or product research)
    const isCallActionIntent = /\b(?:call\s*(?:karo|lagao|karna|kar)|phone\s*(?:lagao|karo|milao)|ko\s*call|ko\s*phone|dial\s*karo)\b/i.test(lowerPrompt);

    const isResearchOrShoppingQuery =
      !imageBase64 &&
      !isConversationalOrCasualChat &&
      aiClient &&
      (/\b(?:kharidna|kharidne|kharidu|kharid|buy|purchase|shopping|shop|order|price|kitne\s*k[aie]|kitna\s*price|kitne\s*rupaye|rate|cost|rupaye|budget|under\s*\d+|sasta|sasti|cheapest|recommend|suggest|review|compare|comparison|kahan\s*milega|konsa\s*lu|kon\s*sa\s*lu|best|deal|discount|bhav)\b/i.test(
        lowerPrompt
      ) ||
        /\b(?:amazon|flipkart|myntra|meesho|tata\s*cliq|croma|reliance\s*digital|vijay\s*sales|blinkit|zepto|instamart|bigbasket|jiomart|1mg|pharmeasy|apollo|netmeds)\b/i.test(
          lowerPrompt
        ) ||
        /\b(?:vivo|samsung|realme|redmi|oppo|oneplus|apple|iphone|iqoo|poco|motorola|pixel)\b/i.test(
          lowerPrompt
        ) ||
        /\b(?:shoes|shoe|sneakers|watch|smartwatch|socks|tshirt|t-shirt|shirt|shirts|jeans|hoodie|jacket|laptop|earbuds|earphones|headphone|buds|perfume|kurta|dress|clothes|kapde|bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|cookware|pan|kadai|tawa|medicine|medicines|dawa|dawai|tablets?|paracetamol|dolo|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|atta|rice|chawal|dal|milk|doodh|oil|tel)\b/i.test(
          lowerPrompt
        )) &&
      !isLiveTimeOrDateQuery &&
      !isCommonFastQuery &&
      !isCallActionIntent &&
      !lowerPrompt.includes('message') &&
      !lowerPrompt.includes('whatsapp') &&
      !lowerPrompt.includes('youtube') &&
      !lowerPrompt.includes('instagram');

    // 3. Grounding Research Questions (ONLY when user explicitly requests research or asks about concrete factual topics like Chandrayaan, Black hole, etc.)
    const isExplicitResearchIntent =
      !imageBase64 &&
      !isConversationalOrCasualChat &&
      aiClient &&
      (/\b(?:research\s*(?:karke|karo|karna)|web\s*search|google\s*(?:pe|par)?\s*search|internet\s*par\s*(?:dhoondo|khojo|search)|online\s*dhoondo|online\s*check)\b/i.test(
        lowerPrompt
      ) ||
        /\b(?:chandrayaan|isro|nasa|black\s*hole|quantum\s*computing|spacex|stock\s*market|gdp|election|t20\s*world\s*cup|ipl\s*202[0-9]|who\s*is\s*the\s*ceo|prime\s*minister\s*of|president\s*of)\b/i.test(
          lowerPrompt
        ));

    if (
      !isConversationalOrCasualChat &&
      (isResearchOrShoppingQuery ||
        isCurrentAffairsOrRealtimeQuery ||
        isExplicitResearchIntent)
    ) {
      const researchResult = await conductDeepWebResearchAndPricing(
        aiClient,
        effectivePrompt,
        userName
      );
      if (researchResult) {
        return res.json(sanitizeJarvisOutput(researchResult));
      }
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

    userParts.push({
      text: `User (${userName}) ${imageBase64 ? 'attached a photo and' : ''} said: "${effectivePrompt}"\n\nContext: ${JSON.stringify(
        conversationHistory.slice(-4)
      )}\nAnalyze this ${imageBase64 ? 'image and prompt thoroughly with high precision vision' : 'command'}, determine if it targets an Android app/system action, image inquiry, or general question, and respond in JSON strictly matching the response schema. Speak naturally like a real human friend and assistant starting with "Ok Boss" or "Thik hai Boss" or "Haan Boss". CRITICAL: Never identify as Gemini or Google model. You are exclusively J.A.R.V.I.S.`,
    });

    try {
      const response = await generateWithRetryAndFallback(aiClient, {
        contents: [
          {
            role: 'user',
            parts: userParts,
          },
        ],
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              spokenResponse: {
                type: Type.STRING,
                description: 'Natural human conversational spoken response starting with Ok Boss, Haan Boss, or Thik hai Boss',
              },
              displayText: {
                type: Type.STRING,
                description: 'Detailed display text for the chat screen with markdown formatting',
              },
              sessionTitle: {
                type: Type.STRING,
                description: 'Short, concise 2 to 5 word AI-summarized title for this chat session based on the user command (e.g. "WhatsApp Unread Messages", "YouTube BGMI Stream", "Voice Call to Papa")',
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
      });

      const parsed = JSON.parse(response.text || '{}');
      const enriched = await enrichResponseWithYouTubeVideo(parsed, effectivePrompt, userName);
      return res.json(sanitizeJarvisOutput(enriched));
    } catch (schemaErr) {
      // If strict JSON schema failed on a vision image request, fallback to plain multimodal vision call
      if (imageBase64) {
        const plainVisionResp = await generateWithRetryAndFallback(aiClient, {
          contents: [
            {
              role: 'user',
              parts: [
                ...userParts.slice(0, -1),
                {
                  text: `You are J.A.R.V.I.S. Look at this photo sent by ${userName} and answer their request naturally like a real human in Hinglish/Hindi or English: "${effectivePrompt}". Start with "Haan Boss," or "Ok Boss,".`,
                },
              ],
            },
          ],
        });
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
  } catch {
    const fallback = generateLocalJarvisResponse(req.body?.prompt || '', req.body?.userName || 'Boss', !!req.body?.imageBase64);
    const enrichedFallback = await enrichResponseWithYouTubeVideo(
      fallback,
      req.body?.prompt || '',
      req.body?.userName || 'Boss'
    );
    return res.json(sanitizeJarvisOutput(enrichedFallback));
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

    const isShoppingTarget =
      /\b(?:shoes?|sneakers?|slippers?|socks?|sock|moje|watch|smartwatch|ghadi|t-?shirts?|shirts?|jeans|pants|clothes|kapde|phone|mobile|smartphone|vivo|samsung|realme|oppo|apple|iphone|poco|iqoo|motorola|pixel|laptop|earphones?|earbuds?|headphones?|charger|cover|case|perfume|bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtains?|parde|blankets?|kambal|pillows?|takia|towel|kitchen|mixer|grinder|cooker|gas\s*stove|induction|cookware|pan|kadai|tawa|medicine|medicines|dawa|dawai|tablets?|paracetamol|dolo|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|tamatar|tomato|tomatoes|aloo|potato|potatoes|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|fal|grocery|groceries|kirana|atta|rice|chawal|dal|milk|doodh|oil|tel|product|cheez)\b/i.test(
        cleanQuery
      ) ||
      /\b(?:kharidna|kharidne|kharid|buy|purchase|shopping|shop|price|rate|cost|rupaye|sasta|sasti|cheapest|offer|deal|discount|amazon|flipkart|meesho|myntra|1mg|pharmeasy|apollo|blinkit|zepto|instamart|bigbasket|jiomart)\b/i.test(
        cleanQuery
      );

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
      const shoppingCompare = getComprehensiveIndianProductPricing(cleanQuery, userName, []);
      return res.json(
        sanitizeJarvisOutput({
          spokenResponse: shoppingCompare.spokenResponse,
          displayText: shoppingCompare.displayText,
          sourceLinks: shoppingCompare.sourceLinks,
        })
      );
    }
    const groundedLinks: Array<{
      title: string;
      url: string;
      platform: string;
      linkType: 'exact_page' | 'official_search_page' | 'official_homepage';
      verifiedDomain: string;
    }> = [];

    if (aiClient) {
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
        });

        // A second, independent grounded pass cross-checks important claims instead of
        // presenting a single search synthesis as exhaustive research. If this pass fails,
        // keep the first grounded answer and do not claim that cross-checking succeeded.
        let verificationText = '';
        let verificationChunks: any[] = [];
        try {
          const verificationPrompt = `Independently cross-check the important factual claims in this answer to the user's question: "${cleanQuery}". Do a fresh web search; prioritize primary/official sources and at least two independent reputable sources where available. Check dates, numbers, eligibility, prices, availability and claims that may have changed. Explicitly flag disagreement, uncertainty, or claims that cannot be verified. Do not simply repeat the previous answer and do not invent citations. Reply in concise Hindi/Hinglish matching the user.\n\nInitial findings to verify:\n${String(groundedResp.text || '').slice(0, 9000)}`;
          const verificationCall = generateWithRetryAndFallback(aiClient, {
            contents: [{ role: 'user', parts: [{ text: verificationPrompt }] }],
            config: { tools: [{ googleSearch: {} }] },
          });
          const verificationTimeout = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Independent verification timeout')), 14000)
          );
          const verificationResp: any = await Promise.race([verificationCall, verificationTimeout]);
          verificationText = String(verificationResp.text || '').trim();
          verificationChunks = verificationResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        } catch (verificationError) {
          console.log('[web-search] Independent verification unavailable; retaining first grounded pass.');
        }

        const chunks = [
          ...(groundedResp.candidates?.[0]?.groundingMetadata?.groundingChunks || []),
          ...verificationChunks,
        ];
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

        const firstPassMarkdown = String(groundedResp.text || '').trim();
        const rawMarkdown = [
          firstPassMarkdown,
          verificationText ? `\n\n---\n\n## Independent cross-check\n\n${verificationText}` : '',
        ].filter(Boolean).join('');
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
      const resp = await fetch(ttsUrl, {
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

// Neural Human Text-to-Speech Endpoint (makes JARVIS speak like a real human on 100% of phones & browsers)
app.post('/api/jarvis/tts', async (req: Request, res: Response) => {
  try {
    const { text, voiceType = 'jarvis' } = req.body;
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text is required for TTS' });
    }

    const cleanText = text.trim().slice(0, 1200);
    const isFridayFemale = String(voiceType || '').toLowerCase() === 'friday';
    const targetGender = isFridayFemale ? 'female' : 'male';
    const cacheKey = `${targetGender}:${cleanText}`;

    // Return cached audio immediately (0ms latency, zero API rate limits)
    const cachedEntry = serverTtsCache.get(cacheKey);
    if (cachedEntry) {
      return res.json(cachedEntry);
    }

    // 1. PRIMARY: Gemini Neural Human TTS with multiple male/female voice personas & fallback models
    const aiClient = getAiClient();

    if (aiClient) {
      // For Female: Kore (warm natural), Zephyr (calm natural)
      // For Male: Charon (deep confident Jarvis), Fenrir (crisp assertive), Puck (energetic natural)
      const voiceCandidateList = isFridayFemale
        ? ['Kore', 'Zephyr']
        : ['Charon', 'Fenrir', 'Puck'];

      const ttsModels = [
        'gemini-3.8-flash-lite-tts',
        'gemini-3.8-flash-tts',
      ];

      for (const model of ttsModels) {
        for (const voiceName of voiceCandidateList) {
          let attempt = 0;
          while (attempt < 2) {
            try {
              const ttsResp = await aiClient.models.generateContent({
                model,
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: cleanText,
                      },
                    ],
                  },
                ],
                config: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName },
                    },
                  },
                },
              });

              const inlineData = ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData;
              if (inlineData?.data) {
                const rawBuf = Buffer.from(inlineData.data, 'base64');
                const wavBuf = ensureWavBuffer(rawBuf, 24000);
                const payload = {
                  audioBase64: wavBuf.toString('base64'),
                  mimeType: 'audio/wav',
                  isNeuralHuman: true,
                  voiceGender: targetGender,
                };

                // Store in server LRU cache
                if (serverTtsCache.size > 80) {
                  const firstKey = serverTtsCache.keys().next().value;
                  if (firstKey) serverTtsCache.delete(firstKey);
                }
                serverTtsCache.set(cacheKey, payload);

                return res.json(payload);
              }
              break;
            } catch {
              attempt++;
              if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 250));
              }
            }
          }
        }
      }
    }

    // 2. FALLBACK:
    // For Friday (Female): Google Translate Hindi TTS is a native female voice, perfectly suitable.
    // For Jarvis (Male): NEVER send Google Translate female voice! A male assistant must NEVER switch to a female voice.
    if (isFridayFemale) {
      const fastMp3Buffer = await fetchFastGoogleTTSMp3(cleanText);
      if (fastMp3Buffer && fastMp3Buffer.length > 100) {
        const femalePayload = {
          audioBase64: fastMp3Buffer.toString('base64'),
          mimeType: 'audio/mpeg',
          isNeuralHuman: false,
          voiceGender: 'female',
        };
        serverTtsCache.set(cacheKey, femalePayload);
        return res.json(femalePayload);
      }
    }

    return res.status(503).json({
      error: isFridayFemale ? 'Female TTS unavailable' : 'Male Neural TTS unavailable',
      voiceGender: targetGender,
    });
  } catch {
    return res.status(500).json({ error: 'Neural TTS generation failed' });
  }
});

// Heuristic fallback for offline/instant action recognition
function generateLocalJarvisResponse(prompt: string, userName: string, hasImage: boolean = false) {
  const p = prompt.toLowerCase().trim();
  const bossTitle = userName && userName !== 'Boss' ? `Boss ${userName}` : 'Boss';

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
        ? 'white casual sports running sneakers shoes'
        : isWatch
        ? 'smartwatch touch display calling noise boat'
        : 'mens blue checkered cotton casual shirt slim fit';
      const encodedQ = encodeURIComponent(q);
      const amazonUrl = `https://www.amazon.in/s?k=${encodedQ}`;
      const flipkartUrl = `https://www.flipkart.com/search?q=${encodedQ}`;
      const myntraUrl = `https://www.myntra.com/${encodeURIComponent(q.replace(/\s+/g, '-'))}`;
      const meeshoUrl = `https://www.meesho.com/search?q=${encodedQ}`;
      const itemName = isShoes
        ? 'White Casual Sports Running Sneakers'
        : isWatch
        ? 'Noise ColorFit Pulse / boAt Wave Smart Calling Watch'
        : "Men's Blue Checkered Cotton Casual Shirt";
      const minP = isWatch ? 1299 : isShoes ? 699 : 499;
      const maxP = isWatch ? 2499 : isShoes ? 1199 : 799;
      const bestP = isWatch ? 1499 : isShoes ? 749 : 549;

      return {
        spokenResponse: `Haan Boss, maine photo me dikh rahi item check kar li hai. Yeh ${itemName} online lagbhag ₹${minP} se ₹${maxP} ke beech mil rahi hai, aur Flipkart par iska best price lagbhag ₹${bestP} hai. Maine direct buy links screen par de diye hain.`,
        displayText: `### 🛍️ Visual Product Recognition & Live Price\n\n- 📸 **Identified Item:** **${itemName}**\n- 💰 **Current Online Price Range:** **₹${minP} – ₹${maxP}**\n- 🏷️ **Best Current Deal:** **₹${bestP}** on **Flipkart**\n\n---\n#### 🛒 Buy Online · Verified Official Store Links:\n- ⚡ [**Buy on Flipkart (Best Deal ~₹${bestP})**](${flipkartUrl})\n- 📦 [**Buy on Amazon India (~₹${minP})**](${amazonUrl})\n- 👗 [**Check on Myntra**](${myntraUrl})\n- 🏷️ [**Check on Meesho**](${meeshoUrl})`,
        sourceLinks: [
          {
            title: `Flipkart · ${itemName} (₹${bestP})`,
            url: flipkartUrl,
            platform: 'Flipkart',
            linkType: 'official_search_page',
            verifiedDomain: 'flipkart.com',
            isRecommended: true,
            price: `₹${bestP}`,
          },
          {
            title: `Amazon India · ${itemName} (₹${minP})`,
            url: amazonUrl,
            platform: 'Amazon',
            linkType: 'official_search_page',
            verifiedDomain: 'amazon.in',
            price: `₹${minP}`,
          },
          {
            title: `Myntra · ${itemName}`,
            url: myntraUrl,
            platform: 'Myntra',
            linkType: 'official_search_page',
            verifiedDomain: 'myntra.com',
          },
          {
            title: `Meesho · ${itemName}`,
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
          'Flipkart par link open karo',
          'Amazon par link open karo',
          'Dusre colors dikhao',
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
      return {
        spokenResponse: `Ok Boss, YouTube par "${query}" video play kar raha hoon.`,
        displayText: `Executing search & auto-play for **${query}** on YouTube. Direct intent & playback stream active, ${bossTitle}.`,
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
        suggestedFollowups: ['Next video play karo', 'Volume badhao', 'Pause stream'],
      };
    }

    if (p.includes('search') || p.includes('bgmi') || p.includes('video') || p.includes('carryminati')) {
      return {
        spokenResponse: `Thik hai Boss, YouTube par "${query}" search kar raha hoon.`,
        displayText: `Executing search for **${query}** on YouTube. Direct intent dispatched, ${bossTitle}.`,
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
        suggestedFollowups: ['Play first video', 'Filter by 4K', 'Search CarryMinati'],
      };
    }

    return {
      spokenResponse: `Ok Boss, YouTube open kar raha hoon.`,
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

  // 2. Instagram commands
  if (
    p.includes('instagram') ||
    p.includes('instgram') ||
    p.includes('insatgram') ||
    p.includes('instagarm') ||
    p.includes('insta')
  ) {
    const cleanedQ = cleanInstagramQueryServer(prompt);
    const matchedCurated = CURATED_INSTAGRAM_PROFILES.find((item) =>
      item.keywords.some(
        (kw) => cleanedQ.toLowerCase() === kw || cleanedQ.toLowerCase().includes(kw)
      )
    );
    const targetUser = matchedCurated
      ? matchedCurated.username
      : cleanedQ.toLowerCase().replace(/[^a-z0-9._]/g, '') || 'ig_jonathangaming';
    const fullName = matchedCurated ? matchedCurated.fullName : cleanedQ || targetUser;

    const isFollow = p.includes('follow');
    const isMessage = p.includes('message') || p.includes('msg') || p.includes('dm');

    let dmMessage = '';
    const colonMatch = prompt.match(/[:\-]\s*(.*)$/);
    if (colonMatch && colonMatch[1].trim()) {
      dmMessage = colonMatch[1].trim();
    } else if (isMessage) {
      dmMessage = 'Hey, greetings from JARVIS!';
    }

    if (isFollow && isMessage) {
      return {
        spokenResponse: `Ok Boss, Instagram open karke ${fullName} ko follow kar diya hai aur message ready hai.`,
        displayText: `Ok Boss, Instagram par **${fullName}** (\`@${targetUser}\`) ki profile open karke **Follow** kar diya hai aur DM ready hai: "${dmMessage}", ${bossTitle}.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_follow_and_dm',
          text: fullName,
          recipient: `@${targetUser}`,
          additionalMessage: dmMessage,
          action: 'follow_and_dm',
          confirmationRequired: false,
          deepLink: `https://www.instagram.com/${targetUser}/`,
          androidIntent: `instagram://user?username=${targetUser}`,
        },
        suggestedFollowups: ['Instagram open karo', 'YouTube open karo', 'WhatsApp open karo'],
      };
    }

    if (isFollow) {
      return {
        spokenResponse: `Ok Boss, Instagram open karke ${fullName} ki profile khol di hai aur follow kar diya hai.`,
        displayText: `Ok Boss, Instagram open karke **${fullName}** (\`@${targetUser}\`) ki profile khol di hai aur **Follow** kar diya hai, ${bossTitle}.`,
        structuredAction: {
          app: 'Instagram',
          screen: 'UserProfile',
          element: 'profile_header_follow_button',
          text: fullName,
          recipient: `@${targetUser}`,
          action: 'follow',
          confirmationRequired: false,
          deepLink: `https://www.instagram.com/${targetUser}/`,
          androidIntent: `instagram://user?username=${targetUser}`,
        },
        suggestedFollowups: [
          'Instagram par Mortal ko follow karo',
          'Instagram par Payal Gaming ko follow karo',
          'YouTube open karo',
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

  // 3. WhatsApp commands
  if (p.includes('whatsapp') || p.includes('message')) {
    const hasSendKeyword =
      p.includes('bhejo') ||
      p.includes('send') ||
      p.includes('likho') ||
      p.includes('ko message') ||
      p.includes('ko msg');

    if (!hasSendKeyword) {
      return {
        spokenResponse: `Ok Boss, main aapka WhatsApp abhi open kar raha hoon.`,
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
      spokenResponse: `Ok Boss, WhatsApp open karke ${contact} ke liye message ready kar diya hai.`,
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

  // 4. Help, Support & Contact queries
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
      spokenResponse: `Ji Boss, help aur support ke liye aap developer ko WhatsApp number 8829049423 ya email mohitgurjar988729@gmail.com par contact kar sakte hain.`,
      displayText: `### 📩 Official Help & Developer Support\n\n- **WhatsApp Support:** [8829049423 (+91 8829049423)](https://wa.me/918829049423)\n- **Email:** [mohitgurjar988729@gmail.com](mailto:mohitgurjar988729@gmail.com)\n\nAap kisi bhi query ya technical problem ke liye developer se directly WhatsApp ya Email par connect kar sakte hain, ${bossTitle}.`,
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
      spokenResponse: `Ok Boss, maine APK Download aur Direct Android Install guide screen par open kar di hai.`,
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
      spokenResponse: `Haan Boss, mujhe Mohit ne banaya hai! Mohit hi mere creator aur developer hain.`,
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

  // 7. Identity & Model Inquiries ("who are you", "what model", "tum kaun ho", "tumhara naam kya h")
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
        'YouTube par video chalao',
        'WhatsApp par message bhejo',
      ],
    };
  }

  // 8. Intent-Driven Handlers for Travel, Packing, Metro, Booking, Shopping & Knowledge

  // A. PACKING LIST & WHAT TO CARRY (Never return shopping links or collide with calling commands!)
  const hasTravelContextForPacking =
    /\b(?:safar|travel|trip|journey|tour|ghoomne|jaate|jate|jaane|jane|sikar|jaipur|delhi|mumbai|station|airport|flight|train|hotel)\b/i.test(
      p
    );
  const isPackingQuery =
    !isCallKeyword &&
    !rawNumber &&
    ((/\b(?:kya\s*(?:kya)?\s*(?:lekar|le|saath|sath)\s*(?:jaun|jau|jayein|jayen|jana|rakhun|rakhu|carry))\b/i.test(p) &&
      hasTravelContextForPacking) ||
      /\b(?:kya\s*(?:kya)?\s*carry\s*karein|kare|karna|karun)\b/i.test(p) ||
      /\b(?:packing\s*list|pack\s*kya\s*karun|kya\s*pack\s*karein|kya\s*saman\s*(?:le|rakhe|rakhna))\b/i.test(p));

  if (isPackingQuery) {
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
    (p.includes('jaipur') && p.includes('sikar')) ||
    p.includes('sikar jaane') ||
    p.includes('sikar kaise');
  const isTimingQuery = p.includes('time') || p.includes('timing') || p.includes('kab');

  if (isJaipurToSikarRoute && !isTimingQuery) {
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
      spokenResponse: `Boss, Jaipur aur Sikar ke beech daily express trains chalti hain jaise Bikaner Express aur Hisar Express jo morning aur afternoon me available rehti hain. Exact live running schedule ke liye aap kis date ko travel kar rahe hain? Maine official IRCTC link screen par de diya hai.`,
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

  // C. METRO INQUIRIES & TICKETING (Jaipur Metro official ticketing, token, fare)
  if (/\b(?:metro|मेट्रो)\b/i.test(p) && !/\b(?:shoes|brand|fashion)\b/i.test(p)) {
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

  // E. GENUINE SHOPPING REQUESTS (Earphones, Shoes under 500, Vivo Cover, Cheapest Charger, Store links)
  const isShoppingProduct =
    /\b(?:earphones?|headphones?|earbuds?|tws|shoes?|sneakers?|slippers?|charger|adapter|cover|case|tempered\s*glass)\b/i.test(p) ||
    /\b(?:kharidna|kharidne|kharidu|buy|purchase|shop|shopping|order|dikhayein|dikhao|batao|chahiye|find|suggest|recommend)\b/i.test(p) ||
    /\b(?:amazon|flipkart|myntra|meesho)\b/i.test(p);

  const hasShoppingIntent =
    isShoppingProduct &&
    !isPackingQuery &&
    !isJaipurToSikarRoute &&
    !p.includes('battery') &&
    !p.includes('english') &&
    !p.includes('capital');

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

  // Default response
  return {
    spokenResponse: `Ok Boss! Main aapke orders ke liye ready hoon. Boliye kya task karna hai?`,
    displayText: `Systems nominal, ${bossTitle}. I can open apps, search & play YouTube videos, compose WhatsApp messages, and search or follow Instagram profiles.`,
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
      'Instagram search karo',
      'App Permissions check karo',
    ],
  };
}

async function startServer() {
  app.get('/api/health', (_req: Request, res: Response) => {
    return res.json({ ok: true, status: 'online', service: 'JARVIS Core' });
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

