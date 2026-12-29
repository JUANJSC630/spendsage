import { describe, expect, it } from "vitest";
import { suggestBudgets } from "@/lib/advisor/budgets";
import { suggestRecurring } from "@/lib/advisor/recurring";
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
  budgets: [],
  goals: [],
  payments: [],
  staleMailboxes: [],
  repeated: { count: 0, amount: 0 },
  monthProgress: 0.5,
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
  it("cruza presupuestos, pagos, metas y correos", () => {
    const plan = { net: 5e6, fixed: 35e5, fun: 1e6, invest: 5e5 };
    const found = ids(
      input(
        {
          categories: [
            { slug: "a", name: "Ahorro", bucket: "invest", amount: 5e5 },
          ],
        },
        {
          plan,
          budgets: [
            { name: "Restaurantes", amount: 100_000, spent: 180_000 },
            { name: "Ropa", amount: 100_000, spent: 90_000 },
            { name: "Mercado", amount: 100_000, spent: 40_000 },
          ],
          payments: [
            { description: "Luz", amount: 80_000, days: -2 },
            { description: "Agua", amount: 40_000, days: 3 },
            { description: "Gas", amount: 40_000, days: 20 },
          ],
          goals: [
            {
              name: "Viaje",
              target: 9e6,
              saved: 0,
              deadline: new Date(Date.now() + 90 * 86_400_000),
              complete: false,
            },
          ],
          staleMailboxes: ["a@x.co"],
        },
      ),
    );
    expect(found.sort()).toEqual(
      [
        "budget-fast",
        "budget-over",
        "goals",
        "overdue",
        "stale-mail",
        "upcoming",
      ].sort(),
    );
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

it("propone presupuestos que caben en el plan", () => {
  const categories = [
    { slug: "luz", name: "Luz", bucket: "fixed", amount: 150_400 },
    { slug: "ropa", name: "Ropa", bucket: "fun", amount: 600_000 },
    { slug: "comer", name: "Comer", bucket: "fun", amount: 400_000 },
    { slug: "cine", name: "Cine", bucket: "fun", amount: 300_000 },
    { slug: "chicle", name: "Chicle", bucket: "fun", amount: 500 },
  ];
  expect(
    suggestBudgets({
      months: [
        month("2026-10", { categories }),
        month("2026-11", { categories }),
      ],
      existing: [{ category: "cine", amount: 200_000, bucket: "fun" }],
      recurring: [{ category: "luz", amount: 170_000 }],
      funLimit: 700_000,
    }),
  ).toEqual([
    { category: "ropa", name: "Ropa", amount: 300_000 },
    { category: "comer", name: "Comer", amount: 200_000 },
    { category: "luz", name: "Luz", amount: 170_000 },
  ]);
});

it("encuentra pagos que se repiten y no están registrados", () => {
  const pay = (
    merchant: string,
    months: number[],
    amount: number,
    category = "servicios_publicos",
  ) =>
    months.map((m) => ({
      merchant,
      amount: amount + m * 100,
      occurredAt: new Date(Date.UTC(2026, m - 1, 20, 15)),
      category,
    }));
  const found = suggestRecurring(
    [
      ...pay("PSE CELSIA COLOMBIA S.A.", [9, 10], 150_000),
      ...pay("CELSIA COLOMBIA SAESP · energía", [11], 150_000),
      ...pay("NETFLIX", [9, 10, 11], 40_000, "suscripciones"),
      ...pay("TIENDA", [9, 10, 11], 40_000, "mercado_alimentacion"),
      ...pay("PSE P.A. ADDI", [9, 10, 11], 90_000, "creditos_cuotas"),
      ...pay("CLARO SAS", [10, 11], 180_000),
      ...pay("App Davivienda", [9, 10, 11], 600_000),
    ],
    [{ description: "Series", matchText: "netflix" }],
  );
  expect(found).toEqual([
    {
      description: "Celsia Colombia",
      amount: 151_100,
      category: "servicios_publicos",
      dayOfMonth: 20,
      matchText: "CELSIA COLOMBIA",
      months: 3,
    },
  ]);
});
