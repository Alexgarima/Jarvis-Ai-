// Pure Vedic Sidereal Astrology (Jyotish) Engine
// Computes J2000.0 planetary longitudes, Lahiri (Chitrapaksha) Ayanamsha, Lagna (Ascendant),
// 9 Navagrahas, 27 Nakshatras + Padas, 12 Bhavas, Yogas/Doshas, Sade Sati,
// Current Gochar Transits, and 120-Year Vimshottari Mahadasha / Antardasha Timelines.

export type PlanetKey =
  | 'Lagna'
  | 'Sun'
  | 'Moon'
  | 'Mars'
  | 'Mercury'
  | 'Jupiter'
  | 'Venus'
  | 'Saturn'
  | 'Rahu'
  | 'Ketu';

export type DashaLord =
  | 'Ketu'
  | 'Venus'
  | 'Sun'
  | 'Moon'
  | 'Mars'
  | 'Rahu'
  | 'Jupiter'
  | 'Saturn'
  | 'Mercury';

export interface BirthDetailsInput {
  id?: string;
  name: string;
  gender?: 'male' | 'female' | 'other';
  birthDate: string; // YYYY-MM-DD
  birthTime: string; // HH:MM (24h)
  timeUnknown?: boolean;
  placeName: string;
  latitude: number;
  longitude: number;
  timezoneOffsetHours: number; // e.g. 5.5 for IST
}

export interface RashiInfo {
  index: number; // 0..11 (0 = Mesha)
  english: string;
  hindi: string;
  lord: PlanetKey;
  element: 'Fire' | 'Earth' | 'Air' | 'Water';
}

export interface NakshatraInfo {
  index: number; // 0..26 (0 = Ashwini)
  name: string;
  hindi: string;
  lord: DashaLord;
  pada: number; // 1..4
}

export interface PlanetPosition {
  key: PlanetKey;
  nameHindi: string;
  shortCode: string;
  tropicalLongitude: number;
  siderealLongitude: number;
  rashiIndex: number; // 0..11
  rashiName: string;
  rashiHindi: string;
  degreeInSign: number; // 0..30
  formattedDegree: string;
  house: number; // 1..12 (Whole Sign from Lagna)
  nakshatra: NakshatraInfo;
  isRetrograde: boolean;
  isCombust: boolean;
  dignity: 'Exalted' | 'Own Sign' | 'Friendly' | 'Neutral' | 'Debilitated';
}

export interface AntardashaPeriod {
  lord: DashaLord;
  lordHindi: string;
  startIso: string;
  endIso: string;
  isCurrent: boolean;
}

export interface MahadashaPeriod {
  lord: DashaLord;
  lordHindi: string;
  durationYears: number;
  startIso: string;
  endIso: string;
  isCurrent: boolean;
  antardashas: AntardashaPeriod[];
}

export interface KundliYogaStatus {
  name: string;
  category: 'yoga' | 'dosha' | 'transit';
  present: boolean;
  severity?: 'low' | 'moderate' | 'high' | 'benefic';
  summaryHi: string;
}

export interface GocharTransitItem {
  key: PlanetKey;
  nameHindi: string;
  rashiIndex: number;
  rashiName: string;
  rashiHindi: string;
  houseFromMoon: number;
  houseFromLagna: number;
  isRetrograde: boolean;
  impactHi: string;
}

export interface KundliChartResult {
  birth: BirthDetailsInput;
  ayanamshaDeg: number;
  julianDay: number;
  lagna: PlanetPosition;
  moonSign: RashiInfo;
  sunSign: RashiInfo;
  birthNakshatra: NakshatraInfo;
  planets: PlanetPosition[]; // Sun..Ketu (9 Grahas)
  allPositions: PlanetPosition[]; // Lagna + 9 Grahas
  houses: {
    house: number; // 1..12
    rashiIndex: number;
    rashiHindi: string;
    rashiName: string;
    planets: PlanetPosition[];
  }[];
  yogasAndDoshas: KundliYogaStatus[];
  sadeSati: {
    active: boolean;
    phase: 'None' | 'Rising (1st Phase)' | 'Peak (2nd Phase)' | 'Setting (3rd Phase)';
    saturnRashiHindi: string;
    summaryHi: string;
  };
  mahadashas: MahadashaPeriod[];
  currentMahadasha: MahadashaPeriod | null;
  currentAntardasha: AntardashaPeriod | null;
  upcomingAntardashas: {
    mahadashaLord: DashaLord;
    mahadashaHindi: string;
    antardasha: AntardashaPeriod;
  }[];
  gocharToday: GocharTransitItem[];
  computedAtIso: string;
}

export interface CityGeoEntry {
  name: string;
  state: string;
  country: string;
  latitude: number;
  longitude: number;
  timezoneOffsetHours: number;
}

export const RASHIS: RashiInfo[] = [
  { index: 0, english: 'Aries', hindi: 'Mesha (मेष)', lord: 'Mars', element: 'Fire' },
  { index: 1, english: 'Taurus', hindi: 'Vrishabha (वृषभ)', lord: 'Venus', element: 'Earth' },
  { index: 2, english: 'Gemini', hindi: 'Mithuna (मिथुन)', lord: 'Mercury', element: 'Air' },
  { index: 3, english: 'Cancer', hindi: 'Karka (कर्क)', lord: 'Moon', element: 'Water' },
  { index: 4, english: 'Leo', hindi: 'Simha (सिंह)', lord: 'Sun', element: 'Fire' },
  { index: 5, english: 'Virgo', hindi: 'Kanya (कन्या)', lord: 'Mercury', element: 'Earth' },
  { index: 6, english: 'Libra', hindi: 'Tula (तुला)', lord: 'Venus', element: 'Air' },
  { index: 7, english: 'Scorpio', hindi: 'Vrishchika (वृश्चिक)', lord: 'Mars', element: 'Water' },
  { index: 8, english: 'Sagittarius', hindi: 'Dhanu (धनु)', lord: 'Jupiter', element: 'Fire' },
  { index: 9, english: 'Capricorn', hindi: 'Makara (मकर)', lord: 'Saturn', element: 'Earth' },
  { index: 10, english: 'Aquarius', hindi: 'Kumbha (कुंभ)', lord: 'Saturn', element: 'Air' },
  { index: 11, english: 'Pisces', hindi: 'Meena (मीन)', lord: 'Jupiter', element: 'Water' },
];

