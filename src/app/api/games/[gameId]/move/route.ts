import { prisma } from "@/lib/prisma";
import { requireAuth, requireMembership, apiSuccess, apiError, handleApiError } from "@/lib/api-utils";
import {
  applyPositions,
  getColumnIds,
  lockGroup,
} from "@/lib/position-repository";
import { clampPosition, insertAt } from "@/lib/positions";
import { VALID_STATUSES, type GameStatus } from "@/lib/types";

interface MoveBody {
  status?: unknown;
  position?: unknown;
  groupId?: unknown;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ gameId: string }> }
) {
  let userId: string | undefined;
  try {
    userId = await requireAuth();
    const { gameId } = await params;

    const rawBody: unknown = await request.json();
    if (typeof rawBody !== "object" || rawBody === null) {
      return apiError("Payload inválido.", "VALIDATION_ERROR");
    }

    const { status, position, groupId } = rawBody as MoveBody;

    if (typeof status !== "string" || !VALID_STATUSES.includes(status as GameStatus)) {
      return apiError(
        "Status inválido. Use: BACKLOG, PLAYING, PAUSED, COMPLETED ou DROPPED.",
        "VALIDATION_ERROR"
      );
    }

    if (
      typeof position !== "number" ||
      !Number.isInteger(position) ||
      position < 0
    ) {
      return apiError("Position deve ser um inteiro não negativo.", "VALIDATION_ERROR");
    }

    if (groupId !== undefined && typeof groupId !== "string") {
      return apiError("groupId inválido.", "VALIDATION_ERROR");
    }

    const game = await prisma.game.findUnique({
      where: { id: gameId },
      select: { id: true, groupId: true },
    });

    if (!game) {
      return apiError("Jogo não encontrado.", "NOT_FOUND");
    }

    // O grupo é derivado do jogo. O body só é aceito se concordar — evita que
    // um membro de um grupo mova jogos de outro passando outro groupId.
    if (groupId !== undefined && groupId !== game.groupId) {
      return apiError(
        "groupId não corresponde ao grupo do jogo.",
        "VALIDATION_ERROR"
      );
    }

    await requireMembership(userId, game.groupId);

    const result = await prisma.$transaction(async (tx) => {
      // Serializa moves do mesmo grupo: sem o lock, dois moves concorrentes
      // leem a mesma coluna e gravam posições duplicadas.
      await lockGroup(tx, game.groupId);

      // Relê o status DEPOIS do lock. Outra requisição pode ter movido o jogo
      // entre a leitura inicial e a aquisição do lock.
      const current = await tx.game.findUnique({
        where: { id: gameId },
        select: { status: true },
      });

      if (!current) return { found: false };

      const isChangingColumn = current.status !== status;

      // Ordem canônica de destino, já sem o jogo movido.
      const targetIds = await getColumnIds(tx, game.groupId, status, gameId);

      // `position` é o índice de inserção na lista sem o próprio jogo.
      const targetOrder = insertAt(
        targetIds,
        gameId,
        clampPosition(position, targetIds.length)
      );

      const sourceIds = isChangingColumn
        ? await getColumnIds(tx, game.groupId, current.status, gameId)
        : [];

      if (isChangingColumn) {
        await tx.game.update({
          where: { id: gameId },
          data: { status },
        });
      }

      // Reindexa destino e, quando houve troca de coluna, a origem.
      await applyPositions(tx, targetOrder);
      if (isChangingColumn) {
        await applyPositions(tx, sourceIds);
      }

      return { found: true };
    });

    if (!result.found) {
      return apiError("Jogo não encontrado.", "NOT_FOUND");
    }

    return apiSuccess({ ok: true });
  } catch (error) {
    return handleApiError(error, "api/games/[gameId]/move PATCH", userId);
  }
}
