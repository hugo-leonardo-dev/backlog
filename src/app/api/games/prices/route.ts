import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  requireAuth,
  requireMembership,
  apiError,
  apiSuccess,
  handleApiError,
} from "@/lib/api-utils";
import { checkRateLimit, type RateLimitConfig } from "@/lib/rate-limit";
import { fetchGamePrices } from "@/lib/steam-prices";
import {
  PRICE_CHECK_BATCH_SIZE,
  type SteamPriceSnapshot,
} from "@/lib/price-check";

/**
 * POST /api/games/prices
 *
 * Consulta SOMENTE LEITURA dos preços atuais dos jogos do grupo. Não grava nada
 * no banco (diferente do cron `/api/cron/update-prices`, que atualiza a
 * biblioteca e exige `CRON_SECRET`).
 *
 * Reutiliza o fetch de preços existente (`src/lib/steam-prices.ts`), apenas sem
 * a etapa de persistência.
 */

// A biblioteca é consultada em lotes pelo cliente (um request por lote), então
// o limite precisa cobrir bibliotecas grandes sem disputar a cota do
// `steam-api` usada ao adicionar jogos.
const PRICE_CHECK_RATE_LIMIT: RateLimitConfig = {
  maxRequests: 30,
  windowMs: 60_000,
};

const STEAM_APP_ID = /^\d{1,10}$/;

export async function POST(request: Request) {
  let userId: string | undefined;
  try {
    userId = await requireAuth();

    const rawBody: unknown = await request.json();
    if (typeof rawBody !== "object" || rawBody === null) {
      return apiError("Payload inválido.", "VALIDATION_ERROR");
    }

    const { groupId, appIds } = rawBody as {
      groupId?: unknown;
      appIds?: unknown;
    };

    if (!groupId || typeof groupId !== "string") {
      return apiError("ID do grupo é obrigatório.", "VALIDATION_ERROR");
    }

    if (!Array.isArray(appIds) || appIds.length === 0) {
      return apiError(
        "Informe ao menos um jogo para consultar.",
        "VALIDATION_ERROR"
      );
    }

    if (appIds.length > PRICE_CHECK_BATCH_SIZE) {
      return apiError(
        `Consulte no máximo ${PRICE_CHECK_BATCH_SIZE} jogos por requisição.`,
        "VALIDATION_ERROR"
      );
    }

    if (
      appIds.some(
        (appId) => typeof appId !== "string" || !STEAM_APP_ID.test(appId)
      )
    ) {
      return apiError(
        "IDs de jogo da Steam inválidos.",
        "VALIDATION_ERROR"
      );
    }

    const requestedAppIds = [...new Set(appIds as string[])];

    await requireMembership(userId, groupId);

    const { allowed, retryAfterMs } = checkRateLimit(
      "ratelimit:price-check",
      PRICE_CHECK_RATE_LIMIT
    );
    if (!allowed) {
      return apiError(
        `Limite de consultas de preço excedido. Tente novamente em ${Math.ceil(
          retryAfterMs / 1000
        )}s.`,
        "RATE_LIMITED"
      );
    }

    // Só consulta appIds que realmente pertencem ao grupo: a rota não pode ser
    // usada como proxy livre para a Steam.
    const groupGames = await prisma.game.findMany({
      where: { groupId, steamAppId: { in: requestedAppIds } },
      select: { steamAppId: true },
    });

    const groupAppIds = [
      ...new Set(groupGames.map((game) => game.steamAppId)),
    ];

    if (groupAppIds.length === 0) {
      return apiError(
        "Nenhum destes jogos pertence ao grupo.",
        "NOT_FOUND"
      );
    }

    const prices = await fetchGamePrices(groupAppIds);

    const results: SteamPriceSnapshot[] = groupAppIds.map((steamAppId) => {
      const price = prices.get(steamAppId);
      if (!price) {
        // Sem preço: não encontrado, indisponível ou consulta falhou.
        return {
          steamAppId,
          currentPrice: null,
          originalPrice: null,
          discountPercent: 0,
          isFree: false,
        };
      }
      return price;
    });

    const withPrice = results.filter(
      (result) => result.currentPrice !== null
    ).length;

    logger.info("Consulta de preços concluída", {
      route: "POST /api/games/prices",
      source: "api/games/prices",
      userId,
      data: {
        groupId,
        requested: requestedAppIds.length,
        consulted: groupAppIds.length,
        withPrice,
        withoutPrice: groupAppIds.length - withPrice,
      },
    });

    return apiSuccess({
      fetchedAt: new Date().toISOString(),
      prices: results,
    });
  } catch (error) {
    return handleApiError(error, "api/games/prices POST", userId);
  }
}
