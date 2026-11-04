import { describe, it, expect } from "vitest";
import {
  buildPriceReport,
  steamStoreUrl,
  type PriceCheckGame,
  type SteamPriceSnapshot,
} from "../price-check";

const games: PriceCheckGame[] = [
  { id: "g1", steamAppId: "292030", title: "The Witcher 3", imageUrl: "witcher.jpg" },
  { id: "g2", steamAppId: "1091500", title: "Cyberpunk 2077", imageUrl: "cyberpunk.jpg" },
  { id: "g3", steamAppId: "570", title: "Dota 2", imageUrl: "dota.jpg" },
  { id: "g4", steamAppId: "123456", title: "Jogo Indisponível", imageUrl: "x.jpg" },
  { id: "g5", steamAppId: "999999", title: "Jogo Sem Preço", imageUrl: "y.jpg" },
];

function snapshot(
  steamAppId: string,
  values: Partial<SteamPriceSnapshot> = {}
): SteamPriceSnapshot {
  return {
    steamAppId,
    currentPrice: 9999,
    originalPrice: 19999,
    discountPercent: 50,
    isFree: false,
    ...values,
  };
}

const prices = new Map<string, SteamPriceSnapshot | null>([
  ["292030", snapshot("292030", { currentPrice: 1999, originalPrice: 9999, discountPercent: 80 })],
  ["1091500", snapshot("1091500", { currentPrice: 9999, originalPrice: 19999, discountPercent: 50 })],
  ["570", snapshot("570", { currentPrice: 0, originalPrice: 0, discountPercent: 0, isFree: true })],
  ["123456", snapshot("123456", { currentPrice: null, originalPrice: null, discountPercent: 0 })],
  ["999999", null],
]);

describe("buildPriceReport", () => {
  it("ordena promoções pelo maior desconto", () => {
    const report = buildPriceReport(games, prices, new Date("2026-11-04T12:00:00Z"));

    expect(report.promotions.map((entry) => entry.game.title)).toEqual([
      "The Witcher 3",
      "Cyberpunk 2077",
    ]);
    expect(report.promotions[0].discountPercent).toBe(80);
    expect(report.promotions[0].currentPrice).toBe(1999);
  });

  it("trata jogo gratuito como sem promoção, sem desconto fictício", () => {
    const report = buildPriceReport(games, prices);

    const dota = report.regular.find((entry) => entry.game.steamAppId === "570");
    expect(dota?.isFree).toBe(true);
    expect(dota?.discountPercent).toBe(0);
    expect(report.promotions.some((entry) => entry.game.steamAppId === "570")).toBe(false);
  });

  it("separa jogos sem preço (null ou ausente) e nunca inventa desconto", () => {
    const report = buildPriceReport(games, prices);

    expect(report.unavailable.map((game) => game.steamAppId).sort()).toEqual([
      "123456",
      "999999",
    ]);
    expect(
      report.promotions.concat(report.regular).some((entry) =>
        ["123456", "999999"].includes(entry.game.steamAppId)
      )
    ).toBe(false);
  });

  it("só considera promoção quando o preço anterior é maior que o atual", () => {
    const report = buildPriceReport(
      [games[0]],
      new Map([
        [
          "292030",
          snapshot("292030", {
            currentPrice: 9999,
            originalPrice: null,
            discountPercent: 50,
          }),
        ],
      ])
    );

    expect(report.promotions).toHaveLength(0);
    expect(report.regular).toHaveLength(1);
    expect(report.regular[0].discountPercent).toBe(0);
  });

  it("conta cada appId uma única vez e ordena as demais seções por nome", () => {
    const duplicated = [...games, { ...games[0], id: "g1-duplicado" }];
    const report = buildPriceReport(duplicated, prices);

    expect(report.total).toBe(games.length);
    expect(report.regular.map((entry) => entry.game.title)).toEqual(["Dota 2"]);
    expect(report.unavailable.map((game) => game.title)).toEqual([
      "Jogo Indisponível",
      "Jogo Sem Preço",
    ]);
  });

  it("resumo bate com as seções", () => {
    const report = buildPriceReport(games, prices);

    expect(report.total).toBe(
      report.promotions.length + report.regular.length + report.unavailable.length
    );
  });

  it("ignora jogos sem appId válido", () => {
    const report = buildPriceReport(
      [
        games[0],
        { id: "gx", steamAppId: "", title: "Sem AppId", imageUrl: "" },
        { id: "gy", steamAppId: "   ", title: "Espaços", imageUrl: "" },
      ],
      prices
    );

    expect(report.total).toBe(1);
  });
});

describe("steamStoreUrl", () => {
  it("aponta para a página do jogo na Steam", () => {
    expect(steamStoreUrl("292030")).toBe(
      "https://store.steampowered.com/app/292030"
    );
  });
});
