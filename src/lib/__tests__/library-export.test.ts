import { describe, it, expect } from "vitest";
import { buildLibraryExport, libraryExportFilename } from "../library-export";
import { KANBAN_COLUMNS } from "../types";

const games = [
  { title: "Elden Ring", status: "BACKLOG" },
  { title: "Hades", status: "BACKLOG" },
  { title: "Celeste", status: "PLAYING" },
  { title: "Hollow Knight", status: "DROPPED" },
];

describe("buildLibraryExport", () => {
  it("usa as colunas reais do Kanban, na mesma ordem e com os mesmos nomes", () => {
    const content = buildLibraryExport(games);

    const sectionTitles = content
      .split("\n")
      .filter(
        (line) =>
          line.length > 0 &&
          line !== "GAMENEXUS - MINHA BIBLIOTECA" &&
          !line.startsWith("-") &&
          !line.startsWith("=")
      );

    expect(sectionTitles).toEqual(KANBAN_COLUMNS.map((column) => column.title));
  });

  it("coloca cada jogo na seção do seu status, preservando a ordem recebida", () => {
    const content = buildLibraryExport(games);
    const sections = content.split("\n\n");

    const backlog = sections.find((section) =>
      section.startsWith(`${KANBAN_COLUMNS[0].title}\n`)
    );
    expect(backlog).toBeDefined();
    expect(backlog?.split("\n").filter((line) => line.startsWith("- "))).toEqual(
      ["- Elden Ring", "- Hades"]
    );

    expect(content).toContain("- Celeste");
    expect(content).toContain("- Hollow Knight");
  });

  it("representa colunas vazias e não inventa categorias", () => {
    const content = buildLibraryExport([{ title: "Hades", status: "PLAYING" }]);

    for (const column of KANBAN_COLUMNS) {
      expect(content).toContain(`${column.title}\n`);
    }
    // Nenhum jogo em BACKLOG: a seção existe sem itens.
    const backlogTitle = KANBAN_COLUMNS[0].title;
    const backlogSection = content.split("\n\n").find((section) =>
      section.startsWith(`${backlogTitle}\n`)
    );
    expect(backlogSection?.includes("- ")).toBe(false);
  });

  it("exporta status sem coluna no Kanban no fim, sem descartar o jogo", () => {
    const content = buildLibraryExport([
      { title: "Hades", status: "PLAYING" },
      { title: "Jogo Órfão", status: "ARCHIVED" },
    ]);

    expect(content).toContain("ARCHIVED\n");
    expect(content).toContain("- Jogo Órfão");
    expect(content.indexOf("ARCHIVED")).toBeGreaterThan(
      content.indexOf(KANBAN_COLUMNS[KANBAN_COLUMNS.length - 1].title)
    );
  });

  it("sem jogos, mantém o cabeçalho e todas as seções sem itens", () => {
    const content = buildLibraryExport([]);

    expect(content.startsWith("GAMENEXUS - MINHA BIBLIOTECA\n")).toBe(true);
    for (const column of KANBAN_COLUMNS) {
      expect(content).toContain(`${column.title}\n`);
    }
    expect(content.split("\n").some((line) => line.startsWith("- "))).toBe(
      false
    );
  });
});

describe("libraryExportFilename", () => {
  it("inclui a data local no nome", () => {
    expect(libraryExportFilename(new Date(2026, 10, 4))).toBe(
      "gamenexus-biblioteca-2026-11-04.txt"
    );
  });
});
