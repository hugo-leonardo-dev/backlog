import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { extractSteamAppId, fetchSteamGameData } from "@/lib/steam";
import { requireAuth, requireMembership, apiError, apiSuccess, handleApiError, hasPrismaErrorCode } from "@/lib/api-utils";
import { checkRateLimit, getRateLimitKey } from "@/lib/rate-limit";
import { applyPositions, getColumnIds, lockGroup } from "@/lib/position-repository";
import { insertAt } from "@/lib/positions";

export async function POST(request: Request) {
  let userId: string | undefined;
  try {
    userId = await requireAuth();
    const currentUserId = userId;

    const rawBody: unknown = await request.json();
    if (typeof rawBody !== "object" || rawBody === null) {
      return apiError("Payload inválido.", "VALIDATION_ERROR");
    }

    const { steamUrl, groupId } = rawBody as {
      steamUrl?: unknown;
      groupId?: unknown;
    };

    if (!steamUrl || typeof steamUrl !== "string" || steamUrl.length > 500) {
      return apiError("Link da Steam é obrigatório.", "VALIDATION_ERROR");
    }

    if (!groupId || typeof groupId !== "string") {
      return apiError("ID do grupo é obrigatório.", "VALIDATION_ERROR");
    }

    // Verifica se o usuário é membro do grupo
    await requireMembership(userId, groupId);

    // Extrai appId do link da Steam
    const appId = extractSteamAppId(steamUrl);
    if (!appId) {
      return apiError(
        "Link da Steam inválido. Use o formato: https://store.steampowered.com/app/ID",
        "VALIDATION_ERROR"
      );
    }

    // Verifica se o jogo já existe no grupo
    const existingGame = await prisma.game.findUnique({
      where: {
        groupId_steamAppId: {
          groupId,
          steamAppId: appId,
        },
      },
    });

    if (existingGame) {
      return NextResponse.json(
        { error: "Este jogo já foi adicionado ao grupo.", game: existingGame },
        { status: 409 }
      );
    }

    // Rate limiting para Steam API
    const { allowed, retryAfterMs } = checkRateLimit(getRateLimitKey("steam-api"));
    if (!allowed) {
      return apiError(
        `Limite de consultas excedido. Tente novamente em ${Math.ceil(retryAfterMs / 1000)}s.`,
        "RATE_LIMITED"
      );
    }

    // Busca dados na Steam API (fora da transação: não segurar conexão do banco
    // durante uma chamada de rede).
    const gameData = await fetchSteamGameData(appId);

    // Cria o jogo no banco no TOPO da coluna BACKLOG ("Quero Jogar"): o último
    // jogo adicionado é o primeiro da lista. Como `position` precisa continuar
    // contígua (0..n-1), inserimos o novo id no índice 0 e reindexamos a coluna
    // inteira — apenas gravar `position: 0` duplicaria posições.
    // O lock na linha do grupo evita que duas adições concorrentes disputem o
    // mesmo topo.
    const game = await prisma.$transaction(async (tx) => {
      await lockGroup(tx, groupId);
      const existingIds = await getColumnIds(tx, groupId, "BACKLOG");

      const created = await tx.game.create({
        data: {
          groupId,
          addedById: currentUserId,
          steamAppId: gameData.steamAppId,
          title: gameData.title,
          imageUrl: gameData.imageUrl,
          releaseDate: gameData.releaseDate,
          isReleased: gameData.isReleased,
          originalPrice: gameData.originalPrice,
          currentPrice: gameData.currentPrice,
          discountPercent: gameData.discountPercent,
          status: "BACKLOG",
          position: 0,
          reviewScore: gameData.reviewScore,
          reviewSummary: gameData.reviewSummary,
          currentPlayers: gameData.currentPlayers,
          peak24h: gameData.peak24h,
        },
        include: {
          addedBy: {
            select: { id: true, name: true, avatarUrl: true },
          },
        },
      });

      await applyPositions(tx, insertAt(existingIds, created.id, 0));

      return created;
    });

    return apiSuccess({ game }, 201);
  } catch (error) {
    // Corrida entre duas requisições com o mesmo appId: o pré-check passou nas
    // duas, mas a unique constraint barra a segunda.
    if (hasPrismaErrorCode(error, "P2002")) {
      return apiError("Este jogo já foi adicionado ao grupo.", "CONFLICT");
    }
    if (error instanceof Error) {
      if (error.message.includes("Steam")) {
        return apiError(error.message, "UPSTREAM_ERROR");
      }
      if (error.message.includes("Limite de consultas")) {
        return apiError(error.message, "RATE_LIMITED");
      }
    }
    return handleApiError(error, "api/games POST", userId);
  }
}
