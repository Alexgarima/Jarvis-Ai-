import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Calendar,
  Clock,
  MapPin,
  User,
  Volume2,
  Square,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Compass,
  Sun,
  Moon,
  Orbit,
  ShieldAlert,
  CheckCircle2,
  Send,
  Edit3,
  Loader2,
  Star,
} from 'lucide-react';
import {
  BirthDetailsInput,
  CityGeoEntry,
  INDIAN_AND_WORLD_CITIES,
  KundliChartResult,
  RASHIS,
} from '../utils/vedicAstrology';
import {
  AstrologyPredictionResponse,
  astrologyManager,
  SavedKundliProfile,
} from '../modules/AstrologyManager';
import { themeManager } from '../modules/ThemeManager';
import { soundEffects } from '../modules/SoundEffects';
import { voiceManager } from '../modules/VoiceManager';

interface AstrologerModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultUserName?: string;
  initialSeedBirth?: Partial<BirthDetailsInput> | null;
  initialQuestion?: string | null;
}

type ModalTab = 'kundli' | 'future' | 'dasha';
type ChartStyle = 'north' | 'south';

const QUICK_CITIES = ['New Delhi', 'Jaipur', 'Mumbai', 'Lucknow', 'Patna', 'Bengaluru'];

const QUICK_QUESTIONS = [
  {
    label: 'Sampoorna Bhavishya',
    prompt: 'Meri kundli dekhkar batayein abhi kya chal raha hai aur aage 5 saal mere sath kya hoga?',
  },
  {
    label: 'Career & Paisa',
    prompt: 'Mere career, naukri/business aur aarthik sthiti (paisa) mein aage kab aur kya badlav aayega?',
  },
  {
    label: 'Shadi & Love Life',
    prompt: 'Meri shadi, love life aur parivarik rishton ka bhavishya aur sahi samay kya dikh raha hai?',
  },
  {
    label: 'Agle 2 Saal',
    prompt: 'Aane wale 6 mahine se 2 saal mein kaunse bade avsar aur savdhaniyan rahengi?',
  },
  {
    label: 'Health & Peace',
    prompt: 'Meri health, manasik shanti aur Sade Sati / Dasha ke upay kya karne chahiye?',
  },
];

// North Indian diamond coordinates in 320x320 SVG space (Houses 1..12)
const NORTH_HOUSE_CENTERS: Record<number, { x: number; y: number; rashiYOffset: number }> = {
  1: { x: 160, y: 78, rashiYOffset: -24 },
  2: { x: 80, y: 36, rashiYOffset: -14 },
  3: { x: 38, y: 80, rashiYOffset: -18 },
  4: { x: 80, y: 160, rashiYOffset: -24 },
  5: { x: 38, y: 240, rashiYOffset: -18 },
  6: { x: 80, y: 284, rashiYOffset: -14 },
  7: { x: 160, y: 242, rashiYOffset: -24 },
  8: { x: 240, y: 284, rashiYOffset: -14 },
  9: { x: 282, y: 240, rashiYOffset: -18 },
  10: { x: 240, y: 160, rashiYOffset: -24 },
  11: { x: 282, y: 80, rashiYOffset: -18 },
  12: { x: 240, y: 36, rashiYOffset: -14 },
};

// South Indian 4x4 grid mapping of Rashi index (0=Aries..11=Pisces) -> [row, col]
const SOUTH_SIGN_GRID: { rashiIndex: number; row: number; col: number; label: string }[] = [
  { rashiIndex: 11, row: 0, col: 0, label: 'Meena' },
  { rashiIndex: 0, row: 0, col: 1, label: 'Mesha' },
  { rashiIndex: 1, row: 0, col: 2, label: 'Vrish' },
  { rashiIndex: 2, row: 0, col: 3, label: 'Mithun' },
  { rashiIndex: 10, row: 1, col: 0, label: 'Kumbh' },
  { rashiIndex: 3, row: 1, col: 3, label: 'Karka' },
  { rashiIndex: 9, row: 2, col: 0, label: 'Makar' },
  { rashiIndex: 4, row: 2, col: 3, label: 'Simha' },
  { rashiIndex: 8, row: 3, col: 0, label: 'Dhanu' },
  { rashiIndex: 7, row: 3, col: 1, label: 'Vrishch' },
  { rashiIndex: 6, row: 3, col: 2, label: 'Tula' },
  { rashiIndex: 5, row: 3, col: 3, label: 'Kanya' },
];

