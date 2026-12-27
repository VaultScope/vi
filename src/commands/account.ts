/**
 * Account commands, all private to the member: /connect, /permissions, /services,
 * /invoices, /disconnect. They use the member's own VaultScope API key, which Vi gets
 * through a link once they allow it, or which they enter; VAMOS enforces its permissions.
 * No tickets and no ordering.
 */
import {
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    SlashCommandBuilder,
    TextDisplayBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
    type ModalSubmitInteraction,
} from "discord.js";

import { AccountFailureError, type Account, type AccountFailure } from "../account/index.js";
import { API_KEY_PATTERN, AccountApiError, POWER_ACTIONS, isUuid, type PowerAction } from "../account/api.js";
import {
    accountNotice,
    confirmReply,
    connectedReply,
    disconnectedReply,
    ids,
    invoicesReply,
    linkReply,
    permissionsReply,
    powerActionsFor,
    serviceReply,
    servicesListReply,
    type Connecting,
} from "../account/replies.js";
import type { Answer, AppSignIn } from "../account/signin.js";
import { at } from "../account/text.js";
import { langOf, t, type Lang } from "../lib/i18n.js";
import type { V2Reply } from "../lib/layout.js";
import log from "../logger.js";
import type { Command, Context } from "./types.js";

type Replyable = ChatInputCommandInteraction | ButtonInteraction | ModalSubmitInteraction;

const PRIVATE = [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] as const;
const MODAL_ID = "vi:connect";
const KEY_FIELD = "api_key";

/** Sends `reply` privately, whether or not the interaction was deferred. */
async function send(interaction: Replyable, reply: V2Reply): Promise<void> {
    if (interaction.deferred || interaction.replied) await interaction.editReply({ components: reply.components, flags: MessageFlags.IsComponentsV2 });
    else await interaction.reply({ components: reply.components, flags: [...PRIVATE] });
}

export function failureReply(failure: AccountFailure, lang: Lang, siteUrl: string, connect: Connecting = "key"): V2Reply {
    const s = at(lang);
    switch (failure.kind) {
        case "not-connected":
            return accountNotice(`🔑 ${s.notConnected}`, lang, siteUrl, { connect });
        case "key-gone":
            return accountNotice(`🔑 ${s.keyGone}`, lang, siteUrl, { connect });
        case "key-unreadable":
            return accountNotice(`🔑 ${s.keyUnreadable}`, lang, siteUrl, { connect });
        case "mcp-only":
            return accountNotice(`🔑 ${s.mcpOnly}`, lang, siteUrl, { connect });
        case "forbidden":
            return accountNotice(`🚫 ${s.forbidden(failure.permission)}`, lang, siteUrl);
        case "not-found":
            return accountNotice(`🔍 ${s.serviceNotFound}`, lang, siteUrl);
        case "slow-down":
            return accountNotice(`⏳ ${s.slowDown}`, lang, siteUrl);
        case "unreachable":
            return accountNotice(`⚠️ ${t(lang).unreachable}`, lang, siteUrl);
    }
}

/** Runs an account handler; account failures become friendly private replies. */
async function guarded(interaction: Replyable, ctx: Context, fn: (account: Account, lang: Lang) => Promise<void>): Promise<void> {
    const lang = langOf(interaction.locale);
    const account = ctx.account;
    if (!account) {
        await send(interaction, accountNotice(at(lang).notEnabled, lang, ctx.links.siteUrl));
        return;
    }
    try {
        await fn(account, lang);
    } catch (error) {
        if (!(error instanceof AccountFailureError)) throw error;
        if (error.failure.kind === "unreachable") log.warn(`Account call for ${interaction.user.id} failed`, error.failure.cause);
        await send(interaction, failureReply(error.failure, lang, ctx.links.siteUrl, waysOf(account)));
    }
}

const waysOf = (account: Account): Connecting => (account.signIn ? "link" : "key");

// -- /connect ----------------------------------------------------------------------------

