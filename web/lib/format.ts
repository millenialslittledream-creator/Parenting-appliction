export const BRAND = "Little Dream";

export function money(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** For calendar dates and event-local times: shown exactly as entered, never shifted by time zone. */
export function day(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    dateStyle: "medium",
  });
}

export function localTime(value: string) {
  return new Date(`${value.slice(0, 19)}Z`).toLocaleString("en-US", {
    timeZone: "UTC",
    dateStyle: "full",
    timeStyle: "short",
  });
}

export function todayValue() {
  return new Date().toLocaleDateString("en-CA");
}

export function words(value: string) {
  return value.replaceAll("_", " ");
}

export function cents(dollars: string) {
  return Math.round(Number(dollars || 0) * 100);
}

export function partySize(adults: number, children: number) {
  return `${adults} ${adults === 1 ? "adult" : "adults"}, ${children} ${children === 1 ? "child" : "children"}`;
}
