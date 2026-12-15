// Gemini / maintainer note: explicit user-controlled memory only. Current persistence is localStorage on this WebView/device; do not claim cloud sync.
export interface PersonalMemoryItem {
  id: string;
  content: string;
  category: 'preference' | 'personal' | 'note' | 'contact' | 'general';
  createdAt: number;
  updatedAt: number;
}

const MEMORY_STORAGE_KEY = 'jarvis_personal_memories_v1';
const MEMORY_ENABLED_KEY = 'jarvis_personal_memory_enabled_v1';

class PersonalMemoryManager {
  private memories: PersonalMemoryItem[] = [];
  private enabled: boolean = true;
  private listeners: Array<(items: PersonalMemoryItem[], enabled: boolean) => void> = [];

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
        cb(snapshot, this.enabled);
      } catch {}
    });
  }

  public subscribe(cb: (items: PersonalMemoryItem[], enabled: boolean) => void): () => void {
    this.listeners.push(cb);
    cb(this.getAllMemories(), this.enabled);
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

  public getAllMemories(): PersonalMemoryItem[] {
    return [...this.memories].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public getMemories(): PersonalMemoryItem[] {
    return this.getAllMemories();
  }

  public saveMemory(
    rawContent: string,
    category: PersonalMemoryItem['category'] = 'general',
    forceSave: boolean = false
  ): { item: PersonalMemoryItem | null; created: boolean } {
    if (!this.enabled && !forceSave) {
      return { item: null, created: false };
    }
    const res = this.addMemory(rawContent, category);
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

  public addMemory(
    rawContent: string,
    category: PersonalMemoryItem['category'] = 'general'
  ): { item: PersonalMemoryItem | null; duplicate: boolean; disabled: boolean } {
    if (!this.enabled) {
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

    const norm = cleaned.toLowerCase().replace(/\s+/g, ' ');
    const existing = this.memories.find(
      (m) => m.content.toLowerCase().replace(/\s+/g, ' ') === norm
    );
    if (existing) {
      existing.updatedAt = Date.now();
      this.saveToStorage();
      return { item: existing, duplicate: true, disabled: false };
    }

    const detectedCat: PersonalMemoryItem['category'] =
      category !== 'general'
        ? category
        : /birthday|anniversary|age|name|live|address|home|city|blood/i.test(cleaned)
        ? 'personal'
        : /like|love|favorite|pasand|prefer|coffee|tea|food|song/i.test(cleaned)
        ? 'preference'
        : /number|phone|email|papa|mummy|friend|brother|sister/i.test(cleaned)
        ? 'contact'
        : 'note';

    const newItem: PersonalMemoryItem = {
      id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      content: cleaned,
      category: detectedCat,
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

  public getContextPromptSnippet(): string {
    if (!this.enabled || this.memories.length === 0) return '';
    const lines = this.memories
      .slice(0, 15)
      .map((m, idx) => `${idx + 1}. [${m.category.toUpperCase()}] ${m.content}`);
    return `\n\n[USER SAVED PERSONAL MEMORIES (Explicitly saved by user)]:\n${lines.join('\n')}`;
  }
}

export const personalMemoryManager = new PersonalMemoryManager();
