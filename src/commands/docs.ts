import { MessageFlags, SlashCommandBuilder } from "discord.js";

import { autocompleteChoices, findExact, resolve, searchDocs, summaryOf, type DocArticle, type IndexArticle } from "../docs/search.js";
import { WARN_COLOR, escapeMd } from "../lib/embeds.js";
import { langOf, sitePath, t, type Lang } from "../lib/i18n.js";
import { Card, markUrl, notice, type V2Reply } from "../lib/layout.js";
import log from "../logger.js";
import type { Command } from "./types.js";

/** The title every docs reply carries: "Docs - <page title>". */
export function docsTitle(a: DocArticle, lang: Lang): string {
    return `${t(lang).docsTitlePrefix}${a.title}`;
}

/** One docs page: header with title, summary and logo, its sections, and buttons. */
export function docsCard(a: DocArticle, more: DocArticle[], lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const url = sitePath(siteUrl, a.path, lang);
    const card = new Card().header({
        kicker: s.kickerDocs(escapeMd(a.category)),
        title: escapeMd(docsTitle(a, lang)),
        lead: escapeMd(summaryOf(a)),
        thumbnail: markUrl(siteUrl),
        thumbnailAlt: "VaultScope",
    });
    const sections = a.sections.slice(0, 5).map((sec) => `- [${escapeMd(sec.title)}](${url}#${encodeURIComponent(sec.id)})`);
    if (sections.length) card.divider().text(`**${s.docsOnThisPage}**\n${sections.join("\n")}`);
    if (more.length) {
        card.divider().text(`**${s.docsMore}**\n${more.map((m) => `- [${escapeMd(m.title)}](${sitePath(siteUrl, m.path, lang)}) · *${escapeMd(m.category)}*`).join("\n")}`);
    }
    return card
        .gap()
        .buttons([
            { label: s.docsOpen, url, emoji: "📖" },
            { label: s.docsAll, url: sitePath(siteUrl, "/docs", lang) },
        ])
        .footer(`vaultscope.de${lang === "de" ? "/de" : ""}${a.path}`)
        .done();
}

/** Builds the reply for a query: an autocomplete pick, an exact title, or the best search match. */
export function docsReply(index: readonly IndexArticle[], query: string, lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const exact = findExact(index, query);
    if (exact) return docsCard(resolve(exact, lang), [], lang, siteUrl);
    const matches = searchDocs(index, query, lang);
    const best = matches[0]?.article;
    if (!best) {
        return notice(`🔎 ${s.docsNoMatch(escapeMd(query.slice(0, 100)))}`, WARN_COLOR, [{ label: s.docsAll, url: sitePath(siteUrl, "/docs", lang) }]);
    }
    return docsCard(best, matches.slice(1, 4).map((m) => m.article), lang, siteUrl);
}

export const docs: Command = {
    data: new SlashCommandBuilder()
        .setName("docs")
        .setDescription("Search the VaultScope docs")
        .setDescriptionLocalizations({ de: "Die VaultScope-Docs durchsuchen" })
        .addStringOption((o) =>
            o
                .setName("query")
                .setNameLocalizations({ de: "suche" })
                .setDescription("Page title or topic, e.g. getting started, 2fa, sftp")
                .setDescriptionLocalizations({ de: "Seitentitel oder Thema, z. B. loslegen, 2fa, sftp" })
                .setRequired(true)
                .setMaxLength(100)
                .setAutocomplete(true),
        )
        .addBooleanOption((o) =>
            o
                .setName("private")
                .setNameLocalizations({ de: "privat" })
                .setDescription("Only you see the answer")
                .setDescriptionLocalizations({ de: "Nur du siehst die Antwort" }),
        ),

    async autocomplete(interaction, ctx) {
        const lang = langOf(interaction.locale);
        const focused = String(interaction.options.getFocused() ?? "");
        await interaction.respond(autocompleteChoices(ctx.docs.current(), focused, lang));
    },

    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        const s = t(lang);
        const query = interaction.options.getString("query", true);
        const ephemeral = interaction.options.getBoolean("private") ?? false;
        await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
        let index: IndexArticle[];
        try {
            index = await ctx.docs.get();
        } catch (error) {
            log.warn("Docs index unavailable", error);
            await interaction.editReply(notice(`⚠️ ${s.docsUnavailable}`, WARN_COLOR, [{ label: s.docsAll, url: sitePath(ctx.links.siteUrl, "/docs", lang) }]));
            return;
        }
        await interaction.editReply(docsReply(index, query, lang, ctx.links.siteUrl));
    },
};
