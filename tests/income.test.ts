import { describe, expect, it } from "vitest";
import { bucketOf, calibrateSpread, minWage, planMonth } from "@/lib/income";
import { bogotaMonth, countWeekday, monthRange, today } from "@/lib/period";
import { parseRates, rateOn } from "@/lib/trm";

const rules = {
  usdPerPayment: 500,
  spreadPct: 5,
  fixedFee: 3500,
  pilaEnabled: true,
  pilaRate: 28.5,
  fixedPct: 70,
  funPct: 20,
  investPct: 10,
};

describe("planMonth", () => {
  it("descuenta diferencia, comisión y PILA", () => {
    const p = planMonth(rules, 4000, 4, 1_750_905);
    expect(p.gross).toBe(8_000_000);
    expect(p.received).toBe(2000 * 3800 - 14_000);
    expect(p.pilaBase).toBe(3_200_000);
    expect(p.pila).toBeCloseTo(912_000);
    expect(p.net).toBeCloseTo(6_674_000);
    expect(p.fixed + p.fun + p.invest).toBeCloseTo(p.net);
  });

  it("usa el mínimo como base cuando el 40 % queda por debajo", () => {
    const p = planMonth({ ...rules, usdPerPayment: 200 }, 4000, 4, 1_750_905);
    expect(p.pilaBase).toBe(1_750_905);
  });

  it("no cobra PILA por debajo de un mínimo ni pasa de 25", () => {
    expect(
      planMonth({ ...rules, usdPerPayment: 50 }, 4000, 4, 1_750_905).pila,
    ).toBe(0);
    expect(
      planMonth({ ...rules, usdPerPayment: 50_000 }, 4000, 4, 1_750_905)
        .pilaBase,
    ).toBe(25 * 1_750_905);
  });

  it("queda en cero sin sueldo", () => {
    expect(planMonth({ ...rules, usdPerPayment: 0 }, 4000, 4, 1).net).toBe(0);
  });
});

describe("minWage", () => {
  it("avisa cuando usa el valor de un año anterior", () => {
    expect(minWage(2027)).toEqual({
      value: 1_927_746,
      year: 2027,
      outdated: false,
    });
    expect(minWage(2030)).toMatchObject({ year: 2027, outdated: true });
  });
});

describe("calibrateSpread", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 9, day, 15));
  it("compara lo retirado con los dólares recibidos", () => {
    const r = calibrateSpread(
      [
        { kind: "withdrawal", amount: 1_896_500, occurredAt: at(2) },
        { kind: "payment", amount: 500, occurredAt: at(1) },
      ],
      () => 4000,
      3500,
    );
    expect(r?.spreadPct).toBeCloseTo(5);
    expect(r?.samples).toBe(1);
  });

  it("descarta retiros a los que les falta un pago", () => {
    expect(
      calibrateSpread(
        [
          { kind: "payment", amount: 500, occurredAt: at(1) },
          { kind: "withdrawal", amount: 3_800_000, occurredAt: at(2) },
        ],
        () => 4000,
        3500,
      ),
    ).toBeNull();
  });
});

describe("bucketOf", () => {
  it("respeta lo que eligió la persona", () => {
    expect(bucketOf("transporte")).toBe("fixed");
    expect(bucketOf("transporte", { transporte: "fun" })).toBe("fun");
    expect(bucketOf("algo_nuevo")).toBe("fun");
  });
});

describe("fechas de Colombia", () => {
  it("cuenta viernes", () => {
    expect(countWeekday(2027, 1, 5)).toBe(5);
    expect(countWeekday(2027, 2, 5)).toBe(4);
  });
  it("asigna la noche del 31 al mes correcto", () => {
    const night = new Date("2027-02-01T03:00:00Z");
    expect(bogotaMonth(night)).toBe("2027-01");
    expect(today(night)).toEqual({ year: 2027, month: 1, day: 31 });
    expect(night < monthRange(2027, 1).end).toBe(true);
  });
});

describe("TRM", () => {
  it("elige la vigente e ignora filas dañadas", () => {
    const rates = parseRates([
      {
        valor: "4100.50",
        vigenciadesde: "2026-10-10T00:00:00.000",
        vigenciahasta: "2026-10-13T00:00:00.000",
      },
      { valor: "x" },
      {
        valor: "4000",
        vigenciadesde: "2026-10-09T00:00:00.000",
        vigenciahasta: "2026-10-09T00:00:00.000",
      },
    ]);
    expect(rates).toHaveLength(2);
    expect(rateOn(rates, "2026-10-12")?.value).toBe(4100.5);
    expect(rateOn(rates, "2026-10-09")?.value).toBe(4000);
    expect(rateOn(rates, "2026-10-01")).toBeUndefined();
    expect(parseRates({ error: true })).toEqual([]);
  });
});
