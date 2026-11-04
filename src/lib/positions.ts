/**
 * Regras puras de ordenação do Kanban.
 *
 * `position` é a única fonte de verdade da ordem. Estas funções são
 * compartilhadas entre servidor e client para que o update otimista produza
 * exatamente o mesmo resultado da transação no banco.
 *
 * Este arquivo NÃO pode importar Prisma: ele também roda no bundle do client.
 */

export interface PositionedGame {
  id: string;
  status: string;
  position: number;
}

/** Limita um índice ao intervalo [0, size]. */
export function clampPosition(position: number, size: number): number {
  if (!Number.isFinite(position)) return 0;
  return Math.max(0, Math.min(Math.trunc(position), Math.max(0, size)));
}

/** Remove `id` (se presente) e insere na posição `index`, já limitada. */
export function insertAt(
  ids: readonly string[],
  id: string,
  index: number
): string[] {
  const withoutId = ids.filter((existing) => existing !== id);
  const next = [...withoutId];
  next.splice(clampPosition(index, next.length), 0, id);
  return next;
}

function compareByPosition(a: PositionedGame, b: PositionedGame): number {
  if (a.position !== b.position) return a.position - b.position;
  return a.id.localeCompare(b.id);
}

/** Próxima posição livre no fim de uma coluna (0 quando vazia). */
export function nextPositionInColumn(
  games: readonly PositionedGame[],
  status: string
): number {
  let max = -1;
  for (const game of games) {
    if (game.status === status && game.position > max) {
      max = game.position;
    }
  }
  return max + 1;
}

/**
 * Aplica um move no estado local do Kanban, reindexando origem e destino.
 *
 * @param reorderByPosition quando a lista está ordenada por `position`.
 *   Em sorts alternativos (nome/nota/preço) a ordem visual é definida pelo
 *   sort, então o array não é reordenado — só status/posição mudam.
 */
export function applyMoveToGames<T extends PositionedGame>(
  games: readonly T[],
  gameId: string,
  targetStatus: string,
  targetPosition: number,
  reorderByPosition: boolean
): T[] {
  const moved = games.find((game) => game.id === gameId);
  if (!moved) return [...games];

  const sourceStatus = moved.status;

  // Com sort alternativo, mover dentro da mesma coluna não tem efeito visual.
  if (sourceStatus === targetStatus && !reorderByPosition) {
    return [...games];
  }

  const targetIds = games
    .filter((game) => game.status === targetStatus && game.id !== gameId)
    .sort(compareByPosition)
    .map((game) => game.id);
  const targetOrder = insertAt(targetIds, gameId, targetPosition);

  const sourceIds =
    sourceStatus === targetStatus
      ? []
      : games
          .filter((game) => game.status === sourceStatus && game.id !== gameId)
          .sort(compareByPosition)
          .map((game) => game.id);

  const updates = new Map<string, { status: string; position: number }>();
  targetOrder.forEach((id, index) =>
    updates.set(id, { status: targetStatus, position: index })
  );
  sourceIds.forEach((id, index) =>
    updates.set(id, { status: sourceStatus, position: index })
  );

  const next = games.map((game) => {
    const update = updates.get(game.id);
    return update ? ({ ...game, ...update } as T) : game;
  });

  if (reorderByPosition) {
    next.sort(compareByPosition);
  }

  return next;
}
