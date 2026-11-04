"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import {
  buildLibraryExport,
  libraryExportFilename,
  type ExportableGame,
} from "@/lib/library-export";

interface ExportLibraryButtonProps {
  /** Jogos do Kanban, na ordem em que o board os exibe. */
  games: readonly ExportableGame[];
}

/**
 * Exporta o Kanban atual como .txt. A organização (seções, nomes e ordem) vem
 * de `buildLibraryExport`, que lê as colunas do próprio Kanban — este componente
 * cuida apenas do download e do feedback.
 */
export function ExportLibraryButton({ games }: ExportLibraryButtonProps) {
  const { addToast } = useToast();
  const [isExporting, setIsExporting] = useState(false);

  function handleExport() {
    if (games.length === 0) {
      addToast("Nenhum jogo no Kanban para exportar.", "info");
      return;
    }

    setIsExporting(true);

    try {
      const blob = new Blob([buildLibraryExport(games)], {
        type: "text/plain;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = libraryExportFilename();
      document.body.appendChild(link);
      link.click();
      link.remove();
      // O download já começou; revogar depois evita falha em alguns browsers.
      setTimeout(() => URL.revokeObjectURL(url), 0);

      addToast(
        `Biblioteca exportada (.txt) — ${games.length} jogo${games.length !== 1 ? "s" : ""}.`,
        "success"
      );
    } catch {
      addToast(
        "Não foi possível gerar o arquivo .txt da biblioteca. Tente novamente.",
        "error"
      );
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleExport}
      disabled={isExporting}
      className="flex h-9 w-9 items-center justify-center bg-retro-surface pixel-border-sm text-retro-text-dim transition-all hover:bg-retro-surface-hover hover:text-retro-primary disabled:opacity-40"
      title="Exportar biblioteca (.txt)"
      aria-label="Exportar biblioteca em arquivo .txt"
    >
      {isExporting ? (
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
            d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"
          />
        </svg>
      )}
    </button>
  );
}
