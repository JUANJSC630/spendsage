import { describe, expect, it } from "vitest";
import { parseEmail } from "@/lib/ingest/parse";
import {
  addiPurchase,
  davivienda,
  email,
  nequiBreb,
  nequiPay,
  paypalPayment,
  paypalWithdrawal,
  pse,
  sisteCredit,
  sistePayment,
} from "./fixtures";

describe("Davivienda", () => {
  it("lee una compra en hora de Colombia", () => {
    expect(
      parseEmail(
        davivienda("a", {
          amount: "85,500.00",
          kind: "Compra en Establecimiento",
          place: "TIENDA EJEMPLO",
        }),
      ),
    ).toMatchObject({
      type: "movement",
      externalId: "gmail:a",
      direction: "out",
      amount: 85_500,
      kind: "Compra en Establecimiento",
      merchant: "TIENDA EJEMPLO",
      occurredAt: new Date("2026-10-15T15:00:00Z"),
    });
  });

  it("reconoce ingresos, retiros y rechazos", () => {
    expect(
      parseEmail(
        davivienda("a", {
          amount: "1,900,000",
          kind: "Abono Transferencia ACH",
          place: "0000",
        }),
      ),
    ).toMatchObject({ direction: "in", merchant: "", amount: 1_900_000 });
    expect(
      parseEmail(
        davivienda("a", {
          amount: "100,000",
          kind: "Retiro",
          place: "CAJERO 1",
        }),
      ),
    ).toMatchObject({ direction: "out", merchant: "" });
    expect(
      parseEmail(
        davivienda("a", {
          amount: "100,000",
          kind: "Compra Rechazada",
          place: "X",
        }),
      ),
    ).toEqual({ type: "skip" });
  });

  it("avisa cuando cambia el formato en vez de callarse", () => {
    expect(
      parseEmail(
        email(
          "a",
          "BANCO_DAVIVIENDA@davivienda.com",
          "x",
          "Valor Transacción: $100 otro formato",
        ),
      ),
    ).toEqual({ type: "unreadable" });
  });
});

describe("Nequi", () => {
  it("lee pagos con centavos y CUS", () => {
    expect(
      parseEmail(nequiPay("n", "Financiera Ejemplo", "1.746.199,02")),
    ).toMatchObject({
      amount: 1_746_199.02,
      merchant: "Financiera Ejemplo",
      reference: "111222333",
      occurredAt: new Date("2026-10-15T15:16:00Z"),
    });
  });

  it("distingue envíos a otros de plata propia", () => {
    expect(
      parseEmail(nequiBreb("n", "Enviaste de manera exitosa", "OTRA PERSONA")),
    ).toMatchObject({
      direction: "out",
      amount: 150_000,
      merchant: "OTRA PERSONA",
      selfTransfer: false,
    });
    expect(
      parseEmail(nequiBreb("n", "Recibiste", "PERSONA ANDREA PRUEBA")),
    ).toMatchObject({ direction: "in", selfTransfer: true });
  });

  it("lee facturas", () => {
    expect(
      parseEmail(
        email(
          "n",
          "somos@nequi.com.co",
          ":) tu pago en Operador con Nequi fue exitoso.",
          "Listo Pagaste con Nequi tu factura por $74.900. Estado: Exitoso",
        ),
      ),
    ).toMatchObject({ amount: 74_900, merchant: "Operador" });
  });
});

describe("PSE", () => {
  it("lee el pago sin guardar el número de cliente", () => {
    const r = parseEmail(pse("p", "88.554,00"));
    expect(r).toMatchObject({
      amount: 88_554,
      merchant: "TIENDA EJEMPLO SA · ejemplo",
      reference: "111222333",
    });
    expect(JSON.stringify(r)).not.toContain("1234567890");
  });
  it("ignora los rechazados", () => {
    expect(parseEmail(pse("p", "88.554,00", "Rechazada ❌"))).toEqual({
      type: "skip",
    });
  });
});

describe("PayPal", () => {
  const at = "2026-10-15T15:00:00Z";
  it("lee pagos y retiros", () => {
    expect(parseEmail(paypalPayment("x", "1.512,50", at))).toMatchObject({
      type: "usd",
      kind: "payment",
      amount: 1512.5,
    });
    expect(parseEmail(paypalWithdrawal("x", "1.896.500", at))).toMatchObject({
      kind: "withdrawal",
      amount: 1_896_500,
    });
  });
  it("resta la comisión del formato de pago", () => {
    expect(
      parseEmail(
        email(
          "x",
          "service@intl.paypal.com",
          "Empresa pagó el formato de pago n.° 0001",
          "Ha recibido un pago de $ 525,00 USD por su formato Comisiones/impuestos recaudados por PayPal $ 25,00 USD",
        ),
      ),
    ).toMatchObject({ kind: "payment", amount: 500 });
  });
  it("ignora recordatorios", () => {
    expect(
      parseEmail(
        email(
          "x",
          "service@intl.paypal.com",
          "Recordatorio",
          "adeudado $ 500 USD",
        ),
      ),
    ).toEqual({ type: "skip" });
  });
});

describe("compras a cuotas", () => {
  it("lee el costo real de Addi", () => {
    expect(parseEmail(addiPurchase("a"))).toMatchObject({
      type: "debt",
      store: "Óptica Ejemplo",
      principal: 1_000_000,
      total: 1_280_000,
      installments: 6,
      ratePct: 70,
      firstDue: new Date("2026-11-16T17:00:00Z"),
    });
  });
  it("lee créditos y pagos de Sistecrédito", () => {
    expect(parseEmail(sisteCredit("s", "6500"))).toMatchObject({
      type: "debt",
      reference: "6500",
      principal: 200_000,
      total: 236_000,
      firstDue: new Date("2026-11-24T17:00:00Z"),
    });
    expect(parseEmail(sistePayment("p", "6500", "200.000"))).toMatchObject({
      type: "debtPayments",
      payments: [
        { reference: "6500", capital: 200_000 },
        { reference: "99", capital: 5_000 },
      ],
    });
  });
  it("lee el pago mínimo de Nu que vence el año siguiente", () => {
    expect(
      parseEmail(
        email(
          "n",
          "nu@nu.com.co",
          "Llegó el extracto de tu tarjeta de crédito Nu",
          "*Pago mínimo* * El monto más pequeño a pagar.* *$100.000,00* *Período facturado* x. *29 noviembre - 29 diciembre* *Fecha límite de pago* * El día a pagar sin entrar en mora.* *18 enero*",
          "2026-12-29T15:00:00Z",
        ),
      ),
    ).toMatchObject({
      kind: "card",
      total: 100_000,
      firstDue: new Date("2027-01-18T17:00:00Z"),
    });
  });
});

it("no acepta remitentes parecidos", () => {
  const m = nequiPay("n", "X", "100.000");
  for (const from of [
    "somos@nequi.com.co.evil.com",
    "somos@nequi.com.co <x@evil.com>",
    "",
  ])
    expect(parseEmail({ ...m, from })).toEqual({ type: "skip" });
});
