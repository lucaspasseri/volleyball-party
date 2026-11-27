import { localDateTime, type EventConfiguration } from "./event";

type WeatherLocation = Pick<EventConfiguration, "starts_at" | "timezone" | "latitude" | "longitude">;

export type Weather = {
  kind: "current" | "forecast";
  temperature: number;
  minimum?: number;
  code: number;
  wind: number;
  observedAt: string;
};

type OpenMeteoData = {
  utc_offset_seconds?: number;
  current?: {
    time?: number;
    temperature_2m?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  daily?: {
    time?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    weather_code?: number[];
    wind_speed_10m_max?: number[];
  };
};

export function localDate(now: Date, timezone: string) {
  return localDateTime(now, timezone).slice(0, 10);
}

export function selectWeather(
  data: OpenMeteoData,
  event: Pick<WeatherLocation, "starts_at" | "timezone">,
  now = new Date(),
): Weather | null {
  const date = localDate(new Date(event.starts_at), event.timezone);
  // The provider applies one offset across its daily forecast window.
  const offset = data.utc_offset_seconds;
  const index = typeof offset === "number" && Number.isFinite(offset)
    ? data.daily?.time?.findIndex(time => {
        if (!Number.isFinite(time)) return false;
        const localMidnight = new Date((time + offset) * 1000);
        return Number.isFinite(localMidnight.getTime()) && localMidnight.toISOString().slice(0, 10) === date;
      }) ?? -1
    : -1;
  // A daily row, rather than an estimated range, is the source of truth.
  if (index >= 0 && localDate(now, event.timezone) <= date) {
    const daily = data.daily!;
    const temperature = daily.temperature_2m_max?.[index];
    const minimum = daily.temperature_2m_min?.[index];
    const code = daily.weather_code?.[index];
    const wind = daily.wind_speed_10m_max?.[index];
    if (
      [temperature, minimum, code, wind].every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      return {
        kind: "forecast",
        temperature: temperature!,
        minimum,
        code: code!,
        wind: wind!,
        observedAt: now.toISOString(),
      };
    }
  }
  const current = data.current;
  if (
    typeof current?.time === "number" && Number.isFinite(current.time)
    && Number.isFinite(new Date(current.time * 1000).getTime()) &&
    [
      current.temperature_2m,
      current.weather_code,
      current.wind_speed_10m,
    ].every((value) => typeof value === "number" && Number.isFinite(value))
  ) {
    return {
      kind: "current",
      temperature: current.temperature_2m!,
      code: current.weather_code!,
      wind: current.wind_speed_10m!,
      observedAt: new Date(current.time * 1000).toISOString(),
    };
  }
  return null;
}

export function weatherDescription(code: number) {
  if (code === 0) return "Céu limpo";
  if (code <= 2) return "Sol entre nuvens";
  if (code === 3) return "Céu nublado";
  if (code <= 48) return "Nevoeiro";
  if (code <= 57) return "Chuvisco";
  if (code <= 67) return "Chuva";
  if (code <= 77) return "Neve";
  if (code <= 82) return "Pancadas de chuva";
  if (code <= 86) return "Pancadas de neve";
  return "Trovoadas";
}

export function weatherQuery(event: WeatherLocation) {
  const { latitude, longitude } = event;
  if (latitude === null || longitude === null) return null;
  return new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    timezone: event.timezone,
    current: "temperature_2m,weather_code,wind_speed_10m",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max",
    forecast_days: "16",
    timeformat: "unixtime",
  });
}

export async function getWeather(event: WeatherLocation): Promise<Weather | null> {
  const params = weatherQuery(event);
  if (!params) return null;
  try {
    const response = await fetch(
      `https://api.open-meteo.com/v1/forecast?${params}`,
      {
        next: { revalidate: 1800 },
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!response.ok) return null;
    return selectWeather(await response.json(), event);
  } catch {
    return null;
  }
}
