"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useDroppable,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/ToastProvider";
import { useGameRefresh } from "@/lib/use-game-refresh";
import { useMoveGame } from "@/hooks/useMoveGame";
import { useSteamLibrary } from "@/hooks/useSteamLibrary";
import { SortableGameCard } from "./SortableGameCard";
import { GameCard } from "./GameCard";
import { applyMoveToGames, nextPositionInColumn } from "@/lib/positions";
import {
  KANBAN_COLUMNS,
  type GameCardData,
  type GameStatus,
} from "@/lib/types";

interface KanbanBoardProps {
  games: GameCardData[];
  groupId: string;
  currentSort: string;
  /** appIds da biblioteca Steam do usuário logado (tags "Já Possuo"). */
  ownedAppIds: string[];
  /** Usuário logado tem Steam vinculada? */
  steamLinked: boolean;
  /** ISO da última sync (null = nunca sincronizou). */
  lastLibrarySyncAt: string | null;
}

// ─── Filtro de posse ─────────────────────────────────────────────────────

const OWNED_FILTER_OPTIONS = [
  { value: "all", label: "TODOS" },
  { value: "owned", label: "JÁ POSSUO" },
  { value: "not_owned", label: "SEM POSSUO" },
] as const;

type OwnedFilter = (typeof OWNED_FILTER_OPTIONS)[number]["value"];

// ─── Opções de ordenação ──────────────────────────────────────────────

const SORT_OPTIONS = [
  { value: "position", label: "Posição padrão" },
  { value: "review_desc", label: "Nota (maior → menor)" },
  { value: "review_asc", label: "Nota (menor → maior)" },
  { value: "name_asc", label: "Nome (A-Z)" },
  { value: "name_desc", label: "Nome (Z-A)" },
  { value: "price_asc", label: "Preço (menor → maior)" },
] as const;

// ─── Auto-scroll helper ──────────────────────────────────────────────

const AUTO_SCROLL_ZONE = 60; // px da borda
const AUTO_SCROLL_SPEED = 8; // px por frame

function useAutoScroll(dragging: boolean) {
  const scrollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!dragging) {
      if (scrollRef.current !== null) {
        cancelAnimationFrame(scrollRef.current);
        scrollRef.current = null;
      }
      return;
    }

    function tick() {
      const y = window.scrollY;
      const h = window.innerHeight;
      const activeEl = document.elementFromPoint(window.innerWidth / 2, h / 2);

      if (activeEl) {
        const rect = activeEl.getBoundingClientRect();
        const distTop = rect.top;
        const distBottom = h - rect.bottom;

        if (distTop < AUTO_SCROLL_ZONE && distTop > 0) {
          const speed = Math.max(
            2,
            ((AUTO_SCROLL_ZONE - distTop) / AUTO_SCROLL_ZONE) *
              AUTO_SCROLL_SPEED,
          );
          window.scrollBy(0, -speed);
        } else if (distBottom < AUTO_SCROLL_ZONE && distBottom > 0) {
          const speed = Math.max(
            2,
            ((AUTO_SCROLL_ZONE - distBottom) / AUTO_SCROLL_ZONE) *
              AUTO_SCROLL_SPEED,
          );
          window.scrollBy(0, speed);
        }
      }

      scrollRef.current = requestAnimationFrame(tick);
    }

    scrollRef.current = requestAnimationFrame(tick);
    return () => {
      if (scrollRef.current !== null) cancelAnimationFrame(scrollRef.current);
    };
  }, [dragging]);
}

// ─── Drop zone para coluna vazia ─────────────────────────────────────