/** Answers with a link to the dashboard, and again once the member said yes or no there. */
async function offerLink(interaction: Replyable, ctx: Context, signIn: AppSignIn): Promise<void> {
    await guarded(interaction, ctx, async (account, lang) => {
        const { user } = interaction;
        const site = ctx.links.siteUrl;
        if (!account.allow(user.id)) throw new AccountFailureError({ kind: "slow-down" });
        let question;
        try {
            question = await signIn.ask(user.id, user.username);
        } catch (error) {
            log.warn(`No link for ${user.id}`, error);
            await send(interaction, accountNotice(`⚠️ ${at(lang).linkFailed}`, lang, site, { connect: "link" }));
            return;
        }
        await send(interaction, linkReply(question.link, question.endsAt, lang, site));
        // Discord lets Vi change this reply for 15 minutes; the link works for 10.
        void question.answer
            .then((answer) => afterLink(interaction, ctx, account, lang, answer))
            .catch((error: unknown) => log.warn(`Telling ${user.id} how the link ended failed`, error));
    });
}

async function afterLink(interaction: Replyable, ctx: Context, account: Account, lang: Lang, answer: Answer): Promise<void> {
    const s = at(lang);
    const site = ctx.links.siteUrl;
    switch (answer.kind) {
        case "allowed":
            // Stored first: VaultScope hands the key out a single time.
            account.connect(interaction.user.id, answer.apiKey);
            log.info(`Member ${interaction.user.id} connected through a link`);
            await guarded(interaction, ctx, async () => {
                const info = await account.run(interaction.user.id, "-", (key) => account.api.keyInfo(key));
                await send(interaction, connectedReply(info, lang, site, true));
            });
            return;
        case "refused":
            return send(interaction, accountNotice(`🚫 ${s.linkRefused}`, lang, site, { connect: "link" }));
        case "expired":
            return send(interaction, accountNotice(`⏳ ${s.linkExpired}`, lang, site, { connect: "link" }));
        case "replaced":
            return send(interaction, accountNotice(s.linkReplaced, lang, site));
        case "stopped":
            return; // What ended it has answered already.
    }
}