export const AstrologerModal: React.FC<AstrologerModalProps> = ({
  isOpen,
  onClose,
  defaultUserName = 'Boss',
  initialSeedBirth = null,
  initialQuestion = null,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [profiles, setProfiles] = useState<SavedKundliProfile[]>(() => astrologyManager.loadProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string | null>(
    () => astrologyManager.getActiveProfile()?.id || null
  );
  const [showBirthForm, setShowBirthForm] = useState<boolean>(() => !astrologyManager.getActiveProfile());
  const [activeTab, setActiveTab] = useState<ModalTab>('kundli');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('north');
  const [expandedMahadasha, setExpandedMahadasha] = useState<string | null>(null);

  // Birth form state
  const [editingProfileId, setEditingProfileId] = useState<string | undefined>(undefined);
  const [nameInput, setNameInput] = useState<string>(defaultUserName);
  const [genderInput, setGenderInput] = useState<'male' | 'female' | 'other'>('male');
  const [birthDateInput, setBirthDateInput] = useState<string>('1998-08-15');
  const [birthTimeInput, setBirthTimeInput] = useState<string>('06:30');
  const [timeUnknownInput, setTimeUnknownInput] = useState<boolean>(false);
  const [placeQuery, setPlaceQuery] = useState<string>('New Delhi, Delhi');
  const [selectedLat, setSelectedLat] = useState<number>(28.6139);
  const [selectedLon, setSelectedLon] = useState<number>(77.209);
  const [selectedTz, setSelectedTz] = useState<number>(5.5);
  const [placeResults, setPlaceResults] = useState<CityGeoEntry[]>([]);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // AI Jyotish state
  const [questionInput, setQuestionInput] = useState<string>(
    'Aage mere jeevan mein career, paisa, shadi aur aane wale saalon mein kya hoga?'
  );
  const [prediction, setPrediction] = useState<AstrologyPredictionResponse | null>(null);
  const [isPredicting, setIsPredicting] = useState<boolean>(false);
  const [isSpeakingVoice, setIsSpeakingVoice] = useState<boolean>(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => setIsDark(resolved === 'dark'));
  }, []);

  useEffect(() => {
    return voiceManager.onSpeakingChange((speaking) => setIsSpeakingVoice(speaking));
  }, []);

  // Refresh saved profiles & apply any seed passed from voice command when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const loaded = astrologyManager.loadProfiles();
    setProfiles(loaded);
    const active = astrologyManager.getActiveProfile();

    if (initialSeedBirth && (initialSeedBirth.birthDate || initialSeedBirth.placeName)) {
      const merged: BirthDetailsInput = {
        name: initialSeedBirth.name || active?.name || defaultUserName || 'Jatak',
        gender: initialSeedBirth.gender || active?.gender || 'male',
        birthDate: initialSeedBirth.birthDate || active?.birthDate || '1998-08-15',
        birthTime: initialSeedBirth.birthTime || active?.birthTime || '12:00',
        timeUnknown: initialSeedBirth.timeUnknown ?? (!initialSeedBirth.birthTime && !active?.birthTime),
        placeName: initialSeedBirth.placeName || active?.placeName || 'New Delhi, Delhi',
        latitude: initialSeedBirth.latitude ?? active?.latitude ?? 28.6139,
        longitude: initialSeedBirth.longitude ?? active?.longitude ?? 77.209,
        timezoneOffsetHours: initialSeedBirth.timezoneOffsetHours ?? active?.timezoneOffsetHours ?? 5.5,
      };
      if (initialSeedBirth.birthDate) {
        const saved = astrologyManager.saveProfile(merged);
        setProfiles(astrologyManager.loadProfiles());
        setActiveProfileId(saved.id);
        setShowBirthForm(false);
      } else {
        setNameInput(merged.name);
        setBirthDateInput(merged.birthDate);
        setBirthTimeInput(merged.birthTime);
        setPlaceQuery(merged.placeName);
        setSelectedLat(merged.latitude);
        setSelectedLon(merged.longitude);
        setSelectedTz(merged.timezoneOffsetHours);
        setShowBirthForm(true);
      }
    } else if (active) {
      setActiveProfileId(active.id);
      setShowBirthForm(false);
    } else {
      setShowBirthForm(true);
      setNameInput(defaultUserName || 'Boss');
    }

    if (initialQuestion) {
      setQuestionInput(initialQuestion);
      setActiveTab('future');
    }
  }, [isOpen, initialSeedBirth, initialQuestion, defaultUserName]);

  // Live place search debounce
  useEffect(() => {
    if (!showPlaceDropdown) return;
    const q = placeQuery.trim();
    const t = setTimeout(() => {
      void astrologyManager.searchBirthPlaces(q).then((res) => {
        setPlaceResults(res);
      });
    }, 220);
    return () => clearTimeout(t);
  }, [placeQuery, showPlaceDropdown]);

  const activeProfile = useMemo(() => {
    if (!activeProfileId) return profiles[0] || null;
    return profiles.find((p) => p.id === activeProfileId) || profiles[0] || null;
  }, [profiles, activeProfileId]);

  const chart: KundliChartResult | null = useMemo(() => {
    if (!activeProfile) return null;
    try {
      return astrologyManager.computeKundli(activeProfile);
    } catch {
      return null;
    }
  }, [activeProfile]);

  useEffect(() => {
    if (chart?.currentMahadasha && !expandedMahadasha) {
      setExpandedMahadasha(chart.currentMahadasha.lord);
    }
  }, [chart?.currentMahadasha?.lord]);

  if (!isOpen) return null;

  const startNewProfile = () => {
    soundEffects.play('click');
    setEditingProfileId(undefined);
    setNameInput(defaultUserName || 'Jatak');
    setGenderInput('male');
    setBirthDateInput('1998-08-15');
    setBirthTimeInput('06:30');
    setTimeUnknownInput(false);
    setPlaceQuery('New Delhi, Delhi');
    setSelectedLat(28.6139);
    setSelectedLon(77.209);
    setSelectedTz(5.5);
    setFormError(null);
    setShowBirthForm(true);
  };

  const startEditActiveProfile = () => {
    if (!activeProfile) return;
    soundEffects.play('click');
    setEditingProfileId(activeProfile.id);
    setNameInput(activeProfile.name);
    setGenderInput(activeProfile.gender || 'male');
    setBirthDateInput(activeProfile.birthDate);
    setBirthTimeInput(activeProfile.birthTime);
    setTimeUnknownInput(Boolean(activeProfile.timeUnknown));
    setPlaceQuery(activeProfile.placeName);
    setSelectedLat(activeProfile.latitude);
    setSelectedLon(activeProfile.longitude);
    setSelectedTz(activeProfile.timezoneOffsetHours);
    setFormError(null);
    setShowBirthForm(true);
  };

  const handleSelectCity = (city: CityGeoEntry) => {
    soundEffects.play('click');
    const label = city.state ? `${city.name}, ${city.state}` : `${city.name}, ${city.country}`;
    setPlaceQuery(label);
    setSelectedLat(city.latitude);
    setSelectedLon(city.longitude);
    setSelectedTz(city.timezoneOffsetHours);
    setShowPlaceDropdown(false);
  };

  const handleSaveAndCompute = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!nameInput.trim()) {
      setFormError('Kripya vyakti ka naam darj karein.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateInput)) {
      setFormError('Valid Janam Tarikh (Birth Date) chunein.');
      return;
    }

    const saved = astrologyManager.saveProfile({
      id: editingProfileId,
      name: nameInput.trim(),
      gender: genderInput,
      birthDate: birthDateInput,
      birthTime: timeUnknownInput ? '12:00' : birthTimeInput || '12:00',
      timeUnknown: timeUnknownInput,
      placeName: placeQuery.trim() || 'New Delhi, Delhi',
      latitude: selectedLat,
      longitude: selectedLon,
      timezoneOffsetHours: selectedTz,
    });

    soundEffects.play('confirm');
    setProfiles(astrologyManager.loadProfiles());
    setActiveProfileId(saved.id);
    setShowBirthForm(false);
    setPrediction(null);
    setActiveTab('kundli');
  };

  const handleDeleteProfile = (id: string) => {
    soundEffects.play('click');
    const next = astrologyManager.deleteProfile(id);
    setProfiles(next);
    setActiveProfileId(next[0]?.id || null);
    setPrediction(null);
    if (next.length === 0) {
      setShowBirthForm(true);
    }
  };

  const runPrediction = async (customPrompt?: string) => {
    if (!chart) return;
    const q = (customPrompt ?? questionInput).trim();
    if (customPrompt) setQuestionInput(customPrompt);
    soundEffects.play('click');
    setActiveTab('future');
    setIsPredicting(true);
    try {
      const resp = await astrologyManager.getAiPrediction(chart, q);
      setPrediction(resp);
      soundEffects.play('confirm');
    } finally {
      setIsPredicting(false);
    }
  };

  const handleSpeakSummary = () => {
    if (isSpeakingVoice) {
      voiceManager.stop();
      return;
    }
    const textToSpeak =
      prediction?.spokenSummary ||
      (chart
        ? `${chart.birth.name} ji ki Vedic Kundli ke hisab se Lagna ${chart.lagna.rashiName}, Chandra Rashi ${chart.moonSign.english} aur Janam Nakshatra ${chart.birthNakshatra.name} Pada ${chart.birthNakshatra.pada} hai. Abhi ${chart.currentMahadasha?.lord || ''} Mahadasha mein ${chart.currentAntardasha?.lord || ''} Antardasha chal rahi hai.`
        : '');
    if (textToSpeak) {
      void voiceManager.speak(textToSpeak);
    }
  };

  // Colors
  const surfaceBg = isDark ? 'bg-[#0d0d0d] text-zinc-100' : 'bg-white text-zinc-900';
  const cardBg = isDark
    ? 'bg-[#171717] border-white/[0.08]'
    : 'bg-zinc-50 border-zinc-200';
  const inputBg = isDark
    ? 'bg-[#141414] border-white/[0.12] text-zinc-100 placeholder-zinc-500'
    : 'bg-white border-zinc-300 text-zinc-900 placeholder-zinc-400';
  const textMuted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const borderSubtle = isDark ? 'border-white/[0.08]' : 'border-zinc-200';

  return (
    <div
      className={`fixed inset-0 z-[85] flex items-center justify-center p-0 sm:p-4 font-sans ${
        isDark ? 'bg-black/80' : 'bg-zinc-900/40'
      }`}
    >
      <div
        className={`w-full max-w-4xl h-full sm:h-[90vh] sm:rounded-3xl border flex flex-col overflow-hidden shadow-2xl ${surfaceBg} ${borderSubtle}`}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${borderSubtle}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                  : 'bg-amber-50 text-amber-600 border border-amber-200'
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold tracking-tight truncate">
                Acharya JARVIS · Vedic Kundli &amp; Jyotish
              </h2>
              <p className={`text-[11px] sm:text-xs truncate ${textMuted}`}>
                Lahiri Chitrapaksha Ayanamsha · Vimshottari Mahadasha · Live Gochar
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {chart && (
              <button
                type="button"
                onClick={handleSpeakSummary}
                className={`h-9 px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isSpeakingVoice
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                    : isDark
                    ? 'bg-[#171717] hover:bg-[#212121] border-white/10 text-emerald-400'
                    : 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-emerald-700'
                }`}
              >
                {isSpeakingVoice ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sunein</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onClose();
              }}
              aria-label="Close Astrologer Studio"
              className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-100 text-zinc-600'
              }`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Saved Profiles Strip */}
        <div
          className={`px-4 sm:px-6 py-2.5 border-b flex items-center gap-2 overflow-x-auto shrink-0 ${borderSubtle} ${
            isDark ? 'bg-[#121212]' : 'bg-zinc-50/80'
          }`}
        >
          <button
            type="button"
            onClick={startNewProfile}
            className="px-3 py-1.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nayi Kundli</span>
          </button>

          {profiles.map((p) => {
            const isSelected = activeProfile?.id === p.id && !showBirthForm;
            return (
              <div
                key={p.id}
                className={`flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-xl border text-xs shrink-0 transition-colors ${
                  isSelected
                    ? isDark
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                    : isDark
                    ? 'bg-[#171717] border-white/[0.08] text-zinc-300'
                    : 'bg-white border-zinc-200 text-zinc-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setActiveProfileId(p.id);
                    astrologyManager.setActiveProfileId(p.id);
                    setShowBirthForm(false);
                    setPrediction(null);
                  }}
                  className="font-medium cursor-pointer"
                >
                  {p.name} ({p.birthDate})
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteProfile(p.id)}
                  title="Delete profile"
                  className={`p-1 rounded-lg cursor-pointer ${
                    isDark ? 'hover:bg-white/10 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-500'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          {activeProfile && !showBirthForm && (
            <button
              type="button"
              onClick={startEditActiveProfile}
              className={`ml-auto px-2.5 py-1 rounded-xl border text-xs flex items-center gap-1 shrink-0 cursor-pointer ${
                isDark
                  ? 'border-white/10 hover:bg-white/10 text-zinc-300'
                  : 'border-zinc-300 hover:bg-zinc-100 text-zinc-700'
              }`}
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit Birth</span>
            </button>
          )}
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {/* Birth Input Form */}
          {showBirthForm && (
            <form
              onSubmit={handleSaveAndCompute}
              className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${cardBg}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-semibold flex items-center gap-2">
                    <Compass className="w-4 h-4 text-amber-400" />
                    <span>Janam Vivaran (Birth Details)</span>
                  </h3>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    Sahi Lagna, Nakshatra aur Mahadasha nikalne ke liye sahi tarikh, samay aur jagah bharein.
                  </p>
                </div>
                {activeProfile && (
                  <button
                    type="button"
                    onClick={() => setShowBirthForm(false)}
                    className={`text-xs underline cursor-pointer ${textMuted}`}
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={`text-xs font-medium flex items-center gap-1.5 mb-1 ${textMuted}`}>
                    <User className="w-3.5 h-3.5" />
                    <span>Vyakti ka Naam</span>
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. Mohit Sharma"
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm outline-none ${inputBg}`}
                  />
                </div>

                <div>
                  <label className={`text-xs font-medium block mb-1 ${textMuted}`}>Gender</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['male', 'female', 'other'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGenderInput(g)}
                        className={`py-2.5 rounded-xl border text-xs font-medium capitalize cursor-pointer transition-colors ${
                          genderInput === g
                            ? 'bg-[#10a37f] border-[#10a37f] text-white'
                            : isDark
                            ? 'bg-[#141414] border-white/10 text-zinc-300'
                            : 'bg-white border-zinc-300 text-zinc-700'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className={`text-xs font-medium flex items-center gap-1.5 mb-1 ${textMuted}`}>
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Janam Tarikh (Date of Birth)</span>
                  </label>
                  <input
                    type="date"
                    value={birthDateInput}
                    onChange={(e) => setBirthDateInput(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm outline-none ${inputBg}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className={`text-xs font-medium flex items-center gap-1.5 ${textMuted}`}>
                      <Clock className="w-3.5 h-3.5" />
                      <span>Janam Samay (Birth Time)</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={timeUnknownInput}
                        onChange={(e) => setTimeUnknownInput(e.target.checked)}
                        className="accent-[#10a37f]"
                      />
                      <span className={textMuted}>Time pata nahi</span>
                    </label>
                  </div>
                  <input
                    type="time"
                    disabled={timeUnknownInput}
                    value={birthTimeInput}
                    onChange={(e) => setBirthTimeInput(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-sm outline-none disabled:opacity-50 ${inputBg}`}
                  />
                </div>
              </div>

              {/* Birth Place Search */}
              <div className="relative">
                <label className={`text-xs font-medium flex items-center gap-1.5 mb-1 ${textMuted}`}>
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Janam Sthan (Birth City)</span>
                </label>
                <input
                  type="text"
                  value={placeQuery}
                  onFocus={() => setShowPlaceDropdown(true)}
                  onChange={(e) => {
                    setPlaceQuery(e.target.value);
                    setShowPlaceDropdown(true);
                  }}
                  placeholder="City type karein (e.g. Jaipur, Lucknow, Patna, Mumbai)"
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm outline-none ${inputBg}`}
                />

                {showPlaceDropdown && placeResults.length > 0 && (
                  <div
                    className={`absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto rounded-xl border shadow-xl z-20 ${
                      isDark ? 'bg-[#1a1a1a] border-white/15' : 'bg-white border-zinc-200'
                    }`}
                  >
                    {placeResults.map((city, idx) => (
                      <button
                        key={`${city.name}_${idx}`}
                        type="button"
                        onClick={() => handleSelectCity(city)}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          isDark ? 'hover:bg-white/10 text-zinc-200' : 'hover:bg-zinc-100 text-zinc-800'
                        }`}
                      >
                        <span className="font-medium truncate">
                          {city.name}
                          {city.state ? `, ${city.state}` : ''} · {city.country}
                        </span>
                        <span className={`text-[10px] font-mono shrink-0 ${textMuted}`}>
                          {city.latitude.toFixed(2)}, {city.longitude.toFixed(2)} (UTC+{city.timezoneOffsetHours})
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  {QUICK_CITIES.map((cName) => {
                    const found = INDIAN_AND_WORLD_CITIES.find((c) => c.name === cName);
                    if (!found) return null;
                    return (
                      <button
                        key={cName}
                        type="button"
                        onClick={() => handleSelectCity(found)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                          isDark
                            ? 'bg-[#141414] hover:bg-[#222] border-white/10 text-zinc-300'
                            : 'bg-white hover:bg-zinc-100 border-zinc-300 text-zinc-700'
                        }`}
                      >
                        {found.name}
                      </button>
                    );
                  })}
                  <span className={`ml-auto text-[11px] font-mono ${textMuted}`}>
                    Lat {selectedLat.toFixed(2)} · Lon {selectedLon.toFixed(2)} · UTC+{selectedTz}
                  </span>
                </div>
              </div>

              {formError && (
                <p className="text-xs text-rose-400 font-medium">{formError}</p>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>Accurate Vedic Kundli Banayein</span>
              </button>
            </form>
          )}

          {/* Computed Chart & Tabs */}
          {chart && !showBirthForm && (
            <>
              {/* Tab Navigation */}
              <div
                className={`p-1 rounded-2xl border grid grid-cols-3 gap-1 ${
                  isDark ? 'bg-[#141414] border-white/[0.08]' : 'bg-zinc-100 border-zinc-200'
                }`}
              >
                {(
                  [
                    { id: 'kundli', label: 'Janam Kundli' },
                    { id: 'future', label: 'Aage Kya Hoga (AI)' },
                    { id: 'dasha', label: 'Dasha & Gochar' },
                  ] as { id: ModalTab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      setActiveTab(t.id);
                    }}
                    className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                      activeTab === t.id
                        ? isDark
                          ? 'bg-[#242424] text-white shadow-sm'
                          : 'bg-white text-zinc-900 shadow-sm'
                        : textMuted
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* TAB 1: JANAM KUNDLI & GRAHA */}
              {activeTab === 'kundli' && (
                <div className="space-y-4">
                  {/* Top Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className={`p-3 rounded-2xl border ${cardBg}`}>
                      <div className={`text-[11px] flex items-center gap-1 ${textMuted}`}>
                        <Compass className="w-3.5 h-3.5 text-amber-400" />
                        <span>Lagna (Ascendant)</span>
                      </div>
                      <div className="text-sm font-semibold mt-1">{chart.lagna.rashiHindi}</div>
                      <div className={`text-[11px] font-mono ${textMuted}`}>
                        {chart.lagna.formattedDegree}
                        {chart.birth.timeUnknown ? ' (Approx Noon)' : ''}
                      </div>
                    </div>

                    <div className={`p-3 rounded-2xl border ${cardBg}`}>
                      <div className={`text-[11px] flex items-center gap-1 ${textMuted}`}>
                        <Moon className="w-3.5 h-3.5 text-sky-400" />
                        <span>Chandra Rashi</span>
                      </div>
                      <div className="text-sm font-semibold mt-1">{chart.moonSign.hindi}</div>
                      <div className={`text-[11px] ${textMuted}`}>Lord: {chart.moonSign.lord}</div>
                    </div>

                    <div className={`p-3 rounded-2xl border ${cardBg}`}>
                      <div className={`text-[11px] flex items-center gap-1 ${textMuted}`}>
                        <Sun className="w-3.5 h-3.5 text-amber-500" />
                        <span>Surya Rashi</span>
                      </div>
                      <div className="text-sm font-semibold mt-1">{chart.sunSign.hindi}</div>
                      <div className={`text-[11px] ${textMuted}`}>Element: {chart.sunSign.element}</div>
                    </div>

                    <div className={`p-3 rounded-2xl border ${cardBg}`}>
                      <div className={`text-[11px] flex items-center gap-1 ${textMuted}`}>
                        <Star className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Janam Nakshatra</span>
                      </div>
                      <div className="text-sm font-semibold mt-1 truncate">
                        {chart.birthNakshatra.name}
                      </div>
                      <div className={`text-[11px] ${textMuted}`}>
                        Pada {chart.birthNakshatra.pada} · Lord {chart.birthNakshatra.lord}
                      </div>
                    </div>
                  </div>

                  {/* Chart + Yogas Split */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    {/* Lagna Chart Visual */}
                    <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">Lagna Kundli (D1 Chakra)</h3>
                          <p className={`text-[11px] ${textMuted}`}>
                            Ayanamsha: {chart.ayanamshaDeg.toFixed(2)}° Lahiri
                          </p>
                        </div>
                        <div
                          className={`p-0.5 rounded-xl border flex text-[11px] ${
                            isDark ? 'bg-[#121212] border-white/10' : 'bg-white border-zinc-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setChartStyle('north')}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                              chartStyle === 'north'
                                ? 'bg-[#10a37f] text-white font-medium'
                                : textMuted
                            }`}
                          >
                            North
                          </button>
                          <button
                            type="button"
                            onClick={() => setChartStyle('south')}
                            className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                              chartStyle === 'south'
                                ? 'bg-[#10a37f] text-white font-medium'
                                : textMuted
                            }`}
                          >
                            South
                          </button>
                        </div>
                      </div>

                      {chartStyle === 'north' ? (
                        <div className="w-full max-w-[320px] mx-auto">
                          <svg
                            viewBox="0 0 320 320"
                            className="w-full h-auto select-none"
                            role="img"
                            aria-label="North Indian Vedic Kundli Chart"
                          >
                            <rect
                              x="2"
                              y="2"
                              width="316"
                              height="316"
                              rx="10"
                              fill={isDark ? '#121212' : '#fffdf8'}
                              stroke={isDark ? '#f59e0b66' : '#d9770688'}
                              strokeWidth="2"
                            />
                            {/* Diagonals */}
                            <line
                              x1="2"
                              y1="2"
                              x2="318"
                              y2="318"
                              stroke={isDark ? '#f59e0b55' : '#d9770677'}
                              strokeWidth="1.5"
                            />
                            <line
                              x1="318"
                              y1="2"
                              x2="2"
                              y2="318"
                              stroke={isDark ? '#f59e0b55' : '#d9770677'}
                              strokeWidth="1.5"
                            />
                            {/* Inner Diamond */}
                            <polygon
                              points="160,2 318,160 160,318 2,160"
                              fill="none"
                              stroke={isDark ? '#f59e0b77' : '#d9770699'}
                              strokeWidth="1.6"
                            />

                            {chart.houses.map((h) => {
                              const pos = NORTH_HOUSE_CENTERS[h.house];
                              const codes = [
                                ...(h.house === 1 ? ['Lg'] : []),
                                ...h.planets.map((p) => `${p.shortCode}${p.isRetrograde ? '*' : ''}`),
                              ];
                              const line1 = codes.slice(0, 3).join(' ');
                              const line2 = codes.slice(3, 6).join(' ');
                              return (
                                <g key={h.house}>
                                  <text
                                    x={pos.x}
                                    y={pos.y + pos.rashiYOffset}
                                    textAnchor="middle"
                                    fontSize="11"
                                    fontWeight="700"
                                    fill={isDark ? '#fbbf24' : '#b45309'}
                                  >
                                    {h.rashiIndex + 1}
                                  </text>
                                  {line1 && (
                                    <text
                                      x={pos.x}
                                      y={pos.y + 2}
                                      textAnchor="middle"
                                      fontSize="11.5"
                                      fontWeight="600"
                                      fill={isDark ? '#e4e4e7' : '#18181b'}
                                    >
                                      {line1}
                                    </text>
                                  )}
                                  {line2 && (
                                    <text
                                      x={pos.x}
                                      y={pos.y + 16}
                                      textAnchor="middle"
                                      fontSize="11"
                                      fontWeight="600"
                                      fill={isDark ? '#a7f3d0' : '#047857'}
                                    >
                                      {line2}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                      ) : (
                        <div className="grid grid-cols-4 gap-1 max-w-[320px] mx-auto">
                          {[0, 1, 2, 3].map((row) =>
                            [0, 1, 2, 3].map((col) => {
                              // Center 2x2 info block
                              if ((row === 1 || row === 2) && (col === 1 || col === 2)) {
                                if (row === 1 && col === 1) {
                                  return (
                                    <div
                                      key={`${row}_${col}`}
                                      className={`col-span-2 row-span-2 rounded-xl border p-2 flex flex-col items-center justify-center text-center ${
                                        isDark
                                          ? 'bg-[#121212] border-amber-500/20'
                                          : 'bg-amber-50/40 border-amber-200'
                                      }`}
                                    >
                                      <span className="text-[11px] font-semibold text-amber-400">
                                        D1 Rashi
                                      </span>
                                      <span className="text-xs font-bold mt-0.5 truncate max-w-full">
                                        {chart.birth.name}
                                      </span>
                                      <span className={`text-[10px] mt-0.5 ${textMuted}`}>
                                        {chart.lagna.rashiName} Lagna
                                      </span>
                                      <span className={`text-[10px] ${textMuted}`}>
                                        {chart.moonSign.english} Moon
                                      </span>
                                    </div>
                                  );
                                }
                                return null;
                              }

                              const cell = SOUTH_SIGN_GRID.find((s) => s.row === row && s.col === col);
                              if (!cell) return null;
                              const isLagnaSign = chart.lagna.rashiIndex === cell.rashiIndex;
                              const signPlanets = chart.planets.filter(
                                (p) => p.rashiIndex === cell.rashiIndex
                              );
                              return (
                                <div
                                  key={`${row}_${col}`}
                                  className={`aspect-square rounded-lg border p-1.5 flex flex-col justify-between text-[10px] ${
                                    isLagnaSign
                                      ? isDark
                                        ? 'bg-amber-500/15 border-amber-500/50'
                                        : 'bg-amber-50 border-amber-400'
                                      : isDark
                                      ? 'bg-[#121212] border-white/10'
                                      : 'bg-white border-zinc-200'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className={`font-medium ${textMuted}`}>{cell.label}</span>
                                    {isLagnaSign && (
                                      <span className="font-bold text-amber-400">Lg</span>
                                    )}
                                  </div>
                                  <div className="font-semibold leading-tight break-words">
                                    {signPlanets
                                      .map((p) => `${p.shortCode}${p.isRetrograde ? '*' : ''}`)
                                      .join(' ')}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className={textMuted}>* = Vakri (Retrograde) · Lg = Lagna</span>
                        <button
                          type="button"
                          onClick={() => void runPrediction()}
                          className="text-[#10a37f] font-semibold hover:underline cursor-pointer"
                        >
                          AI Bhavishya Dekhein →
                        </button>
                      </div>
                    </div>

                    {/* Yogas, Doshas & Quick Dasha Card */}
                    <div className="space-y-3">
                      <div className={`p-4 rounded-2xl border space-y-2.5 ${cardBg}`}>
                        <h3 className="text-sm font-semibold">Shubh Yogas, Dosha &amp; Sade Sati</h3>
                        <div className="space-y-2">
                          {chart.yogasAndDoshas.map((item) => (
                            <div
                              key={item.name}
                              className={`p-2.5 rounded-xl border text-xs ${
                                item.present
                                  ? item.category === 'yoga'
                                    ? isDark
                                      ? 'bg-emerald-500/10 border-emerald-500/25'
                                      : 'bg-emerald-50 border-emerald-200'
                                    : isDark
                                    ? 'bg-amber-500/10 border-amber-500/25'
                                    : 'bg-amber-50 border-amber-200'
                                  : isDark
                                  ? 'bg-[#141414] border-white/[0.06] opacity-75'
                                  : 'bg-white border-zinc-200 opacity-80'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 font-semibold">
                                <span className="flex items-center gap-1.5">
                                  {item.present ? (
                                    item.category === 'yoga' ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                                    )
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" />
                                  )}
                                  <span>{item.name}</span>
                                </span>
                                <span className="text-[10px] uppercase tracking-wide">
                                  {item.present ? 'Active' : 'Absent'}
                                </span>
                              </div>
                              <p className={`mt-1 leading-relaxed ${textMuted}`}>{item.summaryHi}</p>
                            </div>
                          ))}
                        </div>
                      </div>

                      {chart.currentMahadasha && chart.currentAntardasha && (
                        <div
                          className={`p-4 rounded-2xl border ${
                            isDark
                              ? 'bg-[#10a37f]/10 border-[#10a37f]/30'
                              : 'bg-emerald-50 border-emerald-200'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[#10a37f] flex items-center gap-1.5">
                            <Orbit className="w-4 h-4" />
                            <span>Current Active Dasha</span>
                          </div>
                          <div className="text-sm font-bold mt-1">
                            {chart.currentMahadasha.lord} ({chart.currentMahadasha.lordHindi}) MD →{' '}
                            {chart.currentAntardasha.lord} ({chart.currentAntardasha.lordHindi}) AD
                          </div>
                          <div className={`text-xs mt-1 ${textMuted}`}>
                            Antardasha: {chart.currentAntardasha.startIso} se {chart.currentAntardasha.endIso}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 9-Graha Table */}
                  <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                    <div className={`px-4 py-2.5 border-b flex items-center justify-between ${borderSubtle}`}>
                      <h3 className="text-sm font-semibold">Navagraha Sthiti (Sidereal Planetary Positions)</h3>
                      <span className={`text-[11px] ${textMuted}`}>Whole Sign Houses</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className={isDark ? 'bg-[#121212] text-zinc-400' : 'bg-zinc-100 text-zinc-600'}>
                          <tr>
                            <th className="px-3 py-2 font-medium">Graha</th>
                            <th className="px-3 py-2 font-medium">Rashi</th>
                            <th className="px-3 py-2 font-medium">Degree</th>
                            <th className="px-3 py-2 font-medium">Bhav</th>
                            <th className="px-3 py-2 font-medium">Nakshatra</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {chart.planets.map((p) => (
                            <tr key={p.key} className={isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-zinc-50'}>
                              <td className="px-3 py-2 font-semibold whitespace-nowrap">
                                {p.key} <span className={textMuted}>({p.nameHindi})</span>
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">{p.rashiHindi}</td>
                              <td className="px-3 py-2 font-mono whitespace-nowrap">{p.formattedDegree}</td>
                              <td className="px-3 py-2 font-semibold">H{p.house}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {p.nakshatra.name} · P{p.nakshatra.pada}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${
                                    p.dignity === 'Exalted'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : p.dignity === 'Debilitated'
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : p.dignity === 'Own Sign'
                                      ? 'bg-amber-500/15 text-amber-400'
                                      : isDark
                                      ? 'bg-white/5 text-zinc-300'
                                      : 'bg-zinc-200 text-zinc-700'
                                  }`}
                                >
                                  {p.dignity}
                                </span>
                                {p.isRetrograde && (
                                  <span className="ml-1 text-[10px] text-amber-400 font-semibold">
                                    (R)
                                  </span>
                                )}
                                {p.isCombust && (
                                  <span className="ml-1 text-[10px] text-rose-400">(Ast)</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: AAGE KYA HOGA (AI JYOTISH) */}
              {activeTab === 'future' && (
                <div className="space-y-4">
                  <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                    <label className="text-sm font-semibold block">
                      Apna Bhavishya Prashna Puchein (Ask AI Astrologer)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={questionInput}
                        onChange={(e) => setQuestionInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void runPrediction();
                          }
                        }}
                        placeholder="e.g. Aage mere sath kya hoga? Career aur shadi kab hogi?"
                        className={`flex-1 px-3.5 py-2.5 rounded-xl border text-sm outline-none ${inputBg}`}
                      />
                      <button
                        type="button"
                        disabled={isPredicting}
                        onClick={() => void runPrediction()}
                        className="px-4 py-2.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                      >
                        {isPredicting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Ganit &amp; Jyotish...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4" />
                            <span>Predict Future</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_QUESTIONS.map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          disabled={isPredicting}
                          onClick={() => void runPrediction(q.prompt)}
                          className={`px-3 py-1.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            isDark
                              ? 'bg-[#121212] hover:bg-[#222] border-white/10 text-zinc-300'
                              : 'bg-white hover:bg-zinc-100 border-zinc-300 text-zinc-700'
                          }`}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {!prediction && !isPredicting && (
                    <div className={`p-6 rounded-2xl border text-center space-y-2 ${cardBg}`}>
                      <Sparkles className="w-7 h-7 text-amber-400 mx-auto" />
                      <h4 className="text-sm font-semibold">
                        {chart.birth.name} ji ki Kundli Taiyar Hai
                      </h4>
                      <p className={`text-xs max-w-md mx-auto ${textMuted}`}>
                        Upar diye gaye kisi bhi topic par click karein ya apna prashna likhkar{' '}
                        <strong>Predict Future</strong> dabayein — Acharya JARVIS aapke accurate Lagna,
                        Nakshatra, Vimshottari Mahadasha aur Gochar ke adhar par aage ka vistar batayega.
                      </p>
                    </div>
                  )}

                  {prediction && (
                    <div className="space-y-3">
                      {prediction.errorNotice && (
                        <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                          {prediction.errorNotice}
                        </div>
                      )}

                      <div
                        className={`p-4 rounded-2xl border space-y-2 ${
                          isDark
                            ? 'bg-amber-500/10 border-amber-500/30'
                            : 'bg-amber-50 border-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h3 className="text-base font-bold">{prediction.headline}</h3>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${
                              prediction.source === 'gemini_jyotish'
                                ? 'bg-[#10a37f]/20 text-emerald-300'
                                : 'bg-zinc-500/20 text-zinc-300'
                            }`}
                          >
                            {prediction.source === 'gemini_jyotish'
                              ? 'AI Vedic Jyotish'
                              : 'Local Ganit Reading'}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed">{prediction.spokenSummary}</p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className={`p-4 rounded-2xl border space-y-1.5 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-400">
                            Abhi Kya Chal Raha Hai (Current Dasha)
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.currentDashaAnalysis}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-1.5 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                            Aage 6 Mahine se 2 Saal
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.nearFuture6To24Months}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-1.5 md:col-span-2 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-sky-400">
                            Aane Wale 5 Saal ka Roadmap
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.longTerm5YearRoadmap}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-1.5 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                            Career &amp; Paisa
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.careerAndFinance}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-1.5 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-rose-400">
                            Shadi &amp; Relationships
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.marriageAndRelationships}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-1.5 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-teal-400">
                            Health &amp; Manasik Shanti
                          </h4>
                          <p className="text-xs sm:text-sm leading-relaxed">
                            {prediction.healthAndMentalPeace}
                          </p>
                        </div>

                        <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-400">
                            Shubh Sanket
                          </h4>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className={textMuted}>Lucky Numbers:</span>{' '}
                              <strong>{prediction.luckyHighlights.luckyNumbers}</strong>
                            </div>
                            <div>
                              <span className={textMuted}>Colors:</span>{' '}
                              <strong>{prediction.luckyHighlights.luckyColors}</strong>
                            </div>
                            <div>
                              <span className={textMuted}>Days:</span>{' '}
                              <strong>{prediction.luckyHighlights.favorableDays}</strong>
                            </div>
                            <div>
                              <span className={textMuted}>Ishta:</span>{' '}
                              <strong>{prediction.luckyHighlights.rulingDeity}</strong>
                            </div>
                          </div>
                        </div>
                      </div>

                      {prediction.remediesAndUpay.length > 0 && (
                        <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-[#10a37f]">
                            Saral Vedic Upay (Practical Remedies)
                          </h4>
                          <ul className="space-y-1.5 text-xs sm:text-sm">
                            {prediction.remediesAndUpay.map((u, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <CheckCircle2 className="w-4 h-4 text-[#10a37f] shrink-0 mt-0.5" />
                                <span>{u}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <p className={`text-[11px] italic px-1 ${textMuted}`}>{prediction.disclaimer}</p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: MAHADASHA & GOCHAR */}
              {activeTab === 'dasha' && (
                <div className="space-y-4">
                  {/* Upcoming Transitions */}
                  <div className={`p-4 rounded-2xl border space-y-2.5 ${cardBg}`}>
                    <h3 className="text-sm font-semibold">Aane Wali Antardashayein (Upcoming Transitions)</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {chart.upcomingAntardashas.map((u, i) => (
                        <div
                          key={`${u.mahadashaLord}_${u.antardasha.lord}_${i}`}
                          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                            u.antardasha.isCurrent
                              ? isDark
                                ? 'bg-[#10a37f]/15 border-[#10a37f]/40'
                                : 'bg-emerald-50 border-emerald-300'
                              : isDark
                              ? 'bg-[#121212] border-white/[0.08]'
                              : 'bg-white border-zinc-200'
                          }`}
                        >
                          <div>
                            <div className="font-semibold">
                              {u.mahadashaLord} → {u.antardasha.lord} ({u.antardasha.lordHindi})
                            </div>
                            <div className={`text-[11px] font-mono ${textMuted}`}>
                              {u.antardasha.startIso} to {u.antardasha.endIso}
                            </div>
                          </div>
                          {u.antardasha.isCurrent && (
                            <span className="px-2 py-0.5 rounded-lg bg-[#10a37f] text-white text-[10px] font-semibold">
                              Active
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 120-Year Vimshottari Mahadasha Accordion */}
                  <div className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
                    <h3 className="text-sm font-semibold">120-Year Vimshottari Mahadasha Chakra</h3>
                    <div className="space-y-2">
                      {chart.mahadashas.map((md) => {
                        const isExpanded = expandedMahadasha === md.lord;
                        return (
                          <div
                            key={`${md.lord}_${md.startIso}`}
                            className={`rounded-xl border overflow-hidden ${
                              md.isCurrent
                                ? isDark
                                  ? 'border-amber-500/40 bg-amber-500/5'
                                  : 'border-amber-300 bg-amber-50/50'
                                : isDark
                                ? 'border-white/[0.08] bg-[#121212]'
                                : 'border-zinc-200 bg-white'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedMahadasha(isExpanded ? null : md.lord)
                              }
                              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-semibold">
                                  {md.lord} ({md.lordHindi}) · {md.durationYears} yrs
                                </span>
                                {md.isCurrent && (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-400 text-[10px] font-semibold">
                                    Active Now
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className={`font-mono text-[11px] ${textMuted}`}>
                                  {md.startIso} → {md.endIso}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </div>
                            </button>

                            {isExpanded && (
                              <div className={`px-3.5 pb-3 pt-1 border-t grid grid-cols-1 sm:grid-cols-3 gap-1.5 ${borderSubtle}`}>
                                {md.antardashas.map((ad) => (
                                  <div
                                    key={`${ad.lord}_${ad.startIso}`}
                                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                      ad.isCurrent
                                        ? 'border-[#10a37f] bg-[#10a37f]/15 font-semibold'
                                        : isDark
                                        ? 'border-white/[0.06] bg-[#171717]'
                                        : 'border-zinc-200 bg-zinc-50'
                                    }`}
                                  >
                                    <div>
                                      {md.lord.slice(0, 2)}-{ad.lord} ({ad.lordHindi})
                                    </div>
                                    <div className={`font-mono text-[10px] ${textMuted}`}>
                                      {ad.startIso} → {ad.endIso}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Gochar Transits */}
                  <div className={`p-4 rounded-2xl border space-y-2.5 ${cardBg}`}>
                    <h3 className="text-sm font-semibold">Aaj ke Gochar (Live Planetary Transits)</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {chart.gocharToday.map((g) => (
                        <div
                          key={g.key}
                          className={`p-3 rounded-xl border text-xs space-y-1 ${
                            isDark
                              ? 'bg-[#121212] border-white/[0.08]'
                              : 'bg-white border-zinc-200'
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span>
                              {g.key} ({g.nameHindi}) {g.isRetrograde ? '· Vakri' : ''}
                            </span>
                            <span className="text-amber-400">{g.rashiHindi}</span>
                          </div>
                          <div className={`text-[11px] ${textMuted}`}>{g.impactHi}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