function EmptyColumnDropZone({ status }: { status: string }) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${status}`,
    data: { type: "column", status },
  });

  return (
    <div
      ref={setNodeRef}
      className={`flex flex-1 items-center justify-center rounded-lg py-8 transition-all duration-200 ${
        isOver
          ? "bg-retro-primary/10 ring-2 ring-retro-primary"
          : "border-2 border-dashed border-retro-border/40"
      }`}
    >
      <p className="font-pixel text-[7px] text-retro-text-dim">
        {isOver ? "SOLTE AQUI" : "Arraste jogos para cá"}
      </p>
    </div>
  );
}

// ─── Componente principal ────────────────────────────────────────────

export function KanbanBoard({
  games,
  groupId,
  currentSort,
  ownedAppIds,
  steamLinked,
  lastLibrarySyncAt,
}: KanbanBoardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { addToast } = useToast();
  const { isRefreshing } = useGameRefresh();
  const { moveGame } = useMoveGame();
  const [draggedGame, setDraggedGame] = useState<GameCardData | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [ownedFilter, setOwnedFilter] = useState<OwnedFilter>("all");

  // Auto-sync na 1ª visita (usuário com Steam que nunca sincronizou).
  // Após sync bem-sucedida, router.refresh() traz os ownedAppIds novos.
  const { isSyncing: isLibrarySyncing, error: libraryError } = useSteamLibrary({
    steamLinked,
    lastLibrarySyncAt,
    onSynced: () => router.refresh(),
  });

  const ownedSet = useMemo(() => new Set(ownedAppIds), [ownedAppIds]);

  // Só no sort por posição o arrasto reordena de fato. Nos demais sorts a
  // ordem visual é definida pelo campo escolhido; arrastar apenas muda a coluna
  // e anexa o jogo ao fim.
  const isPositionSort = currentSort === "position";

  // Estado local para optimistic updates: inicia com os games do servidor
  const [localGames, setLocalGames] = useState<GameCardData[]>(games);
  const prevGamesRef = useRef<GameCardData[]>(games);

  // Sincroniza quando o servidor envia novos dados (após refresh)
  useEffect(() => {
    if (games !== prevGamesRef.current) {
      setLocalGames(games);
      prevGamesRef.current = games;
    }
  }, [games]);

  // Atualiza a URL com o novo sort
  const handleSortChange = useCallback(
    (value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("sort", value);
      router.push(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  // Filtro por busca textual + posse (relativa ao usuário logado)
  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return localGames.filter((g) => {
      if (q && !g.title.toLowerCase().includes(q)) return false;
      if (ownedFilter === "owned" && !ownedSet.has(g.steamAppId)) return false;
      if (ownedFilter === "not_owned" && ownedSet.has(g.steamAppId)) return false;
      return true;
    });
  }, [localGames, searchQuery, ownedFilter, ownedSet]);

  // Separa os jogos por coluna
  const gamesByColumn = useMemo(
    () =>
      KANBAN_COLUMNS.map((col) => {
        const columnGames = filteredGames.filter((g) => g.status === col.key);
        return {
          ...col,
          games: columnGames,
          gameIds: columnGames.map((g) => g.id),
        };
      }),
    [filteredGames],
  );

  // Sensores: cada um exclusivo para seu dispositivo
  // - Desktop: PointerSensor com distance mínima (drag imediato ao clicar e mover)
  // - Mobile:  TouchSensor com delay 450ms + tolerance 10px (long press para ativar)
  // NUNCA usar ambos simultaneamente no mobile — PointerSensor com distance:5
  // dispara antes do scroll, causando "salto" do card.
  //
  // Ambos hooks são chamados no topo (rules of hooks), mas apenas o sensor
  // do dispositivo ativo é incluído no array.
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: {
      delay: 450,
      tolerance: 10,
    },
  });
  const pointerSensor = useSensor(PointerSensor, {
    activationConstraint: {
      distance: 5,
    },
  });

  const isTouchDevice =
    typeof window !== "undefined" &&
    ("ontouchstart" in window || navigator.maxTouchPoints > 0);

  const sensors = isTouchDevice ? [touchSensor] : [pointerSensor];

  // ─── Drag handlers ─────────────────────────────────────────────

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const game = event.active.data.current?.game as GameCardData | undefined;
    if (game) {
      setDraggedGame(game);
      // Feedback tátil (vibração) no mobile
      if (navigator.vibrate) {
        navigator.vibrate(15);
      }
    }
  }, []);

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      const game = active.data.current?.game as GameCardData | undefined;
      setDraggedGame(null);

      if (!over || !active || !game) return;

      const overData = over.data.current;

      let targetStatus: string;
      let targetPosition: number;

      if (overData?.type === "column") {
        targetStatus = overData.status;
        // "Soltar na coluna" sempre anexa ao fim. Em coluna realmente vazia
        // nextPositionInColumn retorna 0; em coluna apenas filtrada, evita
        // inserir no topo da ordem real.
        targetPosition = nextPositionInColumn(localGames, targetStatus);
      } else {
        const overGame = overData?.game as GameCardData | undefined;
        if (!overGame) return;
        targetStatus = overGame.status;
        targetPosition = isPositionSort
          ? overGame.position
          : nextPositionInColumn(localGames, targetStatus);
      }

      // Com sort alternativo, reordenar dentro da mesma coluna não tem efeito
      // visual — nem o cliente nem o servidor devem mudar a ordem.
      if (game.status === targetStatus && !isPositionSort) return;
      if (game.status === targetStatus && game.position === targetPosition) return;

      // Snapshot para rollback
      const snapshot = [...localGames];

      // Aplica optimistic update reindexando origem e destino (mesma regra do
      // servidor, compartilhada em @/lib/positions).
      setLocalGames((prev) =>
        applyMoveToGames(
          prev,
          game.id,
          targetStatus,
          targetPosition,
          isPositionSort,
        ),
      );

      // Chama API com rollback em caso de erro
      await moveGame(
        game.id,
        {
          status: targetStatus,
          position: targetPosition,
          groupId,
        },
        {
          onRollback: () => setLocalGames(snapshot),
        },
      );
    },
    [groupId, localGames, moveGame, isPositionSort],
  );

  // Auto-scroll durante drag
  useAutoScroll(draggedGame !== null);

  // ─── Mover via menu (sem drag) ────────────────────────────────

  const [movingId, setMovingId] = useState<string | null>(null);

  const handleMoveStatus = useCallback(
    (gameId: string, newStatus: string) => {
      const game = localGames.find((g) => g.id === gameId);
      if (!game || game.status === newStatus) return;

      setMovingId(gameId);

      // Posição: final da lista da coluna destino
      const targetPosition = nextPositionInColumn(localGames, newStatus);

      // Snapshot para rollback
      const snapshot = [...localGames];

      // Aplica optimistic update com a mesma regra do arrasto
      setLocalGames((prev) =>
        applyMoveToGames(
          prev,
          gameId,
          newStatus,
          targetPosition,
          isPositionSort,
        ),
      );

      moveGame(
        gameId,
        {
          status: newStatus,
          position: targetPosition,
          groupId,
        },
        {
          onRollback: () => setLocalGames(snapshot),
        },
      ).finally(() => setMovingId(null));
    },
    [localGames, groupId, moveGame, isPositionSort],
  );

  // ─── Render ───────────────────────────────────────────────────

  const totalGames = localGames.length;
  const filteredTotal = filteredGames.length;
  const hasFilter = searchQuery.trim().length > 0 || ownedFilter !== "all";

  return (
    <div className="space-y-4">
      {/* Erro da auto-sync da biblioteca (ex: perfil privado) — sem travar o Kanban */}
      {libraryError && (
        <div
          role="alert"
          className="border border-retro-amber/30 bg-retro-amber/10 px-4 py-2.5"
        >
          <p className="font-pixel text-[7px] leading-relaxed text-retro-amber">
            {libraryError}
          </p>
        </div>
      )}

      {/* Search + Sort + Status */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Search com terminal prefix */}
        <div className="relative w-full sm:max-w-sm md:max-w-md">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 z-10">
            <span className="font-pixel text-[11px] text-retro-primary/60 leading-none">
              &gt;
            </span>
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="BUSCAR JOGOS..."
            className="retro-input w-full py-2 pl-10 pr-8 text-sm"
            aria-label="Buscar jogos por nome"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 flex items-center pr-2 text-retro-text-dim hover:text-retro-primary transition-colors"
              aria-label="Limpar busca"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18 18 6M6 6l12 12"
                />
              </svg>
            </button>
          )}
        </div>

        {/* Sort dropdown */}
        <div className="flex items-center gap-2">
          <label
            htmlFor="sort-select"
            className="font-pixel text-[7px] text-retro-primary/60 shrink-0 uppercase"
          >
            $ ORDENAR
          </label>
          <select
            id="sort-select"
            value={currentSort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="retro-input px-2.5 py-1.5 text-xs font-pixel text-[8px]"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {(isRefreshing || isLibrarySyncing) && (
            <svg
              className="h-3.5 w-3.5 animate-spin text-retro-primary shrink-0"
              viewBox="0 0 24 24"
              fill="none"
            >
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
          )}

          {/* Filtro por posse (só aparece para quem tem Steam vinculada) */}
          {steamLinked && !isLibrarySyncing && (
            <div className="flex items-center gap-1 border-l border-retro-border/20 pl-2" role="group" aria-label="Filtrar por posse na Steam">
              {OWNED_FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setOwnedFilter(opt.value)}
                  aria-pressed={ownedFilter === opt.value}
                  className={`px-2 py-1 font-pixel text-[7px] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-retro-primary ${
                    ownedFilter === opt.value
                      ? "bg-retro-green/15 text-retro-green pixel-border-sm"
                      : "text-retro-text-dim hover:text-retro-text"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 border-l border-retro-border/20 pl-2">
            <span className="font-pixel text-[6px] text-retro-primary/40">
              ▸
            </span>
            <p className="font-pixel text-[7px] text-retro-text-dim whitespace-nowrap">
              {hasFilter
                ? `${filteredTotal}/${totalGames}`
                : `${totalGames} JOGOS`}
            </p>
          </div>
        </div>
      </div>

      {/* Kanban columns */}
      <div className="flex flex-col gap-4 lg:flex-row lg:gap-4">
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          {gamesByColumn.map((column) => (
            <div
              key={column.key}
              className={`flex flex-col border border-retro-border/30 bg-retro-bg/50 backdrop-blur-sm lg:flex-1 lg:min-h-0 overflow-hidden`}
            >
              {/* Header da Coluna - cyber style */}
              <div
                className={`relative flex items-center gap-2.5 px-4 py-3 border-b border-retro-border/20 ${column.headerBg}`}
              >
                {/* Neon top accent */}
                <div className="pointer-events-none absolute top-0 left-4 right-4 h-px bg-gradient-to-r from-transparent via-retro-primary/20 to-transparent" />

                <span
                  className={`h-2.5 w-2.5 ${column.dotColor} cyber-glow-sm`}
                />
                <h3 className="font-pixel text-[9px] text-retro-text uppercase tracking-wider">
                  {column.title}
                </h3>
                <span className="ml-auto inline-flex items-center justify-center pixel-border-sm bg-retro-surface/80 px-2 py-0.5 font-pixel text-[7px] text-retro-text-dim">
                  $ {column.games.length}
                </span>
              </div>

              {/* Lista */}
              <div className="flex flex-1 flex-col gap-2 p-3 lg:p-4">
                <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[60vh] lg:max-h-[calc(100vh-400px)] scrollbar-thin pr-1.5">
                  {hasFilter && column.games.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-4 text-center">
                      <div className="mb-2 flex h-8 w-8 items-center justify-center border border-retro-border/30 bg-retro-surface/50">
                        <svg
                          className="h-4 w-4 text-retro-text-dim/40"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={1.5}
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
                          />
                        </svg>
                      </div>
                      <p className="font-pixel text-[7px] text-retro-text-dim/60">
                        {searchQuery.trim()
                          ? `NENHUM RESULTADO PARA “${searchQuery}”`
                          : "NENHUM JOGO NESTE FILTRO"}
                      </p>
                    </div>
                  )}
                  {/* A coluna vazia (ou só filtrada) continua aceitando drop. */}
                  {column.games.length === 0 && (
                    <EmptyColumnDropZone status={column.key} />
                  )}
                  {column.games.length > 0 && (
                    <SortableContext
                      items={column.gameIds}
                      strategy={verticalListSortingStrategy}
                    >
                      {column.games.map((game) => (
                        <SortableGameCard
                          key={game.id}
                          game={game}
                          groupId={groupId}
                          owned={ownedSet.has(game.steamAppId)}
                          onMoveStatus={(status) =>
                            handleMoveStatus(game.id, status)
                          }
                          isMoving={movingId === game.id}
                        />
                      ))}
                    </SortableContext>
                  )}
                </div>
              </div>
            </div>
          ))}

          <DragOverlay>
            {draggedGame ? (
              <div className="rotate-2 scale-105 opacity-90 shadow-2xl cyber-glow-md">
                <GameCard game={draggedGame} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>
    </div>
  );
}
