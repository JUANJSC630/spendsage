# Sueldo en dólares y movimientos del banco

## Puesta en marcha

1. Nada que correr a mano: al desplegar en producción, `scripts/migrate-production.mjs` aplica las migraciones pendientes. Si una falla, el despliegue se detiene y sigue la versión anterior.
2. Opcional: crea `CRON_SECRET` en Vercel (`openssl rand -hex 32`). Sin ella, la TRM y los recurrentes igual se actualizan con cada sincronización del correo.
3. En **Sueldo** guarda los dólares por pago y el día de pago.
4. En **Movimientos** toca **Conectar** y sigue los pasos para instalar el script en Gmail.

## Qué corre solo

| Cuándo           | Qué                                                                    |
| ---------------- | ---------------------------------------------------------------------- |
| Cada hora        | El script de Gmail envía los avisos nuevos a `POST /api/ingest/email`  |
| 7 a. m. aprox.   | `GET /api/cron/daily` guarda la TRM y registra los recurrentes del día |
| En cada consulta | La diferencia de cambio se mide con los últimos retiros de PayPal      |

Los recurrentes solo se registran solos si hay un perfil guardado en **Sueldo** con esa opción activa.

## De dónde salen los correos

SpendSage no entra a ningún buzón. En cada cuenta de Gmail corre un script propio de la persona, que busca solo a los remitentes de `lib/ingest/parse.ts` y envía el texto a `/api/ingest/email` con una clave distinta por cuenta. Se pueden conectar hasta 10.

Si el mismo aviso llega a dos cuentas se guarda una vez (`lib/ingest/copies.ts`). Dos movimientos iguales dentro de una misma cuenta sí cuentan como dos.

Un buzón que no es de Gmail puede reenviar sus avisos a un Gmail conectado, siempre que el reenvío conserve el remitente original.

## Cómo se concilia

En este orden, dentro de una transacción con bloqueo por usuario:

1. **Duplicados.** Un aviso de PSE y el del banco se unen por CUS o, con Davivienda, por valor igual en 60 minutos.
2. **Cuentas propias.** Plata recibida en Nequi a nombre propio y su salida del banco no son ingreso ni gasto.
3. **Recurrentes.** Una transferencia sin nombre se une si el valor es idéntico, la fecha está a 5 días o menos y no hay otra opción posible. Si el comercio contiene el texto del recurrente y el valor está entre la mitad y el doble, el estimado se reemplaza por el valor real.
4. **Escritas a mano.** Mismo valor y tipo, con hasta un día y medio de diferencia: se marca como confirmada.
5. **Sueldo.** Un depósito ACH igual a un retiro de PayPal de los 5 días anteriores es ingreso.
6. **Comercios conocidos.** Usan la categoría elegida antes o, si no hay, la de `lib/ingest/known-merchants.ts`.

Lo demás queda **por revisar**. Ahí también se puede indicar que un pago corresponde a un recurrente, útil para transferencias sin nombre como un arriendo. Repetir un envío no duplica: cada movimiento, recurrente y mes tiene una clave única.

## Lo que escribes y lo que se encuentra

| Tú escribes          | Se completa con                                                                      |
| -------------------- | ------------------------------------------------------------------------------------ |
| Una transacción      | La confirmación del banco. Queda una sola, con tu descripción y categoría            |
| Un recurrente        | El valor y la fecha reales, y el nombre del comercio la primera vez que lo confirmas |
| Un pago programado   | Se marca solo si hay un único movimiento con ese valor a 5 días o menos              |
| Presupuestos         | El gasto real. Cada mes se copian los del anterior, una vez                          |
| Notas para el asesor | Explican lo que un correo no dice                                                    |

Al revés, el asesor propone recurrentes y presupuestos a partir de los correos. Nada se crea sin aceptarlo.

## Asesor

Lee todas las tablas: transacciones, movimientos, presupuestos, metas, pagos programados, recurrentes, deudas, cobros en dólares, reglas, cuentas, sueldo, TRM y notas.

`/advisor` tiene dos partes:

- **Diagnóstico** (`lib/advisor/diagnose.ts`): reglas fijas sobre los últimos 3 meses completos. No usa IA, así que las cifras siempre se pueden comprobar.
- **Preguntas** (`lib/advisor/chat.ts`): Claude responde con esos datos y herramientas limitadas al usuario de la sesión. Solo puede escribir notas. Máximo 40 preguntas al día. El modelo se cambia con `ADVISOR_MODEL`.

