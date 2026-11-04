"use client";

import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { PriceCheckDialog } from "./PriceCheckDialog";
import {
  buildPriceReport,
  PRICE_CHECK_BATCH_SIZE,
  type PriceCheckGame,
  type PriceCheckResponse,
  type PriceReport,
  type SteamPriceSnapshot,
} from "@/lib/price-check";

interface PromotionCheckButtonProps {
  groupId: string;
  /** Jogos do Kanban do grupo (todas as colunas). */
  games: readonly PriceCheckGame[];
}

const STEAM_APP_ID = /^\d{1,10}$/;

/**
 * Verifica promoções dos jogos do Kanban.
 *
 * A consulta usa a integração de preços existente (`/api/games/prices` →
 * `src/lib/steam-prices.ts`) em modo somente leitura: os preços salvos não são
 * alterados. Os appIds são consultados em lotes para caber no tempo das
 * funções serverless e para a barra de progresso andar.
 */
export function PromotionCheckButton({
  groupId,
  games,
}: PromotionCheckButtonProps) {
  const { addToast } = useToast();

  const [isChecking, setIsChecking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [report, setReport] = useState<PriceReport | null>(null);
  const [open, setOpen] = useState(false);

  // AppIds distintos: um jogo repetido nunca é consultado duas vezes.
  const appIds = useMemo(() => {
    const unique = new Set<string>();
    for (const game of games) {
      const appId = game.steamAppId?.trim();
      if (appId && STEAM_APP_ID.test(appId)) unique.add(appId);
    }
    return [...unique];
  }, [games]);

  const runCheck = useCallback(async () => {
    if (appIds.length === 0) {
      addToast(
        "Nenhum jogo com ID da Steam no Kanban para consultar.",
        "info"
      );
      return;
    }

    setIsChecking(true);
    setProgress({ done: 0, total: appIds.length });

    const snapshots = new Map<string, SteamPriceSnapshot | null>();

    try {
      for (let index = 0; index < appIds.length; index += PRICE_CHECK_BATCH_SIZE) {
        const chunk = appIds.slice(index, index + PRICE_CHECK_BATCH_SIZE);

        const response = await fetch("/api/games/prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupId, appIds: chunk }),
        });

        const data = (await response.json().catch(() => null)) as
          | PriceCheckResponse
          | { error?: string }
          | null;

        if (!response.ok) {
          const message =
            (data as { error?: string } | null)?.error ??
            `Falha ao consultar preços (HTTP ${response.status}).`;
          throw new Error(message);
        }

        for (const price of (data as PriceCheckResponse).prices ?? []) {
          snapshots.set(price.steamAppId, price);
        }

        setProgress({
          done: Math.min(index + chunk.length, appIds.length),
          total: appIds.length,
        });
      }

      setReport(buildPriceReport(games, snapshots));
      setOpen(true);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Falha inesperada ao consultar preços na Steam.";
      addToast(message, "error");
    } finally {
      setIsChecking(false);
    }
  }, [appIds, games, groupId, addToast]);

  const progressLabel = progress
    ? `Consultando ${progress.done} de ${progress.total} jogos`
    : "Consultando preços";

  return (
    <>
      <button
        type="button"
        onClick={runCheck}
        disabled={isChecking || appIds.length === 0}
        aria-busy={isChecking}
        aria-label={isChecking ? progressLabel : "Verificar promoções"}
        title="Verificar promoções na Steam"
        className="pixel-btn flex h-9 items-center gap-2 px-3 text-[8px] text-retro-text-dim transition-colors hover:text-retro-primary disabled:opacity-40"
      >
        {isChecking ? (
          <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
        ) : (
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9.568 3H5.25A2.25 2.25 0 0 0 3 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 0 0 5.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 0 0 9.568 3Z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6Z" />
          </svg>
        )}

        <span className="hidden font-pixel tracking-wider sm:inline">
          {isChecking
            ? `CONSULTANDO ${progress?.done ?? 0}/${progress?.total ?? 0}`
            : "VERIFICAR PROMOÇÕES"}
        </span>

        {isChecking && (
          <span className="sr-only" role="status" aria-live="polite">
            {progressLabel}
          </span>
        )}
      </button>

      <PriceCheckDialog
        open={open}
        onOpenChange={setOpen}
        report={report}
        onRerun={runCheck}
        isChecking={isChecking}
        progress={progress}
      />
    </>
  );
}
