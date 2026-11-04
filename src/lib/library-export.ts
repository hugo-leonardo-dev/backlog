import { KANBAN_COLUMNS } from "./types";

/**
 * Exportação da biblioteca em .txt.
 *
 * As seções NÃO são definidas aqui: nome, ordem, quantidade e associação de
 * cada seção vêm de `KANBAN_COLUMNS` (a mesma fonte que o Kanban renderiza) e
 * de `Game.status` (a mesma chave usada no banco e nas colunas). Adicionar,
 * renomear, reordenar ou remover uma coluna no Kanban muda o arquivo exportado
 * sem tocar neste módulo.
 *
 * Arquivo puro (sem Prisma, sem DOM): roda no client e em testes.
 */

const HEADER = "GAMENEXUS - MINHA BIBLIOTECA";

export interface ExportableGame {
  title: string;
  status: string;
}

interface ExportSection {
  title: string;
  titles: string[];
}

/**
 * Agrupa os jogos pelas colunas reais do Kanban, preservando a ordem em que
 * chegam dentro de cada seção (a mesma ordem exibida no board).
 */
function buildSections(games: readonly ExportableGame[]): ExportSection[] {
  const titlesByStatus = new Map<string, string[]>();

  for (const game of games) {
    const titles = titlesByStatus.get(game.status);
    if (titles) {
      titles.push(game.title);
    } else {
      titlesByStatus.set(game.status, [game.title]);
    }
  }

  // Toda coluna do Kanban vira uma seção, mesmo vazia.
  const sections: ExportSection[] = KANBAN_COLUMNS.map((column) => ({
    title: column.title,
    titles: titlesByStatus.get(column.key) ?? [],
  }));

  // Status presente nos dados que não é coluna do Kanban: entra no fim com a
  // própria chave, para a exportação não esconder nenhum jogo.
  const columnKeys = new Set<string>(KANBAN_COLUMNS.map((column) => column.key));
  for (const [status, titles] of titlesByStatus) {
    if (!columnKeys.has(status)) {
      sections.push({ title: status, titles });
    }
  }

  return sections;
}

/** Conteúdo completo do arquivo .txt da biblioteca. */
export function buildLibraryExport(games: readonly ExportableGame[]): string {
  const sections = buildSections(games);

  const lines: string[] = [HEADER, "=".repeat(HEADER.length)];

  for (const section of sections) {
    lines.push(
      "",
      section.title,
      "-".repeat(Math.max(section.title.length, 8))
    );
    for (const title of section.titles) {
      lines.push(`- ${title}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

/** Nome do arquivo, com a data local para não sobrescrever exportações. */
export function libraryExportFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `gamenexus-biblioteca-${year}-${month}-${day}.txt`;
}
