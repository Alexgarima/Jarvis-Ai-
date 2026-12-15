import {
  BirthDetailsInput,
  calculateVedicKundli,
  CityGeoEntry,
  findCityCoordinates,
  INDIAN_AND_WORLD_CITIES,
  KundliChartResult,
} from '../utils/vedicAstrology';
import {
  classifyApiFailure,
  getApiEndpointCandidates,
  isRelativeEndpointAuthoritativeResponse,
  nativeHttpRequestViaBridge,
} from '../utils/apiOrigin';

export interface SavedKundliProfile extends BirthDetailsInput {
  id: string;
  createdAt: number;
  updatedAt: number;
}

export interface AstrologyPredictionResponse {
  ok: boolean;
  source: 'gemini_jyotish' | 'deterministic_offline';
  headline: string;
  spokenSummary: string;
  currentDashaAnalysis: string;
  nearFuture6To24Months: string;
  longTerm5YearRoadmap: string;
  careerAndFinance: string;
  marriageAndRelationships: string;
  healthAndMentalPeace: string;
  remediesAndUpay: string[];
  luckyHighlights: {
    luckyNumbers: string;
    luckyColors: string;
    favorableDays: string;
    rulingDeity: string;
  };
  disclaimer: string;
  fullMarkdown: string;
  errorNotice?: string;
}

const PROFILES_STORAGE_KEY = 'jarvis_kundli_profiles_v1';
const ACTIVE_PROFILE_STORAGE_KEY = 'jarvis_kundli_active_profile_v1';

