import { Prisma } from "@prisma/client";

/**
 * Operações de posição que exigem banco. Uso exclusivo no servidor.
 * As regras puras ficam em `src/lib/positions.ts`.
 */

type Tx = Prisma.TransactionClient;

/**
 * Serializa alterações de posição de um grupo.
 *
 * O lock na linha de `Group` impede que duas requisições concorrentes
 * calculem o mesmo `max(position)+1` ou reindexem a mesma coluna ao mesmo
 * tempo. É deliberadamente grosso: moves são raros e o grupo é a menor
 * unidade consistente.
 */
export async function lockGroup(tx: Tx, groupId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;
}

/** Ids de uma coluna, na ordem canônica `(position, id)`. */
export async function getColumnIds(
  tx: Tx,
  groupId: string,
  status: string,
  excludeGameId?: string
): Promise<string[]> {
  const games = await tx.game.findMany({
    where: {
      groupId,
      status,
      ...(excludeGameId ? { id: { not: excludeGameId } } : {}),
    },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: { id: true },
  });

  return games.map((game) => game.id);
}

/** Reescreve `position = índice` para todos os ids, sem lacunas. */
export async function applyPositions(
  tx: Tx,
  ids: readonly string[]
): Promise<void> {
  if (ids.length === 0) return;

  // Os casts explícitos são obrigatórios: em `FROM (VALUES ...)` o Postgres
  // não consegue inferir o tipo dos parâmetros e falha com
  // "could not determine data type of parameter".
  const values = ids.map(
    (id, index) => Prisma.sql`(${id}::text, ${index}::int)`
  );

  // Não atualizamos `updatedAt`: ele é usado pelo cron de preços como
  // "última sincronização" (ver src/lib/steam-prices.ts). Reindexar posição
  // não deve empurrar o jogo para o fim da fila de atualização de preço.
  await tx.$executeRaw`
    UPDATE "Game" AS game
    SET position = ordering.position
    FROM (VALUES ${Prisma.join(values)}) AS ordering(id, position)
    WHERE game.id = ordering.id
  `;
}

/** Próxima posição livre no fim de uma coluna (0 quando vazia). */
export async function getNextPosition(
  tx: Tx,
  groupId: string,
  status: string
): Promise<number> {
  const aggregate = await tx.game.aggregate({
    where: { groupId, status },
    _max: { position: true },
  });

  return (aggregate._max.position ?? -1) + 1;
}
