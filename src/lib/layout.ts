/**
 * Components V2 layout kit. Every reply is one container (accent colour, header section with
 * a thumbnail, body, link buttons, footer). Discord limits: 40 components and 4000
 * characters of text per message, 3 text displays per section, 5 buttons per row.
 */
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    MessageFlags,
    SectionBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    TextDisplayBuilder,
    ThumbnailBuilder,
} from "discord.js";

import { BRAND_COLOR, clip } from "./embeds.js";

export interface Link {
    label: string;
    url: string;
    emoji?: string;
}

/** What commands hand to reply()/editReply(). */
export interface V2Reply {
    components: ContainerBuilder[];
    flags: MessageFlags.IsComponentsV2;
}

export function v2(...containers: ContainerBuilder[]): V2Reply {
    return { components: containers, flags: MessageFlags.IsComponentsV2 };
}

/** Logo used as the header thumbnail when there is no better picture. */
export function markUrl(siteUrl: string): string {
    return `${publicOrigin(siteUrl)}/logos/vaultscope-mark.png`;
}

/** Discord fetches images itself, so only public https URLs are usable. */
export function isPublicImage(url: string | null | undefined): url is string {
    if (!url) return false;
    try {
        const u = new URL(url);
        return u.protocol === "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    } catch {
        return false;
    }
}

function publicOrigin(siteUrl: string): string {
    return isPublicImage(siteUrl) ? new URL(siteUrl).origin : "https://vaultscope.de";
}

export function text(content: string, max = 1800): TextDisplayBuilder {
    return new TextDisplayBuilder().setContent(clip(content, max) || "​");
}

function linkButton(l: Link): ButtonBuilder {
    const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(clip(l.label, 80)).setURL(l.url);
    if (l.emoji) b.setEmoji(l.emoji);
    return b;
}

/** An interactive button: `id` is the custom ID the bot receives when it is clicked. */
export interface Action {
    id: string;
    label: string;
    style?: "primary" | "secondary" | "success" | "danger";
    emoji?: string;
}

const STYLES = {
    primary: ButtonStyle.Primary,
    secondary: ButtonStyle.Secondary,
    success: ButtonStyle.Success,
    danger: ButtonStyle.Danger,
} as const;

function actionButton(a: Action): ButtonBuilder {
    const b = new ButtonBuilder()
        .setStyle(STYLES[a.style ?? "secondary"])
        .setLabel(clip(a.label, 80))
        .setCustomId(a.id.slice(0, 100));
    if (a.emoji) b.setEmoji(a.emoji);
    return b;
}

export class Card {
    readonly container: ContainerBuilder;

    constructor(accent: number = BRAND_COLOR) {
        this.container = new ContainerBuilder().setAccentColor(accent);
    }

    /** Header: a small kicker line, a "## title" and an optional lead, with a thumbnail on the right. */
    header(opts: { kicker?: string; title: string; lead?: string; thumbnail?: string; thumbnailAlt?: string }): this {
        const lines = [
            text(`${opts.kicker ? `-# ${opts.kicker}\n` : ""}## ${opts.title}`, 300),
            ...(opts.lead ? [text(opts.lead, 1200)] : []),
        ];
        if (isPublicImage(opts.thumbnail)) {
            this.container.addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(lines)
                    .setThumbnailAccessory(new ThumbnailBuilder().setURL(opts.thumbnail).setDescription(clip(opts.thumbnailAlt ?? opts.title, 1024))),
            );
        } else {
            this.container.addTextDisplayComponents(lines);
        }
        return this;
    }

    text(content: string, max?: number): this {
        this.container.addTextDisplayComponents(text(content, max));
        return this;
    }

    /** Text with a link button on the right. */
    row(content: string, button: Link): this {
        this.container.addSectionComponents(
            new SectionBuilder().addTextDisplayComponents(text(content, 600)).setButtonAccessory(linkButton(button)),
        );
        return this;
    }

    /** Text with a picture on the right (falls back to plain text without one). */
    rowWithImage(content: string, image: string | null | undefined, alt: string): this {
        if (!isPublicImage(image)) return this.text(content, 600);
        this.container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(text(content, 600))
                .setThumbnailAccessory(new ThumbnailBuilder().setURL(image).setDescription(clip(alt, 1024))),
        );
        return this;
    }

    image(url: string | null | undefined, alt: string): this {
        if (!isPublicImage(url)) return this;
        this.container.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url).setDescription(clip(alt, 1024))),
        );
        return this;
    }

    divider(large = false): this {
        this.container.addSeparatorComponents(
            new SeparatorBuilder().setDivider(true).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small),
        );
        return this;
    }

    gap(): this {
        this.container.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small));
        return this;
    }

    buttons(links: Link[]): this {
        if (links.length) {
            this.container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(links.slice(0, 5).map(linkButton)));
        }
        return this;
    }

    /** Text with an interactive button on the right (custom ID, not a link). */
    rowWithAction(content: string, button: Action): this {
        this.container.addSectionComponents(
            new SectionBuilder().addTextDisplayComponents(text(content, 600)).setButtonAccessory(actionButton(button)),
        );
        return this;
    }

    /** A row of up to 5 interactive buttons. */
    actions(buttons: Action[]): this {
        if (buttons.length) {
            this.container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(0, 5).map(actionButton)));
        }
        return this;
    }

    footer(content = "VaultScope · Vi"): this {
        return this.text(`-# ${content}`, 200);
    }

    done(): V2Reply {
        return v2(this.container);
    }
}

/** A short notice (no match, unreachable) with optional buttons. */
export function notice(message: string, accent: number, links: Link[] = []): V2Reply {
    return new Card(accent).text(message).buttons(links).done();
}

// -- Limits, used by the tests ---------------------------------------------------------

type Json = { type?: number; content?: string; components?: Json[]; accessory?: Json; items?: unknown[] };

/** Counts every component (containers, rows, sections, accessories included), as Discord does. */
export function countComponents(nodes: readonly Json[]): number {
    let n = 0;
    for (const c of nodes) {
        n += 1;
        if (c.components) n += countComponents(c.components);
        if (c.accessory) n += 1;
    }
    return n;
}

/** All text display content of a reply. */
export function allText(nodes: readonly Json[]): string {
    return nodes
        .map((c) => [c.content ?? "", c.components ? allText(c.components) : ""].filter(Boolean).join("\n"))
        .filter(Boolean)
        .join("\n");
}

export function toJson(reply: V2Reply): Json[] {
    return reply.components.map((c) => c.toJSON() as Json);
}
