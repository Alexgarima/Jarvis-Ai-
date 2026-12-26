export type OrbState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'paused'
  | 'switching'
  | 'model_loading';
export type LiveModePhase = OrbState;

export type OfflineModePreference = 'auto' | 'online' | 'offline';
export type ConnectionModeState = 'online' | 'offline' | 'switching';
export type VoiceLanguageOption = 'auto' | 'hi' | 'hinglish' | 'en';
export type CustomVoiceEngineType = 'acoustic_calibration' | 'neural_clone_server';

export type AppPermissionKey =
  | 'open_apps'
  | 'youtube_play'
  | 'whatsapp_messaging'
  | 'instagram_follow_msg'
  | 'music_storage'
  | 'accessibility_service'
  | 'microphone'
  | 'overlay_display'
  | 'contacts_call'
  | 'call_phone'
  | 'call_assistant'
  | 'gmail_access'
  | 'sms_read';

export interface AppPermission {
  key: AppPermissionKey;
  title: string;
  description: string;
  icon: string;
  granted: boolean;
  requiredFor: string[];
}

export type UniversalInAppActionType =
  | 'OPEN_APP'
  | 'SEARCH_IN_APP'
  | 'SELECT_RESULT'
  | 'OPEN_CONTENT'
  | 'PLAY_CONTENT'
  | 'PAUSE_CONTENT'
  | 'RESUME_CONTENT'
  | 'NEXT_CONTENT'
  | 'PREVIOUS_CONTENT'
  | 'TYPE_TEXT'
  | 'SEND_MESSAGE'
  | 'SEARCH_CONTACT'
  | 'OPEN_PROFILE'
  | 'OPEN_SETTINGS_PAGE'
  | 'SELECT_ITEM'
  | 'SHARE_CONTENT'
  | 'SAVE_CONTENT'
  | 'ADD_TO_FAVORITES'
  | 'REMOVE_FROM_FAVORITES'
  | 'GET_INFORMATION'
  | 'FILTER_CONTENT'
  | 'SHOW_RESULTS';

export interface VisualPhotoMatch {
  id: string;
  displayName: string;
  albumName?: string;
  timestamp: number;
  previewUrl: string;
  contentUri?: string;
  confidence: number;
  visualDescription: string;
  matchedReason: string;
}

export interface WebSourceLink {
  title: string;
  url: string;
  platform: string;
  category?: 'train' | 'flight' | 'bus' | 'metro' | 'hotel' | 'shopping' | 'food' | 'movie' | 'web';
  priceOrFare?: string;
  price?: string;
  details?: string;
  linkType: 'exact_page' | 'official_search_page' | 'official_homepage' | 'unavailable';
  isRecommended?: boolean;
  verifiedDomain?: string;
}

export interface AppCapabilityProfile {
  installed: boolean;
  appName: string;
  packageName: string;
  launchActivity?: string;
  supportsSearchIntent: boolean;
  supportsMediaPlayFromSearch: boolean;
  supportsSendText: boolean;
  supportsSmsSendTo: boolean;
  supportsDeepLinks: boolean;
  accessibilityEnabled: boolean;
  supportedUniversalActions: UniversalInAppActionType[];
  webFallbackUrl?: string;
  searchDeepLinkTemplate?: string;
  playDeepLinkTemplate?: string;
  messageDeepLinkTemplate?: string;
  isDynamicallyDiscovered?: boolean;
}

export interface ResearchMetadata {
  mode: 'google_search' | 'web_fallback';
  queries: string[];
  checkedAt?: string;
  urlContextUsed?: boolean;
}

