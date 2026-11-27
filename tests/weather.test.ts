import { test } from "node:test";
import assert from "node:assert/strict";
import { localDate, selectWeather, weatherQuery } from "../lib/weather";
import { currentEvent } from "./fixtures/event";

const epoch = (value: string) => Date.parse(value) / 1000;
const offset = -3 * 3600;

const current = {
  time: epoch("2026-11-23T12:15:00Z"),
  temperature_2m: 27.3,
  weather_code: 2,
  wind_speed_10m: 12,
};
const now = new Date("2026-11-23T12:20:00Z");

test("far before the event, shows current conditions with a zoned observation time", () => {
  const result = selectWeather({ current }, currentEvent, now);
  assert.equal(result?.kind, "current");
  assert.equal(result?.observedAt, "2026-11-23T12:15:00.000Z");
  assert.equal(result?.temperature, 27.3);
});

test("uses event-day forecast only when a complete row is returned", () => {
  const daily = {
    time: ["2027-01-06", "2027-01-07"].map(day => epoch(`${day}T03:00:00Z`)),
    temperature_2m_max: [28, 30],
    temperature_2m_min: [22, 23],
    weather_code: [1, 2],
    wind_speed_10m_max: [12, 16],
  };
  const result = selectWeather(
    { daily, current, utc_offset_seconds: offset },
    currentEvent,
    new Date("2027-01-01T12:00:00Z"),
  );
  assert.equal(result?.kind, "forecast");
  assert.equal(result?.temperature, 30);
  assert.equal(result?.minimum, 23);
});

test("does not mistake missing or null data for zero-degree weather", () => {
  assert.equal(selectWeather({}, currentEvent, now), null);
  assert.equal(selectWeather({ current: { time: current.time } }, currentEvent, now), null);
  assert.equal(
    selectWeather(
      { current: { ...current, temperature_2m: null as unknown as number } },
      currentEvent, now,
    ),
    null,
  );
});

test("incomplete event forecast falls back to real current conditions", () => {
  assert.equal(
    selectWeather({ current, utc_offset_seconds: offset, daily: { time: [epoch("2027-01-07T03:00:00Z")] } }, currentEvent, now)?.kind,
    "current",
  );
});

test("São Paulo date uses the correct day around UTC midnight", () => {
  assert.equal(localDate(new Date("2027-01-08T01:00:00Z"), currentEvent.timezone), "2027-01-07");
  assert.equal(localDate(new Date("2027-01-08T04:00:00Z"), currentEvent.timezone), "2027-01-08");
});

test("does not present a past event as an upcoming forecast", () => {
  const daily = {
    time: [epoch("2027-01-07T03:00:00Z")],
    temperature_2m_max: [30],
    temperature_2m_min: [23],
    weather_code: [0],
    wind_speed_10m_max: [8],
  };
  assert.equal(
    selectWeather({ current, daily, utc_offset_seconds: offset }, currentEvent, new Date("2027-01-09T12:00:00Z"))?.kind,
    "current",
  );
});

test("queries use the edited location and select its scheduled local date", () => {
  const event = { ...currentEvent, starts_at: "2027-02-10T01:30:00Z", timezone: "Asia/Tokyo", latitude: 35.5, longitude: 139.7 };
  const params = weatherQuery(event);
  assert.equal(params?.get("timezone"), "Asia/Tokyo");
  assert.equal(params?.get("latitude"), "35.5");
  assert.equal(params?.get("longitude"), "139.7");
  assert.equal(params?.get("timeformat"), "unixtime");
  assert.equal(weatherQuery({ ...event, latitude: null, longitude: null }), null);
  const daily = { time: [epoch("2027-02-09T15:00:00Z")], temperature_2m_max: [18], temperature_2m_min: [11],
    wind_speed_10m_max: [9], weather_code: [1] };
  const result = selectWeather({ daily, utc_offset_seconds: 9 * 3600 }, event, new Date("2027-02-09T00:00:00Z"));
  assert.equal(result?.kind, "forecast");
  assert.equal(result.temperature, 18);
});
