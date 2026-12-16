import { SlashCommandBuilder } from "discord.js";

import { categoryOf, inStock, price, searchTemplates } from "../lib/catalog.js";
import { WARN_COLOR, clip, escapeMd, euro } from "../lib/embeds.js";
import { langOf, sitePath, t, type Lang } from "../lib/i18n.js";
import { Card, markUrl, notice, type V2Reply } from "../lib/layout.js";
import type { OcdApp, Product } from "../lib/vaultscope.js";
import { facts, respondTemplates } from "./apps.js";
import { replyUnreachable } from "./util.js";
import type { Command } from "./types.js";

/** Games with an official icon on the storefront (VaultScope/public/games, src/lib/gameServers.ts). */
const GAME_ICONS = new Set(["fivem", "minecraft", "palworld", "rust", "satisfactory"]);

export function gameIcon(game: OcdApp, siteUrl: string): string {
    const id = game.game?.game?.toLowerCase();
    return id && GAME_ICONS.has(id) ? `${siteUrl}/games/${id}.png` : markUrl(siteUrl);
}

/** Smallest game plan whose RAM, CPU and disk meet the type's minimums. */
export function smallestGamePlan(game: OcdApp, products: readonly Product[]): Product | undefined {
    const num = (v: unknown) => Number.parseFloat(String(v ?? "")) || 0;
    const minDisk = Math.max(game.min_disk_gb || 0, game.game?.min_disk_gb || 0);
    return products
        .filter((p) => categoryOf(p) === "games" && inStock(p))
        .filter((p) => {
            const ramMb = num(p.specs.ram_mb) || num(String(p.specs.ram ?? p.name).match(/(\d+)\s*GB/i)?.[1]) * 1024;
            const cpu = num(p.specs.cpu_cores);
            const disk = num(p.specs.disk_gb) || num(String(p.specs.disk ?? "").match(/(\d+)\s*GB/i)?.[1]);
            return ramMb >= (game.min_ram_mb || 0) && cpu >= (Number(game.min_cpu_cores) || 0) && disk >= minDisk;
        })
        .sort((a, b) => price(a) - price(b))[0];
}

export function gameReply(games: readonly OcdApp[], products: readonly Product[], query: string, lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const page = sitePath(siteUrl, "/infrastructure/gameservers", lang);
    const game = searchTemplates(games, query)[0];
    if (!game) return notice(`🔎 ${s.gamesNoMatch(escapeMd(query.slice(0, 100)))}`, WARN_COLOR, [{ label: s.gamesBrowse, url: page }]);

    const description = (lang === "de" && game.description_de?.trim() ? game.description_de : game.description) || "";
    const plan = smallestGamePlan(game, products);
    const ram = game.min_ram_mb >= 1024 ? `${+(game.min_ram_mb / 1024).toFixed(1)} GB RAM` : `${game.min_ram_mb} MB RAM`;
    const disk = Math.max(game.min_disk_gb || 0, game.game?.min_disk_gb || 0);
    const ports = game.game?.ports;

    const card = new Card(game.deployable === false ? WARN_COLOR : undefined)
        .header({
            kicker: s.kickerGames,
            title: escapeMd(game.name),
            lead: escapeMd(clip(description, 700)),
            thumbnail: gameIcon(game, siteUrl),
            thumbnailAlt: game.name,
        })
        .divider()
        .text(
            facts([
                [s.minTier, plan ? `${escapeMd(plan.name)} · **${euro(plan.price)}**${s.perMonth}` : null],
                [s.minSpecs, `${ram} · ${disk} GB`],
                [s.ports, typeof ports === "number" ? String(ports) : null],
                [s.availability, game.deployable === false ? `⛔ ${escapeMd(game.unavailable_reason || s.notOrderable)}` : `✅ ${s.orderable}`],
            ]),
        );
    if (game.game?.eula) card.text(`-# ${s.eulaNote}`);
    return card
        .gap()
        .buttons([
            { label: s.orderNow, url: `${siteUrl}/dashboard/new`, emoji: "🎮" },
            { label: s.gamesBrowse, url: page },
        ])
        .footer()
        .done();
}

export const games: Command = {
    data: new SlashCommandBuilder()
        .setName("games")
        .setDescription("Look up a game server type")
        .setDescriptionLocalizations({ de: "Einen Gameserver-Typ nachschlagen" })
        .addStringOption((o) =>
            o
                .setName("game")
                .setNameLocalizations({ de: "spiel" })
                .setDescription("Game, e.g. Minecraft")
                .setDescriptionLocalizations({ de: "Spiel, z. B. Minecraft" })
                .setRequired(true)
                .setMaxLength(100)
                .setAutocomplete(true),
        ),

    async autocomplete(interaction, ctx) {
        await respondTemplates(interaction, ctx.api.games);
    },

    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        try {
            const [list, products] = await Promise.all([ctx.api.games.get(), ctx.api.products.get().catch(() => [] as Product[])]);
            await interaction.editReply(gameReply(list, products, interaction.options.getString("game", true), lang, ctx.links.siteUrl));
        } catch (error) {
            await replyUnreachable(interaction, lang, error);
        }
    },
};
