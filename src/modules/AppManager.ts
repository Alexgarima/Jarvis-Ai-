// Gemini / maintainer note: owns known-app metadata, Android PackageManager discovery, capability inspection and launch routing. Check this manager before adding another app-launch path.
import {
  AndroidApp,
  AppCapabilityProfile,
  UniversalInAppActionType,
} from '../types/jarvis';

export interface ExtendedAppMetadata extends AndroidApp {
  aliases?: string[];
  launchActivity?: string;
  supportsSearchIntent?: boolean;
  supportsMediaPlayFromSearch?: boolean;
  supportsSendText?: boolean;
  supportsSmsSendTo?: boolean;
  searchDeepLinkTemplate?: string;
  playDeepLinkTemplate?: string;
  messageDeepLinkTemplate?: string;
  supportedUniversalActions?: UniversalInAppActionType[];
  isDynamicallyDiscovered?: boolean;
}

export const ANDROID_APPS: ExtendedAppMetadata[] = [
  {
    id: 'youtubemorphe',
    name: 'YouTube Morphe',
    packageName: 'app.morphe.android.youtube',
    aliases: [
      'morphe',
      'youtube morphe',
      'yt morphe',
      'morphe app',
      'youtube morphe app',
      'morphe youtube',
      'morphe player',
      'com.morphe.android.youtube',
      'app.morphe.android.youtube',
    ],
    category: 'media',
    icon: 'youtube',
    deepLinkScheme:
      'intent://#Intent;package=app.morphe.android.youtube;end',
    webFallback: undefined,
    searchDeepLinkTemplate:
      'intent://results?q={query}#Intent;package=app.morphe.android.youtube;action=android.intent.action.SEARCH;S.query={query};end',
    playDeepLinkTemplate:
      'intent://results?q={query}#Intent;package=app.morphe.android.youtube;action=android.media.action.MEDIA_PLAY_FROM_SEARCH;S.query={query};end',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportsSendText: false,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'OPEN_CONTENT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'NEXT_CONTENT',
      'PREVIOUS_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'mere Youtube Morphe app Arijit Singh ka song play karo',
      'YouTube Morphe kholo',
      'YouTube Morphe mein video chalao',
    ],
  },
  {
    id: 'youtuberevanced',
    name: 'YouTube ReVanced',
    packageName: 'app.revanced.android.youtube',
    aliases: [
      'revanced',
      'youtube revanced',
      'yt revanced',
      'revanced youtube',
      'vanced',
      'youtube vanced',
    ],
    category: 'media',
    icon: 'youtube',
    deepLinkScheme: 'intent://#Intent;package=app.revanced.android.youtube;end',
    webFallback: 'https://www.youtube.com',
    searchDeepLinkTemplate:
      'intent://results?q={query}#Intent;package=app.revanced.android.youtube;action=android.intent.action.SEARCH;end',
    playDeepLinkTemplate:
      'intent://results?q={query}#Intent;package=app.revanced.android.youtube;action=android.media.action.MEDIA_PLAY_FROM_SEARCH;end',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportsSendText: false,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'OPEN_CONTENT',
      'PLAY_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'YouTube ReVanced kholo',
      'YouTube ReVanced mein Arijit Singh play karo',
    ],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    packageName: 'com.google.android.youtube',
    aliases: ['yt', 'you tube', 'यूट्यूब'],
    category: 'media',
    icon: 'youtube',
    deepLinkScheme: 'vnd.youtube://',
    webFallback: 'https://www.youtube.com',
    searchDeepLinkTemplate: 'https://www.youtube.com/results?search_query={query}',
    playDeepLinkTemplate: 'vnd.youtube://results?q={query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportsSendText: false,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'OPEN_CONTENT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'NEXT_CONTENT',
      'PREVIOUS_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'YouTube kholo',
      'Jarvis YouTube par Arijit Singh ka song chalao',
      'YouTube par BGMI 120 FPS search karo',
    ],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    packageName: 'com.instagram.android',
    aliases: ['insta', 'ig', 'इंस्टाग्राम', 'इंस्टा'],
    category: 'social',
    icon: 'instagram',
    deepLinkScheme: 'instagram://',
    webFallback: 'https://www.instagram.com',
    searchDeepLinkTemplate: 'https://www.instagram.com/{query}/',
    supportsSearchIntent: true,
    supportsSendText: true,
    supportedActions: ['open', 'search', 'profile', 'reels', 'follow', 'dm'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'OPEN_PROFILE',
      'TYPE_TEXT',
      'SEND_MESSAGE',
      'SHARE_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'Instagram kholo',
      'Jarvis Instagram par Talha Anjum search karo',
      'Instagram par Jonathan Gaming ko follow karo',
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    packageName: 'com.whatsapp',
    aliases: ['wa', 'whats app', 'व्हाट्सएप'],
    category: 'communication',
    icon: 'message-circle',
    deepLinkScheme: 'intent://app/#Intent;scheme=whatsapp;package=com.whatsapp;end',
    webFallback: 'https://wa.me/status',
    messageDeepLinkTemplate: 'https://wa.me/{phone}?text={message}',
    supportsSearchIntent: true,
    supportsSendText: true,
    supportedActions: ['open', 'compose', 'send_message', 'call'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_CONTACT',
      'TYPE_TEXT',
      'SEND_MESSAGE',
      'SHARE_CONTENT',
    ],
    sampleCommands: [
      'WhatsApp kholo',
      'WhatsApp par Rahul ko message bhejo ki kal aaunga',
    ],
  },
  {
    id: 'messages',
    name: 'Messages',
    packageName: 'com.google.android.apps.messaging',
    aliases: ['sms', 'text message', 'message app', 'android messages', 'मैसेज', 'एसएमएस'],
    category: 'communication',
    icon: 'message-square',
    deepLinkScheme: 'sms:',
    webFallback: '',
    messageDeepLinkTemplate: 'sms:{phone}?body={message}',
    supportsSmsSendTo: true,
    supportsSendText: true,
    supportedActions: ['open', 'compose', 'send_message'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_CONTACT',
      'TYPE_TEXT',
      'SEND_MESSAGE',
    ],
    sampleCommands: [
      'Jarvis Messages खोलो',
      'Jarvis Rahul ko text message mein type karo ki kal aaunga',
      'Jarvis कोई नया message आया है?',
    ],
  },
  {
    id: 'hotstar',
    name: 'JioHotstar (Disney+ Hotstar)',
    packageName: 'in.startv.hotstar',
    aliases: ['hotstar', 'jiohotstar', 'jio hotstar', 'disney hotstar', 'हॉटस्टार', 'जियो हॉटस्टार'],
    category: 'media',
    icon: 'play-circle',
    deepLinkScheme: 'hotstar://',
    webFallback: 'https://www.hotstar.com/in',
    searchDeepLinkTemplate: 'https://www.hotstar.com/in/explore?search_query={query}',
    playDeepLinkTemplate: 'https://www.hotstar.com/in/explore?search_query={query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'OPEN_CONTENT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'Jarvis Hotstar mein Hushal S2 chalao',
      'Hotstar par live cricket match chalao',
    ],
  },
  {
    id: 'spotify',
    name: 'Spotify',
    packageName: 'com.spotify.music',
    aliases: ['spotify music', 'स्पॉटिफाई'],
    category: 'media',
    icon: 'music',
    deepLinkScheme: 'spotify://',
    webFallback: 'https://open.spotify.com',
    searchDeepLinkTemplate: 'https://open.spotify.com/search/{query}',
    playDeepLinkTemplate: 'spotify:search:{query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'NEXT_CONTENT',
      'PREVIOUS_CONTENT',
      'ADD_TO_FAVORITES',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'Jarvis Spotify par Arijit Singh play karo',
      'Spotify mein Kesariya song chalao',
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    packageName: 'org.telegram.messenger',
    aliases: ['tg', 'टेलीग्राम'],
    category: 'communication',
    icon: 'message-circle',
    deepLinkScheme: 'tg://',
    webFallback: 'https://web.telegram.org',
    searchDeepLinkTemplate: 'https://t.me/{query}',
    messageDeepLinkTemplate: 'tg://msg?text={message}&to={phone}',
    supportsSearchIntent: true,
    supportsSendText: true,
    supportedActions: ['open', 'search', 'compose', 'send_message'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SEARCH_CONTACT',
      'TYPE_TEXT',
      'SEND_MESSAGE',
      'SHARE_CONTENT',
    ],
    sampleCommands: [
      'Jarvis Telegram par Rahul ko hello bhejo',
      'Telegram kholo',
    ],
  },
  {
    id: 'gallery',
    name: 'Gallery & Photos',
    packageName: 'com.google.android.apps.photos',
    aliases: ['gallery', 'photos', 'google photos', 'my photos', 'album', 'गैलरी', 'फोटो'],
    category: 'media',
    icon: 'camera',
    deepLinkScheme: 'content://media/internal/images/media',
    webFallback: 'https://photos.google.com',
    searchDeepLinkTemplate: 'https://photos.google.com/search/{query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search', 'filter_content', 'show_results'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'FILTER_CONTENT',
      'SHOW_RESULTS',
      'OPEN_CONTENT',
      'SHARE_CONTENT',
    ],
    sampleCommands: [
      'Jarvis Gallery mein meri sunglasses wali photo dhoondo',
      'Gallery kholo',
    ],
  },
  {
    id: 'chrome',
    name: 'Google Chrome',
    packageName: 'com.android.chrome',
    aliases: ['chrome', 'browser', 'google', 'क्रोम', 'गूगल'],
    category: 'tools',
    icon: 'compass',
    deepLinkScheme: 'googlechrome://',
    webFallback: 'https://www.google.com',
    searchDeepLinkTemplate: 'https://www.google.com/search?q={query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search', 'navigate'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'OPEN_CONTENT',
      'GET_INFORMATION',
      'SHOW_RESULTS',
    ],
    sampleCommands: [
      'Chrome kholo',
      'Jarvis Chrome mein Rajasthan weather search karo',
    ],
  },
  {
    id: 'netflix',
    name: 'Netflix',
    packageName: 'com.netflix.mediaclient',
    aliases: ['नेटफ्लिक्स'],
    category: 'media',
    icon: 'play-circle',
    deepLinkScheme: 'nflx://',
    webFallback: 'https://www.netflix.com',
    searchDeepLinkTemplate: 'https://www.netflix.com/search?q={query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: ['Jarvis Netflix par Money Heist chalao'],
  },
  {
    id: 'primevideo',
    name: 'Amazon Prime Video',
    packageName: 'com.amazon.avod.thirdpartyclient',
    aliases: ['prime video', 'amazon prime', 'प्राइम वीडियो'],
    category: 'media',
    icon: 'play-circle',
    deepLinkScheme: 'primevideo://',
    webFallback: 'https://www.primevideo.com',
    searchDeepLinkTemplate: 'https://www.primevideo.com/search/ref=atv_nb_sr?phrase={query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'RESUME_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: ['Prime Video mein Mirzapur search karo'],
  },
  {
    id: 'jiocinema',
    name: 'JioCinema',
    packageName: 'com.jio.media.ondemand',
    aliases: ['jio cinema', 'जियो सिनेमा'],
    category: 'media',
    icon: 'play-circle',
    deepLinkScheme: 'jiocinema://',
    webFallback: 'https://www.jiocinema.com',
    searchDeepLinkTemplate: 'https://www.jiocinema.com/search/{query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'PLAY_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: ['JioCinema mein IPL live chalao'],
  },
  {
    id: 'youtubemusic',
    name: 'YouTube Music',
    packageName: 'com.google.android.apps.youtube.music',
    aliases: ['yt music', 'youtube music'],
    category: 'media',
    icon: 'music',
    deepLinkScheme: 'youtubemusic://',
    webFallback: 'https://music.youtube.com',
    searchDeepLinkTemplate: 'https://music.youtube.com/search?q={query}',
    supportsSearchIntent: true,
    supportsMediaPlayFromSearch: true,
    supportedActions: ['open', 'search', 'play'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'PLAY_CONTENT',
      'PAUSE_CONTENT',
      'NEXT_CONTENT',
      'PREVIOUS_CONTENT',
    ],
    sampleCommands: ['YouTube Music par Arijit Singh chalao'],
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    packageName: 'com.flipkart.android',
    aliases: ['फ्लिपकार्ट'],
    category: 'tools',
    icon: 'shopping-bag',
    deepLinkScheme: 'flipkart://',
    webFallback: 'https://www.flipkart.com',
    searchDeepLinkTemplate: 'https://www.flipkart.com/search?q={query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search', 'filter_content'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'FILTER_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: ['Flipkart mein iPhone 16 search karo'],
  },
  {
    id: 'amazon',
    name: 'Amazon Shopping',
    packageName: 'in.amazon.mShop.android.shopping',
    aliases: ['amazon', 'अमेज़न'],
    category: 'tools',
    icon: 'shopping-bag',
    deepLinkScheme: 'com.amazon.mobile.shopping://',
    webFallback: 'https://www.amazon.in',
    searchDeepLinkTemplate: 'https://www.amazon.in/s?k={query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search', 'filter_content'],
    supportedUniversalActions: [
      'OPEN_APP',
      'SEARCH_IN_APP',
      'SELECT_RESULT',
      'FILTER_CONTENT',
      'SHOW_RESULTS',
    ],
    sampleCommands: ['Amazon par gaming headphones search karo'],
  },
  {
    id: 'zomato',
    name: 'Zomato',
    packageName: 'com.application.zomato',
    aliases: ['ज़ोमैटो'],
    category: 'tools',
    icon: 'shopping-bag',
    deepLinkScheme: 'zomato://',
    webFallback: 'https://www.zomato.com',
    searchDeepLinkTemplate: 'https://www.zomato.com/search?q={query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_IN_APP', 'SELECT_RESULT', 'SHOW_RESULTS'],
    sampleCommands: ['Zomato mein pizza search karo'],
  },
  {
    id: 'calculator',
    name: 'Calculator',
    packageName: 'com.google.android.calculator',
    category: 'tools',
    icon: 'calculator',
    deepLinkScheme: 'calculator://',
    webFallback: 'https://www.google.com/search?q=calculator',
    supportedActions: ['open', 'calculate'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['Calculator kholo'],
  },
  {
    id: 'settings',
    name: 'System Settings',
    packageName: 'com.android.settings',
    aliases: ['setting', 'सेटिंग्स', 'सेटिंग'],
    category: 'system',
    icon: 'settings',
    deepLinkScheme: 'intent:#Intent;action=android.settings.SETTINGS;end',
    webFallback: '',
    supportedActions: ['open', 'toggle_wifi', 'toggle_bluetooth', 'accessibility'],
    supportedUniversalActions: ['OPEN_APP', 'OPEN_SETTINGS_PAGE'],
    sampleCommands: [
      'Settings kholo',
      'Bluetooth settings kholo',
      'Accessibility service open karo',
    ],
  },
  {
    id: 'camera',
    name: 'Camera',
    packageName: 'com.android.camera',
    aliases: ['कैमरा'],
    category: 'media',
    icon: 'camera',
    deepLinkScheme: 'intent:#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end',
    webFallback: '',
    supportedActions: ['open', 'take_photo', 'take_video'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['Camera kholo'],
  },
  {
    id: 'clock',
    name: 'Clock & Alarms',
    packageName: 'com.google.android.deskclock',
    aliases: ['alarm', 'timer', 'अलार्म'],
    category: 'tools',
    icon: 'clock',
    deepLinkScheme: 'intent:#Intent;action=android.intent.action.SHOW_ALARMS;end',
    webFallback: '',
    supportedActions: ['open', 'set_alarm', 'set_timer'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['Kal subah 7 baje ka alarm lagao'],
  },
  {
    id: 'phone',
    name: 'Phone Dialer',
    packageName: 'com.google.android.dialer',
    aliases: ['dialer', 'call app'],
    category: 'communication',
    icon: 'phone',
    deepLinkScheme: 'tel:',
    webFallback: '',
    supportedActions: ['open', 'call'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_CONTACT'],
    sampleCommands: ['Phone dialer kholo', 'Papa ko call lagao'],
  },
  {
    id: 'maps',
    name: 'Google Maps',
    packageName: 'com.google.android.apps.maps',
    aliases: ['map', 'navigation', 'मैप्स'],
    category: 'tools',
    icon: 'map-pin',
    deepLinkScheme: 'geo:0,0?q=',
    webFallback: 'https://maps.google.com',
    searchDeepLinkTemplate: 'https://www.google.com/maps/search/?api=1&query={query}',
    supportsSearchIntent: true,
    supportedActions: ['open', 'navigate', 'search'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_IN_APP', 'SHOW_RESULTS'],
    sampleCommands: ['Google Maps kholo', 'Maps mein Jaipur railway station search karo'],
  },
  {
    id: 'freefire',
    name: 'Free Fire',
    packageName: 'com.dts.freefireth',
    aliases: ['ff', 'freefire', 'फ्री फायर'],
    category: 'media',
    icon: 'gamepad-2',
    deepLinkScheme: 'intent://#Intent;package=com.dts.freefireth;end',
    webFallback: '',
    supportedActions: ['open'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['Jarvis Free Fire kholo'],
  },
  {
    id: 'freefiremax',
    name: 'Free Fire MAX',
    packageName: 'com.dts.freefiremax',
    aliases: ['free fire max', 'ff max'],
    category: 'media',
    icon: 'gamepad-2',
    deepLinkScheme: 'intent://#Intent;package=com.dts.freefiremax;end',
    webFallback: '',
    supportedActions: ['open'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['Free Fire Max kholo'],
  },
  {
    id: 'bgmi',
    name: 'BGMI (Battlegrounds Mobile India)',
    packageName: 'com.pubg.imobile',
    aliases: ['pubg', 'battlegrounds'],
    category: 'media',
    icon: 'gamepad-2',
    deepLinkScheme: 'intent://#Intent;package=com.pubg.imobile;end',
    webFallback: '',
    supportedActions: ['open'],
    supportedUniversalActions: ['OPEN_APP'],
    sampleCommands: ['BGMI kholo'],
  },
  {
    id: 'playstore',
    name: 'Google Play Store',
    packageName: 'com.android.vending',
    aliases: ['play store', 'प्ले स्टोर'],
    category: 'system',
    icon: 'shopping-bag',
    deepLinkScheme: 'market://',
    webFallback: 'https://play.google.com/store',
    searchDeepLinkTemplate: 'https://play.google.com/store/search?q={query}&c=apps',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_IN_APP', 'SELECT_RESULT', 'SHOW_RESULTS'],
    sampleCommands: ['Jarvis Play Store kholo', 'Play Store mein Telegram search karo'],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    packageName: 'com.google.android.gm',
    aliases: ['g mail', 'email app', 'जीमेल'],
    category: 'communication',
    icon: 'mail',
    deepLinkScheme: 'intent://#Intent;package=com.google.android.gm;end',
    webFallback: 'https://mail.google.com',
    searchDeepLinkTemplate: 'https://mail.google.com/mail/u/0/#search/{query}',
    supportsSearchIntent: true,
    supportsSendText: true,
    supportedActions: ['open', 'search', 'compose'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_IN_APP', 'TYPE_TEXT', 'SEND_MESSAGE'],
    sampleCommands: ['Jarvis Gmail kholo', 'Jarvis मेरे emails check करो'],
  },
  {
    id: 'contacts',
    name: 'Contacts',
    packageName: 'com.google.android.contacts',
    aliases: ['contact book', 'address book', 'कॉन्टैक्ट्स'],
    category: 'communication',
    icon: 'users',
    deepLinkScheme: 'content://contacts/people/',
    webFallback: 'https://contacts.google.com',
    supportsSearchIntent: true,
    supportedActions: ['open', 'search'],
    supportedUniversalActions: ['OPEN_APP', 'SEARCH_CONTACT', 'SHOW_RESULTS'],
    sampleCommands: ['Jarvis Contacts kholo'],
  },
];

class AppManager {
  private apps: ExtendedAppMetadata[] = [...ANDROID_APPS];
  private dynamicDiscoveryDone = false;

  public getInstalledApps(): ExtendedAppMetadata[] {
    if (!this.dynamicDiscoveryDone) {
      this.syncDynamicallyDiscoveredAndroidApps();
    }
    return this.apps;
  }

  public isRunningInAndroidApk(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    return Boolean(w.JarvisAndroid && typeof w.JarvisAndroid.isAppInstalled === 'function');
  }

  public isAccessibilityServiceActiveOnAndroid(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.isAccessibilityServiceEnabled === 'function') {
      try {
        return Boolean(w.JarvisAndroid.isAccessibilityServiceEnabled());
      } catch {}
    }
    return false;
  }

  public openAccessibilitySettingsOnAndroid(): void {
    if (typeof window === 'undefined') return;
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.openAccessibilitySettings === 'function') {
      try {
        w.JarvisAndroid.openAccessibilitySettings();
      } catch {}
    }
  }

  /**
   * Dynamically discovers all installed applications on the Android device via PackageManager
   * and merges any newly installed or previously unknown apps into the runtime registry.
   */
  public syncDynamicallyDiscoveredAndroidApps(): ExtendedAppMetadata[] {
    if (typeof window === 'undefined') return this.apps;
    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.discoverInstalledAppsJson !== 'function') {
      return this.apps;
    }

    try {
      const raw = w.JarvisAndroid.discoverInstalledAppsJson();
      if (!raw) return this.apps;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return this.apps;

      this.dynamicDiscoveryDone = true;
      for (const item of parsed) {
        const pkg = String(item.packageName || '').trim();
        const name = String(item.appName || '').trim();
        if (!pkg || !name) continue;

        const existing = this.apps.find(
          (a) =>
            a.packageName.toLowerCase() === pkg.toLowerCase() ||
            a.name.toLowerCase() === name.toLowerCase()
        );

        const dynActions: UniversalInAppActionType[] = Array.isArray(item.supportedUniversalActions)
          ? item.supportedUniversalActions
          : ['OPEN_APP'];

        if (existing) {
          existing.launchActivity = item.launchActivity || existing.launchActivity;
          existing.supportsSearchIntent =
            Boolean(item.supportsSearchIntent) || existing.supportsSearchIntent;
          existing.supportsMediaPlayFromSearch =
            Boolean(item.supportsMediaPlayFromSearch) || existing.supportsMediaPlayFromSearch;
          existing.supportsSendText = Boolean(item.supportsSendText) || existing.supportsSendText;
          existing.supportsSmsSendTo =
            Boolean(item.supportsSmsSendTo) || existing.supportsSmsSendTo;
        } else {
          const cleanId = pkg.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
          this.apps.push({
            id: cleanId,
            name,
            packageName: pkg,
            launchActivity: item.launchActivity || '',
            category: item.supportsMediaPlayFromSearch
              ? 'media'
              : item.supportsSendText || item.supportsSmsSendTo
                ? 'communication'
                : 'tools',
            icon: item.supportsMediaPlayFromSearch
              ? 'play-circle'
              : item.supportsSendText
                ? 'message-circle'
                : 'compass',
            deepLinkScheme: `intent://#Intent;package=${pkg};end`,
            webFallback: '',
            supportsSearchIntent: Boolean(item.supportsSearchIntent),
            supportsMediaPlayFromSearch: Boolean(item.supportsMediaPlayFromSearch),
            supportsSendText: Boolean(item.supportsSendText),
            supportsSmsSendTo: Boolean(item.supportsSmsSendTo),
            supportedActions: [
              'open',
              ...(item.supportsSearchIntent ? ['search'] : []),
              ...(item.supportsMediaPlayFromSearch ? ['play'] : []),
              ...(item.supportsSendText ? ['compose', 'send_message'] : []),
            ],
            supportedUniversalActions: dynActions,
            sampleCommands: [`Jarvis ${name} kholo`, `Jarvis ${name} mein search karo`],
            isDynamicallyDiscovered: true,
          });
        }
      }
    } catch {}
    return this.apps;
  }

  public findAppByName(name: string): ExtendedAppMetadata | undefined {
    const clean = String(name || '').toLowerCase().trim();
    if (!clean) return undefined;

    if (!this.dynamicDiscoveryDone) {
      this.syncDynamicallyDiscoveredAndroidApps();
    }

    if (clean.includes('morphe')) {
      const dynamicMorphe = this.apps.find(
        (a) =>
          a.packageName?.toLowerCase().includes('morphe') ||
          a.name.toLowerCase().includes('morphe') ||
          a.id === 'youtubemorphe'
      );
      return (
        dynamicMorphe || {
          id: 'youtubemorphe',
          name: 'YouTube Morphe',
          packageName: 'app.morphe.android.youtube',
          category: 'media',
          icon: 'youtube',
          deepLinkScheme: 'intent://#Intent;package=app.morphe.android.youtube;end',
          webFallback: undefined,
          supportsSearchIntent: true,
          supportsMediaPlayFromSearch: true,
          supportedActions: ['open', 'search', 'play'],
          supportedUniversalActions: ['OPEN_APP', 'PLAY_CONTENT', 'SEARCH_IN_APP'],
          sampleCommands: ['YouTube Morphe kholo', 'YouTube Morphe mein song play karo'],
        }
      );
    }
    if (clean.includes('revanced') || clean.includes('vanced')) {
      return this.apps.find((a) => a.id === 'youtuberevanced');
    }
    if (clean.includes('free fire max') || clean.includes('freefire max')) {
      return this.apps.find((a) => a.id === 'freefiremax') || this.apps.find((a) => a.id === 'freefire');
    }
    if (clean.includes('free fire') || clean.includes('freefire') || clean === 'ff') {
      return this.apps.find((a) => a.id === 'freefire');
    }
    if (clean.includes('play store') || clean.includes('playstore')) {
      return this.apps.find((a) => a.id === 'playstore');
    }
    if (clean.includes('hotstar') || clean.includes('jiohotstar') || clean.includes('jio hotstar')) {
      return this.apps.find((a) => a.id === 'hotstar');
    }
    if (clean.includes('spotify')) {
      return this.apps.find((a) => a.id === 'spotify');
    }
    if (clean.includes('telegram') || clean === 'tg') {
      return this.apps.find((a) => a.id === 'telegram');
    }
    if (clean.includes('gallery') || clean.includes('google photos') || clean === 'photos') {
      return this.apps.find((a) => a.id === 'gallery');
    }
    if (clean.includes('gmail') || clean.includes('g mail')) {
      return this.apps.find((a) => a.id === 'gmail');
    }
    if (
      clean.includes('messages') ||
      clean.includes('text message') ||
      clean === 'message' ||
      clean === 'sms'
    ) {
      return this.apps.find((a) => a.id === 'messages');
    }
    if (clean.includes('contacts') || clean === 'contact') {
      return this.apps.find((a) => a.id === 'contacts');
    }
    if (clean.includes('bgmi') || clean.includes('pubg')) {
      return this.apps.find((a) => a.id === 'bgmi');
    }
    if (clean.includes('youtube music') || clean.includes('yt music')) {
      return this.apps.find((a) => a.id === 'youtubemusic');
    }
    if (clean === 'settings' || clean === 'setting' || clean === 'android settings' || clean === 'phone settings' || clean === 'system settings') {
      return this.apps.find((a) => a.id === 'settings') || {
        id: 'settings',
        name: 'Settings',
        packageName: 'com.android.settings',
        category: 'system',
        icon: 'settings',
        deepLinkScheme: 'intent:#Intent;action=android.settings.SETTINGS;end',
        supportedActions: ['open'],
        supportedUniversalActions: ['OPEN_APP', 'OPEN_SETTINGS_PAGE'],
        sampleCommands: ['Open Settings', 'Settings kholo'],
      };
    }

    // Check exact ID, name, or aliases
    const byAlias = this.apps.find(
      (app) =>
        app.id.toLowerCase() === clean ||
        app.name.toLowerCase() === clean ||
        app.packageName.toLowerCase() === clean ||
        (app.aliases && app.aliases.some((al) => al.toLowerCase() === clean || clean.includes(al.toLowerCase())))
    );
    if (byAlias) return byAlias;

    const bySubstring = this.apps.find(
      (app) =>
        String(app.name || '').toLowerCase().includes(clean) ||
        clean.includes(app.id) ||
        (app.id === 'chrome' && clean.includes('google')) ||
        (app.id === 'phone' && (clean.includes('call') || clean.includes('dialer')))
    );
    if (bySubstring) return bySubstring;

    // Dynamically synthesize a metadata descriptor so JARVIS can launch ANY requested app
    const cleanId = clean.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    const formattedName =
      name.trim().charAt(0).toUpperCase() + name.trim().slice(1);
    return {
      id: cleanId,
      name: formattedName,
      packageName: `com.${cleanId}.app`,
      category: 'tools',
      icon: 'compass',
      deepLinkScheme: `intent://#Intent;package=com.${cleanId}.app;end`,
      webFallback: undefined,
      searchDeepLinkTemplate: `https://www.google.com/search?q=${encodeURIComponent(formattedName + ' ')}{query}`,
      playDeepLinkTemplate: `intent://results?q={query}#Intent;package=com.${cleanId}.app;action=android.media.action.MEDIA_PLAY_FROM_SEARCH;end`,
      supportsSearchIntent: true,
      supportsMediaPlayFromSearch: true,
      supportsSendText: false,
      supportedActions: ['open', 'search', 'play'],
      supportedUniversalActions: ['OPEN_APP', 'SEARCH_IN_APP', 'PLAY_CONTENT'],
      sampleCommands: [`Jarvis ${formattedName} kholo`],
      isDynamicallyDiscovered: true,
    };
  }

  /**
   * Dynamically inspects the capabilities of any target app (known or newly installed).
   */
  public inspectAppCapabilities(appNameOrPackage: string): AppCapabilityProfile {
    const known = this.findAppByName(appNameOrPackage);
    const w = typeof window !== 'undefined' ? (window as any) : null;
    const isAndroid = this.isRunningInAndroidApk();

    if (isAndroid && w?.JarvisAndroid && typeof w.JarvisAndroid.inspectAppCapabilitiesJson === 'function') {
      try {
        const queriesToTry = [
          known?.packageName,
          known?.name,
          appNameOrPackage,
          ...(known?.id === 'hotstar' ? ['in.startv.hotstar', 'com.disney.disneyplus', 'Hotstar', 'JioHotstar'] : []),
          ...(known?.id === 'messages' ? ['com.google.android.apps.messaging', 'com.android.mms', 'com.samsung.android.messaging'] : []),
          ...(known?.id === 'gallery' ? ['com.google.android.apps.photos', 'com.sec.android.gallery3d', 'com.miui.gallery', 'com.coloros.gallery3d'] : []),
        ].filter(Boolean) as string[];

        for (const q of queriesToTry) {
          const raw = w.JarvisAndroid.inspectAppCapabilitiesJson(q);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.installed) {
              const mergedActions = new Set<UniversalInAppActionType>([
                ...(Array.isArray(parsed.supportedUniversalActions) ? parsed.supportedUniversalActions : []),
                ...(known?.supportedUniversalActions || ['OPEN_APP']),
              ]);
              return {
                installed: true,
                appName: parsed.appName || known?.name || appNameOrPackage,
                packageName: parsed.packageName || known?.packageName || '',
                launchActivity: parsed.launchActivity || '',
                supportsSearchIntent: Boolean(parsed.supportsSearchIntent || known?.supportsSearchIntent),
                supportsMediaPlayFromSearch: Boolean(
                  parsed.supportsMediaPlayFromSearch || known?.supportsMediaPlayFromSearch
                ),
                supportsSendText: Boolean(parsed.supportsSendText || known?.supportsSendText),
                supportsSmsSendTo: Boolean(parsed.supportsSmsSendTo || known?.supportsSmsSendTo),
                supportsDeepLinks: Boolean(
                  known?.searchDeepLinkTemplate ||
                    known?.playDeepLinkTemplate ||
                    known?.messageDeepLinkTemplate ||
                    known?.deepLinkScheme
                ),
                accessibilityEnabled: Boolean(parsed.accessibilityEnabled),
                supportedUniversalActions: Array.from(mergedActions),
                webFallbackUrl: known?.webFallback || '',
                searchDeepLinkTemplate: known?.searchDeepLinkTemplate,
                playDeepLinkTemplate: known?.playDeepLinkTemplate,
                messageDeepLinkTemplate: known?.messageDeepLinkTemplate,
                isDynamicallyDiscovered: !known,
              };
            }
          }
        }

        // Not installed on Android APK
        return {
          installed: false,
          appName: known?.name || appNameOrPackage,
          packageName: known?.packageName || '',
          supportsSearchIntent: false,
          supportsMediaPlayFromSearch: false,
          supportsSendText: false,
          supportsSmsSendTo: false,
          supportsDeepLinks: false,
          accessibilityEnabled: this.isAccessibilityServiceActiveOnAndroid(),
          supportedUniversalActions: [],
        };
      } catch {}
    }

    // Web / Hybrid fallback inspection
    if (known) {
      return {
        installed: Boolean(known.webFallback || known.id === 'messages' || known.id === 'phone' || known.id === 'gallery'),
        appName: known.name,
        packageName: known.packageName,
        supportsSearchIntent: Boolean(known.supportsSearchIntent),
        supportsMediaPlayFromSearch: Boolean(known.supportsMediaPlayFromSearch),
        supportsSendText: Boolean(known.supportsSendText),
        supportsSmsSendTo: Boolean(known.supportsSmsSendTo),
        supportsDeepLinks: Boolean(
          known.searchDeepLinkTemplate ||
            known.playDeepLinkTemplate ||
            known.messageDeepLinkTemplate ||
            known.webFallback
        ),
        accessibilityEnabled: false,
        supportedUniversalActions: known.supportedUniversalActions || ['OPEN_APP'],
        webFallbackUrl: known.webFallback,
        searchDeepLinkTemplate: known.searchDeepLinkTemplate,
        playDeepLinkTemplate: known.playDeepLinkTemplate,
        messageDeepLinkTemplate: known.messageDeepLinkTemplate,
      };
    }

    return {
      installed: false,
      appName: appNameOrPackage,
      packageName: '',
      supportsSearchIntent: false,
      supportsMediaPlayFromSearch: false,
      supportsSendText: false,
      supportsSmsSendTo: false,
      supportsDeepLinks: false,
      accessibilityEnabled: false,
      supportedUniversalActions: [],
    };
  }

  public checkAndLaunchOnAndroid(
    appNameOrQuery: string,
    knownApp?: AndroidApp,
    launchNow: boolean = true
  ): {
    isAndroidApk: boolean;
    installed: boolean;
    launched: boolean;
    resolvedAppName: string;
    packageName?: string;
  } {
    if (typeof window === 'undefined') {
      return { isAndroidApk: false, installed: false, launched: false, resolvedAppName: appNameOrQuery };
    }
    const w = window as any;
    if (!w.JarvisAndroid || typeof w.JarvisAndroid.isAppInstalled !== 'function') {
      return {
        isAndroidApk: false,
        installed: Boolean(knownApp?.webFallback),
        launched: false,
        resolvedAppName: knownApp?.name || appNameOrQuery,
        packageName: knownApp?.packageName,
      };
    }

    try {
      let candidates: string[] = [];
      const cleanName = String(knownApp?.name || appNameOrQuery).toLowerCase().trim();
      const isMorpheSearch = cleanName.includes('morphe') || knownApp?.id === 'youtubemorphe';
      const isRevancedSearch =
        cleanName.includes('revanced') ||
        cleanName.includes('vanced') ||
        knownApp?.id === 'youtuberevanced';

      if (knownApp) {
        if (knownApp.packageName) {
          candidates.push(knownApp.packageName);
        }
        if (isMorpheSearch) {
          candidates.push(
            'app.morphe.android.youtube',
            'com.morphe.android.youtube',
            'app.morphe.youtube',
            'com.google.android.youtube.morphe',
            'morphe.youtube.app',
            'io.morphe.youtube',
            'app.morphe.manager',
            'com.morphe.manager'
          );
        } else if (isRevancedSearch) {
          candidates.push(
            'app.revanced.android.youtube',
            'com.vanced.android.youtube'
          );
        } else if (knownApp.id === 'freefire') {
          candidates.push('com.dts.freefiremax');
        } else if (knownApp.id === 'hotstar') {
          candidates.push('in.startv.hotstar', 'com.disney.disneyplus');
        } else if (knownApp.id === 'messages') {
          candidates.push('com.android.mms', 'com.samsung.android.messaging');
        } else if (knownApp.id === 'contacts') {
          candidates.push('com.android.contacts', 'com.samsung.android.app.contacts');
        } else if (knownApp.id === 'camera') {
          candidates.push(
            'com.vivo.camera',
            'com.google.android.GoogleCamera',
            'com.sec.android.app.camera'
          );
        } else if (knownApp.id === 'gallery') {
          candidates.push(
            'com.vivo.gallery',
            'com.google.android.apps.photos',
            'com.sec.android.gallery3d',
            'com.miui.gallery',
            'com.coloros.gallery3d'
          );
        } else if (knownApp.id === 'clock') {
          candidates.push('com.android.bbkclock', 'com.vivo.clock');
        }
      }

      // Check dynamic discovered apps from this.apps for any package matching the search
      for (const da of this.apps) {
        if (!da.packageName) continue;
        // Never allow standard YouTube package if user searched for Morphe or ReVanced!
        if (
          (isMorpheSearch || isRevancedSearch) &&
          da.packageName === 'com.google.android.youtube'
        ) {
          continue;
        }

        const pkgLower = da.packageName.toLowerCase();
        const daNameLower = da.name.toLowerCase();

        if (isMorpheSearch && (pkgLower.includes('morphe') || daNameLower.includes('morphe'))) {
          if (!candidates.includes(da.packageName)) {
            candidates.unshift(da.packageName);
          }
          continue;
        }

        if (
          daNameLower.includes(cleanName) ||
          cleanName.includes(daNameLower) ||
          pkgLower.includes(cleanName)
        ) {
          if (!candidates.includes(da.packageName)) {
            candidates.push(da.packageName);
          }
        }
      }

      // STRICT ISOLATION: Never let com.google.android.youtube sneak into candidates for custom YouTube variants
      if (isMorpheSearch || isRevancedSearch) {
        candidates = candidates.filter((pkg) => pkg !== 'com.google.android.youtube');
      }

      for (const pkg of candidates) {
        if (w.JarvisAndroid.isAppInstalled(pkg)) {
          if (!launchNow) {
            return {
              isAndroidApk: true,
              installed: true,
              launched: false,
              resolvedAppName: isMorpheSearch ? 'YouTube Morphe' : (knownApp?.name || appNameOrQuery),
              packageName: pkg,
            };
          }
          const launched = Boolean(w.JarvisAndroid.launchInstalledApp(pkg));
          if (launched) {
            return {
              isAndroidApk: true,
              installed: true,
              launched: true,
              resolvedAppName: isMorpheSearch ? 'YouTube Morphe' : (knownApp?.name || appNameOrQuery),
              packageName: pkg,
            };
          }
        }
      }

      if (launchNow && typeof w.JarvisAndroid.findAndLaunchAppByName === 'function') {
        const queryName = isMorpheSearch ? 'YouTube Morphe' : (knownApp?.name || appNameOrQuery);
        const raw = w.JarvisAndroid.findAndLaunchAppByName(queryName);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.installed && parsed.launched) {
              if (isMorpheSearch && parsed.packageName === 'com.google.android.youtube') {
                // Ignore standard YouTube if returned incorrectly by bridge
              } else {
                return {
                  isAndroidApk: true,
                  installed: true,
                  launched: true,
                  resolvedAppName: isMorpheSearch
                    ? 'YouTube Morphe'
                    : (parsed.appName || knownApp?.name || appNameOrQuery),
                  packageName: parsed.packageName,
                };
              }
            }
          } catch {}
        }
      }

      if (!isMorpheSearch && typeof w.JarvisAndroid.launchAppByName === 'function') {
        const launched = Boolean(w.JarvisAndroid.launchAppByName(knownApp?.name || appNameOrQuery));
        if (launched) {
          return {
            isAndroidApk: true,
            installed: true,
            launched: true,
            resolvedAppName: knownApp?.name || appNameOrQuery,
          };
        }
      }

      if (!isMorpheSearch && typeof w.JarvisAndroid.openApp === 'function') {
        const launched = Boolean(w.JarvisAndroid.openApp(knownApp?.name || appNameOrQuery));
        if (launched) {
          return {
            isAndroidApk: true,
            installed: true,
            launched: true,
            resolvedAppName: knownApp?.name || appNameOrQuery,
          };
        }
      }

      return {
        isAndroidApk: true,
        installed: false,
        launched: false,
        resolvedAppName: knownApp?.name || appNameOrQuery,
        packageName: knownApp?.packageName,
      };
    } catch {
      return {
        isAndroidApk: true,
        installed: false,
        launched: false,
        resolvedAppName: knownApp?.name || appNameOrQuery,
      };
    }
  }

  public buildActionIntent(appId: string, action: string, query?: string): { intent: string; deepLink: string } {
    const app = this.apps.find((a) => a.id === appId) || this.findAppByName(appId);
    if (!app) {
      return {
        intent: `android.intent.action.VIEW`,
        deepLink: `https://www.google.com/search?q=${encodeURIComponent(query || appId)}`,
      };
    }

    const qEnc = encodeURIComponent(query || '');

    if ((action === 'search' || action === 'play') && query && app.searchDeepLinkTemplate) {
      const searchLink = app.searchDeepLinkTemplate.replaceAll('{query}', qEnc);
      const playLink = app.playDeepLinkTemplate
        ? app.playDeepLinkTemplate.replaceAll('{query}', qEnc)
        : searchLink;
      return {
        intent: action === 'play' ? playLink : searchLink,
        deepLink: searchLink,
      };
    }

    switch (app.id) {
      case 'youtube':
        if (action === 'search' && query) {
          return {
            intent: `vnd.youtube://results?q=${qEnc}`,
            deepLink: `https://www.youtube.com/results?search_query=${qEnc}`,
          };
        }
        return {
          intent: `vnd.youtube://`,
          deepLink: `https://youtube.com`,
        };

      case 'instagram':
        if (query) {
          const username = query.replace('@', '').trim();
          return {
            intent: `instagram://user?username=${encodeURIComponent(username)}`,
            deepLink: `https://www.instagram.com/${encodeURIComponent(username)}/`,
          };
        }
        return {
          intent: `instagram://app`,
          deepLink: `https://instagram.com`,
        };

      case 'whatsapp':
        if (action === 'compose' && query && query.trim()) {
          return {
            intent: `whatsapp://send?text=${encodeURIComponent(query.trim())}`,
            deepLink: `https://wa.me/?text=${encodeURIComponent(query.trim())}`,
          };
        }
        return {
          intent: `whatsapp://app`,
          deepLink: `intent://app/#Intent;scheme=whatsapp;package=com.whatsapp;end`,
        };

      case 'chrome':
        if (query) {
          return {
            intent: `googlechrome://navigate?url=${encodeURIComponent(`https://www.google.com/search?q=${query}`)}`,
            deepLink: `https://www.google.com/search?q=${qEnc}`,
          };
        }
        return {
          intent: `googlechrome://`,
          deepLink: `https://google.com`,
        };

      case 'phone':
        return {
          intent: `tel:${query || ''}`,
          deepLink: `tel:${query || ''}`,
        };

      case 'maps':
        return {
          intent: `geo:0,0?q=${qEnc}`,
          deepLink: `https://www.google.com/maps/search/?api=1&query=${qEnc}`,
        };

      default:
        return {
          intent: app.deepLinkScheme,
          deepLink: app.webFallback || '',
        };
    }
  }
}

export const appManager = new AppManager();