export interface StructuredAction {
  app: string;
  screen: string;
  element: string;
  text?: string;
  recipient?: string;
  additionalMessage?: string;
  action:
    | 'open'
    | 'set_alarm'
    | 'set_timer'
    | 'open_assistant_settings'
    | 'open_profile'
    | 'search'
    | 'compose'
    | 'call'
    | 'play'
    | 'navigate'
    | 'toggle_setting'
    | 'follow'
    | 'follow_and_dm'
    | 'dm'
    | 'read_notifications'
    | 'read_contact'
    | 'check_email'
    | 'check_email_safety'
    | 'read_messages'
    | 'universal_in_app'
    | 'visual_gallery_search'
    | 'web_search_compare'
    | 'request_contact_permission'
    | 'request_call_permission'
    | 'open_call_assistant'
    | 'open_apk_studio'
    | 'open_terminal'
    | 'open_astrologer'
    | 'open_photo_editor'
    | 'launch_dynamic_feature'
    | 'set_uid'
    | 'open_account'
    | 'live_mode_control'
    | 'youtube_control'
    | 'whatsapp_control'
    | 'app_ui_control'
    | 'switch_companion_persona'
    | 'none';
  photoEditPrompt?: string;
  astrologySeed?: {
    name?: string;
    birthDate?: string;
    birthTime?: string;
    timeUnknown?: boolean;
    placeName?: string;
    latitude?: number;
    longitude?: number;
    timezoneOffsetHours?: number;
    question?: string;
  };
  companionPersona?: CompanionPersona;
  relationshipMode?: RelationshipMode;
  confirmationRequired?: boolean;
  confirmedByUser?: boolean;
  alreadyExecuted?: boolean;
  deepLink?: string;
  androidIntent?: string;
  requiredPermission?: AppPermissionKey;
  universalIntent?: UniversalInAppActionType;
  targetAppPackage?: string;
  targetQuery?: string;
  targetPerson?: string;
  targetPhoneNumber?: string;
  alarmHour?: number;
  alarmMinute?: number;
  timerSeconds?: number;
  messagePayload?: string;
  autoSend?: boolean;
  autoPlay?: boolean;
  liveControlAction?:
    | 'start'
    | 'stop'
    | 'pause'
    | 'resume'
    | 'return_to_jarvis'
    | 'cancel'
    | 'mute'
    | 'floating_orb_on'
    | 'floating_orb_off';
  youtubeControl?: {
    subAction:
      | 'open'
      | 'search'
      | 'play'
      | 'play_query'
      | 'pause'
      | 'fullscreen'
      | 'seek_forward'
      | 'seek_backward'
      | 'open_channel'
      | 'play_latest_video'
      | 'open_comments'
      | 'close';
    query?: string;
    targetChannel?: string;
    targetSinger?: string;
    excludeIds?: string[];
    seekSeconds?: number;
  };
  whatsappControl?: {
    subAction:
      | 'open'
      | 'open_chat'
      | 'search_chats'
      | 'read_visible_messages'
      | 'draft_message'
      | 'send_confirmed_message'
      | 'navigate_back';
    contact?: string;
    query?: string;
    messageText?: string;
    confirmedByUser?: boolean;
  };
  accessibilityControl?: {
    command:
      | 'OPEN_APP'
      | 'CLICK_TEXT'
      | 'ENTER_TEXT'
      | 'SCROLL'
      | 'GLOBAL_BACK'
      | 'GLOBAL_HOME'
      | 'RECENTS'
      | 'READ_SCREEN'
      | 'DISMISS_UNEXPECTED_POPUP';
    packageName?: string;
    targetText?: string;
    text?: string;
    direction?: 'up' | 'down' | 'left' | 'right';
  };
  executionMethod?:
    | 'direct_intent'
    | 'deep_link'
    | 'media_search_intent'
    | 'sms_composer_intent'
    | 'accessibility_automation'
    | 'visual_ai_search'
    | 'web_fallback'
    | 'unsupported';
  verificationStatus?:
    | 'verified_complete'
    | 'partial_opened_or_typed'
    | 'requires_user_action'
    | 'failed'
    | 'not_installed'
    | 'permission_denied';
  verificationReport?: string;
  visualSearchMatches?: VisualPhotoMatch[];
  sourceLinks?: WebSourceLink[];
  recommendedOption?: WebSourceLink;
  researchMeta?: ResearchMetadata;
  multiStepSequence?: {
    step: number;
    title: string;
    description: string;
  }[];
  missingAppOffer?: MissingAppOffer;
  requiresInstallOffer?: boolean;
  dynamicFeatureId?: string;
  selfHealSummary?: string[];
}

export interface MissingAppOffer {
  appName: string;
  packageName?: string;
  playStoreUrl: string;
  playStoreWebUrl: string;
  status?: 'pending' | 'installing' | 'cancelled';
}

