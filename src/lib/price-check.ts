/**
 * Regras puras da verificação de promoções.
 *
 * Este módulo NÃO acessa a Steam nem o banco: apenas classifica os preços que a
 * rota `/api/games/prices` devolve (que, por sua vez, reutiliza o fetch de
 * preços já existente em `src/lib/steam-prices.ts`).
 *
 * Roda no client e em testes.
 */

/** Máximo de appIds consultados por requisição. */
export const PRICE_CHECK_BATCH_SIZE = 10;

/** Jogo da biblioteca, como o Kanban já o conhece. */
export interface PriceCheckGame {
  id: string;
  steamAppId: string;
  title: string;
  imageUrl: string;
}

/** Preço atual de um appId, como retornado pela Steam. */
export interface SteamPriceSnapshot {
  steamAppId: string;
  currentPrice: number | null;
  originalPrice: number | null;
  discountPercent: number;
  isFree: boolean;
}

/** Resposta de `POST /api/games/prices`. */
export interface PriceCheckResponse {
  fetchedAt: string;
  prices: SteamPriceSnapshot[];
}

export interface PriceReportEntry {
  game: PriceCheckGame;
  currentPrice: number;
  originalPrice: number | null;
  discountPercent: number;
  isFree: boolean;
}

export interface PriceReport {
  checkedAt: Date;
  /** Jogos distintos avaliados (sem duplicar appId). */
  total: number;
  promotions: PriceReportEntry[];
  /** Preço cheio e jogos gratuitos (free-to-play não é promoção). */
  regular: PriceReportEntry[];
  /** Sem preço retornado pela Steam: não encontrado, indisponível ou erro. */
  unavailable: PriceCheckGame[];
}

/** Link público do jogo na Steam. */
export function steamStoreUrl(steamAppId: string): string {
  return `https://store.steampowered.com/app/${steamAppId}`;
}

function byTitle(a: { game: PriceCheckGame }, b: { game: PriceCheckGame }) {
  return a.game.title.localeCompare(b.game.title, "pt-BR");
}

/**
 * Monta o relatório da consulta.
 *
 * Regras:
 * - jogo sem preço retornado → `unavailable` (nunca preço estimado);
 * - preço zero / free-to-play → `regular` com `isFree` (não é promoção);
 * - promoção exige desconto > 0 E preço anterior maior que o atual;
 * - promoções ordenadas pelo maior desconto;
 * - appIds repetidos são contados uma única vez.
 */
export function buildPriceReport(
  games: readonly PriceCheckGame[],
  prices: ReadonlyMap<string, SteamPriceSnapshot | null>,
  checkedAt: Date = new Date()
): PriceReport {
  const promotions: PriceReportEntry[] = [];
  const regular: PriceReportEntry[] = [];
  const unavailable: PriceCheckGame[] = [];
  const seenAppIds = new Set<string>();

  for (const game of games) {
    const steamAppId = game.steamAppId?.trim();
    if (!steamAppId || seenAppIds.has(steamAppId)) continue;
    seenAppIds.add(steamAppId);

    const normalizedGame: PriceCheckGame = { ...game, steamAppId };
    const snapshot = prices.get(steamAppId);

    if (
      !snapshot ||
      snapshot.currentPrice === null ||
      !Number.isFinite(snapshot.currentPrice)
    ) {
      unavailable.push(normalizedGame);
      continue;
    }

    const isFree = snapshot.isFree || snapshot.currentPrice === 0;
    const isPromotion =
      !isFree &&
      snapshot.discountPercent > 0 &&
      snapshot.originalPrice !== null &&
      snapshot.originalPrice > snapshot.currentPrice;

    const entry: PriceReportEntry = {
      game: normalizedGame,
      currentPrice: snapshot.currentPrice,
      originalPrice: snapshot.originalPrice,
      discountPercent: isPromotion ? snapshot.discountPercent : 0,
      isFree,
    };

    if (isPromotion) {
      promotions.push(entry);
    } else {
      regular.push(entry);
    }
  }

  promotions.sort(
    (a, b) =>
      b.discountPercent - a.discountPercent ||
      a.game.title.localeCompare(b.game.title, "pt-BR")
  );
  regular.sort(byTitle);
  unavailable.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));

  return { checkedAt, total: seenAppIds.size, promotions, regular, unavailable };
}

/** Data/hora da consulta no padrão pt-BR. */
export function formatCheckedAt(checkedAt: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(checkedAt);
}
