export type JarvisIntentType =
  | 'shopping'
  | 'packing_list'
  | 'travel_planning'
  | 'metro_inquiry'
  | 'ticket_booking'
  | 'general_qa'
  | 'weather'
  | 'local_places'
  | 'phone_control'
  | 'conversation';

export type ShoppingSubCategory =
  | 'grocery_vegetables'
  | 'smartphones_electronics'
  | 'kitchen_appliances'
  | 'medicines_healthcare'
  | 'bedsheets_home'
  | 'clothing_accessories'
  | 'furniture_household'
  | 'general_shopping';

export interface ClassifiedIntent {
  type: JarvisIntentType;
  confidence: number;
  subCategory?: string;
  shoppingCategory?: ShoppingSubCategory;
  sourceCity?: string;
  destinationCity?: string;
  productTarget?: string;
  budget?: number;
  transportMode?: 'train' | 'bus' | 'flight' | 'metro';
  explanation?: string;
}

class IntentClassifier {
  /**
   * Main classifier that determines what the user is asking BEFORE
   * deciding which search tool, website, or answer format to use.
   */
  public classifyIntent(rawText: string): ClassifiedIntent {
    const text = String(rawText || '').trim();
    if (!text) {
      return { type: 'conversation', confidence: 1.0 };
    }
    const lower = text.toLowerCase();

    // 0. PHONE CALLING & TELEPHONY (High Priority — Never confuse with travel or packing!)
    // Examples: "Call 9887294423", "Papa ko call lagao", "9887294423 par call lagana hai", "dial karo"
    if (this.isPhoneCallQuery(lower, text)) {
      const extractedNumber = this.extractPhoneNumber(text);
      return {
        type: 'phone_control',
        subCategory: 'call',
        confidence: 0.99,
        productTarget: extractedNumber || undefined,
        explanation: 'User explicitly requested a phone call or dialer action.',
      };
    }

    // 1. PACKING LIST & TRAVEL ADVICE (Requires explicit travel context; never fires on calling/dialing!)
    // Examples: "Sikar jaate waqt kya-kya lekar jaun?", "trip par kya carry karun?", "packing list batao"
    if (this.isPackingListQuery(lower)) {
      return {
        type: 'packing_list',
        confidence: 0.95,
        destinationCity: this.extractDestination(lower),
        explanation: 'User is asking for a packing checklist or travel advice, NOT shopping or calling.',
      };
    }

    // 2. METRO INQUIRIES & TICKETING
    // Examples: "Jaipur Metro ka ticket kahan se book karun?", "Metro ka fare batao", "Metro timing"
    if (this.isMetroQuery(lower)) {
      return {
        type: 'metro_inquiry',
        confidence: 0.95,
        transportMode: 'metro',
        sourceCity: lower.includes('jaipur') ? 'Jaipur' : undefined,
        explanation: 'User is inquiring about Metro ticketing, fare, or route feasibility.',
      };
    }

    // 3. TRANSPORT TICKETING (Train, Bus, Flight)
    // Examples: "Train ticket book karni hai.", "Bus ticket chahiye.", "Flight ticket sabse sasti kahan milegi?"
    if (this.isTicketBookingQuery(lower)) {
      let transportMode: 'train' | 'bus' | 'flight' | 'metro' = 'train';
      if (/\b(?:flight|flights|hawai\s+jahaj|airline|indigo|air\s+india|skyscanner)\b/i.test(lower)) {
        transportMode = 'flight';
      } else if (/\b(?:bus|buses|redbus|abhibus|rsrtc|volvo)\b/i.test(lower)) {
        transportMode = 'bus';
      } else if (/\b(?:metro)\b/i.test(lower)) {
        transportMode = 'metro';
      }
      return {
        type: 'ticket_booking',
        confidence: 0.92,
        transportMode,
        explanation: 'User explicitly wants to book or compare transport tickets.',
      };
    }

    // 4. TRAVEL PLANNING & ROUTE DIRECTIONS
    // Examples: "Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?", "Jaipur se Sikar kaise jaun?", "train ka time batao"
    if (this.isTravelPlanningQuery(lower)) {
      const { source, dest } = this.extractRouteCities(lower);
      return {
        type: 'travel_planning',
        confidence: 0.92,
        sourceCity: source,
        destinationCity: dest,
        explanation: 'User is asking how to travel between places, route options, or economical transport.',
      };
    }

    // 5. WEATHER & LOCAL FORECAST
    // Examples: "Aaj mausam kaisa hai?", "Jaipur ka weather", "Barish hogi kya"
    if (this.isWeatherQuery(lower)) {
      return {
        type: 'weather',
        confidence: 0.95,
        explanation: 'User is asking for weather or climate forecast.',
      };
    }

    // 6. LOCAL PLACES, HOSPITALS & SERVICES
    // Examples: "Mujhe Jaipur mein achhe hospitals batao.", "Best restaurants in Jaipur", "Near me places"
    if (this.isLocalPlacesQuery(lower)) {
      return {
        type: 'local_places',
        confidence: 0.90,
        explanation: 'User is asking for local amenities, hospitals, or places.',
      };
    }

    // 7. GENUINE SHOPPING & PRODUCT PURCHASE REQUESTS
    // Examples:
    // - "Mujhe achhe earphones batao."
    // - "500 rupaye ke andar best shoes dikhao."
    // - "Mere Vivo phone ka cover kharidna hai."
    // - "Sabse sasta charger find karo."
    // - "Is product ka Amazon aur Flipkart link do."
    if (this.isShoppingQuery(lower)) {
      const budget = this.extractBudget(lower);
      const product = this.extractProductKeyword(lower);
      const category = this.detectProductCategory(lower);
      return {
        type: 'shopping',
        confidence: 0.94,
        subCategory: category,
        shoppingCategory: category,
        budget,
        productTarget: product,
        explanation: `User explicitly wants to buy, find, or compare ${category.replace('_', ' ')}.`,
      };
    }

    // 8. GENERAL KNOWLEDGE, EXPLANATIONS & ADVICE
    // Examples: "Rajasthan ki capital kya hai?", "Mujhe English kaise seekhni chahiye?", "Phone ki battery jaldi kyun khatam hoti hai?"
    if (this.isGeneralQAQuery(lower)) {
      return {
        type: 'general_qa',
        confidence: 0.88,
        explanation: 'User is asking a general knowledge, factual, educational, or advice question.',
      };
    }

    // 9. Default to normal conversation / assistant reasoning
    return {
      type: 'conversation',
      confidence: 0.75,
      explanation: 'General conversation or conversational assistant command.',
    };
  }

