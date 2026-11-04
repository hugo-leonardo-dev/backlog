import { describe, it, expect } from "vitest";
import {
  applyMoveToGames,
  clampPosition,
  insertAt,
  nextPositionInColumn,
  type PositionedGame,
} from "@/lib/positions";

interface Game extends PositionedGame {
  title: string;
}

function game(
  id: string,
  status: string,
  position: number,
  title = id.toUpperCase()
): Game {
  return { id, status, position, title };
}

/** Ids da coluna na ordem canônica (position, id). */
function columnIds(games: readonly Game[], status: string): string[] {
  return games
    .filter((g) => g.status === status)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((g) => g.id);
}

function byId(games: readonly Game[]): Map<string, Game> {
  return new Map(games.map((g) => [g.id, g]));
}

describe("clampPosition", () => {
  it("mantém índices dentro do intervalo", () => {
    expect(clampPosition(0, 5)).toBe(0);
    expect(clampPosition(2, 5)).toBe(2);
    expect(clampPosition(5, 5)).toBe(5);
  });

  it("limita negativos a 0 e excedentes a size", () => {
    expect(clampPosition(-1, 5)).toBe(0);
    expect(clampPosition(99, 5)).toBe(5);
    expect(clampPosition(1, 0)).toBe(0);
  });

  it("trunca frações e trata NaN", () => {
    expect(clampPosition(2.9, 5)).toBe(2);
    expect(clampPosition(Number.NaN, 5)).toBe(0);
    expect(clampPosition(Number.POSITIVE_INFINITY, 5)).toBe(0);
  });
});

describe("insertAt", () => {
  it("insere no meio", () => {
    expect(insertAt(["a", "b", "c"], "x", 1)).toEqual(["a", "x", "b", "c"]);
  });

  it("anexa quando o índice excede o tamanho", () => {
    expect(insertAt(["a", "b"], "c", 99)).toEqual(["a", "b", "c"]);
  });

  it("remove o id existente antes de reinserir", () => {
    expect(insertAt(["a", "b", "c"], "b", 2)).toEqual(["a", "c", "b"]);
  });

  it("limita índice negativo a 0", () => {
    expect(insertAt(["a"], "x", -5)).toEqual(["x", "a"]);
  });

  it("funciona com lista vazia", () => {
    expect(insertAt([], "x", 0)).toEqual(["x"]);
  });
});

describe("nextPositionInColumn", () => {
  it("retorna 0 para coluna vazia", () => {
    expect(nextPositionInColumn([], "BACKLOG")).toBe(0);
  });

  it("retorna max + 1 e ignora outras colunas", () => {
    const games = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 2),
      game("x", "PLAYING", 7),
    ];

    expect(nextPositionInColumn(games, "BACKLOG")).toBe(3);
    expect(nextPositionInColumn(games, "PLAYING")).toBe(8);
    expect(nextPositionInColumn(games, "PAUSED")).toBe(0);
  });
});

describe("applyMoveToGames", () => {
  it("move para baixo na mesma coluna reindexando todos", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
      game("c", "BACKLOG", 2),
      game("d", "BACKLOG", 3),
    ];

    const result = applyMoveToGames(input, "a", "BACKLOG", 2, true);

    expect(columnIds(result, "BACKLOG")).toEqual(["b", "c", "a", "d"]);
    expect(result.filter((g) => g.status === "BACKLOG").map((g) => g.position)).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it("move para cima na mesma coluna reindexando todos", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
      game("c", "BACKLOG", 2),
      game("d", "BACKLOG", 3),
    ];

    const result = applyMoveToGames(input, "d", "BACKLOG", 1, true);

    expect(columnIds(result, "BACKLOG")).toEqual(["a", "d", "b", "c"]);
    expect(result.filter((g) => g.status === "BACKLOG").map((g) => g.position)).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it("elimina lacunas da coluna ao reindexar", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 5),
      game("c", "BACKLOG", 9),
    ];

    const result = applyMoveToGames(input, "c", "BACKLOG", 0, true);

    expect(columnIds(result, "BACKLOG")).toEqual(["c", "a", "b"]);
    expect(result.filter((g) => g.status === "BACKLOG").map((g) => g.position)).toEqual([
      0, 1, 2,
    ]);
  });

  it("move entre colunas reindexando origem e destino", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
      game("x", "PLAYING", 0),
      game("y", "PLAYING", 1),
    ];

    const result = applyMoveToGames(input, "a", "PLAYING", 1, true);
    const indexed = byId(result);

    expect(indexed.get("a")).toMatchObject({ status: "PLAYING", position: 1 });
    expect(columnIds(result, "BACKLOG")).toEqual(["b"]);
    expect(columnIds(result, "PLAYING")).toEqual(["x", "a", "y"]);
    expect(indexed.get("b")!.position).toBe(0);
    expect(indexed.get("x")!.position).toBe(0);
    expect(indexed.get("y")!.position).toBe(2);
  });

  it("anexa ao fim quando a posição de destino excede a coluna", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("x", "PLAYING", 0),
      game("y", "PLAYING", 1),
    ];

    const result = applyMoveToGames(input, "a", "PLAYING", 99, true);

    expect(columnIds(result, "PLAYING")).toEqual(["x", "y", "a"]);
  });

  it("não reordena no mesmo status quando o sort não é por posição", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
      game("c", "BACKLOG", 2),
    ];

    const result = applyMoveToGames(input, "c", "BACKLOG", 0, false);

    expect(result).toEqual(input);
    expect(result).not.toBe(input);
  });

  it("muda de coluna com sort alternativo sem reordenar o array", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
      game("x", "PLAYING", 0),
      game("y", "PLAYING", 1),
    ];

    const result = applyMoveToGames(input, "a", "PLAYING", 1, false);
    const indexed = byId(result);

    // Ordem do array preservada (o sort visual é aplicado pelo componente).
    expect(result.map((g) => g.id)).toEqual(["a", "b", "x", "y"]);
    expect(indexed.get("a")).toMatchObject({ status: "PLAYING", position: 1 });
    expect(indexed.get("b")!.position).toBe(0);
    expect(indexed.get("x")!.position).toBe(0);
    expect(indexed.get("y")!.position).toBe(2);
  });

  it("não muta o array nem os objetos de entrada", () => {
    const input = [
      game("a", "BACKLOG", 0),
      game("b", "BACKLOG", 1),
    ];

    const result = applyMoveToGames(input, "a", "PLAYING", 0, true);

    expect(input).toEqual([
      { id: "a", status: "BACKLOG", position: 0, title: "A" },
      { id: "b", status: "BACKLOG", position: 1, title: "B" },
    ]);
    expect(result).not.toBe(input);
  });

  it("retorna cópia quando o jogo não existe", () => {
    const input = [game("a", "BACKLOG", 0)];

    const result = applyMoveToGames(input, "zzz", "PLAYING", 0, true);

    expect(result).toEqual(input);
    expect(result).not.toBe(input);
  });
});