export const NAKSHATRA_LIST: { name: string; hindi: string; lord: DashaLord }[] = [
  { name: 'Ashwini', hindi: 'अश्विनी', lord: 'Ketu' },
  { name: 'Bharani', hindi: 'भरणी', lord: 'Venus' },
  { name: 'Krittika', hindi: 'कृत्तिका', lord: 'Sun' },
  { name: 'Rohini', hindi: 'रोहिणी', lord: 'Moon' },
  { name: 'Mrigashira', hindi: 'मृगशिरा', lord: 'Mars' },
  { name: 'Ardra', hindi: 'आर्द्रा', lord: 'Rahu' },
  { name: 'Punarvasu', hindi: 'पुनर्वसु', lord: 'Jupiter' },
  { name: 'Pushya', hindi: 'पुष्य', lord: 'Saturn' },
  { name: 'Ashlesha', hindi: 'आश्लेषा', lord: 'Mercury' },
  { name: 'Magha', hindi: 'मघा', lord: 'Ketu' },
  { name: 'Purva Phalguni', hindi: 'पूर्वा फाल्गुनी', lord: 'Venus' },
  { name: 'Uttara Phalguni', hindi: 'उत्तरा फाल्गुनी', lord: 'Sun' },
  { name: 'Hasta', hindi: 'हस्त', lord: 'Moon' },
  { name: 'Chitra', hindi: 'चित्रा', lord: 'Mars' },
  { name: 'Swati', hindi: 'स्वाति', lord: 'Rahu' },
  { name: 'Vishakha', hindi: 'विशाखा', lord: 'Jupiter' },
  { name: 'Anuradha', hindi: 'अनुराधा', lord: 'Saturn' },
  { name: 'Jyeshtha', hindi: 'ज्येष्ठा', lord: 'Mercury' },
  { name: 'Mula', hindi: 'मूल', lord: 'Ketu' },
  { name: 'Purva Ashadha', hindi: 'पूर्वाषाढ़ा', lord: 'Venus' },
  { name: 'Uttara Ashadha', hindi: 'उत्तराषाढ़ा', lord: 'Sun' },
  { name: 'Shravana', hindi: 'श्रवण', lord: 'Moon' },
  { name: 'Dhanishta', hindi: 'धनिष्ठा', lord: 'Mars' },
  { name: 'Shatabhisha', hindi: 'शतभिषा', lord: 'Rahu' },
  { name: 'Purva Bhadrapada', hindi: 'पूर्व भाद्रपद', lord: 'Jupiter' },
  { name: 'Uttara Bhadrapada', hindi: 'उत्तर भाद्रपद', lord: 'Saturn' },
  { name: 'Revati', hindi: 'रेवती', lord: 'Mercury' },
];

export const VIMSHOTTARI_ORDER: { lord: DashaLord; hindi: string; years: number }[] = [
  { lord: 'Ketu', hindi: 'केतु', years: 7 },
  { lord: 'Venus', hindi: 'शुक्र', years: 20 },
  { lord: 'Sun', hindi: 'सूर्य', years: 6 },
  { lord: 'Moon', hindi: 'चंद्र', years: 10 },
  { lord: 'Mars', hindi: 'मंगल', years: 7 },
  { lord: 'Rahu', hindi: 'राहु', years: 18 },
  { lord: 'Jupiter', hindi: 'गुरु', years: 16 },
  { lord: 'Saturn', hindi: 'शनि', years: 19 },
  { lord: 'Mercury', hindi: 'बुध', years: 17 },
];

const PLANET_META: Record<PlanetKey, { hindi: string; short: string }> = {
  Lagna: { hindi: 'लग्न (Asc)', short: 'Lg' },
  Sun: { hindi: 'सूर्य', short: 'Su' },
  Moon: { hindi: 'चंद्र', short: 'Mo' },
  Mars: { hindi: 'मंगल', short: 'Ma' },
  Mercury: { hindi: 'बुध', short: 'Me' },
  Jupiter: { hindi: 'गुरु', short: 'Ju' },
  Venus: { hindi: 'शुक्र', short: 'Ve' },
  Saturn: { hindi: 'शनि', short: 'Sa' },
  Rahu: { hindi: 'राहु', short: 'Ra' },
  Ketu: { hindi: 'केतु', short: 'Ke' },
};

const EXALTED_SIGN: Partial<Record<PlanetKey, number>> = {
  Sun: 0, // Mesha
  Moon: 1, // Vrishabha
  Mars: 9, // Makara
  Mercury: 5, // Kanya
  Jupiter: 3, // Karka
  Venus: 11, // Meena
  Saturn: 6, // Tula
  Rahu: 1, // Vrishabha
  Ketu: 7, // Vrishchika
};

const DEBILITATED_SIGN: Partial<Record<PlanetKey, number>> = {
  Sun: 6, // Tula
  Moon: 7, // Vrishchika
  Mars: 3, // Karka
  Mercury: 11, // Meena
  Jupiter: 9, // Makara
  Venus: 5, // Kanya
  Saturn: 0, // Mesha
  Rahu: 7, // Vrishchika
  Ketu: 1, // Vrishabha
};

const OWN_SIGNS: Partial<Record<PlanetKey, number[]>> = {
  Sun: [4],
  Moon: [3],
  Mars: [0, 7],
  Mercury: [2, 5],
  Jupiter: [8, 11],
  Venus: [1, 6],
  Saturn: [9, 10],
  Rahu: [10],
  Ketu: [7],
};