  /**
   * Detects explicit phone calling and telephony queries.
   * e.g., "Call 9887294423", "Papa ko call lagao", "9887294423 par call lagana hai", "dial 9887294423", "phone lagao"
   */
  public isPhoneCallQuery(lower: string, rawText?: string): boolean {
    const text = rawText || lower;
    // Check for phone number pattern (+91 or 10 digits starting with 6-9)
    const hasPhoneNumber = Boolean(this.extractPhoneNumber(text));

    // Explicit call verbs and keywords
    const hasCallVerb = /\b(?:call|phone|dial|milao|lagao|lagana|karo)\b/i.test(lower);
    const hasCallNoun = /\b(?:call|phone|dialer|telephony|calling)\b/i.test(lower);

    // "call 9887294423", "call lagao", "call karna hai", "phone lagao", "number milao"
    if (
      /\b(?:call\s*(?:karo|lagao|lagana|karna|kar|do|milao)|phone\s*(?:lagao|lagana|karo|milao|kar)|dial\s*(?:karo|kar|number|lagao))\b/i.test(
        lower
      )
    ) {
      return true;
    }

    // Number + call intent: "9887294423 par call...", "call 9887294423"
    if (hasPhoneNumber && (hasCallNoun || hasCallVerb)) {
      return true;
    }

    // "call [name]" e.g., "call papa", "call mom", "call rohit"
    if (/^\s*(?:call|dial)\s+[a-z0-9\+\s]{2,20}\s*$/i.test(lower)) {
      if (!/\b(?:call\s*(?:center|recording|history|logs|details))\b/i.test(lower)) {
        return true;
      }
    }

    // "[name/number] ko call lagao / lagana hai"
    if (/\b[a-z0-9\s]{2,20}\s*(?:ko|par|pe)\s*call\s*(?:lagao|lagana|karo|milao|karna)\b/i.test(lower)) {
      return true;
    }

    // "ek call lagana hai", "mujhe call karna hai", "kisi ko call karna hai"
    if (/\b(?:call\s*(?:lagana|karna|milana)\s*(?:hai|chahta|chahti))\b/i.test(lower)) {
      return true;
    }

    return false;
  }