class AstrologyManager {
  public loadProfiles(): SavedKundliProfile[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (p) => p && typeof p.birthDate === 'string' && typeof p.name === 'string'
      );
    } catch {
      return [];
    }
  }

  public saveProfile(input: BirthDetailsInput): SavedKundliProfile {
    const existing = this.loadProfiles();
    const now = Date.now();
    const id =
      input.id ||
      `kundli_${now}_${Math.random().toString(36).slice(2, 7)}`;

    const record: SavedKundliProfile = {
      ...input,
      id,
      name: String(input.name || 'Jatak').trim() || 'Jatak',
      birthDate: input.birthDate,
      birthTime: input.birthTime || '12:00',
      timeUnknown: Boolean(input.timeUnknown),
      placeName: String(input.placeName || 'New Delhi').trim() || 'New Delhi',
      latitude: Number.isFinite(input.latitude) ? input.latitude : 28.6139,
      longitude: Number.isFinite(input.longitude) ? input.longitude : 77.209,
      timezoneOffsetHours: Number.isFinite(input.timezoneOffsetHours)
        ? input.timezoneOffsetHours
        : 5.5,
      createdAt:
        existing.find((p) => p.id === id)?.createdAt || now,
      updatedAt: now,
    };

    const next = [record, ...existing.filter((p) => p.id !== id)].slice(0, 20);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(next));
        localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, id);
      } catch {}
    }
    return record;
  }

  public deleteProfile(id: string): SavedKundliProfile[] {
    const next = this.loadProfiles().filter((p) => p.id !== id);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(next));
        const activeId = localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
        if (activeId === id) {
          if (next[0]?.id) {
            localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, next[0].id);
          } else {
            localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
          }
        }
      } catch {}
    }
    return next;
  }

  public getActiveProfile(): SavedKundliProfile | null {
    const profiles = this.loadProfiles();
    if (profiles.length === 0) return null;
    if (typeof window !== 'undefined') {
      try {
        const activeId = localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
        if (activeId) {
          const match = profiles.find((p) => p.id === activeId);
          if (match) return match;
        }
      } catch {}
    }
    return profiles[0];
  }

  public setActiveProfileId(id: string) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, id);
      } catch {}
    }
  }

  public computeKundli(birth: BirthDetailsInput, nowDate: Date = new Date()): KundliChartResult {
    return calculateVedicKundli(birth, nowDate);
  }

  public async searchBirthPlaces(query: string): Promise<CityGeoEntry[]> {
    const clean = String(query || '').trim();
    if (!clean) return INDIAN_AND_WORLD_CITIES.slice(0, 12);

    const lower = clean.toLowerCase();
    const localMatches = INDIAN_AND_WORLD_CITIES.filter(
      (c) =>
        c.name.toLowerCase().includes(lower) ||
        c.state.toLowerCase().includes(lower) ||
        c.country.toLowerCase().includes(lower)
    );

    if (
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      return localMatches;
    }

    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4500);
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        clean
      )}&count=6&language=en&format=json`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(t);
      if (!res.ok) return localMatches;
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      const mapped: CityGeoEntry[] = results
        .filter((r: any) => Number.isFinite(r?.latitude) && Number.isFinite(r?.longitude))
        .map((r: any) => {
          const country = String(r.country || 'India');
          // Approximate timezone from country or longitude
          let tz = Math.round((Number(r.longitude) / 15) * 2) / 2;
          if (/india/i.test(country)) tz = 5.5;
          else if (/nepal/i.test(country)) tz = 5.75;
          return {
            name: String(r.name || clean),
            state: String(r.admin1 || ''),
            country,
            latitude: Number(Number(r.latitude).toFixed(4)),
            longitude: Number(Number(r.longitude).toFixed(4)),
            timezoneOffsetHours: tz,
          };
        });

      const seen = new Set<string>();
      const merged: CityGeoEntry[] = [];
      for (const item of [...localMatches, ...mapped]) {
        const key = `${item.name.toLowerCase()}|${item.state.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
      return merged.slice(0, 10);
    } catch {
      return localMatches;
    }
  }

  /**
   * Parses inline birth info if spoken/typed (e.g., "15 August 1998 subah 6:30 baje Jaipur").
   */
  public parseInlineBirthDetails(rawText: string, defaultName: string = 'Boss'): Partial<BirthDetailsInput> | null {
    const text = String(rawText || '').trim();
    if (!text) return null;

    let birthDate: string | undefined;
    const months: Record<string, string> = {
      jan: '01', january: '01', janwari: '01',
      feb: '02', february: '02', farwari: '02',
      mar: '03', march: '03',
      apr: '04', april: '04',
      may: '05',
      jun: '06', june: '06',
      jul: '07', july: '07',
      aug: '08', august: '08',
      sep: '09', sept: '09', september: '09',
      oct: '10', october: '10',
      nov: '11', november: '11',
      dec: '12', december: '12',
    };

    const isoMatch = text.match(/\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b/);
    const dmyNumMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)\d{2})\b/);
    const dmyWordMatch = text.match(
      /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+((?:19|20)\d{2})\b/i
    );

    let textWithoutDate = text;
    if (isoMatch) {
      birthDate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
      textWithoutDate = textWithoutDate.replace(isoMatch[0], ' ');
    } else if (dmyNumMatch) {
      birthDate = `${dmyNumMatch[3]}-${dmyNumMatch[2].padStart(2, '0')}-${dmyNumMatch[1].padStart(2, '0')}`;
      textWithoutDate = textWithoutDate.replace(dmyNumMatch[0], ' ');
    } else if (dmyWordMatch) {
      const m = months[dmyWordMatch[2].toLowerCase()];
      if (m) {
        birthDate = `${dmyWordMatch[3]}-${m}-${dmyWordMatch[1].padStart(2, '0')}`;
        textWithoutDate = textWithoutDate.replace(dmyWordMatch[0], ' ');
      }
    }

    let birthTime: string | undefined;
    const explicitTimeMatch =
      textWithoutDate.match(/\b(\d{1,2}):(\d{2})\s*(am|pm|baje)?\b/i) ||
      textWithoutDate.match(/\b(\d{1,2})\s*(am|pm|baje)\b/i) ||
      textWithoutDate.match(/\b(?:subah|morning|shaam|sham|evening|raat|night)\s+(\d{1,2})(?::(\d{2}))?\b/i);
    const hasMorningEvening = /\b(?:subah|morning|am)\b/i.test(textWithoutDate)
      ? 'am'
      : /\b(?:shaam|sham|evening|raat|night|pm)\b/i.test(textWithoutDate)
      ? 'pm'
      : '';
    if (explicitTimeMatch) {
      const hasColon = textWithoutDate.includes(':');
      const candidateH = Number(explicitTimeMatch[1]);
      const candidateM = explicitTimeMatch[2] && /^\d{2}$/.test(explicitTimeMatch[2]) ? Number(explicitTimeMatch[2]) : 0;
      const merGroup =
        explicitTimeMatch[3] ||
        (explicitTimeMatch[2] && /^(?:am|pm|baje)$/i.test(explicitTimeMatch[2]) ? explicitTimeMatch[2] : '') ||
        hasMorningEvening;
      if (candidateH <= 23 && candidateM <= 59 && (hasColon || merGroup)) {
        let h = candidateH;
        const mer = String(merGroup || '').toLowerCase();
        if (mer === 'pm' && h < 12) h += 12;
        if (mer === 'am' && h === 12) h = 0;
        birthTime = `${String(h).padStart(2, '0')}:${String(candidateM).padStart(2, '0')}`;
      }
    }

    let matchedCity: CityGeoEntry | null = null;
    for (const city of INDIAN_AND_WORLD_CITIES) {
      const re = new RegExp(`\\b${city.name.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (re.test(text)) {
        matchedCity = city;
        break;
      }
    }
    if (!matchedCity && /\bdelhi\b/i.test(text)) {
      matchedCity = findCityCoordinates('New Delhi');
    }

    if (!birthDate && !birthTime && !matchedCity) return null;
    return {
      name: defaultName,
      ...(birthDate ? { birthDate } : {}),
      ...(birthTime ? { birthTime } : {}),
      ...(matchedCity
        ? {
            placeName: `${matchedCity.name}, ${matchedCity.state}`,
            latitude: matchedCity.latitude,
            longitude: matchedCity.longitude,
            timezoneOffsetHours: matchedCity.timezoneOffsetHours,
          }
        : {}),
    };
  }

  public buildCompactChartPayload(chart: KundliChartResult) {
    return {
      birth: {
        name: chart.birth.name,
        gender: chart.birth.gender || 'unspecified',
        birthDate: chart.birth.birthDate,
        birthTime: chart.birth.timeUnknown ? 'unknown (Chandra Kundli)' : chart.birth.birthTime,
        placeName: chart.birth.placeName,
        latitude: chart.birth.latitude,
        longitude: chart.birth.longitude,
      },
      ayanamshaDeg: chart.ayanamshaDeg,
      lagna: `${chart.lagna.rashiHindi} (${chart.lagna.formattedDegree})`,
      moonRashi: chart.moonSign.hindi,
      sunRashi: chart.sunSign.hindi,
      birthNakshatra: `${chart.birthNakshatra.name} (${chart.birthNakshatra.hindi}) · Pada ${chart.birthNakshatra.pada} · Lord: ${chart.birthNakshatra.lord}`,
      planets: chart.planets.map((p) => ({
        planet: `${p.key} (${p.nameHindi})`,
        rashi: p.rashiHindi,
        degree: p.formattedDegree,
        house: p.house,
        nakshatra: `${p.nakshatra.name} P${p.nakshatra.pada}`,
        retrograde: p.isRetrograde,
        combust: p.isCombust,
        dignity: p.dignity,
      })),
      yogasAndDoshas: chart.yogasAndDoshas.map((y) => ({
        name: y.name,
        present: y.present,
        summary: y.summaryHi,
      })),
      sadeSati: chart.sadeSati,
      currentMahadasha: chart.currentMahadasha
        ? {
            lord: `${chart.currentMahadasha.lord} (${chart.currentMahadasha.lordHindi})`,
            startIso: chart.currentMahadasha.startIso,
            endIso: chart.currentMahadasha.endIso,
          }
        : null,
      currentAntardasha: chart.currentAntardasha
        ? {
            lord: `${chart.currentAntardasha.lord} (${chart.currentAntardasha.lordHindi})`,
            startIso: chart.currentAntardasha.startIso,
            endIso: chart.currentAntardasha.endIso,
          }
        : null,
      upcomingAntardashas: chart.upcomingAntardashas.map((u) => ({
        period: `${u.mahadashaLord}-${u.antardasha.lord}`,
        startIso: u.antardasha.startIso,
        endIso: u.antardasha.endIso,
      })),
      gocharToday: chart.gocharToday.slice(0, 6).map((g) => ({
        planet: g.key,
        rashi: g.rashiHindi,
        houseFromMoon: g.houseFromMoon,
        houseFromLagna: g.houseFromLagna,
        retrograde: g.isRetrograde,
      })),
    };
  }

  public buildDeterministicOfflineReading(
    chart: KundliChartResult,
    question: string = '',
    errorNotice?: string
  ): AstrologyPredictionResponse {
    const md = chart.currentMahadasha;
    const ad = chart.currentAntardasha;
    const activeYogas = chart.yogasAndDoshas.filter((y) => y.present);
    const benefics = activeYogas.filter((y) => y.category === 'yoga').map((y) => y.name);
    const doshas = activeYogas.filter((y) => y.category === 'dosha').map((y) => y.name);
    const jupGochar = chart.gocharToday.find((g) => g.key === 'Jupiter');
    const satGochar = chart.gocharToday.find((g) => g.key === 'Saturn');

    const mdNature: Record<string, string> = {
      Sun: 'Atmavishwas, leadership, sarkari/prashasnik kaam aur pad-pratishtha badhane wali dasha.',
      Moon: 'Man, ghar-parivar, yatra, creativity aur emotional stability par focus rakhne wali dasha.',
      Mars: 'Urja, sahas, property/zameen, technical kaam aur tej decisions ka samay — krodh par control zaroori.',
      Mercury: 'Padhai, vyapar, communication, coding/analytics aur naye contacts se labh ki dasha.',
      Jupiter: 'Gyan, dhan, santan, bhagya aur shubh karyon (shadi/promotion) mein vriddhi ki dasha.',
      Venus: 'Sukh-suvidha, love/marriage, kala, vahan aur aarthik samriddhi dene wali dasha.',
      Saturn: 'Kadi mehnat ke baad sthayi safalta, karma ka phal aur discipline sikhane wali dasha.',
      Rahu: 'Tez badlav, videsh/online growth, achanak opportunities aur ambition badhane wali dasha — jaldbazi se bachein.',
      Ketu: 'Adhyatm, deep research, andaruni badlav aur purane karmon ke samapan ka samay.',
    };

    const currentDashaAnalysis = md && ad
      ? `Aapki abhi **${md.lord} (${md.lordHindi}) Mahadasha** (${md.startIso} se ${md.endIso}) aur **${ad.lord} (${ad.lordHindi}) Antardasha** (${ad.startIso} se ${ad.endIso}) chal rahi hai. ${
          mdNature[md.lord] || ''
        } ${ad.lord} Antardasha mein ${mdNature[ad.lord] || 'parinam mehnat ke anuroop milenge.'}`
      : 'Birth Nakshatra aur dasha chakra ganit se taiyar hai.';

    const nextAd = chart.upcomingAntardashas[1];
    const nearFuture6To24Months = nextAd
      ? `Abhi se ${ad?.endIso || ''} tak ${ad?.lord} Antardasha ka prabhav rahega, uske baad **${nextAd.mahadashaLord}-${nextAd.antardasha.lord}** (${nextAd.antardasha.startIso} se ${nextAd.antardasha.endIso}) shuru hogi. Gochar mein ${
          jupGochar ? `Guru ${jupGochar.rashiHindi} (Chandra se ${jupGochar.houseFromMoon}th)` : 'Guru'
        } aur ${satGochar ? `Shani ${satGochar.rashiHindi}` : 'Shani'} aapke decisions aur career direction ko shape karenge.`
      : 'Aane wale 1–2 saal mein Dasha parivartan ke saath career aur personal life mein naye avsar banenge.';

    const longTerm5YearRoadmap = `Agle 5 saalon mein ${
      md ? `${md.lord} Mahadasha` : 'active Dasha'
    } aur aane wali Antardashayein (${chart.upcomingAntardashas
      .slice(0, 4)
      .map((u) => `${u.antardasha.lord} (${u.antardasha.startIso.slice(0, 4)})`)
      .join(' → ')}) aapke jeevan ke bade milestones — career stability, aarthik mazbooti aur parivarik zimmedariyon — ko aage badhayengi.`;

    const tenthHousePlanets = chart.planets.filter((p) => p.house === 10).map((p) => p.nameHindi);
    const seventhHousePlanets = chart.planets.filter((p) => p.house === 7).map((p) => p.nameHindi);

    const careerAndFinance = `Lagna **${chart.lagna.rashiHindi}** aur 10th bhav (Karma) ${
      tenthHousePlanets.length > 0 ? `mein ${tenthHousePlanets.join(', ')} hone` : 'ki sthiti'
    } se aap mein leadership aur skill ke dam par aage badhne ki kshamta hai. ${
      benefics.length > 0 ? `${benefics.join(' & ')} aarthik aur samajik sthiti ko sahara deta hai.` : ''
    }`;

    const marriageAndRelationships = `7th bhav (Vivah/Partnership) ${
      seventhHousePlanets.length > 0 ? `mein ${seventhHousePlanets.join(', ')}` : ''
    } aur Chandra Rashi **${chart.moonSign.hindi}** rishton mein samajhdari mangte hain. ${
      doshas.includes('Manglik / Kuja Dosha')
        ? 'Kundli mein Manglik prabhav hai — shadi se pehle kundli milan aur shanti upay karna uttam rahega.'
        : 'Manglik Dosha nahi hai; Shukra/Guru ki dasha ya gochar mein shubh rishte aur parivarik sukh badhta hai.'
    }`;

    const healthAndMentalPeace = `${chart.sadeSati.summaryHi} Lagna aur Chandra ki sthiti ke hisab se neend, routine aur stress management par dhyan rakhna sabse laabhdayak rahega.`;

    const remediesAndUpay = [
      md ? `${md.lord} (${md.lordHindi}) Mahadasha ki shanti ke liye unke mantra jaap aur sakaratmak karm karein.` : 'Roz subah Surya ko jal arpit karein.',
      chart.sadeSati.active
        ? 'Shanivar ko Hanuman Chalisa aur Shani mantra / tel daan karein.'
        : 'Budhwar ko Ganesh ji ya Guruwar ko Vishnu sahasranama / peeli vastu ka daan shubh rahega.',
      'Pratidina 10 minute dhyan (meditation) aur mata-pita/badon ka ashirwad lein.',
    ];

    const headline = `${chart.birth.name} — ${chart.lagna.rashiHindi} Lagna · ${chart.moonSign.hindi} Rashi`;
    const spokenSummary = `${chart.birth.name} ji, aapki accurate Vedic Kundli ke hisab se aapka Lagna ${chart.lagna.rashiName}, Chandra Rashi ${chart.moonSign.english} aur Janam Nakshatra ${chart.birthNakshatra.name} Pada ${chart.birthNakshatra.pada} hai. Abhi ${md?.lord || ''} Mahadasha mein ${ad?.lord || ''} Antardasha chal rahi hai.${
      errorNotice ? ' (Offline/ganit summary)' : ''
    }`;

    const fullMarkdown = [
      `### 🔮 ${headline}`,
      question ? `> **Prashna:** ${question}` : '',
      errorNotice ? `> *Note: ${errorNotice}*` : '',
      `- **Janam Nakshatra:** ${chart.birthNakshatra.name} (${chart.birthNakshatra.hindi}), Pada ${chart.birthNakshatra.pada}`,
      `- **Active Yogas / Doshas:** ${activeYogas.length ? activeYogas.map((y) => y.name).join(', ') : 'Balanced Chart'}`,
      ``,
      `#### ⏳ Abhi kya chal raha hai (Current Dasha)`,
      currentDashaAnalysis,
      ``,
      `#### 🔭 Aage 6 Mahine se 2 Saal`,
      nearFuture6To24Months,
      ``,
      `#### 🗺️ Aane Wale 5 Saal ka Roadmap`,
      longTerm5YearRoadmap,
      ``,
      `#### 💼 Career & Paisa`,
      careerAndFinance,
      ``,
      `#### 💍 Shadi & Relationships`,
      marriageAndRelationships,
      ``,
      `#### 🌿 Health & Manasik Shanti`,
      healthAndMentalPeace,
      ``,
      `#### 🪔 Saral Vedic Upay`,
      ...remediesAndUpay.map((r) => `- ${r}`),
    ]
      .filter(Boolean)
      .join('\n');

    return {
      ok: true,
      source: 'deterministic_offline',
      headline,
      spokenSummary,
      currentDashaAnalysis,
      nearFuture6To24Months,
      longTerm5YearRoadmap,
      careerAndFinance,
      marriageAndRelationships,
      healthAndMentalPeace,
      remediesAndUpay,
      luckyHighlights: {
        luckyNumbers: '1, 3, 5, 9',
        luckyColors: 'Saffron, White, Emerald Green',
        favorableDays: 'Thursday, Monday, Wednesday',
        rulingDeity: md?.lord === 'Saturn' || chart.sadeSati.active ? 'Shri Hanuman Ji / Shiva Ji' : 'Shri Ganesh Ji & Vishnu Ji',
      },
      disclaimer:
        'Yeh reading pure Lahiri Vedic ganit par adharit hai. Karm, parishram aur vivek sabse bade nirmata hote hain.',
      fullMarkdown,
      ...(errorNotice ? { errorNotice } : {}),
    };
  }

  public async getAiPrediction(
    chart: KundliChartResult,
    question: string = ''
  ): Promise<AstrologyPredictionResponse> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this.buildDeterministicOfflineReading(
        chart,
        question,
        'Internet offline hone ke karan local Vedic ganit summary dikhayi gayi hai.'
      );
    }

    const payload = {
      chart: this.buildCompactChartPayload(chart),
      question: question.trim() || 'Aage mere jeevan mein career, paisa, shadi, health aur aane wale saalon mein kya hoga?',
    };

    const candidates = getApiEndpointCandidates('/api/jarvis/astrology/predict');
    let lastErrorNotice = '';

    for (const url of candidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 28_000);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const contentType = res.headers.get('content-type') || '';
        const text = await res.text();
        let data: any = null;
        try {
          data = contentType.includes('application/json') || text.trim().startsWith('{')
            ? JSON.parse(text)
            : null;
        } catch {}

        if (res.ok && data?.ok) {
          return {
            ok: true,
            source: 'gemini_jyotish',
            headline: data.headline || `${chart.birth.name} — Vedic Prediction`,
            spokenSummary: data.spokenSummary || '',
            currentDashaAnalysis: data.currentDashaAnalysis || '',
            nearFuture6To24Months: data.nearFuture6To24Months || '',
            longTerm5YearRoadmap: data.longTerm5YearRoadmap || '',
            careerAndFinance: data.careerAndFinance || '',
            marriageAndRelationships: data.marriageAndRelationships || '',
            healthAndMentalPeace: data.healthAndMentalPeace || '',
            remediesAndUpay: Array.isArray(data.remediesAndUpay) ? data.remediesAndUpay : [],
            luckyHighlights: data.luckyHighlights || {
              luckyNumbers: '3, 9',
              luckyColors: 'Gold, White',
              favorableDays: 'Thursday, Monday',
              rulingDeity: 'Shri Vishnu / Ganesh Ji',
            },
            disclaimer:
              data.disclaimer ||
              'Vedic Jyotish ek margdarshan hai; aapke karm aur sahi nirnay hamesha sarvopari rehte hain.',
            fullMarkdown: data.fullMarkdown || '',
          };
        }

        if (data?.error) {
          lastErrorNotice = String(data.error);
          if (
            url.startsWith('/') &&
            isRelativeEndpointAuthoritativeResponse(url, res.status, contentType, Boolean(res.redirected))
          ) {
            break;
          }
        } else {
          const info = classifyApiFailure({
            status: res.status,
            errorType: data?.errorType,
            code: data?.code,
            message: res.statusText || 'Prediction request failed',
            redirectedToAuth: Boolean(res.redirected),
            nonJsonResponse: !contentType.includes('application/json'),
          });
          lastErrorNotice = info.userMessageHi;
        }
      } catch (err: any) {
        // Native Android APK CORS fallback
        if (/^https?:\/\//i.test(url)) {
          const nativeRes = await nativeHttpRequestViaBridge(url, {
            method: 'POST',
            body: JSON.stringify(payload),
            timeoutMs: 28_000,
          }).catch(() => null);
          if (nativeRes?.handled && nativeRes.ok) {
            try {
              const parsed = JSON.parse(nativeRes.body || '{}');
              if (parsed?.ok) {
                return {
                  ...parsed,
                  source: 'gemini_jyotish',
                };
              }
            } catch {}
          }
        }
        const info = classifyApiFailure({
          message: err?.message || 'Network error',
          isTimeout: err?.name === 'AbortError',
        });
        lastErrorNotice = info.userMessageHi;
      }
    }

    return this.buildDeterministicOfflineReading(
      chart,
      question,
      lastErrorNotice || 'AI Astrologer server abhi uplabdh nahi hai, isliye accurate Vedic ganit par adharit local reading dikhayi gayi hai.'
    );
  }
}

export const astrologyManager = new AstrologyManager();
