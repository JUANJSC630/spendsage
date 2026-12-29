import type { EmailMessage } from "@/lib/ingest/parse";

/** Correos inventados que imitan el formato de cada banco. Ningún dato es real. */
export const email = (
  id: string,
  from: string,
  subject: string,
  body: string,
  receivedAt = "2026-10-15T15:05:00Z",
): EmailMessage => ({
  id,
  from,
  subject,
  body,
  receivedAt: new Date(receivedAt),
});

export const davivienda = (
  id: string,
  o: {
    time?: string;
    amount: string;
    kind: string;
    place: string;
    date?: string;
  },
) =>
  email(
    id,
    "Davivienda <BANCO_DAVIVIENDA@davivienda.com>",
    "DAVIVIENDA",
    `Apreciado(a) CLIENTE DE PRUEBA:\r\n\r\nFecha:${o.date ?? "2026/10/15"} \r\nHora:${o.time ?? "10:00:00"}\r\nValor Transacción: $${o.amount} \r\nClase de Movimiento: ${o.kind}, .\r\nLugar de Transacción: ${o.place} \r\n\r\nAtentamente, \r\nBanco`,
  );

export const pse = (id: string, amount: string, subject = "Aprobada ✅") =>
  email(
    id,
    "serviciopse@achcolombia.com.co",
    `PSE - Transacción ${subject} CUS 111222333`,
    `¡Hola, Persona Prueba! \n| | Valor: $ ${amount} |\n| | Empresa: TIENDA EJEMPLO SA |\n| | Descripción: ejemplo Pago del cliente 1234567890 |\n| | Fecha de la transacción: 15/10/2026 |\n| | CUS: 111222333 |\n| | Gracias`,
  );

export const nequiPay = (id: string, place: string, amount: string) =>
  email(
    id,
    "somos@nequi.com.co",
    "¡Pago exitoso!",
    `¡Pago exitoso! Hiciste un pago en ${place} por $${amount} Fecha: El 15 de octubre de 2026 Hora: 10:16 a. m. CUS: 111222333 Puedes`,
  );

export const nequiBreb = (
  id: string,
  verb: "Recibiste" | "Enviaste de manera exitosa",
  who: string,
  amount = "150.000",
) =>
  email(
    id,
    "notificaciones@nequi.com.co",
    verb === "Recibiste" ? "¡Recibiste plata!" : "¡Enviaste plata por Bre-B!",
    `¡Hola, PERSONA PRUEBA! ${verb} ${amount} ${verb === "Recibiste" ? "" : "a la llave 3000000000 "}de ${who} el 15 de octubre de 2026 a las 10:05 am Revisa`,
  );

export const paypalPayment = (id: string, usd: string, receivedAt: string) =>
  email(
    id,
    "service@intl.paypal.com",
    "Ha recibido un pago",
    `Persona Prueba, recibió $ ${usd} USD Hola`,
    receivedAt,
  );

export const paypalWithdrawal = (id: string, cop: string, receivedAt: string) =>
  email(
    id,
    "service@intl.paypal.com",
    "Estamos transfiriendo fondos a su cuenta bancaria",
    `Nos solicitó transferir $ ${cop} COP a su cuenta`,
    receivedAt,
  );

export const addiPurchase = (id: string, receivedAt = "2026-10-16T22:00:00Z") =>
  email(
    id,
    "soporte@addi.com",
    "Nos encantó ir de compras contigo.",
    "### ¡Compraste a cuotas! Persona [Ir a la app](http://x.test/a(b) | Total de tu compra: | $ 1.280.000,00 |\n| Compraste en | Óptica Ejemplo |\n| Fecha | 16/10/2026 |\n| ID compra | abc123 |\n----\n| Valor | $ 1.000.000,00 |\n| Cuotas | 6 |\n| Tasa de interés | 70,00 % E.A. 4,52 % M.V. |\n| Intereses totales | $ 160.000,00 |\n| Servicio de fianza | $ 120.000,00 |\n| Total de tu compra | $ 1.280.000,00 |",
    receivedAt,
  );

export const sisteCredit = (id: string, reference: string) =>
  email(
    id,
    "noreply@sendgrid.sistecredito.com",
    "Pagaré de tu crédito en el almacén Tienda Ejemplo",
    `| *Almacén* | *Tienda Ejemplo* |\n| Valor del crédito | *$ 200.000* |\n| Valor de la cuota | *$ 118.000* |\n| N° de cuotas | *2* |\n| Fecha del crédito | 24/10/2026 |\n| Número del crédito | ${reference} |\n| Fecha límite de pago de la primera cuota | 24/11/2026 |`,
    "2026-10-24T21:00:00Z",
  );

export const sistePayment = (id: string, reference: string, capital: string) =>
  email(
    id,
    "noreply@sendgrid.sistecredito.com",
    "Sistecrédito: recibimos tu pago",
    `Pago N°1 Código de crédito ${reference} Almacén X Valor de pago $ 210.000 Valor cancelado Capital $ ${capital} Valor cancelado Mora $ 0 Pago N°2 Código de crédito 99 Almacén Y Valor de pago $ 5.000 Valor cancelado Capital $ 5.000`,
    "2026-10-28T21:00:00Z",
  );