  /**
   * Extracts valid 10-digit Indian mobile number (+91 optional) or general 10-digit number.
   */
  public extractPhoneNumber(text: string): string | null {
    if (!text) return null;
    const clean = text.trim();
    // Matches +91 9887294423, 9887294423, etc.
    const match = clean.match(/(?:\+?91[\s\-]?)?([6-9]\d{9})\b/);
    if (match) {
      return match[0].replace(/[\s\-]/g, '');
    }
    // Also check digits only
    const digitsOnly = clean.replace(/[^0-9]/g, '');
    if (digitsOnly.length === 10 && /^[6-9]/.test(digitsOnly)) {
      return digitsOnly;
    }
    if (digitsOnly.length === 12 && digitsOnly.startsWith('91') && /^[6-9]/.test(digitsOnly.slice(2))) {
      return '+' + digitsOnly;
    }
    return null;
  }

  /**
   * Detects packing checklists and travel advice questions.
   * e.g., "Sikar jaate waqt kya-kya lekar jaun?", "kya carry karun?", "packing list"
   * CRITICAL: Never matches calling, dialing, or non-travel queries.
   */
  public isPackingListQuery(lower: string): boolean {
    // 1. Calling commands or phone numbers MUST NEVER collide with packing
    if (this.isPhoneCallQuery(lower)) return false;
    if (/\b(?:call|phone|dial|milao|dialer|telephony)\b/i.test(lower)) return false;
    if (this.extractPhoneNumber(lower)) return false;

    // 2. Travel context requirement
    const hasTravelContext =
      /\b(?:safar|travel|trip|journey|tour|ghoomne|ghume|jaate|jate|jaane|jane|sikar|jaipur|delhi|mumbai|station|airport|flight|train|hotel|pahad|shimla|manali|goa)\b/i.test(
        lower
      );

    const hasPackingPhrase =
      /\b(?:kya\s*(?:kya)?\s*(?:lekar|le|saath|sath)\s*(?:jaun|jau|jayein|jayen|jana|rakhun|rakhu|carry))\b/i.test(
        lower
      ) ||
      /\b(?:kya\s*(?:kya)?\s*carry\s*(?:karein|kare|karna|karun))\b/i.test(lower) ||
      /\b(?:packing\s*list|pack\s*kya\s*karun|kya\s*pack\s*karein|kya\s*saman\s*(?:le|rakhe|rakhna))\b/i.test(
        lower
      ) ||
      /\b(?:saman\s*kya\s*le|cheezein\s*kya\s*le|sath\s*kya\s*rakhe)\b/i.test(lower);

    // Make sure it's not "ye saman kahan se kharidein"
    const isExplicitBuy = /\b(?:kharidna|kharidne|buy|shopping|order)\b/i.test(lower);

    if (/\b(?:packing\s*list|pack\s*kya|kya\s*pack)\b/i.test(lower)) {
      return !isExplicitBuy;
    }

    return hasPackingPhrase && hasTravelContext && !isExplicitBuy;
  }

  /**
   * Detects Jaipur Metro ticketing, fare, and feasibility inquiries (excludes other cities & music).
   */
  public isMetroQuery(lower: string): boolean {
    const hasOtherCityMetro =
      /\b(?:delhi|mumbai|bangalore|bengaluru|kolkata|hyderabad|chennai|lucknow|noida|pune|nagpur|ahmedabad|kochi|kanpur|agra|indore|bhopal|patna|surat)\b/i.test(
        lower
      );
    if (/\b(?:metro\s+shoes|metro\s+fashion|metro\s+brand|boomin|exodus|movie|song)\b/i.test(lower)) {
      return false;
    }
    if (/\b(?:jaipur\s+metro|jmrc|badi\s+chaupar|mansarovar\s+metro)\b/i.test(lower)) {
      return true;
    }
    return (
      /\b(?:metro|मेट्रो)\b/i.test(lower) &&
      /\b(?:ticket|fare|kiraya|token|smart\s*card|timing|route|station)\b/i.test(lower) &&
      !hasOtherCityMetro
    );
  }