Una vez por semana el script de Gmail envía los tres problemas principales al correo de la persona.

Las deudas salen de los correos de Addi, Sistecrédito y el extracto de Nu. Sistecrédito confirma cada pago y cierra el crédito solo. Addi no, por eso existe el botón "Ya la pagué".

## Privacidad

- Las preguntas al asesor y un resumen de las finanzas se envían a la API de Anthropic.

- No se guarda el texto de los correos, solo valor, fecha, comercio y tipo. Se quitan cédulas y cuentas.
- De cada clave de conexión solo se guarda el hash. Quitar un correo la anula.
- Solo se aceptan los remitentes de `lib/ingest/parse.ts`.

## Límites conocidos

- Nu no avisa cada compra aprobada, solo el extracto con el pago mínimo.
- Davivienda no avisa todos los movimientos pequeños. Los pagos por PSE sí llegan.
- Si un banco cambia el formato, **Movimientos** muestra cuántos correos no se pudieron leer.
- El salario mínimo se actualiza cada año en `lib/income.ts`. Sin el valor nuevo, **Sueldo** lo avisa.

## Pruebas

`yarn test` corre las pruebas sin base de datos. Para las de la API, con un PostgreSQL **desechable** ya migrado:

```bash
TEST_DATABASE=1 DATABASE_URL=postgresql://... yarn test
```

## Archivos: extractos y listas de gastos

En **Archivos** (`/import`) se suben PDF, `.xlsx`, CSV o los `.xls` de banco que en realidad son texto o HTML.

1. El navegador abre el archivo (`lib/imports/read-file.ts`). La contraseña de un PDF nunca llega al servidor. De extractos y listas tampoco llega el archivo; las facturas sí se guardan.
2. `lib/imports/rows.ts` detecta columnas, fechas y valores. Si el extracto trae saldos, comprueba que cada valor cuadre.
3. La persona revisa, excluye filas o cambia el sentido, y guarda. `POST /api/imports` recibe hasta 200 filas por vez.
4. La conciliación une cada fila con lo que ya llegó por correo o en otro archivo: mismo banco, sentido y valor, a 3 días o menos.

Reglas:

- **Repetidos:** subir el mismo archivo, o uno con fechas que se cruzan, no duplica.
- **Tarjeta:** las compras son el gasto. El pago de la tarjeta desde el banco se marca como traslado.
- **Lista propia:** se une con cualquier banco, pero no cuenta como confirmación bancaria.
- **Quitar un archivo** borra lo que agregó. Lo escrito a mano y lo del correo se conserva.
- **Leer con IA** es opcional: envía el texto a Claude con los números largos tapados y descarta los valores que no estén en el archivo.

No se leen extractos en foto, PDF escaneados ni Excel con contraseña.

### Todo se complementa

- **Mi lista y el banco:** al coincidir queda una transacción con el valor y la fecha del banco, y el nombre y la categoría de la lista (`absorb` en `lib/ingest/store.ts`). No importa cuál llegó primero.
- **Facturas y recibos:** PDF o foto, hasta 4 MB cada uno y 150 MB por persona, guardados en la tabla `Receipt`. El enlace con el pago se calcula al leer (`lib/receipts/match.ts`): solo es automático si hay un único pago con el mismo valor a 3 días o menos. Si hay duda, la persona elige.

## Claridad: repetidos y movimientos sin identificar

`lib/clarity` revisa todos los registros recientes entre sí: banco, listas, lo escrito a mano y los recurrentes automáticos.

- **Por aclarar** (`duplicates.ts`): propone repetidos, traslados entre cuentas propias y posibles cobros dobles. Nunca une solo, y un "no" se recuerda en `notSame`.
- **Cobro doble:** la plata sí salió dos veces, así que las dos cuentan. Solo se avisa.
- **Repetidos:** muestra lo que se descartó, con cuál se quedó, y permite devolverlo.
- **Propuestas** (`suggest.ts`): sueldo por su valor con la TRM del día, valores poco comunes ya vistos y transferencias iguales que siempre fueron lo mismo.
- **Identificar con IA** (`identify.ts`): opcional. Solo comercios con nombre, solo categorías que existen, y la persona confirma.
- **Claridad del mes:** total que entra y sale, y qué parte está identificada.
