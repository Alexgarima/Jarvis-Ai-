// Gemini / maintainer note: foreground watch logic plus Android native worker synchronization. WorkManager cadence is approximate; web/PWA monitoring requires the app to remain visible.
import { resolveApiUrl } from '../utils/apiOrigin';

export interface PriceWatch {
  id: string;
  product: string;
  targetPrice: number;
  baselinePrice?: number;
  lastObservedPrice?: number;
  lastCheckedAt?: number;
  lastSource?: string;
  createdAt: number;
  status: 'watching' | 'target-reached';
  lastAutoCheckAt?: number;
  lastCheckNote?: string;
}

const STORAGE_KEY = 'jarvis_price_watches_v1';

class PriceWatchManager {
  private watches: PriceWatch[] = [];
  private listeners: Array<(items: PriceWatch[]) => void> = [];

  private readonly checkIntervalMs = 6 * 60 * 60 * 1000;
  private checkInProgress = false;

  constructor() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        this.watches = parsed.filter((x) =>
          x && typeof x.id === 'string' && typeof x.product === 'string' &&
          Number.isFinite(Number(x.targetPrice))
        );
      }
    } catch (error) {
      console.warn('PriceWatchManager load failed:', error);
    }
    this.mergeNativeWatches();
    this.syncNativeWatches();
    // Merge native WorkManager results when Android brings JARVIS back to foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.mergeNativeWatches();
    });
    // Checks every six hours while JARVIS is open. Browsers/Android may suspend
    // web timers in the background; a stale check is resumed when the app returns.
    window.setInterval(() => { if (document.visibilityState === 'visible') void this.checkAllAutomatically(); }, this.checkIntervalMs);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        const stale = this.watches.some((w) => !w.lastAutoCheckAt || Date.now() - w.lastAutoCheckAt >= this.checkIntervalMs);
        if (stale) void this.checkAllAutomatically();
      }
    });
    window.setTimeout(() => { if (document.visibilityState === 'visible' && this.watches.length) void this.checkAllAutomatically(); }, 12000);
  }

  private syncNativeWatches(): void {
    try {
      const nativeBridge = (window as any).JarvisAndroid;
      if (nativeBridge && typeof nativeBridge.syncPriceWatches === 'function') {
        nativeBridge.syncPriceWatches(JSON.stringify(this.watches));
      }
    } catch (error) { console.warn('Native price-watch sync unavailable:', error); }
  }

  private mergeNativeWatches(): void {
    try {
      const nativeBridge = (window as any).JarvisAndroid;
      if (!nativeBridge || typeof nativeBridge.getPriceWatchBackgroundState !== 'function') return;
      const raw = nativeBridge.getPriceWatchBackgroundState();
      const nativeItems = JSON.parse(String(raw || '[]'));
      if (!Array.isArray(nativeItems)) return;
      let changed = false;
      for (const nativeItem of nativeItems) {
        const local = this.watches.find((w) => w.id === nativeItem?.id);
        if (!local) continue;
        if (Number(nativeItem.lastAutoCheckAt || 0) > Number(local.lastAutoCheckAt || 0)) {
          Object.assign(local, {
            lastAutoCheckAt: nativeItem.lastAutoCheckAt,
            lastCheckedAt: nativeItem.lastCheckedAt,
            lastObservedPrice: nativeItem.lastObservedPrice,
            lastSource: nativeItem.lastSource,
            lastCheckNote: nativeItem.lastCheckNote,
            status: nativeItem.status === 'target-reached' ? 'target-reached' : local.status,
          });
          changed = true;
        }
      }
      if (changed) this.persist();
    } catch (error) { console.warn('Native price-watch merge failed:', error); }
  }

  private extractVerifiedOffer(data: any, product: string): { price: number; source: string } | null {
    const markdown = String(data?.displayText || '');
    const links = Array.isArray(data?.sourceLinks) ? data.sourceLinks : [];
    const productTokens = product.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    const lines = markdown.split(/\r?\n/).filter((line) => /₹|\bINR\b/i.test(line));
    for (const line of lines) {
      const lower = line.toLowerCase();
      const matched = productTokens.filter((token) => lower.includes(token)).length;
      if (productTokens.length && matched < Math.min(2, productTokens.length)) continue;
      const amountMatch = line.match(/(?:₹|INR\s*)([\d,]+(?:\.\d{1,2})?)/i) || line.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:₹|INR)/i);
      if (!amountMatch) continue;
      const price = Number(amountMatch[1].replace(/,/g, ''));
      if (!Number.isFinite(price) || price <= 0 || price > 10000000) continue;
      const source = links.find((item: any) => {
        const url = String(item?.url || '');
        return /amazon\.in|flipkart\.com|croma\.com|reliancedigital\.in|vijaysales\.com|myntra\.com|meesho\.com|tatacliq\.com|jiomart\.com|1mg\.com|pharmeasy\.in|apollo(pharmacy)?\.in|netmeds\.com/i.test(url);
      });
      if (!source?.url) continue;
      return { price, source: `${String(source.platform || source.title || 'Retailer').slice(0, 80)} — ${String(source.url).slice(0, 220)}` };
    }
    return null;
  }

  async checkAllAutomatically(): Promise<void> {
    if (
      this.checkInProgress ||
      typeof window === 'undefined' ||
      document.visibilityState !== 'visible' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }
    const pending = this.watches.filter((w) => w.status === 'watching' && (!w.lastAutoCheckAt || Date.now() - w.lastAutoCheckAt >= this.checkIntervalMs));
    if (!pending.length) return;
    this.checkInProgress = true;
    try {
      for (const item of pending.slice(0, 5)) {
        item.lastAutoCheckAt = Date.now();
        try {
          const searchUrl = resolveApiUrl('/api/jarvis/web-search');
          const response = await fetch(searchUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: `Find the current live selling price in India for the exact product ${item.product}. Check trusted retailer listings (Amazon India, Flipkart, Croma, Reliance Digital, official store). Return only prices explicitly visible on a matching exact product/variant listing, with retailer source links. Do not guess, infer, or report price ranges as exact offers. Clearly say if no verified exact listing is found.` }),
          });
          if (!response.ok) throw new Error(`Search service returned ${response.status}`);
          const data = await response.json();
          const offer = this.extractVerifiedOffer(data, item.product);
          if (offer) {
            const result = this.recordPrice(item.id, offer.price, offer.source);
            item.lastCheckNote = result.reached ? 'Target price reached' : 'Verified offer found; target not reached';
          } else {
            item.lastCheckNote = 'No exact retailer price could be verified; no alert sent';
          }
        } catch (error: any) {
          item.lastCheckNote = `Check failed: ${String(error?.message || 'network error').slice(0, 120)}`;
        }
        this.persist();
      }
    } finally {
      this.checkInProgress = false;
    }
  }

  async checkNow(id?: string): Promise<{
    checkedCount: number;
    reachedCount: number;
    offline: boolean;
    message: string;
  }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        checkedCount: 0,
        reachedCount: 0,
        offline: true,
        message: 'Live price check ke liye internet connection chahiye.',
      };
    }
    const targets = id
      ? this.watches.filter((w) => w.id === id)
      : this.watches.filter((w) => w.status === 'watching').slice(0, 5);
    if (targets.length === 0) {
      return {
        checkedCount: 0,
        reachedCount: 0,
        offline: false,
        message: 'Koi active price watch nahi mila.',
      };
    }
    this.checkInProgress = true;
    let checkedCount = 0;
    let reachedCount = 0;
    try {
      for (const item of targets) {
        item.lastAutoCheckAt = Date.now();
        checkedCount += 1;
        try {
          const searchUrl = resolveApiUrl('/api/jarvis/web-search');
          const response = await fetch(searchUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: `Find the current live selling price in India for the exact product ${item.product}. Check trusted retailer listings (Amazon India, Flipkart, Croma, Reliance Digital, official store). Return only prices explicitly visible on a matching exact product/variant listing, with retailer source links. Do not guess, infer, or report price ranges as exact offers. Clearly say if no verified exact listing is found.`,
            }),
          });
          if (!response.ok) throw new Error(`Search service returned ${response.status}`);
          const data = await response.json();
          const offer = this.extractVerifiedOffer(data, item.product);
          if (offer) {
            const result = this.recordPrice(item.id, offer.price, offer.source);
            if (result.reached) reachedCount += 1;
            item.lastCheckNote = result.reached
              ? 'Target price reached'
              : `Observed ₹${offer.price.toLocaleString('en-IN')}; target ₹${item.targetPrice.toLocaleString('en-IN')}`;
          } else {
            item.lastCheckNote = 'No exact retailer price could be verified; no alert sent';
          }
        } catch (error: any) {
          item.lastCheckNote = `Check failed: ${String(error?.message || 'network error').slice(0, 120)}`;
        }
        this.persist();
      }
    } finally {
      this.checkInProgress = false;
    }
    const singleNote = targets.length === 1 ? targets[0].lastCheckNote : '';
    return {
      checkedCount,
      reachedCount,
      offline: false,
      message:
        targets.length === 1 && singleNote
          ? singleNote
          : `${checkedCount} watch check ho gayi${reachedCount > 0 ? ` (${reachedCount} target reached!)` : ''}.`,
    };
  }

  private persist(): void {
    try {
      if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(this.watches));
    } catch (error) {
      console.warn('PriceWatchManager save failed:', error);
    }
    // Sync active watches to Android native storage so WorkManager can check
    // prices while the WebView/app process is suspended or the app is closed.
    this.syncNativeWatches();
    const snapshot = this.getAll();
    this.listeners.forEach((listener) => { try { listener(snapshot); } catch {} });
  }

  subscribe(listener: (items: PriceWatch[]) => void): () => void {
    this.listeners.push(listener);
    listener(this.getAll());
    return () => { this.listeners = this.listeners.filter((item) => item !== listener); };
  }

  getAll(): PriceWatch[] {
    return [...this.watches].sort((a, b) => b.createdAt - a.createdAt);
  }

  add(product: string, targetPrice: number, baselinePrice?: number): PriceWatch | null {
    const name = String(product || '').trim();
    const target = Number(targetPrice);
    if (!name || !Number.isFinite(target) || target <= 0) return null;
    const existing = this.watches.find((w) => w.product.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.targetPrice = target;
      if (Number.isFinite(baselinePrice) && Number(baselinePrice) > 0) existing.baselinePrice = Number(baselinePrice);
      existing.status = 'watching';
      this.persist();
      return existing;
    }
    const item: PriceWatch = {
      id: `price_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      product: name,
      targetPrice: target,
      ...(Number.isFinite(baselinePrice) && Number(baselinePrice) > 0 ? { baselinePrice: Number(baselinePrice) } : {}),
      createdAt: Date.now(),
      status: 'watching',
    };
    this.watches.unshift(item);
    this.persist();
    return item;
  }

  remove(idOrProduct: string): boolean {
    const query = String(idOrProduct || '').trim().toLowerCase();
    const before = this.watches.length;
    this.watches = this.watches.filter((w) => w.id !== idOrProduct && !w.product.toLowerCase().includes(query));
    const changed = before !== this.watches.length;
    if (changed) this.persist();
    return changed;
  }

  recordPrice(id: string, price: number, source = 'User supplied price'): { updated: boolean; reached: boolean; item?: PriceWatch } {
    const amount = Number(price);
    const item = this.watches.find((w) => w.id === id);
    if (!item || !Number.isFinite(amount) || amount <= 0) return { updated: false, reached: false };
    const reached = amount <= item.targetPrice;
    const newlyReached = reached && item.status !== 'target-reached';
    item.lastObservedPrice = amount;
    item.lastCheckedAt = Date.now();
    item.lastSource = String(source || 'Unknown source').slice(0, 180);
    item.status = reached ? 'target-reached' : 'watching';
    this.persist();
    if (newlyReached && typeof window !== 'undefined') {
      const detail = { product: item.product, price: amount, targetPrice: item.targetPrice, source: item.lastSource };
      window.dispatchEvent(new CustomEvent('jarvis-price-target-reached', { detail }));
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('JARVIS Price Alert', { body: `${item.product} is now ₹${amount} (target ₹${item.targetPrice})` });
        }
      } catch {}
    }
    return { updated: true, reached: newlyReached, item };
  }

  requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (typeof window === 'undefined' || !('Notification' in window)) return Promise.resolve('unsupported');
    if (Notification.permission !== 'default') return Promise.resolve(Notification.permission);
    return Notification.requestPermission();
  }
}

export const priceWatchManager = new PriceWatchManager();