export interface ChatMessage {
  id: string;
  sessionId?: string;
  sender: 'user' | 'jarvis';
  text: string;
  displayText?: string;
  imageUrl?: string;
  timestamp: number;
  structuredAction?: StructuredAction;
  sourceLinks?: WebSourceLink[];
  researchMeta?: ResearchMetadata;
  status?: 'pending' | 'confirmed' | 'executed' | 'cancelled';
  suggestedFollowups?: string[];
  permissionWarning?: AppPermissionKey;
  missingAppOffer?: MissingAppOffer;
  dynamicFeatureId?: string;
  selfHealSummary?: string[];
}

export interface ClonedVoiceData {
  sampleAudioUrl?: string;
  calibratedPitch: number;
  calibratedRate: number;
  recordedAt: number;
  pitchHz?: number;
  sampleDurationSec?: number;
  sampleText?: string;
  isRealMic?: boolean;
  engineType?: CustomVoiceEngineType;
  consentConfirmed?: boolean;
  consentConfirmedAt?: number;
  sampleId?: string;
  sampleCount?: number;
  languagePreference?: VoiceLanguageOption;
  cloneServerUrl?: string;
  profileName?: string;
}

export interface VoiceProfile {
  id: string;
  name: string;
  description: string;
  type: 'jarvis' | 'mohit' | 'friday' | 'titan' | 'custom' | 'clone';
  pitch: number;
  rate: number;
  volume: number;
  lang: string;
  voiceURI?: string;
  isCustom?: boolean;
  clonedData?: ClonedVoiceData;
}

export interface AndroidApp {
  id: string;
  name: string;
  packageName: string;
  category: 'social' | 'media' | 'system' | 'tools' | 'communication';
  icon: string;
  deepLinkScheme: string;
  webFallback?: string;
  supportedActions: string[];
  sampleCommands: string[];
}

export interface AccessibilityStep {
  step: number;
  label: string;
  targetElement: string;
  targetScreen: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  actionType: 'locate' | 'type' | 'click' | 'intent';
  detail: string;
}

export interface VoiceMatchProfile {
  enrolled: boolean;
  enrolledAt: number;
  expectedPitchHz: number;
  pitchRangeHz: [number, number];
  spectralCentroid?: number;
  wakePhrase: string;
  confidenceThreshold?: number;
  sampleAudioUrl?: string;
  trainingPassesCompleted: number;
}

export type VoiceStyle = 'calm' | 'normal' | 'energetic';
export type InteractionMode = 'text_only' | 'voice_only' | 'text_and_voice';
export type CompanionPersona = 'jarvis' | 'friday';
export type RelationshipMode = 'friend' | 'partner';

export interface JarvisSettings {
  userName: string;
  wakeWordEnabled: boolean;
  wakeWord: string;
  selectedVoiceId: string;
  selectedSystemVoiceURI?: string | null;
  voiceSpeed: number;
  voicePitch: number;
  voiceVolume: number;
  voiceStyle?: VoiceStyle;
  interactionMode?: InteractionMode;
  companionRelationshipMode?: RelationshipMode;
  hapticFeedback: boolean;
  soundEffects: boolean;
  accessibilityServiceEnabled: boolean;
  preferredLanguage: 'auto' | 'hi-IN' | 'en-IN' | 'en-US';
  customVoices: VoiceProfile[];
  permissions: Record<AppPermissionKey, boolean>;
  replyInUserVoiceEnabled?: boolean;
  clonedVoice?: ClonedVoiceData;
  voiceMatchEnabled?: boolean;
  voiceMatchProfile?: VoiceMatchProfile;
  themeMode?: 'system' | 'dark' | 'light';
  autoSpeakEnabled?: boolean;
  autoSpeakExplicitlyDisabled?: boolean;
  allowOfflineDeviceVoiceFallback?: boolean;
  autoResearchEnabled?: boolean;
  floatingOrbEnabled?: boolean;
  backgroundLiveListeningEnabled?: boolean;
  callAssistantEnabled?: boolean;
  announceIncomingCalls?: boolean;
  autoSpeakerOnAiAnswer?: boolean;
}

export type JarvisEmotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'sad'
  | 'stressed'
  | 'frustrated'
  | 'playful'
  | 'curious';

export interface ExtractedMemoryCandidate {
  content: string;
  category?: 'preference' | 'personal' | 'note' | 'contact' | 'general';
}

