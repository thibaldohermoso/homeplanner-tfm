import { describe, expect, it } from "vitest";
import { dateKey, dayRelation, isWeekend, mondayOf, monthCells, monthRange, weekdaysOf, weekDates } from "@/lib/utils/calendar";

describe("calendario y planificador", () => {
  it("usa lunes como primer día de la semana", () => {
    const monday = mondayOf(new Date(2026, 10, 22));
    expect(dateKey(monday)).toBe("2026-11-16");
    expect(weekDates(monday)).toHaveLength(7);
    expect(dateKey(weekDates(monday)[6])).toBe("2026-11-22");
  });

  it("genera una cuadrícula mensual empezando en lunes", () => {
    const cells = monthCells(new Date(2026, 1, 1));
    expect(cells).toHaveLength(35);
    expect(cells.slice(0, 6).every((cell) => cell === null)).toBe(true);
    expect(dateKey(cells[6]!)).toBe("2026-02-01");
  });

  it("calcula el rango mensual y los días laborables de una semana", () => {
    expect(monthRange(new Date(2026, 2, 14))).toEqual({ from: "2026-03-01", to: "2026-04-01" });
    expect(weekdaysOf(new Date(2026, 2, 18)).map(dateKey)).toEqual([
      "2026-03-16",
      "2026-03-17",
      "2026-03-18",
      "2026-03-19",
      "2026-03-20",
    ]);
  });

  it("distingue pasado, hoy, futuro y fines de semana", () => {
    const reference = new Date(2026, 2, 18);
    expect(dayRelation("2026-03-17", reference)).toBe("past");
    expect(dayRelation("2026-03-18", reference)).toBe("today");
    expect(dayRelation("2026-03-19", reference)).toBe("future");
    expect(isWeekend(new Date(2026, 2, 21))).toBe(true);
    expect(isWeekend(new Date(2026, 2, 20))).toBe(false);
  });
});