export const INDIAN_AND_WORLD_CITIES: CityGeoEntry[] = [
  { name: 'New Delhi', state: 'Delhi', country: 'India', latitude: 28.6139, longitude: 77.209, timezoneOffsetHours: 5.5 },
  { name: 'Mumbai', state: 'Maharashtra', country: 'India', latitude: 19.076, longitude: 72.8777, timezoneOffsetHours: 5.5 },
  { name: 'Jaipur', state: 'Rajasthan', country: 'India', latitude: 26.9124, longitude: 75.7873, timezoneOffsetHours: 5.5 },
  { name: 'Sikar', state: 'Rajasthan', country: 'India', latitude: 27.6094, longitude: 75.1398, timezoneOffsetHours: 5.5 },
  { name: 'Jodhpur', state: 'Rajasthan', country: 'India', latitude: 26.2389, longitude: 73.0243, timezoneOffsetHours: 5.5 },
  { name: 'Udaipur', state: 'Rajasthan', country: 'India', latitude: 24.5854, longitude: 73.7125, timezoneOffsetHours: 5.5 },
  { name: 'Kota', state: 'Rajasthan', country: 'India', latitude: 25.2138, longitude: 75.8648, timezoneOffsetHours: 5.5 },
  { name: 'Ajmer', state: 'Rajasthan', country: 'India', latitude: 26.4499, longitude: 74.6399, timezoneOffsetHours: 5.5 },
  { name: 'Bikaner', state: 'Rajasthan', country: 'India', latitude: 28.0229, longitude: 73.3119, timezoneOffsetHours: 5.5 },
  { name: 'Alwar', state: 'Rajasthan', country: 'India', latitude: 27.553, longitude: 76.6346, timezoneOffsetHours: 5.5 },
  { name: 'Bengaluru', state: 'Karnataka', country: 'India', latitude: 12.9716, longitude: 77.5946, timezoneOffsetHours: 5.5 },
  { name: 'Hyderabad', state: 'Telangana', country: 'India', latitude: 17.385, longitude: 78.4867, timezoneOffsetHours: 5.5 },
  { name: 'Chennai', state: 'Tamil Nadu', country: 'India', latitude: 13.0827, longitude: 80.2707, timezoneOffsetHours: 5.5 },
  { name: 'Kolkata', state: 'West Bengal', country: 'India', latitude: 22.5726, longitude: 88.3639, timezoneOffsetHours: 5.5 },
  { name: 'Pune', state: 'Maharashtra', country: 'India', latitude: 18.5204, longitude: 73.8567, timezoneOffsetHours: 5.5 },
  { name: 'Ahmedabad', state: 'Gujarat', country: 'India', latitude: 23.0225, longitude: 72.5714, timezoneOffsetHours: 5.5 },
  { name: 'Surat', state: 'Gujarat', country: 'India', latitude: 21.1702, longitude: 72.8311, timezoneOffsetHours: 5.5 },
  { name: 'Vadodara', state: 'Gujarat', country: 'India', latitude: 22.3072, longitude: 73.1812, timezoneOffsetHours: 5.5 },
  { name: 'Lucknow', state: 'Uttar Pradesh', country: 'India', latitude: 26.8467, longitude: 80.9462, timezoneOffsetHours: 5.5 },
  { name: 'Kanpur', state: 'Uttar Pradesh', country: 'India', latitude: 26.4499, longitude: 80.3319, timezoneOffsetHours: 5.5 },
  { name: 'Varanasi', state: 'Uttar Pradesh', country: 'India', latitude: 25.3176, longitude: 82.9739, timezoneOffsetHours: 5.5 },
  { name: 'Prayagraj', state: 'Uttar Pradesh', country: 'India', latitude: 25.4358, longitude: 81.8463, timezoneOffsetHours: 5.5 },
  { name: 'Agra', state: 'Uttar Pradesh', country: 'India', latitude: 27.1767, longitude: 78.0081, timezoneOffsetHours: 5.5 },
  { name: 'Noida', state: 'Uttar Pradesh', country: 'India', latitude: 28.5355, longitude: 77.391, timezoneOffsetHours: 5.5 },
  { name: 'Meerut', state: 'Uttar Pradesh', country: 'India', latitude: 28.9845, longitude: 77.7064, timezoneOffsetHours: 5.5 },
  { name: 'Gorakhpur', state: 'Uttar Pradesh', country: 'India', latitude: 26.7606, longitude: 83.3732, timezoneOffsetHours: 5.5 },
  { name: 'Patna', state: 'Bihar', country: 'India', latitude: 25.5941, longitude: 85.1376, timezoneOffsetHours: 5.5 },
  { name: 'Gaya', state: 'Bihar', country: 'India', latitude: 24.7914, longitude: 85.0002, timezoneOffsetHours: 5.5 },
  { name: 'Ranchi', state: 'Jharkhand', country: 'India', latitude: 23.3441, longitude: 85.3096, timezoneOffsetHours: 5.5 },
  { name: 'Bhopal', state: 'Madhya Pradesh', country: 'India', latitude: 23.2599, longitude: 77.4126, timezoneOffsetHours: 5.5 },
  { name: 'Indore', state: 'Madhya Pradesh', country: 'India', latitude: 22.7196, longitude: 75.8577, timezoneOffsetHours: 5.5 },
  { name: 'Ujjain', state: 'Madhya Pradesh', country: 'India', latitude: 23.1765, longitude: 75.7885, timezoneOffsetHours: 5.5 },
  { name: 'Gwalior', state: 'Madhya Pradesh', country: 'India', latitude: 26.2183, longitude: 78.1828, timezoneOffsetHours: 5.5 },
  { name: 'Jabalpur', state: 'Madhya Pradesh', country: 'India', latitude: 23.1815, longitude: 79.9864, timezoneOffsetHours: 5.5 },
  { name: 'Raipur', state: 'Chhattisgarh', country: 'India', latitude: 21.2514, longitude: 81.6296, timezoneOffsetHours: 5.5 },
  { name: 'Chandigarh', state: 'Chandigarh', country: 'India', latitude: 30.7333, longitude: 76.7794, timezoneOffsetHours: 5.5 },
  { name: 'Amritsar', state: 'Punjab', country: 'India', latitude: 31.634, longitude: 74.8723, timezoneOffsetHours: 5.5 },
  { name: 'Ludhiana', state: 'Punjab', country: 'India', latitude: 30.901, longitude: 75.8573, timezoneOffsetHours: 5.5 },
  { name: 'Gurugram', state: 'Haryana', country: 'India', latitude: 28.4595, longitude: 77.0266, timezoneOffsetHours: 5.5 },
  { name: 'Faridabad', state: 'Haryana', country: 'India', latitude: 28.4089, longitude: 77.3178, timezoneOffsetHours: 5.5 },
  { name: 'Dehradun', state: 'Uttarakhand', country: 'India', latitude: 30.3165, longitude: 78.0322, timezoneOffsetHours: 5.5 },
  { name: 'Haridwar', state: 'Uttarakhand', country: 'India', latitude: 29.9457, longitude: 78.1642, timezoneOffsetHours: 5.5 },
  { name: 'Shimla', state: 'Himachal Pradesh', country: 'India', latitude: 31.1048, longitude: 77.1734, timezoneOffsetHours: 5.5 },
  { name: 'Jammu', state: 'Jammu & Kashmir', country: 'India', latitude: 32.7266, longitude: 74.857, timezoneOffsetHours: 5.5 },
  { name: 'Srinagar', state: 'Jammu & Kashmir', country: 'India', latitude: 34.0837, longitude: 74.7973, timezoneOffsetHours: 5.5 },
  { name: 'Nagpur', state: 'Maharashtra', country: 'India', latitude: 21.1458, longitude: 79.0882, timezoneOffsetHours: 5.5 },
  { name: 'Nashik', state: 'Maharashtra', country: 'India', latitude: 19.9975, longitude: 73.7898, timezoneOffsetHours: 5.5 },
  { name: 'Bhubaneswar', state: 'Odisha', country: 'India', latitude: 20.2961, longitude: 85.8245, timezoneOffsetHours: 5.5 },
  { name: 'Guwahati', state: 'Assam', country: 'India', latitude: 26.1445, longitude: 91.7362, timezoneOffsetHours: 5.5 },
  { name: 'Kochi', state: 'Kerala', country: 'India', latitude: 9.9312, longitude: 76.2673, timezoneOffsetHours: 5.5 },
  { name: 'Thiruvananthapuram', state: 'Kerala', country: 'India', latitude: 8.5241, longitude: 76.9366, timezoneOffsetHours: 5.5 },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', country: 'India', latitude: 17.6868, longitude: 83.2185, timezoneOffsetHours: 5.5 },
  { name: 'Kathmandu', state: 'Bagmati', country: 'Nepal', latitude: 27.7172, longitude: 85.324, timezoneOffsetHours: 5.75 },
  { name: 'Dubai', state: 'Dubai', country: 'UAE', latitude: 25.2048, longitude: 55.2708, timezoneOffsetHours: 4.0 },
  { name: 'London', state: 'England', country: 'UK', latitude: 51.5074, longitude: -0.1278, timezoneOffsetHours: 0.0 },
  { name: 'New York', state: 'NY', country: 'USA', latitude: 40.7128, longitude: -74.006, timezoneOffsetHours: -5.0 },
  { name: 'Singapore', state: 'Singapore', country: 'Singapore', latitude: 1.3521, longitude: 103.8198, timezoneOffsetHours: 8.0 },
];

