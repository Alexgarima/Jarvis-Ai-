import { WebSourceLink } from '../types/jarvis';
import { intentClassifier, JarvisIntentType } from './IntentClassifier';

export interface TrustedSourceDefinition {
  id: string;
  name: string;
  category: 'train' | 'flight' | 'bus' | 'metro' | 'hotel' | 'shopping' | 'food' | 'movie' | 'web';
  keywords: string[];
  officialDomain: string;
  homepageUrl: string;
  buildSearchUrl: (query: string) => string;
}

const TRUSTED_SOURCES: TrustedSourceDefinition[] = [
  // Metro Ticketing & Portals
  {
    id: 'jaipur_metro',
    name: 'Jaipur Metro Official (JMRC)',
    category: 'metro',
    keywords: ['jaipur metro', 'metro', 'jmrc', 'मेट्रो'],
    officialDomain: 'transport.rajasthan.gov.in/jmrc',
    homepageUrl: 'https://transport.rajasthan.gov.in/jmrc',
    buildSearchUrl: (_q: string) => `https://transport.rajasthan.gov.in/jmrc`,
  },
  {
    id: 'delhi_metro',
    name: 'Delhi Metro Official (DMRC)',
    category: 'metro',
    keywords: ['delhi metro', 'dmrc'],
    officialDomain: 'delhimetrorail.com',
    homepageUrl: 'https://www.delhimetrorail.com/',
    buildSearchUrl: (_q: string) => `https://www.delhimetrorail.com/`,
  },
  // Travel — Trains
  {
    id: 'irctc',
    name: 'IRCTC Official (Rail Connect)',
    category: 'train',
    keywords: ['irctc', 'indian railway', 'railway', 'rail connect', 'train ticket'],
    officialDomain: 'irctc.co.in',
    homepageUrl: 'https://www.irctc.co.in/nget/train-search',
    buildSearchUrl: (_q: string) => `https://www.irctc.co.in/nget/train-search`,
  },
  {
    id: 'ixigo_trains',
    name: 'ixigo Trains (Live Status & Seat Availability)',
    category: 'train',
    keywords: ['ixigo'],
    officialDomain: 'ixigo.com',
    homepageUrl: 'https://www.ixigo.com/trains',
    buildSearchUrl: (q: string) =>
      `https://www.google.com/search?q=${encodeURIComponent(`site:ixigo.com/trains ${q}`)}`,
  },
  {
    id: 'confirmtkt',
    name: 'ConfirmTkt (Free Cancellation & WL Prediction)',
    category: 'train',
    keywords: ['confirmtkt', 'confirm ticket'],
    officialDomain: 'confirmtkt.com',
    homepageUrl: 'https://www.confirmtkt.com/rbooking-d/',
    buildSearchUrl: (_q: string) => `https://www.confirmtkt.com/rbooking-d/`,
  },
  {
    id: 'makemytrip_trains',
    name: 'MakeMyTrip Railways',
    category: 'train',
    keywords: ['makemytrip train', 'mmt train'],
    officialDomain: 'makemytrip.com',
    homepageUrl: 'https://www.makemytrip.com/railways/',
    buildSearchUrl: (_q: string) => `https://www.makemytrip.com/railways/`,
  },
  {
    id: 'paytm_trains',
    name: 'Paytm Train Tickets',
    category: 'train',
    keywords: ['paytm train', 'paytm railway'],
    officialDomain: 'tickets.paytm.com',
    homepageUrl: 'https://tickets.paytm.com/railways/',
    buildSearchUrl: (_q: string) => `https://tickets.paytm.com/railways/`,
  },
  // Travel — Buses
  {
    id: 'rsrtc',
    name: 'RSRTC Official (Rajasthan State Road Transport)',
    category: 'bus',
    keywords: ['rsrtc', 'rajasthan roadways', 'roadways bus', 'sindhi camp'],
    officialDomain: 'rsrtconline.rajasthan.gov.in',
    homepageUrl: 'https://rsrtconline.rajasthan.gov.in/',
    buildSearchUrl: (_q: string) => `https://rsrtconline.rajasthan.gov.in/`,
  },
  {
    id: 'redbus',
    name: 'redBus (Official Bus Booking)',
    category: 'bus',
    keywords: ['redbus', 'red bus', 'bus ticket'],
    officialDomain: 'redbus.in',
    homepageUrl: 'https://www.redbus.in/bus-tickets',
    buildSearchUrl: (q: string) =>
      `https://www.redbus.in/bus-tickets/${encodeURIComponent(
        q.toLowerCase().replace(/\s+se\s+|\s+to\s+/g, '-to-').replace(/\s+/g, '-')
      )}`,
  },
  {
    id: 'abhibus',
    name: 'AbhiBus',
    category: 'bus',
    keywords: ['abhibus', 'abhi bus'],
    officialDomain: 'abhibus.com',
    homepageUrl: 'https://www.abhibus.com/',
    buildSearchUrl: (_q: string) => `https://www.abhibus.com/`,
  },
  // Travel — Flights
  {
    id: 'google_flights',
    name: 'Google Flights',
    category: 'flight',
    keywords: ['google flights', 'flight', 'flights', 'hawai jahaj'],
    officialDomain: 'google.com',
    homepageUrl: 'https://www.google.com/travel/flights',
    buildSearchUrl: (q: string) =>
      `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'indigo',
    name: 'IndiGo Airlines Official',
    category: 'flight',
    keywords: ['indigo', 'goindigo'],
    officialDomain: 'goindigo.in',
    homepageUrl: 'https://www.goindigo.in/',
    buildSearchUrl: (_q: string) => `https://www.goindigo.in/`,
  },
  {
    id: 'air_india',
    name: 'Air India Official',
    category: 'flight',
    keywords: ['air india', 'airindia'],
    officialDomain: 'airindia.com',
    homepageUrl: 'https://www.airindia.com/',
    buildSearchUrl: (_q: string) => `https://www.airindia.com/`,
  },
  {
    id: 'makemytrip_flights',
    name: 'MakeMyTrip Flights',
    category: 'flight',
    keywords: ['makemytrip', 'mmt'],
    officialDomain: 'makemytrip.com',
    homepageUrl: 'https://www.makemytrip.com/flights/',
    buildSearchUrl: (_q: string) => `https://www.makemytrip.com/flights/`,
  },
  {
    id: 'skyscanner',
    name: 'Skyscanner',
    category: 'flight',
    keywords: ['skyscanner'],
    officialDomain: 'skyscanner.co.in',
    homepageUrl: 'https://www.skyscanner.co.in/',
    buildSearchUrl: (_q: string) => `https://www.skyscanner.co.in/`,
  },
  // Travel — Hotels
  {
    id: 'booking_com',
    name: 'Booking.com',
    category: 'hotel',
    keywords: ['booking.com', 'booking'],
    officialDomain: 'booking.com',
    homepageUrl: 'https://www.booking.com',
    buildSearchUrl: (q: string) =>
      `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(q)}`,
  },
  {
    id: 'agoda',
    name: 'Agoda',
    category: 'hotel',
    keywords: ['agoda'],
    officialDomain: 'agoda.com',
    homepageUrl: 'https://www.agoda.com',
    buildSearchUrl: (_q: string) => `https://www.agoda.com`,
  },
  {
    id: 'makemytrip_hotels',
    name: 'MakeMyTrip Hotels',
    category: 'hotel',
    keywords: ['makemytrip hotel', 'mmt hotel'],
    officialDomain: 'makemytrip.com',
    homepageUrl: 'https://www.makemytrip.com/hotels/',
    buildSearchUrl: (_q: string) => `https://www.makemytrip.com/hotels/`,
  },
  {
    id: 'oyo',
    name: 'OYO Rooms',
    category: 'hotel',
    keywords: ['oyo'],
    officialDomain: 'oyorooms.com',
    homepageUrl: 'https://www.oyorooms.com',
    buildSearchUrl: (q: string) =>
      `https://www.oyorooms.com/search?location=${encodeURIComponent(q)}`,
  },
  // Shopping
  {
    id: 'amazon_in',
    name: 'Amazon India',
    category: 'shopping',
    keywords: ['amazon', 'अमेज़न'],
    officialDomain: 'amazon.in',
    homepageUrl: 'https://www.amazon.in',
    buildSearchUrl: (q: string) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    category: 'shopping',
    keywords: ['flipkart', 'फ्लिपकार्ट'],
    officialDomain: 'flipkart.com',
    homepageUrl: 'https://www.flipkart.com',
    buildSearchUrl: (q: string) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'croma',
    name: 'Croma Official',
    category: 'shopping',
    keywords: ['croma'],
    officialDomain: 'croma.com',
    homepageUrl: 'https://www.croma.com',
    buildSearchUrl: (q: string) =>
      `https://www.croma.com/searchB?q=${encodeURIComponent(q)}%3Arelevance`,
  },
  {
    id: 'reliancedigital',
    name: 'Reliance Digital',
    category: 'shopping',
    keywords: ['reliance digital', 'reliance'],
    officialDomain: 'reliancedigital.in',
    homepageUrl: 'https://www.reliancedigital.in',
    buildSearchUrl: (q: string) =>
      `https://www.reliancedigital.in/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'myntra',
    name: 'Myntra',
    category: 'shopping',
    keywords: ['myntra', 'मिंत्रा'],
    officialDomain: 'myntra.com',
    homepageUrl: 'https://www.myntra.com',
    buildSearchUrl: (q: string) =>
      `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, '-'))}`,
  },
  {
    id: 'meesho',
    name: 'Meesho',
    category: 'shopping',
    keywords: ['meesho', 'मीशो'],
    officialDomain: 'meesho.com',
    homepageUrl: 'https://www.meesho.com',
    buildSearchUrl: (q: string) => `https://www.meesho.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'vijaysales',
    name: 'Vijay Sales (Verified Electronics)',
    category: 'shopping',
    keywords: ['vijay sales', 'vijaysales', 'electronics', 'phone', 'smartphone', 'laptop', 'tv'],
    officialDomain: 'vijaysales.com',
    homepageUrl: 'https://www.vijaysales.com',
    buildSearchUrl: (q: string) => `https://www.vijaysales.com/search/${encodeURIComponent(q)}`,
  },
  // Quick-Commerce, Fresh Vegetables & Groceries
  {
    id: 'blinkit',
    name: 'Blinkit (10-Min Quick Delivery)',
    category: 'shopping',
    keywords: ['blinkit', 'ब्लिंकिट', 'tomato', 'tamatar', 'potato', 'aloo', 'onion', 'pyaaz', 'sabzi', 'vegetable', 'vegetables', 'grocery', 'groceries', 'milk', 'bread'],
    officialDomain: 'blinkit.com',
    homepageUrl: 'https://blinkit.com',
    buildSearchUrl: (q: string) => `https://blinkit.com/s/?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'zepto',
    name: 'Zepto (10-Min Grocery & Fresh Produce)',
    category: 'shopping',
    keywords: ['zepto', 'ज़ेप्टो', 'tomato', 'tamatar', 'potato', 'aloo', 'onion', 'pyaaz', 'sabzi', 'grocery'],
    officialDomain: 'zeptonow.com',
    homepageUrl: 'https://www.zeptonow.com',
    buildSearchUrl: (q: string) => `https://www.zeptonow.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'swiggy_instamart',
    name: 'Swiggy Instamart (Instant Groceries)',
    category: 'shopping',
    keywords: ['instamart', 'swiggy instamart', 'tomato', 'potato', 'vegetable', 'grocery'],
    officialDomain: 'swiggy.com',
    homepageUrl: 'https://www.swiggy.com/instamart',
    buildSearchUrl: (q: string) => `https://www.swiggy.com/instamart/search?custom_back=true&query=${encodeURIComponent(q)}`,
  },
  {
    id: 'bigbasket',
    name: 'BigBasket (Fresh Groceries & Staples)',
    category: 'shopping',
    keywords: ['bigbasket', 'big basket', 'bb', 'groceries', 'vegetables', 'atta', 'dal', 'rice'],
    officialDomain: 'bigbasket.com',
    homepageUrl: 'https://www.bigbasket.com',
    buildSearchUrl: (q: string) => `https://www.bigbasket.com/ps/?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'jiomart',
    name: 'JioMart (Daily Essentials & Groceries)',
    category: 'shopping',
    keywords: ['jiomart', 'jio mart', 'groceries', 'kirana', 'supermarket'],
    officialDomain: 'jiomart.com',
    homepageUrl: 'https://www.jiomart.com',
    buildSearchUrl: (q: string) => `https://www.jiomart.com/search/${encodeURIComponent(q)}`,
  },
  // Pharmacy & Healthcare
  {
    id: 'tata_1mg',
    name: 'Tata 1mg (Online Medicine & Health)',
    category: 'shopping',
    keywords: ['1mg', 'tata 1mg', 'medicine', 'dawai', 'dolo', 'paracetamol'],
    officialDomain: '1mg.com',
    homepageUrl: 'https://www.1mg.com',
    buildSearchUrl: (q: string) => `https://www.1mg.com/search/all?name=${encodeURIComponent(q)}`,
  },
  {
    id: 'pharmeasy',
    name: 'PharmEasy (Flat Discount Pharmacy)',
    category: 'shopping',
    keywords: ['pharmeasy'],
    officialDomain: 'pharmeasy.in',
    homepageUrl: 'https://pharmeasy.in',
    buildSearchUrl: (q: string) => `https://pharmeasy.in/search/all?name=${encodeURIComponent(q)}`,
  },
  {
    id: 'apollo_pharmacy',
    name: 'Apollo Pharmacy (2-Hour Express)',
    category: 'shopping',
    keywords: ['apollo', 'apollo pharmacy'],
    officialDomain: 'apollopharmacy.in',
    homepageUrl: 'https://www.apollopharmacy.in',
    buildSearchUrl: (q: string) =>
      `https://www.apollopharmacy.in/search-medicines/${encodeURIComponent(q)}`,
  },
  {
    id: 'netmeds',
    name: 'Netmeds Official Pharmacy',
    category: 'shopping',
    keywords: ['netmeds'],
    officialDomain: 'netmeds.com',
    homepageUrl: 'https://www.netmeds.com',
    buildSearchUrl: (q: string) =>
      `https://www.netmeds.com/catalogsearch/result/${encodeURIComponent(q)}/all`,
  },
  // Food & Restaurants
  {
    id: 'zomato',
    name: 'Zomato',
    category: 'food',
    keywords: ['zomato', 'ज़ोमैटो'],
    officialDomain: 'zomato.com',
    homepageUrl: 'https://www.zomato.com',
    buildSearchUrl: (q: string) => `https://www.zomato.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'swiggy',
    name: 'Swiggy',
    category: 'food',
    keywords: ['swiggy', 'स्विगी'],
    officialDomain: 'swiggy.com',
    homepageUrl: 'https://www.swiggy.com',
    buildSearchUrl: (q: string) => `https://www.swiggy.com/search?query=${encodeURIComponent(q)}`,
  },
  // Movies & Events
  {
    id: 'bookmyshow',
    name: 'BookMyShow',
    category: 'movie',
    keywords: ['bookmyshow', 'book my show', 'movie ticket', 'cinema ticket'],
    officialDomain: 'in.bookmyshow.com',
    homepageUrl: 'https://in.bookmyshow.com',
    buildSearchUrl: (_q: string) => `https://in.bookmyshow.com`,
  },
  {
    id: 'district_zomato',
    name: 'District / Paytm Insider',
    category: 'movie',
    keywords: ['insider', 'district'],
    officialDomain: 'district.in',
    homepageUrl: 'https://www.district.in',
    buildSearchUrl: (_q: string) => `https://www.district.in`,
  },
];

