import { spawnSync } from "node:child_process";

// Solo en producción: las vistas previas pueden compartir la base real.
// Si una migración falla, el despliegue se detiene y sigue la versión anterior.
if (process.env.VERCEL_ENV === "production") {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const { status } = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
  process.exit(status ?? 1);
}
