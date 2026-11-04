import { prisma } from "@/lib/prisma";
import { requireAuth, requireMembership, apiSuccess, apiError, handleApiError } from "@/lib/api-utils";
import {
  applyPositions,
  getColumnIds,
  lockGroup,
} from "@/lib/position-repository";

interface RouteParams {
  params: Promise<{ gameId: string }>;
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  let userId: string | undefined;
  try {
    userId = await requireAuth();
    const { gameId } = await params;

    // Busca o jogo para verificar o grupo
    const game = await prisma.game.findUnique({
      where: { id: gameId },
      select: { id: true, groupId: true },
    });

    if (!game) {
      return apiError("Jogo não encontrado", "NOT_FOUND");
    }

    // Verifica se o usuário é membro do grupo
    await requireMembership(userId, game.groupId);

    // Remove o jogo e reindexa a coluna afetada sem lacunas.
    const result = await prisma.$transaction(async (tx) => {
      await lockGroup(tx, game.groupId);

      // Relê o status após o lock: um move concorrente pode ter trocado a
      // coluna entre a leitura inicial e a transação.
      const current = await tx.game.findUnique({
        where: { id: gameId },
        select: { status: true },
      });

      if (!current) return { found: false };

      const remainingIds = await getColumnIds(
        tx,
        game.groupId,
        current.status,
        gameId
      );

      await tx.game.delete({ where: { id: gameId } });
      await applyPositions(tx, remainingIds);

      return { found: true };
    });

    if (!result.found) {
      return apiError("Jogo não encontrado", "NOT_FOUND");
    }

    return apiSuccess({ success: true });
  } catch (error) {
    return handleApiError(error, "api/games/[gameId] DELETE", userId);
  }
}