const BLOCKED_OR_SUSPICIOUS_DOMAINS = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'is.gd',
  'adf.ly',
  'shorturl.at',
  'cutt.ly',
  'ow.ly',
];

class WebSearchLinkManager {
  private lastDiscoveredLinks: WebSourceLink[] = [];
  private lastRecommendedLink: WebSourceLink | null = null;
  private lastQuery: string = '';

  public setLastSearchResults(
    query: string,
    links: WebSourceLink[],
    recommended?: WebSourceLink | null
  ) {
    this.lastQuery = query;
    this.lastDiscoveredLinks = Array.isArray(links) ? links : [];
    this.lastRecommendedLink =
      recommended ||
      this.lastDiscoveredLinks.find((l) => l.isRecommended) ||
      this.lastDiscoveredLinks[0] ||
      null;
  }

  public getLastSearchResults() {
    return {
      query: this.lastQuery,
      links: this.lastDiscoveredLinks,
      recommended: this.lastRecommendedLink,
    };
  }

  /**
   * Section 27 & 31: Determines if the user command is a Web Search / Product Search / Ticket Inquiry
   * vs an explicit request to open an Android app or an informational/travel/packing question.
   *
   * CRITICAL REQUIREMENT:
   * - "Kya lekar jaun?" is packing list/advice -> NOT shopping / NOT web_search_compare.
   * - "Jaipur se Sikar kaise jaun?" / "sabse sasta tareeka" is travel planning -> NOT shopping / NOT web_search_compare.
   * - "Rajasthan ki capital kya hai?" / "battery jaldi kyun khatam hoti hai" is general QA -> NOT shopping / NOT web_search_compare.
   * - Shopping requests (buy, find products, shoes, earphones, charger, amazon link) -> shopping search with product links.
   * - Metro inquiries -> metro ticketing sources.
   * - Train/bus/flight ticket booking -> transport booking sources.
   */
  public isWebSearchOrComparisonCommand(rawCommand: string): boolean {
    const raw = String(rawCommand || '').trim();
    if (!raw) return false;

    // Never intercept explicit app open commands like "Isko app mein kholo" or "Amazon app mein ye product kholo"
    if (this.isExplicitOpenInAppCommand(raw)) {
      return false;
    }

    // Never intercept private user data checks (emails, SMS, notifications, contacts, gallery photos, calls, music)
    if (
      /\b(?:email|emails|gmail|notification|notifications|sms|text\s+message|unread|contact|contacts|call|phone\s+lagao|dial|gallery|meri\s+photo|wali\s+photo|photos?\s+dikhao|offline\s+music|lock\s+screen|standby)\b/i.test(
        raw
      )
    ) {
      return false;
    }

    // Never intercept media playback commands ("YouTube par song chalao", "Spotify par play karo")
    if (
      /\b(?:youtube|hotstar|jiohotstar|spotify|netflix|prime\s+video|jiocinema|youtube\s+music)\b/i.test(
        raw
      ) &&
      /\b(?:chalao|play|bajao|stream|watch|open|kholo|चलाओ|बजाओ|खोलो)\b/i.test(raw)
    ) {
      return false;
    }

    // Never intercept social/messaging send or profile follow commands
    if (
      /\b(?:whatsapp|telegram|instagram|insta|messages)\b/i.test(raw) &&
      /\b(?:message|msg|bhejo|send|type|likho|follow|profile|dm|open|kholo)\b/i.test(raw)
    ) {
      return false;
    }

    // Use Intent Classifier for accurate routing
    const intent = intentClassifier.classifyIntent(raw);

    // CRITICAL: NEVER intercept packing lists or travel advice as web_search_compare!
    if (intent.type === 'packing_list') {
      return false;
    }

    // CRITICAL: NEVER intercept travel planning or route questions as shopping or web_search_compare!
    // Travel planning questions ("Jaipur se Sikar kaise jaun?", "sabse sasta tareeka") must be answered directly with travel options.
    if (intent.type === 'travel_planning') {
      return false;
    }

    // CRITICAL: NEVER intercept general questions, advice, battery explanations, or learning questions as shopping!
    if (intent.type === 'general_qa' || intent.type === 'weather' || intent.type === 'local_places') {
      return false;
    }

    // Genuine Shopping queries (earphones, shoes, charger, phone cover, buy, compare products)
    if (intent.type === 'shopping') {
      return true;
    }

    // Dedicated transport ticket booking queries ("Train ticket book karni hai", "Flight ticket sabse sasti")
    if (intent.type === 'ticket_booking') {
      return true;
    }

    // Metro ticket & fare queries ("Jaipur Metro ka ticket link do")
    if (intent.type === 'metro_inquiry') {
      return true;
    }

    return false;
  }