  /**
   * Detects explicit ticket booking requests for train, bus, or flight.
   */
  public isTicketBookingQuery(lower: string): boolean {
    const hasTicketWord = /\b(?:ticket|tickets|टिकट|booking|book\s*karni|book\s*karo|book\s*karna)\b/i.test(
      lower
    );
    const hasTransportWord = /\b(?:train|trains|railway|irctc|bus|buses|flight|flights|airline|metro)\b/i.test(
      lower
    );

    // e.g. "Train ticket book karni hai", "Bus ticket chahiye", "Flight ticket sabse sasti kahan milegi"
    if (hasTicketWord && hasTransportWord) return true;
    if (/\b(?:train\s*ticket|bus\s*ticket|flight\s*ticket|metro\s*ticket)\b/i.test(lower)) return true;

    return false;
  }

  /**
   * Detects travel planning, route inquiries, and economical journey questions.
   * e.g., "Jaipur se Sikar kaise jaun?", "Jaipur se Sikar jaane ka sabse sasta tareeka kya hai?"
   */
  public isTravelPlanningQuery(lower: string): boolean {
    // If it's explicitly a packing query, it's not pure route planning
    if (this.isPackingListQuery(lower)) return false;

    // Pattern: "[City A] se [City B]"
    const hasOriginDest =
      /\b[a-z]{3,20}\s+se\s+[a-z]{3,20}\b/i.test(lower) ||
      /\bse\s+[a-z]{3,20}\s+(?:jaane|jane|kaise|jaun|jayein|travel)\b/i.test(lower);

    const hasTravelVerb =
      /\b(?:kaise\s*jaun|kaise\s*jayein|kaise\s*jaaye|kaise\s*jau|jaane\s*ka\s*tareeka|jane\s*ka\s*tareeka|jaane\s*ka\s*rasta|route\s*batao|distance\s*kitna|kitna\s*time\s*lagta|kitne\s*ghante|train\s*ka\s*time|bus\s*ka\s*time|timing|schedule)\b/i.test(
        lower
      ) ||
      /\b(?:sabse\s*sasta\s*(?:tareeka|tarika|option|sadhan|transport))\b/i.test(lower);

    if (hasOriginDest && (hasTravelVerb || lower.includes('train') || lower.includes('bus'))) {
      return true;
    }

    if (
      /\b(?:jaipur\s*se\s*sikar|delhi\s*se\s*jaipur|jaipur\s*se\s*delhi|sikar\s*se\s*jaipur)\b/i.test(
        lower
      )
    ) {
      return true;
    }

    if (
      /\b(?:jaane\s*ka\s*tareeka|jane\s*ka\s*tarika|route\s*map|travel\s*route)\b/i.test(lower) &&
      !/\b(?:kharidna|buy|shopping)\b/i.test(lower)
    ) {
      return true;
    }

    return false;
  }

  /**
   * Detects weather queries.
   */
  public isWeatherQuery(lower: string): boolean {
    return /\b(?:weather|mausam|मौसम|temperature|tamman|barish|baarish|rain|forecast|aaj\s*ka\s*mausam)\b/i.test(
      lower
    );
  }

  /**
   * Detects local places, hospitals, restaurants, and amenities.
   */
  public isLocalPlacesQuery(lower: string): boolean {
    return (
      /\b(?:hospitals?|हॉस्पिटल|doctor|clinic|dispensary|tourist\s*places?|ghoomne\s*ki\s*jagah|places\s*to\s*visit|restaurants?|cafe|hotels?\s*in|ashram|temple|mandir)\b/i.test(
        lower
      ) &&
      !/\b(?:hotel\s*ticket|hotel\s*booking\s*karni)\b/i.test(lower)
    );
  }

