// Gemini / maintainer note: user-controlled memory (explicit + opt-out auto-learned durable facts with sensitive-data filtering). Persistence is localStorage on this WebView/device; do not claim cloud sync.
export interface PersonalMemoryItem {
  id: string;
  content: string;
  category: 'preference' | 'personal' | 'note' | 'contact' | 'general';
  source?: 'explicit' | 'auto' | 'manual';
  createdAt: number;
  updatedAt: number;
}

const MEMORY_STORAGE_KEY = 'jarvis_personal_memories_v1';
const MEMORY_ENABLED_KEY = 'jarvis_personal_memory_enabled_v1';
const AUTO_MEMORY_ENABLED_KEY = 'jarvis_auto_memory_enabled_v1';
const MAX_AUTO_MEMORIES = 50;

class PersonalMemoryManager {
  private memories: PersonalMemoryItem[] = [];
  private enabled: boolean = true;
  private autoEnabled: boolean = true;
  private listeners: Array<(items: PersonalMemoryItem[], enabled: boolean, autoEnabled: boolean) => void> = [];

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const enabledRaw = localStorage.getItem(MEMORY_ENABLED_KEY);
      if (enabledRaw !== null) {
        this.enabled = enabledRaw === 'true';
      }
      const autoRaw = localStorage.getItem(AUTO_MEMORY_ENABLED_KEY);
      if (autoRaw !== null) {
        this.autoEnabled = autoRaw === 'true';
      }
      const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.memories = parsed.filter(
            (m) => m && typeof m.id === 'string' && typeof m.content === 'string'
          );
        }
      }
    } catch (e) {
      console.warn('PersonalMemoryManager load notice:', e);
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(MEMORY_ENABLED_KEY, String(this.enabled));
      localStorage.setItem(AUTO_MEMORY_ENABLED_KEY, String(this.autoEnabled));
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(this.memories));
    } catch (e) {
      console.warn('PersonalMemoryManager save notice:', e);
    }
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getAllMemories();
    this.listeners.forEach((cb) => {
      try {
        cb(snapshot, this.enabled, this.autoEnabled);
      } catch {}
    });
  }

  public subscribe(
    cb: (items: PersonalMemoryItem[], enabled: boolean, autoEnabled: boolean) => void
  ): () => void {
    this.listeners.push(cb);
    cb(this.getAllMemories(), this.enabled, this.autoEnabled);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  public isMemoryEnabled(): boolean {
    return this.enabled;
  }

  public setMemoryEnabled(enable: boolean): void {
    this.enabled = enable;
    this.saveToStorage();
  }

  public isAutoMemoryEnabled(): boolean {
    return this.autoEnabled;
  }

  public setAutoMemoryEnabled(enable: boolean): void {
    this.autoEnabled = enable;
    this.saveToStorage();
  }

  public getAllMemories(): PersonalMemoryItem[] {
    return [...this.memories].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public getMemories(): PersonalMemoryItem[] {
    return this.getAllMemories();
  }

  public isSensitiveMemoryContent(content: string): boolean {
    const lower = String(content || '').toLowerCase();
    if (!lower.trim()) return true;
    // Block passwords, OTPs, PINs, CVV, Aadhaar, PAN, bank/card numbers, API keys/tokens
    if (
      /\b(?:password|passcode|pin\s*number|atm\s*pin|upi\s*pin|mpin|cvv|otp|aadhaar|aadhar|pan\s*card|passport\s*no|bank\s*account|ifsc|credit\s*card|debit\s*card|secret\s*key|api\s*key|bearer\s*token|auth\s*token)\b/i.test(
        lower
      )
    ) {
      return true;
    }
    // Block 12+ consecutive digits (e.g. Aadhaar / debit cards / account numbers)
    if (/\b\d{4}[\s-]?\d{4}[\s-]?\d{4,8}\b/.test(lower)) {
      return true;
    }
    return false;
  }

  private detectCategory(
    cleaned: string,
    fallback: PersonalMemoryItem['category'] = 'general'
  ): PersonalMemoryItem['category'] {
    if (fallback !== 'general') return fallback;
    if (/birthday|anniversary|age|name|naam|live|rehta|rehti|address|home|city|shehar|collage|college|school|study|kaam|job|work|exam|viva/i.test(cleaned)) {
      return 'personal';
    }
    if (/like|love|favorite|favourite|pasand|prefer|coffee|chai|tea|food|song|music|cricket|game|color|rang/i.test(cleaned)) {
      return 'preference';
    }
    if (/number|phone|email|papa|mummy|maa|sister|behen|brother|bhai|friend|dost|sir/i.test(cleaned)) {
      return 'contact';
    }
    return 'note';
  }

  private isSemanticDuplicate(cleaned: string): PersonalMemoryItem | undefined {
    const norm = cleaned.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
    if (!norm) return undefined;
    const stop = new Set(['user', 'ka', 'ki', 'ke', 'hai', 'hain', 'mera', 'meri', 'mere', 'main', 'mein', 'ko', 'the', 'is', 'am', 'i', 'my']);
    const tokens = norm.split(' ').filter((w) => w.length > 1 && !stop.has(w));
    return this.memories.find((m) => {
      const mNorm = m.content.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
      if (mNorm === norm) return true;
      if (tokens.length >= 2) {
        const mTokens = new Set(mNorm.split(' ').filter((w) => w.length > 1 && !stop.has(w)));
        const shared = tokens.filter((t) => mTokens.has(t)).length;
        if (shared >= Math.max(2, Math.ceil(tokens.length * 0.75))) {
          return true;
        }
      }
      return false;
    });
  }

  public saveMemory(
    rawContent: string,
    category: PersonalMemoryItem['category'] = 'general',
    forceSave: boolean = false,
    source: 'explicit' | 'auto' | 'manual' = 'explicit'
  ): { item: PersonalMemoryItem | null; created: boolean } {
    if (!this.enabled && !forceSave) {
      return { item: null, created: false };
    }
    const res = this.addMemory(rawContent, category, source);
    return {
      item: res.item,
      created: Boolean(res.item && !res.duplicate),
    };
  }

  public parseExplicitMemoryCommand(
    rawPrompt: string
  ): { content: string; category: PersonalMemoryItem['category'] } | null {
    const text = String(rawPrompt || '').trim();
    if (!text) return null;
    const match = text.match(
      /^(?:(?:hey\s+|ok\s+|hello\s+)?jarvis\s+)?(?:remember\s+that|remember|yaad\s+rakhna\s+ki|yaad\s+rakhna|yaad\s+rakho\s+ki|yaad\s+rakho|save\s+in\s+memory|meri\s+ek\s+baat\s+yaad\s+rakhna|यह\s+याद\s+रखना\s+कि|याद\s+रखना\s+कि|याद\s+रखना|याद\s+रखो)\s+(.+)$/i
    );
    if (!match || !match[1]) return null;
    const content = match[1].trim().replace(/[.।]+$/, '').trim();
    if (!content || content.length < 2) return null;
    return { content, category: 'general' };
  }

  public isMemoryQuery(rawPrompt: string): boolean {
    const lower = String(rawPrompt || '').toLowerCase();
    return (
      /\b(?:what\s+do\s+you\s+remember|show\s+(?:my\s+)?memories|saved\s+memories|meri\s+saved\s+memories|mere\s+baare\s+mein\s+kya\s+yaad|tumhe\s+kya\s+yaad\s+hai|kya\s+yaad\s+rakha\s+hai|मेरी\s+मेमोरी|तुम्हें\s+क्या\s+याद\s+है)\b/i.test(
        lower
      )
    );
  }

  public extractSafeLocalMemories(
    rawPrompt: string
  ): Array<{ content: string; category: PersonalMemoryItem['category'] }> {
    if (!this.enabled || !this.autoEnabled) return [];
    const text = String(rawPrompt || '').trim();
    if (!text || text.length < 8 || text.length > 260 || text.includes('?')) return [];
    // Skip action commands, transient questions, and forget/delete prompts
    if (
      /\b(?:kya|kaise|kyun|kyu|kab|kahan|kaun|batao|dikhao|kholo|open|play|chalao|call|whatsapp|instagram|weather|mausam|news|forget|bhool\s*jao|delete|hatao)\b/i.test(
        text
      )
    ) {
      return [];
    }

    const found: Array<{ content: string; category: PersonalMemoryItem['category'] }> = [];
    const patterns: Array<{ regex: RegExp; format: (m: RegExpMatchArray) => string; category: PersonalMemoryItem['category'] }> = [
      {
        regex: /\b(?:mera\s+naam|my\s+name\s+is)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,28}?)(?:\s+(?:hai|h|he)\b|[.,!]|$)/i,
        format: (m) => `User ka naam ${m[1].trim()} hai`,
        category: 'personal',
      },
      {
        regex: /\b(?:main|i\s+live\s+in|i\s+am\s+from)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{2,28}?)(?:\s+(?:mein\s+(?:rehta|rehti)\s*(?:hu|hoon|h)?|se\s*(?:hu|hoon|h)?)|[.,!]|$)/i,
        format: (m) => `User ${m[1].trim()} se hai / wahan rehta hai`,
        category: 'personal',
      },
      {
        regex: /\bmujhe\s+([a-zA-Z0-9\u0900-\u097F\s]{2,40}?)\s+(?:bahut\s+)?pasand\s+(?:hai|hain|h)\b/i,
        format: (m) => `User ko ${m[1].trim()} pasand hai`,
        category: 'preference',
      },
      {
        regex: /\b(?:mera|meri)\s+(birthday|bday|exam|interview|paper)\s+([a-zA-Z0-9\u0900-\u097F\s]{2,35}?)\s+(?:ko|par|on)?\s*(?:hai|h)?\b/i,
        format: (m) => `User ka ${m[1].trim()} ${m[2].trim()} ko hai`,
        category: 'personal',
      },
      {
        regex: /\b(?:meri|mere)\s+(sister|behen|brother|bhai|best\s*friend|dost)\s+ka\s+naam\s+([a-zA-Z\u0900-\u097F\s]{2,28}?)(?:\s+(?:hai|h)|[.,!]|$)/i,
        format: (m) => `User ke ${m[1].trim()} ka naam ${m[2].trim()} hai`,
        category: 'contact',
      },
    ];

    for (const p of patterns) {
      const m = text.match(p.regex);
      if (m && m[1]) {
        const candidate = p.format(m).replace(/\s+/g, ' ').trim();
        if (candidate.length >= 6 && !this.isSensitiveMemoryContent(candidate)) {
          found.push({ content: candidate, category: p.category });
        }
      }
    }
    return found.slice(0, 2);
  }

  public saveAutoMemories(
    candidates: Array<{ content: string; category?: PersonalMemoryItem['category'] }>
  ): PersonalMemoryItem[] {
    if (!this.enabled || !this.autoEnabled || !Array.isArray(candidates) || candidates.length === 0) {
      return [];
    }
    const added: PersonalMemoryItem[] = [];
    for (const cand of candidates.slice(0, 4)) {
      const clean = String(cand?.content || '').trim().replace(/[.।]+$/, '').trim();
      const rawCat = String(cand?.category || '').toLowerCase();
      if (!clean || clean.length < 5 || clean.length > 160) continue;
      if (clean.includes('?')) continue;
      if (
        rawCat === 'mood' ||
        /\b(?:aaj|today|abhi|currently)\b.*\b(?:udaas|sad|thaka|thak|tired|bore|bored|mood|feel\s*kar|feeling)\b/i.test(
          clean
        )
      ) {
        continue;
      }
      if (this.isSensitiveMemoryContent(clean)) continue;
      if (this.isSemanticDuplicate(clean)) continue;

      const cat: PersonalMemoryItem['category'] =
        cand.category && ['preference', 'personal', 'note', 'contact', 'general'].includes(cand.category)
          ? cand.category
          : this.detectCategory(clean, 'general');

      const newItem: PersonalMemoryItem = {
        id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        content: clean,
        category: cat,
        source: 'auto',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.memories.unshift(newItem);
      added.push(newItem);
    }

    if (added.length > 0) {
      // Trim excess auto-learned memories beyond cap while keeping explicit/manual ones untouched
      let autoCount = 0;
      this.memories = this.memories.filter((m) => {
        if (m.source !== 'auto') return true;
        autoCount += 1;
        return autoCount <= MAX_AUTO_MEMORIES;
      });
      this.saveToStorage();
    }
    return added;
  }

  public addMemory(
    rawContent: string,
    category: PersonalMemoryItem['category'] = 'general',
    source: 'explicit' | 'auto' | 'manual' = 'explicit'
  ): { item: PersonalMemoryItem | null; duplicate: boolean; disabled: boolean } {
    if (!this.enabled && source !== 'manual') {
      return { item: null, duplicate: false, disabled: true };
    }
    const cleaned = rawContent
      .replace(/^(?:jarvis|hey jarvis|hello jarvis|ok jarvis)[,\s]*/i, '')
      .replace(
        /^(?:remember\s+that|remember|yaad\s+rakhna\s+ki|yaad\s+rakhna|yaad\s+rakho|save\s+in\s+memory|meri\s+ek\s+baat\s+yaad\s+rakhna)[:\s,-]*/i,
        ''
      )
      .trim();

    if (!cleaned) {
      return { item: null, duplicate: false, disabled: false };
    }

    const existing = this.isSemanticDuplicate(cleaned);
    if (existing) {
      existing.updatedAt = Date.now();
      this.saveToStorage();
      return { item: existing, duplicate: true, disabled: false };
    }

    const detectedCat = this.detectCategory(cleaned, category);

    const newItem: PersonalMemoryItem = {
      id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      content: cleaned,
      category: detectedCat,
      source,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.memories.unshift(newItem);
    this.saveToStorage();
    return { item: newItem, duplicate: false, disabled: false };
  }

  public deleteMemory(id: string): boolean {
    const before = this.memories.length;
    this.memories = this.memories.filter((m) => m.id !== id);
    if (this.memories.length !== before) {
      this.saveToStorage();
      return true;
    }
    return false;
  }

  public deleteMemoryByKeyword(keyword: string): number {
    const q = keyword.trim().toLowerCase();
    if (!q) return 0;
    const before = this.memories.length;
    this.memories = this.memories.filter((m) => !m.content.toLowerCase().includes(q));
    const removed = before - this.memories.length;
    if (removed > 0) {
      this.saveToStorage();
    }
    return removed;
  }

  public clearAllMemories(): void {
    this.memories = [];
    this.saveToStorage();
  }

  public searchMemories(query: string): PersonalMemoryItem[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.getAllMemories();
    const words = q
      .split(/\s+/)
      .filter((w) => w.length > 2 && !['what', 'when', 'where', 'mera', 'meri', 'mere', 'kya', 'kab', 'hai', 'jarvis'].includes(w));
    if (words.length === 0) return this.getAllMemories();
    return this.memories.filter((m) => {
      const lower = m.content.toLowerCase();
      return words.some((w) => lower.includes(w));
    });
  }

  public exportMemories(): PersonalMemoryItem[] {
    return this.getAllMemories();
  }

  public importMemories(
    items: Array<{
      content?: string;
      category?: PersonalMemoryItem['category'];
      source?: 'explicit' | 'auto' | 'manual';
    }>
  ): { imported: number; skipped: number } {
    if (!Array.isArray(items) || items.length === 0) {
      return { imported: 0, skipped: 0 };
    }
    let imported = 0;
    let skipped = 0;
    for (const rawItem of items) {
      const text = String(rawItem?.content || '').trim();
      if (!text || text.length < 3 || this.isSensitiveMemoryContent(text)) {
        skipped++;
        continue;
      }
      if (this.isSemanticDuplicate(text)) {
        skipped++;
        continue;
      }
      const cat: PersonalMemoryItem['category'] =
        rawItem?.category &&
        ['preference', 'personal', 'note', 'contact', 'general'].includes(rawItem.category)
          ? rawItem.category
          : this.detectCategory(text, 'general');
      const src: 'explicit' | 'auto' | 'manual' =
        rawItem?.source === 'auto' || rawItem?.source === 'manual' ? rawItem.source : 'manual';
      const res = this.addMemory(text, cat, src);
      if (res.item && !res.duplicate) {
        imported++;
      } else {
        skipped++;
      }
    }
    return { imported, skipped };
  }

  public getContextPromptSnippet(): string {
    if (!this.enabled || this.memories.length === 0) return '';
    const lines = this.memories
      .slice(0, 20)
      .map((m, idx) => `${idx + 1}. [${m.category.toUpperCase()}${m.source === 'auto' ? '/AUTO' : ''}] ${m.content}`);
    return `\n\n[USER LONG-TERM MEMORIES (Use naturally when relevant, never recite robotically unless asked)]:\n${lines.join('\n')}`;
  }
}

export const personalMemoryManager = new PersonalMemoryManager();


