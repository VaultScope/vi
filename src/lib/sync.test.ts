import { describe, expect, it } from "vitest";

import { COMMANDS } from "../commands/index.js";
import { difference, syncCommands } from "./sync.js";

type Json = Record<string, unknown>;
const wanted = COMMANDS.map((c) => c.data.toJSON()) as unknown as Json[];

/** The same commands the way Discord returns them: with IDs, nulls and defaults, without `false`. */
const asDiscord = (commands: Json[]): Json[] =>
    commands.map((c, i) => ({
        ...(JSON.parse(JSON.stringify(c, (_k, v: unknown) => (v === false ? undefined : v))) as Json),
        id: String(i),
        application_id: "1",
        version: "2",
        type: 1,
        default_member_permissions: null,
        nsfw: false,
        contexts: null,
        integration_types: [0],
    }));

/** A fake Discord holding command lists per route. */
function discord(lists: Record<string, Json[]>) {
    const puts: string[] = [];
    const rest = {
        get: async (route: string) => asDiscord(lists[route] ?? []),
        put: async (route: string, options: { body?: unknown }) => {
            puts.push(route);
            lists[route] = options.body as Json[];
            return lists[route];
        },
    } as unknown as Parameters<typeof syncCommands>[0]["rest"];
    return { rest, puts, lists };
}

const GLOBAL = "/applications/1/commands";
const GUILD = "/applications/1/guilds/9/commands";

describe("command sync", () => {
    it("sees no difference in what Discord returns for the same commands", () => {
        expect(difference(wanted, asDiscord(wanted))).toEqual({ added: [], changed: [], removed: [] });
    });

    it("names added, changed and removed commands", () => {
        const old = asDiscord(wanted.filter((c) => c.name !== "kb"));
        old[0] = { ...old[0]!, description: "old text" };
        old.push({ name: "legacy", description: "x", type: 1 });
        expect(difference(wanted, old)).toEqual({ added: ["kb"], changed: [String(wanted[0]!.name)], removed: ["legacy"] });
    });

    it("registers only when something differs", async () => {
        const same = discord({ [GLOBAL]: wanted });
        await syncCommands({ rest: same.rest, appId: "1", guildIds: [], commands: wanted });
        expect(same.puts).toEqual([]);

        const stale = discord({ [GLOBAL]: wanted.slice(1) });
        await syncCommands({ rest: stale.rest, appId: "1", guildIds: [], commands: wanted });
        expect(stale.puts).toEqual([GLOBAL]);
        expect(stale.lists[GLOBAL]).toEqual(wanted);
    });

    it("removes leftover server commands in global mode only", async () => {
        const global = discord({ [GLOBAL]: wanted, [GUILD]: wanted.slice(0, 1) });
        await syncCommands({ rest: global.rest, appId: "1", guildIds: ["9"], commands: wanted });
        expect(global.lists[GUILD]).toEqual([]);

        const dev = discord({ [GLOBAL]: wanted, [GUILD]: [] });
        await syncCommands({ rest: dev.rest, appId: "1", devGuildId: "9", guildIds: ["9"], commands: wanted });
        expect(dev.puts).toEqual([GUILD]);
        expect(dev.lists[GLOBAL]).toEqual(wanted);
    });
});
