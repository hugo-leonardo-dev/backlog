import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * URL usada apenas pelo CLI do Prisma (generate/validate/migrate).
 * Em runtime o Prisma Client usa `DATABASE_URL` via adapter-pg.
 *
 * Ordem de resolução:
 *   1. `DIRECT_URL` (porta 5432) — obrigatória para migrations no Supabase.
 *   2. `DATABASE_URL`             — fallback para `prisma generate`/`validate`,
 *                                   que não precisam de conexão direta.
 *
 * O fallback evita que `postinstall: prisma generate` falhe em ambientes que
 * não executam migrations (ex.: build na Vercel, imagem Docker de build).
 * Nunca use o fallback para rodar `prisma migrate deploy` contra o pooler.
 */
const cliDatabaseUrl =
  process.env.DIRECT_URL || process.env.DATABASE_URL || "";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: cliDatabaseUrl,
  },
});
