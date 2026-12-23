import type {
    AutocompleteInteraction,
    ButtonInteraction,
    ChatInputCommandInteraction,
    ModalSubmitInteraction,
    RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";

import type { Account } from "../account/index.js";
import type { PublicLinks } from "../config.js";
import type { SiteIndex } from "../docs/index.js";
import type { VaultScopePublic } from "../lib/vaultscope.js";

export interface Context {
    links: PublicLinks;
    api: VaultScopePublic;
    docs: SiteIndex;
    kb: SiteIndex;
    /** Account features; undefined when VI_KEYRING is not configured. */
    account?: Account;
}

export interface Command {
    data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
    execute(interaction: ChatInputCommandInteraction, ctx: Context): Promise<void>;
    autocomplete?(interaction: AutocompleteInteraction, ctx: Context): Promise<void>;
    /** Buttons whose custom ID starts with `vi:<command name>:`. */
    button?(interaction: ButtonInteraction, ctx: Context): Promise<void>;
    /** Modals whose custom ID starts with `vi:<command name>`. */
    modal?(interaction: ModalSubmitInteraction, ctx: Context): Promise<void>;
}

/** The command a `vi:<name>:...` custom ID belongs to. */
export function commandOfCustomId(customId: string): string | undefined {
    const m = /^vi:([a-z0-9_-]+)(?::|$)/.exec(customId);
    return m?.[1];
}
