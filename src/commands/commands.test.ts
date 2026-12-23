import { describe, expect, it } from "vitest";

import { COMMANDS, COMMANDS_BY_NAME } from "./index.js";
import { commandOfCustomId } from "./types.js";

describe("command definitions", () => {
    const json = COMMANDS.map((c) => c.data.toJSON());

    it("have unique, valid names and short descriptions", () => {
        const names = json.map((c) => c.name);
        expect(new Set(names).size).toBe(names.length);
        expect(names).toEqual([
            "docs", "kb", "products", "apps", "games", "pricing", "status", "blog", "help",
            "connect", "permissions", "services", "invoices", "disconnect",
        ]);
        for (const c of json) {
            expect(c.name).toMatch(/^[a-z0-9_-]{1,32}$/);
            expect(c.description.length).toBeLessThanOrEqual(100);
            for (const d of Object.values(c.description_localizations ?? {})) expect((d ?? "").length).toBeLessThanOrEqual(100);
        }
    });

    it("give autocomplete only to commands that handle it", () => {
        for (const c of COMMANDS) {
            const options = (c.data.toJSON().options ?? []) as Array<{ autocomplete?: boolean }>;
            expect(options.some((o) => o.autocomplete), c.data.name).toBe(Boolean(c.autocomplete));
        }
    });

    it("route button and modal custom IDs to their command", () => {
        expect(commandOfCustomId("vi:services:ask:stop:6f1c2b9e-1d2a-4c3b-9a8e-0123456789ab")).toBe("services");
        expect(commandOfCustomId("vi:connect")).toBe("connect");
        expect(commandOfCustomId("other:thing")).toBeUndefined();
        expect(COMMANDS_BY_NAME.get("services")?.button).toBeTypeOf("function");
        expect(COMMANDS_BY_NAME.get("connect")?.modal).toBeTypeOf("function");
    });
});
