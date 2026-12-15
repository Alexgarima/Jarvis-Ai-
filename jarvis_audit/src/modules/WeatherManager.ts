/** Live weather context using Open-Meteo (no API key). Location is requested only for weather questions. */
export type WeatherSnapshot = {
  latitude: number;
  longitude: number;
  timezone: string;
  current: Record<string, number | string | null>;
  daily: Record<string, Array<number | string | null>>;
};

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Depositing rime fog', 51: 'Light drizzle', 53: 'Moderate drizzle',
  55: 'Dense drizzle', 56: 'Light freezing drizzle', 57: 'Dense freezing drizzle',
  61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain', 66: 'Light freezing rain',
  67: 'Heavy freezing rain', 71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow',
  77: 'Snow grains', 80: 'Slight rain showers', 81: 'Moderate rain showers',
  82: 'Violent rain showers', 85: 'Slight snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail',
};

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Is device/browser mein location service available nahi hai.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      const messages: Record<number, string> = {
        1: 'Weather ke liye location permission allow karo.',
        2: 'Phone ki location abhi mil nahi pa rahi. GPS/location on karke try karo.',
        3: 'Location lene mein timeout hua. Dobara try karo.',
      };
      reject(new Error(messages[error.code] || 'Location access nahi mil saka.'));
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 });
  });
}

export class WeatherManager {
  async getCurrentWeatherContext(): Promise<string> {
    const position = await getPosition();
    const { latitude, longitude } = position.coords;
    const params = new URLSearchParams({
      latitude: latitude.toFixed(4), longitude: longitude.toFixed(4),
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
      forecast_days: '2', timezone: 'auto', temperature_unit: 'celsius', wind_speed_unit: 'kmh',
    });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Weather service response ${response.status}`);
    const data = await response.json() as WeatherSnapshot;
    const current = data.current || {};
    const daily = data.daily || {};
    const code = Number(current.weather_code);
    const todayCode = Number(daily.weather_code?.[0]);
    const tomorrowCode = Number(daily.weather_code?.[1]);
    const value = (key: string) => current[key] ?? 'not available';
    const dailyValue = (key: string, index: number) => daily[key]?.[index] ?? 'not available';
    const fetchedAt = String(current.time || new Date().toISOString());
    return [
      'LIVE WEATHER DATA (Open-Meteo; fetched now; use these measurements, do not invent or replace them):',
      `Coordinates: ${latitude.toFixed(4)}, ${longitude.toFixed(4)}; timezone: ${data.timezone || 'local device timezone'}; observation time: ${fetchedAt}.`,
      `Current: ${WEATHER_CODES[code] || `Weather code ${code}`}; temperature ${value('temperature_2m')} °C; feels like ${value('apparent_temperature')} °C; humidity ${value('relative_humidity_2m')}%; wind ${value('wind_speed_10m')} km/h; gust ${value('wind_gusts_10m')} km/h; cloud cover ${value('cloud_cover')}%; precipitation ${value('precipitation')} mm; rain ${value('rain')} mm.`,
      `Today: ${WEATHER_CODES[todayCode] || `Weather code ${todayCode}`}; high ${dailyValue('temperature_2m_max', 0)} °C; low ${dailyValue('temperature_2m_min', 0)} °C; max precipitation probability ${dailyValue('precipitation_probability_max', 0)}%; sunrise ${dailyValue('sunrise', 0)}; sunset ${dailyValue('sunset', 0)}.`,
      `Tomorrow: ${WEATHER_CODES[tomorrowCode] || `Weather code ${tomorrowCode}`}; high ${dailyValue('temperature_2m_max', 1)} °C; low ${dailyValue('temperature_2m_min', 1)} °C; max precipitation probability ${dailyValue('precipitation_probability_max', 1)}%.`,
      'Explain in the user language. State that the location came from device location permission. Mention the observation time. If user asks a longer forecast, say this data only covers the next two days and ask/lookup further forecast separately.',
    ].join('\n');
  }
}

export const weatherManager = new WeatherManager();