export function connectModal(lang: Lang): ModalBuilder {
    const s = at(lang);
    return new ModalBuilder()
        .setCustomId(MODAL_ID)
        .setTitle(s.modalTitle)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${s.neverShare}`))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(s.modalLabel)
                .setTextInputComponent(
                    new TextInputBuilder()
                        .setCustomId(KEY_FIELD)
                        .setStyle(TextInputStyle.Short)
                        .setPlaceholder(s.modalPlaceholder)
                        .setMinLength(24)
                        .setMaxLength(128)
                        .setRequired(true),
                ),
        );
}

export const connect: Command = {
    data: new SlashCommandBuilder()
        .setName("connect")
        .setDescription("Connect your VaultScope account (only you see the replies)")
        .setDescriptionLocalizations({ de: "Dein VaultScope-Konto verbinden (nur du siehst die Antworten)" }),
    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        if (!ctx.account) {
            await send(interaction, accountNotice(at(lang).notEnabled, lang, ctx.links.siteUrl));
            return;
        }
        if (ctx.account.signIn) {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await offerLink(interaction, ctx, ctx.account.signIn);
            return;
        }
        // A modal keeps the key out of the chat and out of the command history.
        await interaction.showModal(connectModal(lang));
    },
    async button(interaction, ctx) {
        const signIn = ctx.account?.signIn;
        if (interaction.customId === ids.link && signIn) {
            await interaction.deferUpdate();
            await offerLink(interaction, ctx, signIn);
        } else if (interaction.customId === ids.key || interaction.customId === ids.link) {
            await interaction.showModal(connectModal(langOf(interaction.locale)));
        }
    },
    async modal(interaction, ctx) {
        // Opened by a button, it answers in that button's message.
        if (interaction.isFromMessage()) await interaction.deferUpdate();
        else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await guarded(interaction, ctx, async (account, lang) => {
            const s = at(lang);
            const site = ctx.links.siteUrl;
            const connect = waysOf(account);
            const apiKey = interaction.fields.getTextInputValue(KEY_FIELD).trim();
            if (!API_KEY_PATTERN.test(apiKey)) {
                await send(interaction, accountNotice(`🔑 ${s.badFormat}`, lang, site, { connect }));
                return;
            }
            let info;
            try {
                info = await account.api.keyInfo(apiKey);
            } catch (error) {
                if (error instanceof AccountApiError && error.invalidKey) {
                    await send(interaction, accountNotice(`🔑 ${s.keyRejected}`, lang, site, { connect }));
                    return;
                }
                if (error instanceof AccountApiError && error.forbidden) {
                    await send(interaction, accountNotice(`🔑 ${s.mcpOnly}`, lang, site, { connect }));
                    return;
                }
                throw new AccountFailureError({ kind: "unreachable", cause: error });
            }
            if (info.auth_type !== "api_key" || !info.channels.includes("api")) {
                await send(interaction, accountNotice(`🔑 ${s.mcpOnly}`, lang, site, { connect }));
                return;
            }
            account.signIn?.stop(interaction.user.id);
            account.connect(interaction.user.id, apiKey);
            log.info(`Member ${interaction.user.id} connected an API key`);
            await send(interaction, connectedReply(info, lang, site));
        });
    },
};

// -- /permissions ------------------------------------------------------------------------

export const permissions: Command = {
    data: new SlashCommandBuilder()
        .setName("permissions")
        .setDescription("Check what your connected API key may do")
        .setDescriptionLocalizations({ de: "Prüfen, was dein verbundener API-Schlüssel darf" }),
    async execute(interaction, ctx) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await guarded(interaction, ctx, async (account, lang) => {
            const info = await account.run(interaction.user.id, "-", (key) => account.api.keyInfo(key));
            const since = account.connectedAt(interaction.user.id) ?? Date.now();
            await send(interaction, permissionsReply(info, since, lang, ctx.links.siteUrl));
        });
    },
};

// -- /disconnect -------------------------------------------------------------------------

export const disconnect: Command = {
    data: new SlashCommandBuilder()
        .setName("disconnect")
        .setDescription("End Vi's access to your VaultScope account")
        .setDescriptionLocalizations({ de: "Vi den Zugriff auf dein VaultScope-Konto entziehen" }),
    async execute(interaction, ctx) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await guarded(interaction, ctx, async (account, lang) => {
            const { had, ended } = await account.disconnect(interaction.user.id);
            if (had) log.info(`Member ${interaction.user.id} disconnected${ended ? ", and the access ended" : ""}`);
            await send(interaction, disconnectedReply(had, ended, lang, ctx.links.siteUrl));
        });
    },
};

// -- /services ---------------------------------------------------------------------------

async function showService(interaction: Replyable, account: Account, lang: Lang, ctx: Context, id: string, note?: string): Promise<void> {
    const userId = interaction.user.id;
    const svc = await account.run(userId, "services:read", (key) => account.api.service(key, id));
    // Power buttons only when the key may use them; VAMOS checks again on every action.
    const info = await account.run(userId, "-", (key) => account.api.keyInfo(key));
    await send(interaction, serviceReply(svc, info.permissions.includes("services:power"), lang, ctx.links.siteUrl, note));
}

function parseButton(customId: string): { step: "list" } | { step: "show"; id: string } | { step: "ask" | "run"; action: PowerAction; id: string } | undefined {
    const parts = customId.split(":");
    if (parts[2] === "list") return { step: "list" };
    if (parts[2] === "show" && parts[3] && isUuid(parts[3])) return { step: "show", id: parts[3] };
    if ((parts[2] === "ask" || parts[2] === "run") && parts[4] && isUuid(parts[4])) {
        const action = parts[3] as PowerAction;
        if (POWER_ACTIONS.includes(action)) return { step: parts[2], action, id: parts[4] };
    }
    return undefined;
}

export const services: Command = {
    data: new SlashCommandBuilder()
        .setName("services")
        .setDescription("Your services, with status and power controls (only you see this)")
        .setDescriptionLocalizations({ de: "Deine Dienste mit Status und Power-Steuerung (nur für dich sichtbar)" })
        .addStringOption((o) =>
            o
                .setName("service")
                .setNameLocalizations({ de: "dienst" })
                .setDescription("Show one service")
                .setDescriptionLocalizations({ de: "Einen Dienst anzeigen" })
                .setAutocomplete(true),
        ),
    async execute(interaction, ctx) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await guarded(interaction, ctx, async (account, lang) => {
            const picked = interaction.options.getString("service")?.trim();
            if (picked) {
                if (isUuid(picked)) {
                    await showService(interaction, account, lang, ctx, picked);
                    return;
                }
                // Typed a name instead of picking a suggestion.
                const list = await account.services(interaction.user.id);
                const match = list.find((s) => s.name.toLowerCase() === picked.toLowerCase());
                if (!match) throw new AccountFailureError({ kind: "not-found" });
                await showService(interaction, account, lang, ctx, match.id);
                return;
            }
            const list = await account.services(interaction.user.id, true);
            await send(interaction, servicesListReply(list, lang, ctx.links.siteUrl));
        });
    },
    async autocomplete(interaction, ctx) {
        if (!ctx.account) return interaction.respond([]);
        const query = interaction.options.getFocused().trim().toLowerCase();
        const list = await ctx.account.servicesForAutocomplete(interaction.user.id);
        const choices = list
            .filter((s) => s.status !== "terminated" && (!query || s.name.toLowerCase().includes(query) || s.ip.includes(query)))
            .slice(0, 25)
            .map((s) => ({ name: `${s.name}${s.ip ? ` · ${s.ip}` : ""}`.slice(0, 100), value: s.id }));
        await interaction.respond(choices);
    },
    async button(interaction, ctx) {
        const parsed = parseButton(interaction.customId);
        if (!parsed) return;
        // Edit the private message in place.
        await interaction.deferUpdate();
        await guarded(interaction, ctx, async (account, lang) => {
            const userId = interaction.user.id;
            switch (parsed.step) {
                case "list": {
                    const list = await account.services(userId, true);
                    await send(interaction, servicesListReply(list, lang, ctx.links.siteUrl));
                    return;
                }
                case "show":
                    await showService(interaction, account, lang, ctx, parsed.id);
                    return;
                case "ask": {
                    const svc = await account.run(userId, "services:read", (key) => account.api.service(key, parsed.id));
                    if (!powerActionsFor(svc).includes(parsed.action)) {
                        await showService(interaction, account, lang, ctx, parsed.id, `⚠️ ${at(lang).actionUnavailable}`);
                        return;
                    }
                    await send(interaction, confirmReply(svc, parsed.action, lang));
                    return;
                }
                case "run": {
                    // Same check as the buttons, in case the service changed since the message was sent.
                    const svc = await account.run(userId, "services:read", (key) => account.api.service(key, parsed.id));
                    if (!powerActionsFor(svc).includes(parsed.action)) {
                        await showService(interaction, account, lang, ctx, parsed.id, `⚠️ ${at(lang).actionUnavailable}`);
                        return;
                    }
                    // Check the key first: VAMOS's CSRF layer answers a revoked key's POST with 403, not 401.
                    const info = await account.run(userId, "-", (key) => account.api.keyInfo(key));
                    if (!info.permissions.includes("services:power")) throw new AccountFailureError({ kind: "forbidden", permission: "services:power" });
                    await account.run(userId, "services:power", (key) => account.api.power(key, parsed.id, parsed.action));
                    account.invalidate(userId);
                    log.info(`Member ${userId} sent ${parsed.action} to service ${parsed.id}`);
                    await showService(interaction, account, lang, ctx, parsed.id, at(lang).queued(at(lang).power[parsed.action] ?? parsed.action));
                    return;
                }
            }
        });
    },
};

// -- /invoices ---------------------------------------------------------------------------

export const invoices: Command = {
    data: new SlashCommandBuilder()
        .setName("invoices")
        .setDescription("Your latest invoices (only you see this)")
        .setDescriptionLocalizations({ de: "Deine neuesten Rechnungen (nur für dich sichtbar)" }),
    async execute(interaction, ctx) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await guarded(interaction, ctx, async (account, lang) => {
            const list = await account.run(interaction.user.id, "billing:read", (key) => account.api.invoices(key));
            await send(interaction, invoicesReply(list, lang, ctx.links.siteUrl));
        });
    },
};

export const ACCOUNT_COMMANDS: readonly Command[] = [connect, permissions, services, invoices, disconnect];
