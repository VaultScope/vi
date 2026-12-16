import type {
    AutocompleteInteraction,
    ChatInputCommandInteraction,
    RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";

import type { PublicLinks } from "../config.js";
import type { DocsIndex } from "../docs/index.js";
import type { VaultScopePublic } from "../lib/vaultscope.js";

export interface Context {
    links: PublicLinks;
    api: VaultScopePublic;
    docs: DocsIndex;
}

export interface Command {
    data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
    execute(interaction: ChatInputCommandInteraction, ctx: Context): Promise<void>;
    autocomplete?(interaction: AutocompleteInteraction, ctx: Context): Promise<void>;
}
