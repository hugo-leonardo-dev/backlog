"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { formatPrice } from "@/lib/types";
import {
  formatCheckedAt,
  steamStoreUrl,
  type PriceReport,
  type PriceReportEntry,
} from "@/lib/price-check";

interface PriceCheckDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: PriceReport | null;
  onRerun: () => void;
  isChecking: boolean;
  progress: { done: number; total: number } | null;
}

// ─── Blocos ───────────────────────────────────────────────────────────

function SectionHeader({
  label,
  count,
  tone = "default",
}: {
  label: string;
  count?: number;
  tone?: "default" | "promo" | "muted";
}) {
  const color =
    tone === "promo"
      ? "text-retro-green"
      : tone === "muted"
        ? "text-retro-text-dim/70"
        : "text-retro-text-dim";

  return (
    <div className="mb-3 flex items-center gap-2">
      <span className={`font-pixel text-[8px] uppercase tracking-wider ${color}`}>
        {label}
      </span>
      <div className="h-px flex-1 bg-retro-border/40" />
      {count !== undefined && (
        <span className="font-pixel text-[7px] text-retro-text-dim">{count}</span>
      )}
    </div>
  );
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="pixel-border-sm bg-retro-surface px-3 py-2.5">
      <p className="font-pixel text-[6px] uppercase tracking-wider text-retro-text-dim">
        {label}
      </p>
      <p className={`mt-1 font-pixel text-sm leading-none ${tone ?? "text-retro-text"}`}>
        {value}
      </p>
    </div>
  );
}

