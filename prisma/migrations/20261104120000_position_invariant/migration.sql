-- Lote 1 — invariante de posição do Kanban.
--
-- 1) Índice composto para a consulta canônica de coluna:
--    WHERE "groupId" = ? AND status = ? ORDER BY position
-- 2) Backfill idempotente de todas as colunas. Reindexa por
--    (position, createdAt, id): nas colunas já saudáveis preserva a ordem
--    atual; nas colunas corrompidas (todas em position = 0) usa createdAt,
--    que é a única informação de ordem recuperável.

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Game_groupId_status_position_idx" ON "Game"("groupId", "status", "position");

-- Backfill de posições (0..n-1 por coluna)
WITH ranked AS (
    SELECT
        id,
        ROW_NUMBER() OVER (
            PARTITION BY "groupId", status
            ORDER BY position ASC, "createdAt" ASC, id ASC
        ) - 1 AS new_position
    FROM "Game"
)
UPDATE "Game" AS game
SET position = ranked.new_position::int
FROM ranked
WHERE game.id = ranked.id
  AND game.position <> ranked.new_position;