export function findCityCoordinates(query: string): CityGeoEntry | null {
  const clean = String(query || '').trim().toLowerCase();
  if (!clean) return null;
  const alias = clean === 'delhi' ? 'new delhi' : clean === 'bangalore' ? 'bengaluru' : clean;
  return (
    INDIAN_AND_WORLD_CITIES.find((c) => c.name.toLowerCase() === alias) ||
    INDIAN_AND_WORLD_CITIES.find(
      (c) =>
        c.name.toLowerCase().includes(alias) ||
        alias.includes(c.name.toLowerCase())
    ) ||
    null
  );
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function rev(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

function sind(deg: number): number {
  return Math.sin(deg * DEG2RAD);
}

function cosd(deg: number): number {
  return Math.cos(deg * DEG2RAD);
}

function tand(deg: number): number {
  return Math.tan(deg * DEG2RAD);
}

function atan2d(y: number, x: number): number {
  return Math.atan2(y, x) * RAD2DEG;
}

export function formatDegMin(degInSign: number): string {
  const whole = Math.floor(degInSign);
  const mins = Math.floor((degInSign - whole) * 60);
  return `${String(whole).padStart(2, '0')}°${String(mins).padStart(2, '0')}'`;
}

export function birthToJulianDay(birth: {
  birthDate: string;
  birthTime: string;
  timeUnknown?: boolean;
  timezoneOffsetHours: number;
}): { jd: number; utcMs: number } {
  const [yStr, mStr, dStr] = String(birth.birthDate || '1998-08-15').split('-');
  const year = Math.max(1800, Math.min(2200, Number(yStr) || 1998));
  const month = Math.max(1, Math.min(12, Number(mStr) || 1));
  const day = Math.max(1, Math.min(31, Number(dStr) || 1));

  let hour = 12;
  let minute = 0;
  if (!birth.timeUnknown && birth.birthTime) {
    const [hStr, minStr] = birth.birthTime.split(':');
    hour = Math.max(0, Math.min(23, Number(hStr) || 0));
    minute = Math.max(0, Math.min(59, Number(minStr) || 0));
  }

  const tzHours = Number.isFinite(birth.timezoneOffsetHours) ? birth.timezoneOffsetHours : 5.5;
  const localMidnightUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const utcMs = localMidnightUtcMs + (hour + minute / 60 - tzHours) * 3600_000;
  const jd = utcMs / 86400_000 + 2440587.5;
  return { jd, utcMs };
}

export function computeLahiriAyanamsha(jd: number): number {
  const d = jd - 2451545.0; // days since J2000.0
  const yearsSinceJ2000 = d / 365.25;
  // Chitrapaksha / Lahiri ayanamsha at J2000.0 = 23°51'17.28" = 23.8548 deg
  return 23.8548 + yearsSinceJ2000 * 0.0139697;
}

interface OrbitalElements {
  N0: number;
  Nd: number;
  i0: number;
  id: number;
  w0: number;
  wd: number;
  a: number;
  e0: number;
  ed: number;
  M0: number;
  Md: number;
}

// Paul Schlyter's J2000.0 orbital elements (referenced to J2000.0 JD 2451545.0 -> d = JD - 2451545.0)
// Note: Schlyter's standard constants use d0 = 2000 Jan 0.0 UT (JD 2451543.5), which is d_j2000 + 1.5
const PLANET_ELEMENTS: Record<'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn', OrbitalElements> = {
  Mercury: {
    N0: 48.3313, Nd: 3.24587e-5,
    i0: 7.0047, id: 5.0e-8,
    w0: 29.1241, wd: 1.01444e-5,
    a: 0.387098,
    e0: 0.205635, ed: 5.59e-10,
    M0: 168.6562, Md: 4.0923344368,
  },
  Venus: {
    N0: 76.6799, Nd: 2.46590e-5,
    i0: 3.3946, id: 2.75e-8,
    w0: 54.8910, wd: 1.38374e-5,
    a: 0.723330,
    e0: 0.006773, ed: -1.302e-9,
    M0: 48.0052, Md: 1.6021302244,
  },
  Mars: {
    N0: 49.5574, Nd: 2.11081e-5,
    i0: 1.8497, id: -1.78e-8,
    w0: 286.5016, wd: 2.92961e-5,
    a: 1.523688,
    e0: 0.093405, ed: 2.516e-9,
    M0: 18.6021, Md: 0.5240207766,
  },
  Jupiter: {
    N0: 100.4542, Nd: 2.76854e-5,
    i0: 1.3030, id: -1.557e-7,
    w0: 273.8777, wd: 1.64505e-5,
    a: 5.20256,
    e0: 0.048498, ed: 4.469e-9,
    M0: 19.8950, Md: 0.0830853001,
  },
  Saturn: {
    N0: 113.6634, Nd: 2.38980e-5,
    i0: 2.4886, id: -1.081e-7,
    w0: 339.3939, wd: 2.97661e-5,
    a: 9.55475,
    e0: 0.055546, ed: -9.499e-9,
    M0: 316.9670, Md: 0.0334442282,
  },
};

function solveKepler(Mdeg: number, e: number): number {
  const Mrad = rev(Mdeg) * DEG2RAD;
  let E = Mrad + e * Math.sin(Mrad) * (1 + e * Math.cos(Mrad));
  for (let i = 0; i < 6; i++) {
    const dE = (E - e * Math.sin(E) - Mrad) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-8) break;
  }
  return E;
}

function computeTropicalSnapshot(jd: number): {
  sun: number;
  moon: number;
  mercury: number;
  venus: number;
  mars: number;
  jupiter: number;
  saturn: number;
  rahu: number;
  ketu: number;
} {
  // Schlyter d = days from 2000 Jan 0.0 UT (JD 2451543.5)
  const d = jd - 2451543.5;

  // Sun / Earth heliocentric
  const ws = 282.9404 + 4.70935e-5 * d;
  const es = 0.016709 - 1.151e-9 * d;
  const Ms = rev(356.0470 + 0.9856002585 * d);
  const Es = solveKepler(Ms, es);
  const xvs = Math.cos(Es) - es;
  const yvs = Math.sqrt(1 - es * es) * Math.sin(Es);
  const vs = atan2d(yvs, xvs);
  const rs = Math.hypot(xvs, yvs);
  const sunLon = rev(vs + ws);
  const xs = rs * cosd(sunLon);
  const ys = rs * sind(sunLon);

  // Moon (with full major perturbations -> ~0.03 deg accuracy)
  const Nm = rev(125.1228 - 0.0529538083 * d);
  const im = 5.1454;
  const wm = rev(318.0634 + 0.1643573223 * d);
  const am = 60.2666;
  const em = 0.054900;
  const Mm = rev(115.3654 + 13.0649929509 * d);
  const Em = solveKepler(Mm, em);
  const xvm = am * (Math.cos(Em) - em);
  const yvm = am * Math.sqrt(1 - em * em) * Math.sin(Em);
  const vm = atan2d(yvm, xvm);
  const rm = Math.hypot(xvm, yvm);

  const xhm = rm * (cosd(Nm) * cosd(vm + wm) - sind(Nm) * sind(vm + wm) * cosd(im));
  const yhm = rm * (sind(Nm) * cosd(vm + wm) + cosd(Nm) * sind(vm + wm) * cosd(im));
  const lonMoon0 = rev(atan2d(yhm, xhm));

  const Ls = rev(Ms + ws);
  const Lm = rev(Mm + wm + Nm);
  const Dm = rev(Lm - Ls);
  const Fm = rev(Lm - Nm);

  const moonPerturb =
    -1.274 * sind(Mm - 2 * Dm) +
    0.658 * sind(2 * Dm) -
    0.186 * sind(Ms) -
    0.059 * sind(2 * Mm - 2 * Dm) -
    0.057 * sind(Mm - 2 * Dm + Ms) +
    0.053 * sind(Mm + 2 * Dm) +
    0.046 * sind(2 * Dm - Ms) +
    0.041 * sind(Mm - Ms) -
    0.035 * sind(Dm) -
    0.031 * sind(Mm + Ms) -
    0.015 * sind(2 * Fm - 2 * Dm) +
    0.011 * sind(Mm - 4 * Dm);
  const moonLon = rev(lonMoon0 + moonPerturb);

  // Mean Lunar Nodes (Standard Vedic Lahiri Rahu/Ketu)
  const rahuLon = rev(Nm);
  const ketuLon = rev(Nm + 180);

  // 5 Planets (Mercury, Venus, Mars, Jupiter, Saturn)
  const Mj = rev(PLANET_ELEMENTS.Jupiter.M0 + PLANET_ELEMENTS.Jupiter.Md * d);
  const Msa = rev(PLANET_ELEMENTS.Saturn.M0 + PLANET_ELEMENTS.Saturn.Md * d);

  const calcPlanet = (p: 'Mercury' | 'Venus' | 'Mars' | 'Jupiter' | 'Saturn'): number => {
    const el = PLANET_ELEMENTS[p];
    const N = rev(el.N0 + el.Nd * d);
    const inc = el.i0 + el.id * d;
    const w = rev(el.w0 + el.wd * d);
    const e = el.e0 + el.ed * d;
    const M = rev(el.M0 + el.Md * d);
    const E = solveKepler(M, e);
    const xv = el.a * (Math.cos(E) - e);
    const yv = el.a * Math.sqrt(1 - e * e) * Math.sin(E);
    const v = atan2d(yv, xv);
    const r = Math.hypot(xv, yv);

    let xh = r * (cosd(N) * cosd(v + w) - sind(N) * sind(v + w) * cosd(inc));
    let yh = r * (sind(N) * cosd(v + w) + cosd(N) * sind(v + w) * cosd(inc));
    let helioLon = atan2d(yh, xh);

    if (p === 'Jupiter') {
      helioLon +=
        -0.332 * sind(2 * Mj - 5 * Msa - 67.6) -
        0.056 * sind(2 * Mj - 2 * Msa + 21) +
        0.042 * sind(3 * Mj - 5 * Msa + 21) -
        0.036 * sind(Mj - 2 * Msa) +
        0.022 * cosd(Mj - Msa) +
        0.023 * sind(2 * Mj - 3 * Msa + 52) -
        0.016 * sind(Mj - 5 * Msa - 69);
      const rHelio = Math.hypot(xh, yh);
      xh = rHelio * cosd(helioLon);
      yh = rHelio * sind(helioLon);
    } else if (p === 'Saturn') {
      helioLon +=
        0.812 * sind(2 * Mj - 5 * Msa - 67.6) -
        0.229 * cosd(2 * Mj - 4 * Msa - 2) +
        0.119 * sind(Mj - 2 * Msa - 3) +
        0.046 * sind(2 * Mj - 6 * Msa - 69) +
        0.014 * sind(Mj - 3 * Msa + 32);
      const rHelio = Math.hypot(xh, yh);
      xh = rHelio * cosd(helioLon);
      yh = rHelio * sind(helioLon);
    }

    const xg = xh + xs;
    const yg = yh + ys;
    return rev(atan2d(yg, xg));
  };

  return {
    sun: sunLon,
    moon: moonLon,
    mercury: calcPlanet('Mercury'),
    venus: calcPlanet('Venus'),
    mars: calcPlanet('Mars'),
    jupiter: calcPlanet('Jupiter'),
    saturn: calcPlanet('Saturn'),
    rahu: rahuLon,
    ketu: ketuLon,
  };
}

export function computeTropicalAscendant(jd: number, latitude: number, longitude: number): number {
  const dJ2000 = jd - 2451545.0;
  const T = dJ2000 / 36525.0;
  // Greenwich Mean Sidereal Time (deg)
  const gmst = rev(280.46061837 + 360.98564736629 * dJ2000 + 0.000387933 * T * T);
  const ramc = rev(gmst + longitude);
  const eps = 23.4392911 - 0.0130042 * T;
  // Standard ecliptic eastern horizon longitude (Ascendant)
  const y = cosd(ramc);
  const x = -(sind(ramc) * cosd(eps) + tand(latitude) * sind(eps));
  return rev(atan2d(y, x));
}

export function getNakshatraFromSidereal(sidLon: number): NakshatraInfo {
  const norm = rev(sidLon);
  const span = 360 / 27; // 13.3333333°
  const idx = Math.min(26, Math.floor(norm / span));
  const offsetInNak = norm - idx * span;
  const pada = Math.min(4, Math.floor(offsetInNak / (span / 4)) + 1);
  const meta = NAKSHATRA_LIST[idx];
  return {
    index: idx,
    name: meta.name,
    hindi: meta.hindi,
    lord: meta.lord,
    pada,
  };
}

function getPlanetaryDignity(key: PlanetKey, rashiIndex: number): PlanetPosition['dignity'] {
  if (key === 'Lagna') return 'Neutral';
  if (EXALTED_SIGN[key] === rashiIndex) return 'Exalted';
  if (DEBILITATED_SIGN[key] === rashiIndex) return 'Debilitated';
  if (OWN_SIGNS[key]?.includes(rashiIndex)) return 'Own Sign';
  const signLord = RASHIS[rashiIndex]?.lord;
  const friends: Partial<Record<PlanetKey, PlanetKey[]>> = {
    Sun: ['Moon', 'Mars', 'Jupiter'],
    Moon: ['Sun', 'Mercury'],
    Mars: ['Sun', 'Moon', 'Jupiter'],
    Mercury: ['Sun', 'Venus'],
    Jupiter: ['Sun', 'Moon', 'Mars'],
    Venus: ['Mercury', 'Saturn'],
    Saturn: ['Mercury', 'Venus'],
    Rahu: ['Venus', 'Saturn', 'Mercury'],
    Ketu: ['Mars', 'Jupiter'],
  };
  if (signLord && friends[key]?.includes(signLord)) return 'Friendly';
  return 'Neutral';
}

function buildPlanetPosition(
  key: PlanetKey,
  tropicalLon: number,
  ayanamsha: number,
  lagnaRashiIndex: number,
  isRetrograde: boolean,
  sunSiderealLon: number
): PlanetPosition {
  const sidereal = rev(tropicalLon - ayanamsha);
  const rashiIndex = Math.min(11, Math.floor(sidereal / 30));
  const degInSign = sidereal - rashiIndex * 30;
  const house = ((rashiIndex - lagnaRashiIndex + 12) % 12) + 1;
  const nakshatra = getNakshatraFromSidereal(sidereal);
  const rashi = RASHIS[rashiIndex];
  const meta = PLANET_META[key];

  // Combustion check (exclude Lagna, Sun, Rahu, Ketu)
  let isCombust = false;
  const combustOrbs: Partial<Record<PlanetKey, number>> = {
    Moon: 12,
    Mars: 17,
    Mercury: isRetrograde ? 12 : 14,
    Jupiter: 11,
    Venus: isRetrograde ? 8 : 10,
    Saturn: 15,
  };
  const orb = combustOrbs[key];
  if (orb !== undefined) {
    let diff = Math.abs(sidereal - sunSiderealLon);
    if (diff > 180) diff = 360 - diff;
    isCombust = diff <= orb;
  }

  return {
    key,
    nameHindi: meta.hindi,
    shortCode: meta.short,
    tropicalLongitude: tropicalLon,
    siderealLongitude: sidereal,
    rashiIndex,
    rashiName: rashi.english,
    rashiHindi: rashi.hindi,
    degreeInSign: degInSign,
    formattedDegree: formatDegMin(degInSign),
    house,
    nakshatra,
    isRetrograde,
    isCombust,
    dignity: getPlanetaryDignity(key, rashiIndex),
  };
}

function addYearsToMs(startMs: number, years: number): number {
  return startMs + years * 365.2425 * 86400_000;
}

function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function computeVimshottariDashas(
  birthUtcMs: number,
  moonSiderealLon: number,
  nowMs: number
): MahadashaPeriod[] {
  const span = 360 / 27;
  const norm = rev(moonSiderealLon);
  const nakIdx = Math.min(26, Math.floor(norm / span));
  const progressInNak = (norm - nakIdx * span) / span; // 0..1 elapsed
  const remainingFraction = Math.max(0.0001, Math.min(1, 1 - progressInNak));

  const birthLord = NAKSHATRA_LIST[nakIdx].lord;
  const startOrderIdx = VIMSHOTTARI_ORDER.findIndex((x) => x.lord === birthLord);

  const periods: MahadashaPeriod[] = [];
  let cursorMs = birthUtcMs;
  // Backdate theoretical start of birth Mahadasha for accurate Antardasha slicing
  const firstFullYears = VIMSHOTTARI_ORDER[startOrderIdx].years;
  const elapsedYearsInFirst = firstFullYears * (1 - remainingFraction);
  let mdTheoreticalStartMs = addYearsToMs(birthUtcMs, -elapsedYearsInFirst);

  for (let i = 0; i < 9; i++) {
    const item = VIMSHOTTARI_ORDER[(startOrderIdx + i) % 9];
    const mdStartMs = i === 0 ? birthUtcMs : cursorMs;
    const mdEndMs = addYearsToMs(mdTheoreticalStartMs, item.years);

    const antardashas: AntardashaPeriod[] = [];
    let adCursorMs = mdTheoreticalStartMs;
    const lordOrderIdx = VIMSHOTTARI_ORDER.findIndex((x) => x.lord === item.lord);
    for (let j = 0; j < 9; j++) {
      const adItem = VIMSHOTTARI_ORDER[(lordOrderIdx + j) % 9];
      const adYears = (item.years * adItem.years) / 120;
      const adEndMs = addYearsToMs(adCursorMs, adYears);
      if (adEndMs > mdStartMs) {
        const clippedStart = Math.max(adCursorMs, mdStartMs);
        antardashas.push({
          lord: adItem.lord,
          lordHindi: adItem.hindi,
          startIso: toIsoDate(clippedStart),
          endIso: toIsoDate(adEndMs),
          isCurrent: nowMs >= clippedStart && nowMs < adEndMs,
        });
      }
      adCursorMs = adEndMs;
    }

    periods.push({
      lord: item.lord,
      lordHindi: item.hindi,
      durationYears: item.years,
      startIso: toIsoDate(mdStartMs),
      endIso: toIsoDate(mdEndMs),
      isCurrent: nowMs >= mdStartMs && nowMs < mdEndMs,
      antardashas,
    });

    cursorMs = mdEndMs;
    mdTheoreticalStartMs = mdEndMs;
  }

  return periods;
}

function signedAngleDelta(prevLon: number, nextLon: number): number {
  let diff = rev(nextLon) - rev(prevLon);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function calculateVedicKundli(
  birth: BirthDetailsInput,
  nowDate: Date = new Date()
): KundliChartResult {
  const { jd, utcMs } = birthToJulianDay(birth);
  const ayanamsha = computeLahiriAyanamsha(jd);

  const snap = computeTropicalSnapshot(jd);
  const prevSnap = computeTropicalSnapshot(jd - 0.5);
  const nextSnap = computeTropicalSnapshot(jd + 0.5);

  const ascTrop = computeTropicalAscendant(jd, birth.latitude, birth.longitude);
  const ascSid = rev(ascTrop - ayanamsha);
  const lagnaRashiIndex = Math.min(11, Math.floor(ascSid / 30));
  const sunSidereal = rev(snap.sun - ayanamsha);

  const lagna = buildPlanetPosition('Lagna', ascTrop, ayanamsha, lagnaRashiIndex, false, sunSidereal);

  const planetConfigs: {
    key: Exclude<PlanetKey, 'Lagna'>;
    trop: number;
    retro: boolean;
  }[] = [
    { key: 'Sun', trop: snap.sun, retro: false },
    { key: 'Moon', trop: snap.moon, retro: false },
    {
      key: 'Mars',
      trop: snap.mars,
      retro: signedAngleDelta(prevSnap.mars, nextSnap.mars) < 0,
    },
    {
      key: 'Mercury',
      trop: snap.mercury,
      retro: signedAngleDelta(prevSnap.mercury, nextSnap.mercury) < 0,
    },
    {
      key: 'Jupiter',
      trop: snap.jupiter,
      retro: signedAngleDelta(prevSnap.jupiter, nextSnap.jupiter) < 0,
    },
    {
      key: 'Venus',
      trop: snap.venus,
      retro: signedAngleDelta(prevSnap.venus, nextSnap.venus) < 0,
    },
    {
      key: 'Saturn',
      trop: snap.saturn,
      retro: signedAngleDelta(prevSnap.saturn, nextSnap.saturn) < 0,
    },
    { key: 'Rahu', trop: snap.rahu, retro: true },
    { key: 'Ketu', trop: snap.ketu, retro: true },
  ];

  const planets = planetConfigs.map((cfg) =>
    buildPlanetPosition(cfg.key, cfg.trop, ayanamsha, lagnaRashiIndex, cfg.retro, sunSidereal)
  );
  const allPositions = [lagna, ...planets];

  const byKey = Object.fromEntries(planets.map((p) => [p.key, p])) as Record<
    Exclude<PlanetKey, 'Lagna'>,
    PlanetPosition
  >;

  const houses = Array.from({ length: 12 }, (_, idx) => {
    const houseNum = idx + 1;
    const rashiIndex = (lagnaRashiIndex + idx) % 12;
    const rashi = RASHIS[rashiIndex];
    return {
      house: houseNum,
      rashiIndex,
      rashiHindi: rashi.hindi,
      rashiName: rashi.english,
      planets: planets.filter((p) => p.house === houseNum),
    };
  });

  // Compute authentic Yogas & Doshas
  const marsHouseFromLagna = byKey.Mars.house;
  const marsHouseFromMoon = ((byKey.Mars.rashiIndex - byKey.Moon.rashiIndex + 12) % 12) + 1;
  const manglikHouses = new Set([1, 2, 4, 7, 8, 12]);
  const isManglikLagna = manglikHouses.has(marsHouseFromLagna);
  const isManglikMoon = manglikHouses.has(marsHouseFromMoon);

  // Kaal Sarp check: all 7 physical planets fall in one arc between Rahu and Ketu
  const rahuDeg = byKey.Rahu.siderealLongitude;
  const sevenPlanets = [
    byKey.Sun,
    byKey.Moon,
    byKey.Mars,
    byKey.Mercury,
    byKey.Jupiter,
    byKey.Venus,
    byKey.Saturn,
  ];
  const allRahuToKetu = sevenPlanets.every((p) => {
    const rel = rev(p.siderealLongitude - rahuDeg);
    return rel > 0 && rel < 180;
  });
  const allKetuToRahu = sevenPlanets.every((p) => {
    const rel = rev(p.siderealLongitude - rahuDeg);
    return rel > 180 && rel < 360;
  });
  const hasKaalSarp = allRahuToKetu || allKetuToRahu;

  // Gajakesari Yoga: Jupiter in Kendra (1, 4, 7, 10) from Moon
  const jupFromMoon = ((byKey.Jupiter.rashiIndex - byKey.Moon.rashiIndex + 12) % 12) + 1;
  const hasGajakesari = [1, 4, 7, 10].includes(jupFromMoon);

  // Budhaditya Yoga: Sun & Mercury in same sign
  const hasBudhaditya = byKey.Sun.rashiIndex === byKey.Mercury.rashiIndex;

  // Current Gochar & Sade Sati
  const nowMs = nowDate.getTime();
  const nowJd = nowMs / 86400_000 + 2440587.5;
  const nowAyan = computeLahiriAyanamsha(nowJd);
  const nowSnap = computeTropicalSnapshot(nowJd);
  const nowPrev = computeTropicalSnapshot(nowJd - 0.5);
  const nowNext = computeTropicalSnapshot(nowJd + 0.5);
  const nowSunSid = rev(nowSnap.sun - nowAyan);

  const saturnNowRashi = Math.min(11, Math.floor(rev(nowSnap.saturn - nowAyan) / 30));
  const saturnDiffFromMoon = (saturnNowRashi - byKey.Moon.rashiIndex + 12) % 12;
  let sadeSatiPhase: KundliChartResult['sadeSati']['phase'] = 'None';
  if (saturnDiffFromMoon === 11) sadeSatiPhase = 'Rising (1st Phase)';
  else if (saturnDiffFromMoon === 0) sadeSatiPhase = 'Peak (2nd Phase)';
  else if (saturnDiffFromMoon === 1) sadeSatiPhase = 'Setting (3rd Phase)';

  const saturnNowInfo = RASHIS[saturnNowRashi];
  const sadeSati = {
    active: sadeSatiPhase !== 'None',
    phase: sadeSatiPhase,
    saturnRashiHindi: saturnNowInfo.hindi,
    summaryHi:
      sadeSatiPhase === 'None'
        ? `Shani abhi ${saturnNowInfo.hindi} mein hain — aap par Sade Sati active nahi hai.`
        : `Shani abhi ${saturnNowInfo.hindi} mein gochar kar rahe hain — aapki Chandra Rashi par Sade Sati (${sadeSatiPhase}) chal rahi hai.`,
  };

  const yogasAndDoshas: KundliYogaStatus[] = [
    {
      name: 'Manglik / Kuja Dosha',
      category: 'dosha',
      present: isManglikLagna || isManglikMoon,
      severity: isManglikLagna && isManglikMoon ? 'high' : isManglikLagna || isManglikMoon ? 'moderate' : 'low',
      summaryHi:
        isManglikLagna || isManglikMoon
          ? `Mangal Lagna se ${marsHouseFromLagna}th bhav aur Chandra se ${marsHouseFromMoon}th bhav mein hain — Manglik prabhav maujood hai (shadi/matching ke waqt gun milan zaroori).`
          : `Mangal Lagna se ${marsHouseFromLagna}th bhav mein hain — Manglik Dosha nahi hai.`,
    },
    {
      name: 'Gajakesari Yoga',
      category: 'yoga',
      present: hasGajakesari,
      severity: 'benefic',
      summaryHi: hasGajakesari
        ? `Guru Chandra se ${jupFromMoon}th bhav (Kendra) mein hain — Gajakesari Yoga buddhi, samman aur aarthik pragati deta hai.`
        : `Guru Chandra se ${jupFromMoon}th bhav mein hain.`,
    },
    {
      name: 'Budhaditya Yoga',
      category: 'yoga',
      present: hasBudhaditya,
      severity: 'benefic',
      summaryHi: hasBudhaditya
        ? `Surya aur Budh dono ${byKey.Sun.rashiHindi} mein yuti mein hain — Budhaditya Yoga tez buddhi, communication aur career recognition deta hai.`
        : `Surya (${byKey.Sun.rashiHindi}) aur Budh (${byKey.Mercury.rashiHindi}) alag rashiyon mein hain.`,
    },
    {
      name: 'Kaal Sarp Yoga',
      category: 'dosha',
      present: hasKaalSarp,
      severity: hasKaalSarp ? 'moderate' : 'low',
      summaryHi: hasKaalSarp
        ? 'Sabhi 7 grah Rahu aur Ketu ke beech sthit hain — jeevan mein bade utar-chadhav aur mehnat ke baad badi safalta ka sanket.'
        : 'Kaal Sarp Dosha nahi hai — grah Rahu-Ketu axis se bahar santulit hain.',
    },
  ];

  // Vimshottari Mahadasha + Antardasha
  const mahadashas = computeVimshottariDashas(utcMs, byKey.Moon.siderealLongitude, nowMs);
  const currentMahadasha = mahadashas.find((m) => m.isCurrent) || mahadashas[0] || null;
  const currentAntardasha =
    currentMahadasha?.antardashas.find((a) => a.isCurrent) ||
    currentMahadasha?.antardashas[0] ||
    null;

  const flatAntardashas: KundliChartResult['upcomingAntardashas'] = [];
  for (const md of mahadashas) {
    for (const ad of md.antardashas) {
      flatAntardashas.push({
        mahadashaLord: md.lord,
        mahadashaHindi: md.lordHindi,
        antardasha: ad,
      });
    }
  }
  const nowIso = toIsoDate(nowMs);
  const upcomingAntardashas = flatAntardashas
    .filter((entry) => entry.antardasha.endIso >= nowIso)
    .slice(0, 6);

  // Live Today Gochar for major slow & fast planets
  const gocharConfigs: { key: Exclude<PlanetKey, 'Lagna'>; trop: number; retro: boolean }[] = [
    { key: 'Jupiter', trop: nowSnap.jupiter, retro: signedAngleDelta(nowPrev.jupiter, nowNext.jupiter) < 0 },
    { key: 'Saturn', trop: nowSnap.saturn, retro: signedAngleDelta(nowPrev.saturn, nowNext.saturn) < 0 },
    { key: 'Rahu', trop: nowSnap.rahu, retro: true },
    { key: 'Ketu', trop: nowSnap.ketu, retro: true },
    { key: 'Mars', trop: nowSnap.mars, retro: signedAngleDelta(nowPrev.mars, nowNext.mars) < 0 },
    { key: 'Sun', trop: nowSnap.sun, retro: false },
    { key: 'Venus', trop: nowSnap.venus, retro: signedAngleDelta(nowPrev.venus, nowNext.venus) < 0 },
    { key: 'Mercury', trop: nowSnap.mercury, retro: signedAngleDelta(nowPrev.mercury, nowNext.mercury) < 0 },
  ];

  const gocharToday: GocharTransitItem[] = gocharConfigs.map((cfg) => {
    const pos = buildPlanetPosition(cfg.key, cfg.trop, nowAyan, lagnaRashiIndex, cfg.retro, nowSunSid);
    const houseFromMoon = ((pos.rashiIndex - byKey.Moon.rashiIndex + 12) % 12) + 1;
    const houseFromLagna = pos.house;
    const isGood = [1, 2, 3, 5, 7, 9, 10, 11].includes(houseFromMoon);
    return {
      key: cfg.key,
      nameHindi: pos.nameHindi,
      rashiIndex: pos.rashiIndex,
      rashiName: pos.rashiName,
      rashiHindi: pos.rashiHindi,
      houseFromMoon,
      houseFromLagna,
      isRetrograde: cfg.retro,
      impactHi: `${pos.nameHindi} (${pos.rashiHindi}) aapki Chandra se ${houseFromMoon}th bhav mein — ${
        isGood ? 'sahyogi/pragati prabhav' : 'savdhani aur dhairya ka sanket'
      }.`,
    };
  });

  return {
    birth,
    ayanamshaDeg: Number(ayanamsha.toFixed(4)),
    julianDay: Number(jd.toFixed(5)),
    lagna,
    moonSign: RASHIS[byKey.Moon.rashiIndex],
    sunSign: RASHIS[byKey.Sun.rashiIndex],
    birthNakshatra: byKey.Moon.nakshatra,
    planets,
    allPositions,
    houses,
    yogasAndDoshas,
    sadeSati,
    mahadashas,
    currentMahadasha,
    currentAntardasha,
    upcomingAntardashas,
    gocharToday,
    computedAtIso: nowDate.toISOString(),
  };
}