function Cover({ imageUrl, title }: { imageUrl: string; title: string }) {
  if (!imageUrl) {
    return (
      <div className="flex h-14 w-[112px] shrink-0 items-center justify-center bg-retro-surface pixel-border-sm font-pixel text-[10px] text-retro-text-dim">
        ?
      </div>
    );
  }

  return (
    <div className="relative h-14 w-[112px] shrink-0 overflow-hidden bg-retro-surface pixel-border-sm">
      <Image
        src={imageUrl}
        alt={title}
        width={112}
        height={52}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

function SteamLinkLabel() {
  return (
    <span className="flex items-center gap-1 font-pixel text-[6px] text-retro-text-dim transition-colors group-hover:text-retro-primary">
      STEAM
      <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
        />
      </svg>
    </span>
  );
}

function PromotionRow({ entry }: { entry: PriceReportEntry }) {
  return (
    <a
      href={steamStoreUrl(entry.game.steamAppId)}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-center gap-3 border border-retro-green/25 bg-retro-green/5 p-2.5 transition-all hover:border-retro-green/50 hover:bg-retro-green/10"
      aria-label={`Abrir ${entry.game.title} na Steam`}
    >
      <Cover imageUrl={entry.game.imageUrl} title={entry.game.title} />

      <div className="min-w-0 flex-1">
        <p className="truncate font-pixel text-[9px] text-retro-text">
          {entry.game.title}
        </p>
        <p className="mt-1 font-pixel text-[7px] text-retro-text-dim">
          DE{" "}
          <span className="line-through">
            {entry.originalPrice !== null ? formatPrice(entry.originalPrice) : "—"}
          </span>{" "}
          POR{" "}
          <span className="text-retro-green">{formatPrice(entry.currentPrice)}</span>
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="cyber-chamfer-sm border border-retro-green/30 bg-retro-green/20 px-2 py-1 font-pixel text-[8px] text-retro-green">
          -{entry.discountPercent}%
        </span>
        <SteamLinkLabel />
      </div>
    </a>
  );
}

function RegularRow({ entry }: { entry: PriceReportEntry }) {
  return (
    <a
      href={steamStoreUrl(entry.game.steamAppId)}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-center gap-3 border border-retro-border/20 bg-retro-surface/40 p-2 transition-colors hover:border-retro-primary/30 hover:bg-retro-surface"
      aria-label={`Abrir ${entry.game.title} na Steam`}
    >
      <Cover imageUrl={entry.game.imageUrl} title={entry.game.title} />

      <div className="min-w-0 flex-1">
        <p className="truncate font-pixel text-[8px] text-retro-text">
          {entry.game.title}
        </p>
        <p
          className={`mt-1 font-pixel text-[8px] ${
            entry.isFree ? "text-retro-green" : "text-retro-text-dim"
          }`}
        >
          {entry.isFree ? "GRÁTIS" : formatPrice(entry.currentPrice)}
        </p>
      </div>

      <SteamLinkLabel />
    </a>
  );
}

// ─── Dialog ───────────────────────────────────────────────────────────

export function PriceCheckDialog({
  open,
  onOpenChange,
  report,
  onRerun,
  isChecking,
  progress,
}: PriceCheckDialogProps) {
  const [showRegular, setShowRegular] = useState(false);

  // Esc fecha o modal (a11y); o overlay também fecha.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onOpenChange(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open || (!report && !isChecking)) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />

      <div
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 pt-8 sm:items-center sm:pt-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="price-check-title"
      >
        <div className="flex max-h-[88vh] w-full max-w-2xl animate-float-up flex-col pixel-card">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-retro-border/30 px-5 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 h-6 w-1 shrink-0 bg-retro-green" />
              <div>
                <h2
                  id="price-check-title"
                  className="font-pixel text-sm tracking-wider text-retro-text"
                >
                  PROMOÇÕES
                </h2>
                <p className="mt-1 font-pixel text-[7px] text-retro-text-dim">
                  {report
                    ? `CONSULTADO EM ${formatCheckedAt(report.checkedAt)}`
                    : "CONSULTANDO PREÇOS..."}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onRerun}
                disabled={isChecking}
                className="pixel-btn flex items-center gap-2 px-3 py-1.5 text-[7px] text-retro-primary disabled:opacity-40"
              >
                {isChecking ? (
                  <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none">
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
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
                    />
                  </svg>
                )}
                <span className="hidden sm:inline">VERIFICAR NOVAMENTE</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex h-7 w-7 items-center justify-center text-retro-text-dim transition-colors hover:bg-retro-surface hover:text-retro-text"
                aria-label="Fechar"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Corpo com rolagem interna */}
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 scrollbar-thin">
            {isChecking ? (
              <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
                <div className="h-1.5 w-full max-w-xs overflow-hidden bg-retro-border/30">
                  <div
                    className="h-full bg-retro-green transition-all duration-300"
                    style={{
                      width: `${
                        progress && progress.total > 0
                          ? Math.round((progress.done / progress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <p className="font-pixel text-[8px] text-retro-text" role="status" aria-live="polite">
                  CONSULTANDO{" "}
                  {progress
                    ? `${progress.done}/${progress.total}`
                    : ""}{" "}
                  JOGOS
                </p>
                <p className="font-pixel text-[7px] text-retro-text-dim">
                  Buscando preços atuais na Steam...
                </p>
              </div>
            ) : report ? (
              <div className="space-y-6">
                {/* Resumo */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <SummaryTile label="Verificados" value={report.total} />
                  <SummaryTile
                    label="Em promoção"
                    value={report.promotions.length}
                    tone="text-retro-green"
                  />
                  <SummaryTile label="Sem promoção" value={report.regular.length} />
                  <SummaryTile
                    label="Sem preço"
                    value={report.unavailable.length}
                    tone={report.unavailable.length > 0 ? "text-retro-amber" : undefined}
                  />
                </div>

                {/* Promoções */}
                <section>
                  <SectionHeader
                    label="Em promoção"
                    count={report.promotions.length}
                    tone="promo"
                  />
                  {report.promotions.length === 0 ? (
                    <p className="border border-dashed border-retro-border/40 px-4 py-6 text-center font-pixel text-[7px] text-retro-text-dim">
                      Nenhuma promoção encontrada nesta consulta.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {report.promotions.map((entry) => (
                        <PromotionRow
                          key={entry.game.steamAppId}
                          entry={entry}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* Sem promoção (recolhível) */}
                {report.regular.length > 0 && (
                  <section>
                    <button
                      type="button"
                      onClick={() => setShowRegular((value) => !value)}
                      aria-expanded={showRegular}
                      className="mb-3 flex w-full items-center gap-2 text-left"
                    >
                      <span className="font-pixel text-[8px] uppercase tracking-wider text-retro-text-dim">
                        Sem promoção
                      </span>
                      <div className="h-px flex-1 bg-retro-border/40" />
                      <span className="font-pixel text-[7px] text-retro-text-dim">
                        {report.regular.length}
                      </span>
                      <svg
                        className={`h-3 w-3 text-retro-text-dim transition-transform ${
                          showRegular ? "rotate-180" : ""
                        }`}
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="m19.5 8.25-7.5 7.5-7.5-7.5"
                        />
                      </svg>
                    </button>

                    {showRegular && (
                      <div className="space-y-2">
                        {report.regular.map((entry) => (
                          <RegularRow
                            key={entry.game.steamAppId}
                            entry={entry}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Sem preço disponível */}
                {report.unavailable.length > 0 && (
                  <section>
                    <SectionHeader
                      label="Sem preço disponível"
                      count={report.unavailable.length}
                      tone="muted"
                    />
                    <div className="border border-retro-amber/25 bg-retro-amber/5 p-3">
                      <p className="mb-2 font-pixel text-[6px] leading-relaxed text-retro-text-dim">
                        Não encontrados, indisponíveis na Steam ou com falha na consulta. Nenhum preço foi estimado.
                      </p>
                      <ul className="space-y-1">
                        {report.unavailable.map((game) => (
                          <li
                            key={game.steamAppId}
                            className="flex items-center gap-2 font-pixel text-[7px] text-retro-text-dim"
                          >
                            <span className="h-1 w-1 shrink-0 bg-retro-amber/60" />
                            <span className="truncate">{game.title}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </section>
                )}

                <p className="border-t border-retro-border/20 pt-3 font-pixel text-[6px] leading-relaxed text-retro-text-dim/70">
                  Preços consultados agora na Steam (BRL). O Kanban e os preços salvos não foram alterados.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
