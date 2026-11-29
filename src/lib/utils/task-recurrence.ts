import { localDateKey } from "@/lib/utils/dates";

export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export function isoWeekday(date: Date) {
  return date.getDay() === 0 ? 7 : date.getDay();
}

export function normalizeWeekdays(days: number[]) {
  return [...new Set(days)].filter((day) => ISO_WEEKDAYS.includes(day as (typeof ISO_WEEKDAYS)[number])).sort((left, right) => left - right);
}

export function datesForWeekdays(from: Date, to: Date, weekdays: number[]) {
  const allowed = new Set(normalizeWeekdays(weekdays));
  const dates: string[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  while (cursor <= end) {
    if (allowed.has(isoWeekday(cursor))) dates.push(localDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}
