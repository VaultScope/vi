import { MessageFlags, SlashCommandBuilder } from "discord.js";

import type { Article, Section } from "../docs/page.js";
import { autocompleteChoices, findExact, search } from "../docs/search.js";
import { WARN_COLOR, escapeMd } from "../lib/embeds.js";
import { langOf, t, type Lang, type SiteKind } from "../lib/i18n.js";
import { Card, markUrl, notice, type V2Reply } from "../lib/layout.js";
import log from "../logger.js";
import type { Command, Context } from "./types.js";

export interface SiteLinks {
    /** The searched site, e.g. https://kb.vaultscope.de. */
    baseUrl: string;
    /** The storefront, for the logo. */
    siteUrl: string;
}

/** One page: header with title, summary and logo, its sections, and buttons. */
export function pageCard(kind: SiteKind, a: Article, section: Section | undefined, more: Article[], lang: Lang, links: SiteLinks): V2Reply {
    const s = t(lang)[kind];
    const url = `${links.baseUrl}${a.path}`;
    const anchor = (sec: Section) => `${url}#${encodeURIComponent(sec.id)}`;
    const card = new Card().header({
        kicker: s.kicker(escapeMd(a.category)),
        title: escapeMd(`${s.titlePrefix}${a.title}`),
        lead: escapeMd(a.description),
        thumbnail: markUrl(links.siteUrl),
        thumbnailAlt: "VaultScope",
    });
    // The matching section is listed first, so it is never cut off.
    const sections = [...(section ? [section] : []), ...a.sections.filter((sec) => sec.id !== section?.id)]
        .slice(0, 5)
        .map((sec) => `- [${escapeMd(sec.title)}](${anchor(sec)})`);
    if (sections.length) card.divider().text(`**${t(lang).onThisPage}**\n${sections.join("\n")}`);
    if (more.length) {
        card.divider().text(`**${t(lang).otherMatches}**\n${more.map((m) => `- [${escapeMd(m.title)}](${links.baseUrl}${m.path}) · *${escapeMd(m.category)}*`).join("\n")}`);
    }
    return card
        .gap()
        .buttons([
            { label: s.open, url: section ? anchor(section) : url, emoji: "📖" },
            { label: s.all, url: links.baseUrl },
        ])
        .footer(`${new URL(links.baseUrl).host}${a.path}`)
        .done();
}

/** The reply for a query: an autocomplete pick, an exact title, or the best search match. */
export function searchReply(kind: SiteKind, index: readonly Article[], query: string, lang: Lang, links: SiteLinks): V2Reply {
    const s = t(lang)[kind];
    const exact = findExact(index, query);
    if (exact) return pageCard(kind, exact, undefined, [], lang, links);
    const matches = search(index, query);
    const best = matches[0];
    if (!best) {
        return notice(`🔎 ${s.noMatch(escapeMd(query.slice(0, 100)))}`, WARN_COLOR, [{ label: s.all, url: links.baseUrl }]);
    }
    return pageCard(kind, best.article, best.section, matches.slice(1, 4).map((m) => m.article), lang, links);
}

interface SearchCommandOptions {
    name: string;
    kind: SiteKind;
    description: { en: string; de: string };
    example: { en: string; de: string };
}

function searchCommand({ name, kind, description, example }: SearchCommandOptions): Command {
    const site = (ctx: Context) => ctx[kind];
    return {
        data: new SlashCommandBuilder()
            .setName(name)
            .setDescription(description.en)
            .setDescriptionLocalizations({ de: description.de })
            .addStringOption((o) =>
                o
                    .setName("query")
                    .setNameLocalizations({ de: "suche" })
                    .setDescription(example.en)
                    .setDescriptionLocalizations({ de: example.de })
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
            const focused = String(interaction.options.getFocused() ?? "");
            await interaction.respond(autocompleteChoices(site(ctx).current(), focused));
        },

        async execute(interaction, ctx) {
            const lang = langOf(interaction.locale);
            const s = t(lang)[kind];
            const query = interaction.options.getString("query", true);
            const ephemeral = interaction.options.getBoolean("private") ?? false;
            await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
            const { baseUrl } = site(ctx);
            let index: Article[];
            try {
                index = await site(ctx).get();
            } catch (error) {
                log.warn(`${baseUrl} unavailable`, error);
                await interaction.editReply(notice(`⚠️ ${s.unavailable}`, WARN_COLOR, [{ label: s.all, url: baseUrl }]));
                return;
            }
            await interaction.editReply(searchReply(kind, index, query, lang, { baseUrl, siteUrl: ctx.links.siteUrl }));
        },
    };
}

export const docs = searchCommand({
    name: "docs",
    kind: "docs",
    description: { en: "Search the VaultScope docs", de: "Die VaultScope-Docs durchsuchen" },
    example: { en: "Page title or topic, e.g. api keys, invoices, sftp", de: "Seitentitel oder Thema (englisch), z. B. api keys, invoices" },
});

export const kb = searchCommand({
    name: "kb",
    kind: "kb",
    description: { en: "Search the VaultScope knowledgebase", de: "Die VaultScope-Wissensdatenbank durchsuchen" },
    example: { en: "Game, app or problem, e.g. satisfactory mods, minecraft lag", de: "Spiel, App oder Problem (englisch), z. B. minecraft lag" },
});
