/**
 * Keeps Discord's slash commands equal to the ones in this build. Only the application's
 * command lists are touched, never the linked-role fields (role-connection metadata),
 * which VAMOS owns.
 */
import { Routes, type REST } from "discord.js";

import log from "../logger.js";

type Json = Record<string, unknown>;

/** What Discord stores and Vi defines; IDs, versions and Discord's own defaults are ignored. */
const COMPARED = [
    "name", "name_localizations", "description", "description_localizations", "type", "options",
    "required", "autocomplete", "choices", "value", "min_length", "max_length", "min_value", "max_value",
];

function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value === null || typeof value !== "object") return value;
    const out: Json = {};
    // Sorted, so key order never counts as a difference.
    for (const key of Object.keys(value).sort()) {
        const v = canonical((value as Json)[key]);
        const empty = v === undefined || v === null || v === false || v === "" || (typeof v === "object" && Object.keys(v).length === 0);
        if (!empty) out[key] = v;
    }
    return out;
}

/** Localization maps use language codes as keys, so they are kept whole. */
function comparable(command: Json): unknown {
    const pick = (o: Json): Json =>
        Object.fromEntries(
            COMPARED.filter((k) => k in o).map((k) => [
                k,
                (k === "options" || k === "choices") && Array.isArray(o[k]) ? (o[k] as Json[]).map(pick) : o[k],
            ]),
        );
    return canonical({ ...pick(command), type: command.type ?? 1 });
}

export interface Difference {
    added: string[];
    changed: string[];
    removed: string[];
}

export function difference(wanted: readonly Json[], registered: readonly Json[]): Difference {
    const have = new Map(registered.map((c) => [String(c.name), JSON.stringify(comparable(c))]));
    const want = new Set(wanted.map((c) => String(c.name)));
    return {
        added: wanted.filter((c) => !have.has(String(c.name))).map((c) => String(c.name)),
        changed: wanted.filter((c) => have.has(String(c.name)) && have.get(String(c.name)) !== JSON.stringify(comparable(c))).map((c) => String(c.name)),
        removed: registered.map((c) => String(c.name)).filter((name) => !want.has(name)),
    };
}

const slash = (names: readonly string[]) => names.map((n) => `/${n}`).join(" ");

export interface SyncOptions {
    rest: Pick<REST, "get" | "put">;
    appId: string;
    /** Register on this server only (development). */
    devGuildId?: string;
    /** The servers the bot is in; used to remove leftover per-server commands. */
    guildIds: readonly string[];
    commands: readonly Json[];
}

/** Compares, replaces what differs, then reads the list back to confirm Discord has it. */
export async function syncCommands({ rest, appId, devGuildId, guildIds, commands }: SyncOptions): Promise<void> {
    const route = devGuildId ? Routes.applicationGuildCommands(appId, devGuildId) : Routes.applicationCommands(appId);
    const where = devGuildId ? `server ${devGuildId}` : "globally";
    const read = async (r: `/${string}`) => (await rest.get(r, { query: new URLSearchParams({ with_localizations: "true" }) })) as Json[];

    const before = await read(route);
    log.info(`Discord has ${before.length} command(s) ${where}: ${slash(before.map((c) => String(c.name))) || "none"}`);
    const diff = difference(commands, before);
    if (diff.added.length || diff.changed.length || diff.removed.length) {
        for (const [label, names] of Object.entries(diff)) if (names.length) log.info(`  ${label}: ${slash(names)}`);
        await rest.put(route, { body: commands });
        const left = difference(commands, await read(route));
        const wrong = [...left.added, ...left.changed, ...left.removed];
        if (wrong.length) log.warn(`Discord still differs after registering: ${slash(wrong)}`);
        else log.success(`Registered ${commands.length} command(s) ${where}`);
    } else {
        log.success(`Discord and Vi have the same ${commands.length} command(s)`);
    }

    // With global registration, a server must not keep its own copies: members would see
    // duplicates or commands Vi no longer has.
    if (devGuildId) return;
    for (const guildId of guildIds) {
        const route = Routes.applicationGuildCommands(appId, guildId);
        try {
            const leftover = await read(route);
            if (!leftover.length) continue;
            await rest.put(route, { body: [] });
            log.info(`Removed leftover commands of server ${guildId}: ${slash(leftover.map((c) => String(c.name)))}`);
        } catch (error) {
            log.warn(`Could not check the commands of server ${guildId}`, error);
        }
    }
}
