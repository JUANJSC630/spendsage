# Sueldo en dólares y movimientos del banco

## Puesta en marcha

1. Aplica la migración **antes** de desplegar el código: `npx prisma migrate deploy`.
   Agrega tablas y columnas, y convierte montos como `300.000` en `300000`.
2. Crea la variable `CRON_SECRET` en Vercel (`openssl rand -hex 32`).
3. En **Sueldo** guarda los dólares por pago y el día de pago.
4. En **Movimientos** toca **Conectar** y sigue los pasos para instalar el script en Gmail.

## Qué corre solo

| Cuándo           | Qué                                                                    |
| ---------------- | ---------------------------------------------------------------------- |
| Cada hora        | El script de Gmail envía los avisos nuevos a `POST /api/ingest/email`  |
| 7 a. m. aprox.   | `GET /api/cron/daily` guarda la TRM y registra los recurrentes del día |
| En cada consulta | La diferencia de cambio se mide con los últimos retiros de PayPal      |

Los recurrentes solo se registran solos si hay un perfil guardado en **Sueldo** con esa opción activa.

## Cómo se concilia

En este orden, dentro de una transacción con bloqueo por usuario:

1. **Duplicados.** Un aviso de PSE y el del banco se unen por CUS o, con Davivienda, por valor igual en 60 minutos.
2. **Cuentas propias.** Plata recibida en Nequi a nombre propio y su salida del banco no son ingreso ni gasto.
3. **Recurrentes.** Si el comercio contiene el texto del recurrente y el valor está entre la mitad y el doble, el estimado se reemplaza por el valor real.
4. **Escritas a mano.** Mismo valor y tipo, con hasta un día y medio de diferencia: se marca como confirmada.
5. **Sueldo.** Un depósito ACH igual a un retiro de PayPal de los 5 días anteriores es ingreso.
6. **Comercios conocidos.** Usan la categoría elegida antes.

Lo demás queda **por revisar**. Ahí también se puede indicar que un pago corresponde a un recurrente, útil para transferencias sin nombre como un arriendo. Repetir un envío no duplica: cada movimiento, recurrente y mes tiene una clave única.

## Privacidad

- No se guarda el texto de los correos, solo valor, fecha, comercio y tipo. Se quitan cédulas y cuentas.
- De la clave de conexión solo se guarda el hash. Crear una nueva anula la anterior.
- Solo se aceptan los remitentes de `lib/ingest/parse.ts`.

## Límites conocidos

- Davivienda no avisa todos los movimientos pequeños. Los pagos por PSE sí llegan.
- Si un banco cambia el formato, **Movimientos** muestra cuántos correos no se pudieron leer.
- El salario mínimo se actualiza cada año en `lib/income.ts`. Sin el valor nuevo, **Sueldo** lo avisa.

## Pruebas

`yarn test` corre las pruebas sin base de datos. Para las de la API, con un PostgreSQL **desechable** ya migrado:

```bash
TEST_DATABASE=1 DATABASE_URL=postgresql://... yarn test
```
