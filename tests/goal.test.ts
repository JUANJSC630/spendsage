import { expect, it } from "vitest";
import { monthsToGoal } from "@/lib/income";

it("calcula los meses para una meta", () => {
  expect(monthsToGoal(1200, 100)).toBe(12);
  expect(monthsToGoal(0, 100)).toBe(0);
  expect(monthsToGoal(100, 0)).toBeNull();
  const months = monthsToGoal(300_000, 1000, 4) ?? 0;
  expect(months).toBeGreaterThan(200);
  expect(months).toBeLessThan(300);
});