  /**
   * Detects genuine shopping requests.
   * MUST have clear product intent (earphones, shoes, cover, charger, clothes, watch, etc.)
   * combined with buy/find/recommend/shop verbs or price budget.
   */
  public isShoppingQuery(lower: string): boolean {
    // Explicit exclusions: packing list, travel questions, route directions, weather, general battery explanations
    if (this.isPackingListQuery(lower)) return false;
    if (this.isMetroQuery(lower)) return false;
    if (this.isTravelPlanningQuery(lower)) return false;
    if (this.isWeatherQuery(lower)) return false;

    // Tech troubleshooting / health benefits / how-to queries are NEVER shopping!
    if (
      /\b(?:kyun|kyu|kaise\s*(?:bache|thik|theek|sahi|hataye|clear|banaye)|problem|issue|drain|heat|heating|garam|hang|slow|lag|storage|repair|reset|update|settings|fayde|nuksan|benefits|side\s*effects|kharab)\b/i.test(
        lower
      ) &&
      !/\b(?:kharidna|buy|price|under\s*\d+|rs|rupaye|rate|amazon|flipkart|meesho|myntra)\b/i.test(lower)
    ) {
      return false;
    }

    // Explicit shopping request words
    const hasShoppingVerb =
      /\b(?:kharidna|kharidne|kharidu|buy|purchase|shop|shopping|order\s*karna|order\s*karein|order|dikhayein|dikhao|batao|chahiye|find\s*karo|suggest\s*karo|recommend|compare\s*karo|mangwana|mangao|mangwao)\b/i.test(
        lower
      ) ||
      /\b(?:amazon|flipkart|myntra|meesho|croma|blinkit|zepto|instamart|bigbasket|jiomart|vijay\s*sales)\s*(?:link|par|pe|se)?\b/i.test(
        lower
      );

    // Concrete physical product indicators (Electronics, Groceries, Vegetables, Medicines, Furnishings, Kitchen)
    const hasPhysicalProduct =
      /\b(?:tamatar|tomato|tomatoes|aaloo|aloo|potato|potatoes|pyaaz|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|phal|seb|apple|kela|banana|milk|doodh|dahi|paneer|butter|bread|atta|dal|chawal|rice|sugar|cheeni|chai|tea|coffee|oil|tel|ghee|biscuit|biscuits|maggi|noodles|chips|namkeen|grocery|groceries|kirana|rashan|bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtains?|parde|parda|blankets?|kambal|quilt|dohar|pillows?|takia|towel|towels|gamchha|mattress|medicine|medicines|dawa|dawai|dawayi|tablet|tablets|syrup|capsule|paracetamol|dolo|dolo\s*650|cetirizine|vitamin|bp\s*monitor|sugar\s*machine|glucometer|mixer\s*grinder|mixer|grinder|blender|cooker|pressure\s*cooker|induction|gas\s*stove|chulha|cookware|non-?stick|pan|kadai|kadhai|tawa|water\s*bottle|flask|thermos|chimney|kettle|earphones?|headphones?|earbuds?|tws|airpods?|shoes?|sneakers?|slippers?|socks?|sock|moje|charger|cables?|adapter|cover|case|glass|tempered\s*glass|phone|mobile|smartphone|vivo|samsung|realme|oppo|apple|iphone|poco|iqoo|motorola|laptop|watch|smartwatch|ghadi|ghari|t-?shirts?|shirts?|jeans|pants|kurta|hoodie|jacket|bag|backpack|power\s*bank|trimmer|speaker|tv|tablet|ac|cooler|fan|clothes|kapde|chashma|sunglasses|eyewear|perfume|cab|taxi|auto|product|cheez|chiz|saman|item)\b/i.test(
        lower
      ) ||
      /\b(?:टमाटर|आलू|प्याज|सब्जी|किराना|राशन|ईयरफ़ोन|इयरफोन|जूते|कवर|चार्जर|कपड़े|लैपटॉप|मोबाइल|घड़ी|शर्ट|टीशर्ट|मोज़े|बेडशीट|चादर|पर्दे|कंबल|तकिया|मिक्सर|कुकर|चूल्हा|बर्तन|दवाई|दवा)\b/i.test(
        lower
      );

    const hasBudgetOrPriceFilter =
      /\b(?:\d{1,6}\s*(?:rupaye|rs|inr|hazar|k|kg|kilo|gram)?\s*(?:ke\s*andar|under|below|tak|ka|ki|ke))\b/i.test(
        lower
      ) ||
      /\b(?:sabse\s*sasta|sabse\s*sasti|cheapest|best\s*budget|sasta\s*wala|sasti\s*wali|sasta|sasti|low\s*price|kam\s*price)\b/i.test(
        lower
      );

    // Case A: Explicit shopping verb + physical product (e.g., "Buy 2 kg tomatoes online", "Mujhe achhe earphones batao")
    if (hasPhysicalProduct && hasShoppingVerb) {
      return true;
    }

    // Case B: Budget/Quantity + physical product (e.g., "500 rupaye ke andar best shoes dikhao", "2 kg tomatoes online")
    if (hasPhysicalProduct && hasBudgetOrPriceFilter) {
      return true;
    }

    // Case C: Store mention + product (e.g., "Blinkit par tomato price", "Is product ka Amazon aur Flipkart link do")
    if (
      /\b(?:amazon|flipkart|myntra|meesho|blinkit|zepto|instamart|bigbasket|jiomart|croma|vijay\s*sales)\b/i.test(
        lower
      ) &&
      (hasPhysicalProduct || /\b(?:product|item|saman|link|online|price|rate)\b/i.test(lower))
    ) {
      return true;
    }

    // Case D: Product + Price/Search/Comparison inquiry (e.g., "tomato price", "shoes search karo", "watch price", "cheapest bedsheet")
    if (
      hasPhysicalProduct &&
      /\b(?:price|rate|cost|rupaye|kitne|kitna|search|dhoondo|compare|kahan\s*milega|sasta|sasti|cheapest|online|best)\b/i.test(
        lower
      )
    ) {
      return true;
    }

    // Case E: General query about comparing prices / finding cheapest product across online stores
    if (
      /\b(?:price|sasta|sasti|cheapest|kharid|online\s*order)\b/i.test(lower) &&
      /\b(?:online|store|platform|flipkart|amazon|meesho|myntra|blinkit|zepto|bigbasket|market)\b/i.test(
        lower
      )
    ) {
      return true;
    }

    return false;
  }

