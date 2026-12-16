/** 24h "HH:mm" → 12h display e.g. 06:00 AM */
export function formatTime12h(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return value;
  let hours = Number(match[1]);
  const minutes = match[2];
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
}

export function isValidTimeRange(start: string, end: string) {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return false;
  return start < end;
}

const DAY_ORDER = [
  "SATURDAY",
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
] as const;

export function sortWeekDays(days: string[]) {
  return [...days].sort(
    (a, b) => DAY_ORDER.indexOf(a as (typeof DAY_ORDER)[number]) -
      DAY_ORDER.indexOf(b as (typeof DAY_ORDER)[number])
  );
}

export function formatWeekDay(day: string) {
  return day.charAt(0) + day.slice(1).toLowerCase();
}