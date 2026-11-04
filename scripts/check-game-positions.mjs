#!/usr/bin/env node
/**
 * Diagnóstico SOMENTE-LEITURA das posições do Kanban.
 *
 * Não altera nada no banco. Serve para decidir se é necessário backfill
 * antes de implementar a invariante de posição (C1–C5).
 *
 * Uso:
 *   node --env-file=.env scripts/check-game-positions.mjs
 *   node --env-file=.env scripts/check-game-positions.mjs --strict
 *
 * `--strict` retorna exit code 1 se encontrar inconsistências (útil em CI).
 * Sem a flag, sempre retorna 0 e apenas reporta.
 */

import { Client } from "pg";

const strict = process.argv.includes("--strict");
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!connectionString) {
  console.error(
    "[check-positions] DATABASE_URL (ou DIRECT_URL) não definida.\n" +
      "Use: node --env-file=.env scripts/check-game-positions.mjs"
  );
  process.exit(2);
}

const client = new Client({
  connectionString,
  ssl: connectionString.includes("supabase")
    ? { rejectUnauthorized: false }
    : false,
});

await client.connect();

try {
  const { rows } = await client.query(`
    SELECT
      g."groupId",
      grp.name                                        AS "groupName",
      g.status,
      count(*)::int                                   AS total,
      count(DISTINCT g.position)::int                 AS "distinctPositions",
      min(g.position)::int                            AS "minPosition",
      max(g.position)::int                            AS "maxPosition",
      count(*) FILTER (WHERE g.position = 0)::int     AS "atZero"
    FROM "Game" g
    JOIN "Group" grp ON grp.id = g."groupId"
    GROUP BY g."groupId", grp.name, g.status
    ORDER BY grp.name, g.status
  `);

  if (rows.length === 0) {
    console.log("[check-positions] Nenhum jogo encontrado. Nada a verificar.");
    process.exit(0);
  }

  const problems = [];
  const report = rows.map((row) => {
    const issues = [];

    if (row.distinctPositions !== row.total) {
      issues.push(
        `${row.total - row.distinctPositions + 1} posição(ões) duplicada(s)`
      );
    }
    if (row.minPosition !== 0) {
      issues.push(`min=${row.minPosition} (esperado 0)`);
    }
    if (row.maxPosition !== row.total - 1) {
      issues.push(`max=${row.maxPosition} (esperado ${row.total - 1})`);
    }

    if (issues.length > 0) {
      problems.push({ ...row, issues });
    }

    return {
      Grupo: row.groupName,
      groupId: row.groupId,
      Status: row.status,
      Jogos: row.total,
      PosicoesUnicas: row.distinctPositions,
      Min: row.minPosition,
      Max: row.maxPosition,
      EmZero: row.atZero,
      Situacao: issues.length > 0 ? `❌ ${issues.join("; ")}` : "✅ ok",
    };
  });

  console.table(report);

  const totalGames = rows.reduce((acc, row) => acc + row.total, 0);
  const affectedColumns = problems.length;
  const affectedGames = problems.reduce((acc, row) => acc + row.total, 0);

  console.log(
    `\n[check-positions] ${totalGames} jogo(s) em ${rows.length} coluna(s).`
  );

  if (problems.length === 0) {
    console.log("[check-positions] Nenhuma inconsistência encontrada. ✅");
    process.exit(0);
  }

  console.log(
    `[check-positions] ${affectedColumns} coluna(s) com inconsistência, ` +
      `afetando ${affectedGames} jogo(s). Backfill necessário.`
  );

  process.exit(strict ? 1 : 0);
} finally {
  await client.end();
}