  /**
   * Detects general knowledge, facts, learning, and educational queries.
   * e.g., "Rajasthan ki capital kya hai?", "Mujhe English kaise seekhni chahiye?", "Phone ki battery jaldi kyun khatam hoti hai?"
   */
  public isGeneralQAQuery(lower: string): boolean {
    if (this.isShoppingQuery(lower)) return false;
    if (this.isPackingListQuery(lower)) return false;
    if (this.isMetroQuery(lower)) return false;
    if (this.isTravelPlanningQuery(lower)) return false;
    if (this.isTicketBookingQuery(lower)) return false;
    if (this.isWeatherQuery(lower)) return false;
    if (this.isLocalPlacesQuery(lower)) return false;

    return (
      /\b(?:capital|rajdhani|राजधानी|kaun\s*hai|who\s*is|what\s*is|kya\s*hai|kyun\s*hai|kyun\s*hota|kaise\s*seekhe|kaise\s*seekhun|how\s*to\s*learn|battery\s*jaldi|english\s*kaise|tips|meaning|full\s*form|formula|history|difference)\b/i.test(
        lower
      ) ||
      lower.endsWith('?') ||
      lower.includes('kya hai') ||
      lower.includes('kyun') ||
      lower.includes('kaise')
    );
  }

  // --- Helper extraction methods ---

  private extractDestination(lower: string): string | undefined {
    const match = lower.match(/\b([a-z]{3,15})\s*(?:jaate|jate|jaane|jane|trip|safari)\b/i);
    if (match && match[1]) {
      const city = match[1];
      if (!['kya', 'lekar', 'kaise', 'waqt', 'aur'].includes(city)) {
        return city.charAt(0).toUpperCase() + city.slice(1);
      }
    }
    return undefined;
  }

  private extractRouteCities(lower: string): { source?: string; dest?: string } {
    const match = lower.match(/\b([a-z]{3,15})\s+se\s+([a-z]{3,15})\b/i);
    if (match && match[1] && match[2]) {
      return {
        source: match[1].charAt(0).toUpperCase() + match[1].slice(1),
        dest: match[2].charAt(0).toUpperCase() + match[2].slice(1),
      };
    }
    return {};
  }

  private extractBudget(lower: string): number | undefined {
    const match = lower.match(/(\d{2,6})\s*(?:rupaye|rs|inr|k)?\s*(?:ke\s*andar|under|below|tak)/i);
    if (match && match[1]) {
      return parseInt(match[1], 10);
    }
    return undefined;
  }

