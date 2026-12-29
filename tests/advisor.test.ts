import { describe, expect, it } from "vitest";
import { describeDebt, dueIn } from "@/lib/advisor/debts";
import {
  diagnose,
  reportText,
  type DiagnoseInput,
  type MonthData,
} from "@/lib/advisor/diagnose";

const month = (key: string, o: Partial<MonthData> = {}): MonthData => ({
  key,
  income: 5_000_000,
  spending: 3_000_000,
  categories: [],
  unknown: { count: 0, amount: 0 },
  unknownIn: 0,
  cash: 0,
  ...o,
});
const keys = ["2026-09", "2026-10", "2026-11", "2026-12"];
const input = (
  o: Partial<MonthData> = {},
  extra: Partial<DiagnoseInput> = {},
): DiagnoseInput => ({
  months: keys.map((k) => month(k, o)),
  debts: [],
  plan: null,
  recurring: [],
  recurringFixed: 0,
  connected: true,
  ...extra,
});
const debt = (o = {}) => ({
  id: "d",
  lender: "Addi",
  store: "Óptica",
  kind: "installments",
  principal: 1_000_000,
  total: 1_300_000,
  installments: 6,
  ratePct: 70,
  firstDue: new Date("2027-01-16T17:00:00Z"),
  purchasedAt: new Date("2026-12-16T17:00:00Z"),
  closedAt: null,
  ...o,
});
const ids = (i: DiagnoseInput) => diagnose(i).findings.map((f) => f.id);

describe("deudas", () => {
  it("cuenta cuotas pendientes y cruza de año", () => {
    const d = describeDebt(debt(), "2026-12");
    expect(d).toMatchObject({
      active: true,
      remaining: 6,
      lastMonth: "2027-06",
      extraCost: 300_000,
    });
    expect(describeDebt(debt(), "2027-05").remaining).toBe(2);
    expect(describeDebt(debt(), "2027-07").active).toBe(false);
    expect(describeDebt(debt({ closedAt: new Date() }), "2027-01").active).toBe(
      false,
    );
    expect(dueIn([d], "2026-12")).toBe(0);
    expect(dueIn([d], "2027-01")).toBeCloseTo(216_666.67);
  });
});

describe("diagnóstico", () => {
  it("no inventa problemas en un mes sano", () => {
    expect(ids(input())).toEqual([]);
  });
  it("detecta que sale más de lo que entra", () => {
    const [f] = diagnose(input({ spending: 5_500_000 })).findings;
    expect(f).toMatchObject({ id: "deficit", amount: 500_000 });
  });
  it("no afirma un déficit si falta clasificar lo que entró", () => {
    expect(ids(input({ spending: 5_500_000, unknownIn: 900_000 }))).toEqual([
      "unknown-in",
    ]);
  });
  it("avisa cuánto no se sabe", () => {
    const [f] = diagnose(
      input({ unknown: { count: 4, amount: 1_000_000 } }),
    ).findings;
    expect(f.id).toBe("unknown");
    expect(f.title).toContain("25 %");
    expect(f.detail).toContain("12 movimientos");
  });
  it("explica el costo de las cuotas", () => {
    const [f] = diagnose(
      input({}, { debts: [describeDebt(debt(), "2026-12")] }),
    ).findings;
    expect(f).toMatchObject({ id: "debt", level: "high" });
    expect(f.title).toContain("$300.000");
    expect(f.action).toContain("$1.300.000");
  });
  it("ve el ciclo de compras a cuotas aunque estén pagadas", () => {
    const paid = describeDebt(debt({ closedAt: new Date() }), "2026-12");
    expect(ids(input({}, { debts: [paid, paid, paid] }))).toEqual([
      "debt-cycle",
    ]);
  });
  it("ignora el mes en curso si hay meses completos", () => {
    const i = input();
    i.months[3].spending = 99_000_000;
    expect(diagnose(i).findings).toEqual([]);
    expect(diagnose(i).period).toEqual(keys.slice(0, 3));
  });
  it("detecta una categoría que subió", () => {
    const i = input();
    i.months.forEach((m, n) => {
      m.categories = [
        {
          slug: "restaurantes",
          name: "Restaurantes",
          bucket: "fun",
          amount: n === 2 ? 600_000 : 300_000,
        },
      ];
    });
    expect(diagnose(i).findings[0].title).toBe("Restaurantes subió 100 %");
  });
  it("no concluye nada sin datos", () => {
    const empty = diagnose(
      input({ income: 0, spending: 0 }, { connected: false }),
    );
    expect(empty.enoughData).toBe(false);
    expect(empty.findings).toEqual([]);
  });
  it("no envía informe si todo va bien", () => {
    expect(reportText(diagnose(input()), "https://x.test")).toBeNull();
    expect(
      reportText(diagnose(input({ spending: 6_000_000 })), "https://x.test")
        ?.body,
    ).toContain("https://x.test/advisor");
  });
});