  /**
   * Section 31: Detects when the user explicitly asks to open the result/product inside the native Android app:
   * - "Isko app mein kholo."
   * - "Amazon app mein ye product kholo."
   * - "Flipkart app mein kholo"
   */
  public isExplicitOpenInAppCommand(rawCommand: string): boolean {
    const lower = String(rawCommand || '').toLowerCase().trim();
    if (!lower) return false;

    if (
      /\b(?:isko|is\s+ko|ise|is\s+product\s+ko|ye\s+product|yeh\s+product|is\s+link\s+ko|usko|use)\s+(?:[a-z0-9\s]+\s+)?(?:app\s+mein|app\s+me|app\s+par|mein|me)\s+(?:kholo|open\s+karo|khol\s+do|open|खोलो)\b/i.test(
        lower
      )
    ) {
      return true;
    }

    if (
      /\b(?:amazon|flipkart|irctc|ixigo|redbus|zomato|swiggy|myntra|meesho|makemytrip|booking|oyo|bookmyshow)\s+app\s+(?:mein|me|par|pe)?\s*.*?\b(?:kholo|open\s+karo|khol\s+do|open|खोलो)\b/i.test(
        lower
      )
    ) {
      return true;
    }

    return false;
  }

  /**
   * Section 30: LINK SAFETY & VERIFICATION
   * Validates that a URL is safe, uses HTTPS, is not a suspicious shortener or fabricated placeholder,
   * and extracts its verified hostname.
   */
  public verifySafeUrl(rawUrl: string): {
    valid: boolean;
    cleanUrl: string;
    domain: string;
    isExactPage: boolean;
  } {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
      }

      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (!host || !host.includes('.')) {
        return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
      }