  /**
   * Detects precise product subcategory for dedicated routing and research prompts.
   */
  public detectProductCategory(lower: string): ShoppingSubCategory {
    // 1. Vegetables, Fruits & Groceries
    if (
      /\b(?:tamatar|tomato|tomatoes|aaloo|aloo|potato|potatoes|pyaaz|pyaz|onion|onions|sabzi|sabji|vegetables?|fruits?|phal|seb|kela|banana|milk|doodh|dahi|paneer|butter|bread|atta|dal|chawal|rice|sugar|cheeni|chai|tea|coffee|oil|tel|ghee|biscuit|biscuits|maggi|noodles|chips|namkeen|grocery|groceries|kirana|rashan|blinkit|zepto|instamart|bigbasket|jiomart)\b/i.test(
        lower
      )
    ) {
      return 'grocery_vegetables';
    }

    // 2. Medicines & Healthcare
    if (
      /\b(?:medicine|medicines|dawa|dawai|dawayi|tablet|tablets|syrup|capsule|capsules|paracetamol|dolo|dolo\s*650|cetirizine|azithromycin|crocin|aspirin|cough\s*syrup|bandaid|ointment|ors|vitamin|vitamins|calcium|protein|bp\s*monitor|blood\s*pressure|sugar\s*machine|glucometer|thermometer|tata\s*1mg|1mg|pharmeasy|apollo\s*pharmacy|netmeds)\b/i.test(
        lower
      )
    ) {
      return 'medicines_healthcare';
    }

    // 3. Bedsheets, Blankets & Home Furnishings
    if (
      /\b(?:bedsheet|bedsheets|bed\s*sheet|chadar|chaadar|curtain|curtains|parde|parda|blanket|blankets|kambal|quilt|rajai|dohar|pillow|pillows|takia|towel|towels|gamchha|mattress|gadda|cushion|cushions|bedding|sofa\s*cover)\b/i.test(
        lower
      )
    ) {
      return 'bedsheets_home';
    }

    // 4. Kitchen Appliances & Cookware
    if (
      /\b(?:mixer|grinder|mixer\s*grinder|blender|cooker|pressure\s*cooker|induction|gas\s*stove|stove|chulha|cookware|non-?stick|pan|kadai|kadhai|tawa|chimney|kettle|electric\s*kettle|water\s*bottle|flask|thermos|microwave|oven|air\s*fryer|toaster|juicer)\b/i.test(
        lower
      )
    ) {
      return 'kitchen_appliances';
    }

    // 5. Smartphones & Electronics
    if (
      /\b(?:phone|mobile|smartphone|iphone|iqoo|iqoo\s*15|samsung|galaxy|s24|vivo|realme|oppo|oneplus|poco|motorola|redmi|xiaomi|laptop|pc|computer|monitor|tablet|ipad|smartwatch|watch|ghadi|earphones?|headphones?|earbuds?|tws|airpods?|charger|adapter|cable|cables?|power\s*bank|tv|television|smart\s*tv|speaker|soundbar|bluetooth\s*speaker|camera|drone|croma|vijay\s*sales|reliance\s*digital)\b/i.test(
        lower
      )
    ) {
      return 'smartphones_electronics';
    }

    // 6. Clothing, Footwear & Fashion Accessories
    if (
      /\b(?:shoes?|sneakers?|slippers?|chappal|sandals?|socks?|sock|moje|t-?shirts?|shirts?|jeans|pants|trousers|kurta|kurtis?|saree|dress|suit|hoodie|jacket|blazer|shorts|trackpants|innerwear|undergarments|belt|wallet|perfume|deo|sunglasses|chashma|eyewear|bag|backpack|handbag|suitcase|trolley)\b/i.test(
        lower
      )
    ) {
      return 'clothing_accessories';
    }

    // 7. Furniture & Household
    if (
      /\b(?:furniture|sofa|table|chair|almirah|wardrobe|bed|desk|bookshelf|cabinet|mirror|clock|wall\s*clock)\b/i.test(
        lower
      )
    ) {
      return 'furniture_household';
    }

    return 'general_shopping';
  }

  private extractProductKeyword(lower: string): string | undefined {
    const products = [
      'tomatoes',
      'tomato',
      'tamatar',
      'potatoes',
      'potato',
      'aloo',
      'onions',
      'onion',
      'pyaaz',
      'bedsheet',
      'chadar',
      'blanket',
      'kambal',
      'curtains',
      'dolo 650',
      'dolo',
      'paracetamol',
      'cetirizine',
      'medicine',
      'iqoo 15',
      'iqoo',
      'samsung galaxy s24',
      'galaxy s24',
      's24',
      'iphone',
      'mixer grinder',
      'cooker',
      'gas stove',
      'induction',
      'earphones',
      'headphones',
      'earbuds',
      'shoes',
      'sneakers',
      'charger',
      'cover',
      'tempered glass',
      't-shirt',
      'laptop',
      'watch',
      'smartwatch',
      'power bank',
      'phone',
    ];
    for (const p of products) {
      if (lower.includes(p)) return p;
    }
    return undefined;
  }
}

export const intentClassifier = new IntentClassifier();
