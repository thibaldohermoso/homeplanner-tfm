import { describe, expect, it } from "vitest";
import { datesForWeekdays, isoWeekday, normalizeWeekdays } from "@/lib/utils/task-recurrence";

describe("recurrencia semanal", () => {
  it("usa ISO: lunes 1 y domingo 7", () => {
    expect(isoWeekday(new Date(2026, 2, 16))).toBe(1);
    expect(isoWeekday(new Date(2026, 2, 22))).toBe(7);
  });

  it("normaliza días repetidos y conserva el orden ISO", () => {
    expect(normalizeWeekdays([7, 1, 3, 3, 0, 8])).toEqual([1, 3, 7]);
  });

  it("calcula las fechas incluidas en un rango", () => {
    expect(datesForWeekdays(new Date(2026, 2, 16), new Date(2026, 2, 22), [1, 3, 5])).toEqual([
      "2026-03-16",
      "2026-03-18",
      "2026-03-20",
    ]);
  });
});