      // Reject suspicious URL shorteners or placeholder/example domains
      if (
        BLOCKED_OR_SUSPICIOUS_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) ||
        host.includes('example.com') ||
        host.includes('placeholder') ||
        host.includes('localhost') ||
        trimmed.includes('...') ||
        trimmed.includes('[') ||
        trimmed.includes(']')
      ) {
        return { valid: false, cleanUrl: '', domain: '', isExactPage: false };
      }

      // Force HTTPS for security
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

  /**
   * Detects the primary category and relevant trusted sources for any user query,
   * and constructs legitimate, verified official search/source links (never fabricated URLs).
   *
   * CRITICAL GUARANTEE:
   * - Shopping requests return shopping links (Amazon, Flipkart, Myntra, Meesho, Croma)
   * - Travel planning returns transport links (IRCTC, RSRTC, redBus)
   * - Metro inquiries return Jaipur Metro JMRC official ticketing
   * - Train/Bus/Flight tickets return transport booking sources
   * - Packing lists & general QA NEVER return shopping links!
   */
  public buildVerifiedSourceLinksForQuery(
    rawQuery: string,
    serverLinks: WebSourceLink[] = [],
    forcedCategory?: TrustedSourceDefinition['category']
  ): WebSourceLink[] {
    const cleanSubject = this.extractCleanSearchSubject(rawQuery);
    const results: WebSourceLink[] = [];
    const seenUrls = new Set<string>();

    const classified = intentClassifier.classifyIntent(rawQuery);
    const intentType = classified.type;

    // CRITICAL RULE: If the request is a packing checklist or general QA, NEVER return shopping links!
    if (intentType === 'packing_list' || intentType === 'general_qa') {
      // Do not return Amazon or Flipkart links for packing advice or general questions
      return [];
    }

    // 1. Add verified links obtained from server Google Search Grounding if they match the genuine category
    for (const item of serverLinks) {
      if (!item || !item.url) continue;
      const check = this.verifySafeUrl(item.url);
      if (!check.valid) continue;
      if (seenUrls.has(check.cleanUrl)) continue;

      // Filter out accidental shopping links if intent is travel, metro, or general
      const isShoppingDomain = /(?:amazon|flipkart|myntra|meesho|croma|reliancedigital)/i.test(check.domain);
      if (isShoppingDomain && intentType !== 'shopping') {
        continue;
      }

      seenUrls.add(check.cleanUrl);
      results.push({
        ...item,
        url: check.cleanUrl,
        verifiedDomain: check.domain,
        linkType:
          item.linkType || (check.isExactPage ? 'exact_page' : 'official_search_page'),
      });
    }

    // 2. Identify the appropriate category
    let category: TrustedSourceDefinition['category'] = forcedCategory || 'web';

    if (forcedCategory) {
      category = forcedCategory;
    } else if (intentType === 'metro_inquiry') {
      category = 'metro';
    } else if (intentType === 'shopping') {
      category = 'shopping';
    } else if (intentType === 'ticket_booking' || intentType === 'travel_planning') {
      if (classified.transportMode === 'flight') {
        category = 'flight';
      } else if (classified.transportMode === 'bus') {
        category = 'bus';
      } else if (classified.transportMode === 'metro') {
        category = 'metro';
      } else {
        category = 'train';
      }
    }

    // 3. Select trusted sources matching the genuine category
    let sourcesToInclude: TrustedSourceDefinition[] = [];

    if (category === 'metro') {
      sourcesToInclude = TRUSTED_SOURCES.filter((s) => s.category === 'metro');
    } else if (category === 'train') {
      sourcesToInclude = TRUSTED_SOURCES.filter((s) => s.category === 'train').slice(0, 3);
    } else if (category === 'bus') {
      sourcesToInclude = TRUSTED_SOURCES.filter((s) => s.category === 'bus').slice(0, 3);
    } else if (category === 'flight') {
      sourcesToInclude = TRUSTED_SOURCES.filter((s) => s.category === 'flight').slice(0, 3);
    } else if (category === 'shopping') {
      const lowerReq = rawQuery.toLowerCase();
      const askedAmazon = lowerReq.includes('amazon');
      const askedFlipkart = lowerReq.includes('flipkart');
      const askedMyntra = lowerReq.includes('myntra');
      const askedMeesho = lowerReq.includes('meesho');

      // If user specifically named platforms (e.g. "Is product ka Amazon aur Flipkart link do")
      if (askedAmazon || askedFlipkart || askedMyntra || askedMeesho) {
        const explicitList = [
          askedAmazon ? TRUSTED_SOURCES.find((s) => s.id === 'amazon_in') : null,
          askedFlipkart ? TRUSTED_SOURCES.find((s) => s.id === 'flipkart') : null,
          askedMyntra ? TRUSTED_SOURCES.find((s) => s.id === 'myntra') : null,
          askedMeesho ? TRUSTED_SOURCES.find((s) => s.id === 'meesho') : null,
        ].filter(Boolean) as TrustedSourceDefinition[];
        sourcesToInclude = explicitList;
      } else {
        const isGrocery = /\b(?:tomato|tomatoes|tamatar|potato|potatoes|aloo|onion|onions|pyaaz|sabzi|sabji|vegetables?|fruits?|phal|seb|kela|milk|doodh|dahi|paneer|butter|bread|atta|dal|chawal|rice|sugar|cheeni|chai|tea|coffee|oil|tel|ghee|biscuit|biscuits|maggi|chips|namkeen|grocery|groceries|kirana|rashan|blinkit|zepto|instamart|bigbasket|jiomart)\b/i.test(cleanSubject);
        const isMedicine = /\b(?:dawa|dawai|dawayi|medicine|medicines|tablet|tablets|syrup|capsule|paracetamol|dolo|dolo\s*650|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|glucometer)\b/i.test(cleanSubject);
        const isHomeFurnishing = /\b(?:bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtain|curtains|parde|parda|blanket|kambal|pillow|pillows|takia|towel|towels|mattress)\b/i.test(cleanSubject);
        const isKitchen = /\b(?:kitchen|mixer\s*grinder|mixer|grinder|blender|cooker|pressure\s*cooker|induction|gas\s*stove|chulha|cookware|non-?stick|pan|kadai|tawa|water\s*bottle|flask|thermos|chimney|kettle)\b/i.test(cleanSubject);
        const isFashion = /\b(?:shoes?|sneakers?|slippers?|t-shirt|shirt|jeans|hoodie|clothing|dress|socks?|चप्पल|जूते|कपड़े)\b/i.test(cleanSubject);

        if (isGrocery) {
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'blinkit')!,
            TRUSTED_SOURCES.find((s) => s.id === 'zepto')!,
            TRUSTED_SOURCES.find((s) => s.id === 'bigbasket')!,
            TRUSTED_SOURCES.find((s) => s.id === 'jiomart')!,
            TRUSTED_SOURCES.find((s) => s.id === 'swiggy_instamart')!,
          ].filter(Boolean);
        } else if (isMedicine) {
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'tata_1mg')!,
            TRUSTED_SOURCES.find((s) => s.id === 'pharmeasy')!,
            TRUSTED_SOURCES.find((s) => s.id === 'apollo_pharmacy')!,
            TRUSTED_SOURCES.find((s) => s.id === 'netmeds')!,
          ].filter(Boolean);
        } else if (isHomeFurnishing) {
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'meesho')!,
            TRUSTED_SOURCES.find((s) => s.id === 'flipkart')!,
            TRUSTED_SOURCES.find((s) => s.id === 'amazon_in')!,
            TRUSTED_SOURCES.find((s) => s.id === 'myntra')!,
          ].filter(Boolean);
        } else if (isKitchen) {
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'flipkart')!,
            TRUSTED_SOURCES.find((s) => s.id === 'amazon_in')!,
            TRUSTED_SOURCES.find((s) => s.id === 'croma')!,
            TRUSTED_SOURCES.find((s) => s.id === 'meesho')!,
          ].filter(Boolean);
        } else if (isFashion) {
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'myntra')!,
            TRUSTED_SOURCES.find((s) => s.id === 'flipkart')!,
            TRUSTED_SOURCES.find((s) => s.id === 'amazon_in')!,
            TRUSTED_SOURCES.find((s) => s.id === 'meesho')!,
          ].filter(Boolean);
        } else {
          // Electronics, smartphones, earphones, chargers, gadgets
          sourcesToInclude = [
            TRUSTED_SOURCES.find((s) => s.id === 'amazon_in')!,
            TRUSTED_SOURCES.find((s) => s.id === 'flipkart')!,
            TRUSTED_SOURCES.find((s) => s.id === 'croma')!,
            TRUSTED_SOURCES.find((s) => s.id === 'vijaysales')!,
            TRUSTED_SOURCES.find((s) => s.id === 'reliancedigital')!,
          ].filter(Boolean);
        }
      }
    }

    for (const src of sourcesToInclude) {
      const alreadyHasDomain = results.some(
        (r) => r.verifiedDomain && r.verifiedDomain.includes(src.officialDomain)
      );
      if (alreadyHasDomain) continue;

      const constructedUrl = src.buildSearchUrl(cleanSubject);
      const check = this.verifySafeUrl(constructedUrl);
      if (!check.valid || seenUrls.has(check.cleanUrl)) continue;
      seenUrls.add(check.cleanUrl);

      const isHomepage = check.cleanUrl.replace(/\/$/, '') === src.homepageUrl.replace(/\/$/, '');
      results.push({
        title: isHomepage
          ? `${src.name} — Official Booking / Search Portal`
          : `${src.name} — Direct Search for "${cleanSubject}"`,
        url: check.cleanUrl,
        platform: src.name,
        category: src.category,
        linkType: isHomepage ? 'official_homepage' : 'official_search_page',
        verifiedDomain: check.domain,
      });
    }

    // Mark the first item as recommended if none is marked
    if (results.length > 0 && !results.some((r) => r.isRecommended)) {
      results[0].isRecommended = true;
    }

    this.setLastSearchResults(cleanSubject, results, results.find((r) => r.isRecommended) || null);
    return results;
  }

  public extractCleanSearchSubject(raw: string): string {
    return (
      String(raw || '')
        .replace(/\b(?:hey\s+jarvis|ok\s+jarvis|hello\s+jarvis|jarvis|boss|please)\b/gi, ' ')
        .replace(
          /\b(?:amazon|flipkart|irctc|ixigo|redbus|booking\.com|makemytrip|zomato|swiggy|croma|myntra|meesho)\s*(?:aur|or|and|,)?\s*(?:par|pe|mein|me|on|in)?\b/gi,
          ' '
        )
        .replace(
          /\b(?:check\s+karo|check\s+kar|search\s+karo|search\s+kar|compare\s+karo|compare|dhoondo|dhundo|khojo|dekho|batao|pata\s+karo|sabse\s+sasta\s+hai\s+kya|hai\s+kya|kya\s+hai|ye|yeh)\b/gi,
          ' '
        )
        .replace(/[?।!]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || raw.trim()
    );
  }
}

export const webSearchLinkManager = new WebSearchLinkManager();
