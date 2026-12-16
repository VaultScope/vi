import { MessageFlags, type ChatInputCommandInteraction } from "discord.js";

import { WARN_COLOR } from "../lib/embeds.js";
import { t, type Lang } from "../lib/i18n.js";
import { notice } from "../lib/layout.js";
import log from "../logger.js";

/** Friendly "can't reach VaultScope" reply; the cause goes to the log, never to Discord. */
export async function replyUnreachable(interaction: ChatInputCommandInteraction, lang: Lang, error: unknown): Promise<void> {
    log.warn(`/${interaction.commandName} failed upstream`, error);
    const reply = notice(`⚠️ ${t(lang).unreachable}`, WARN_COLOR);
    if (interaction.deferred || interaction.replied) await interaction.editReply(reply);
    else await interaction.reply({ ...reply, flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] });
}
