import { describe, expect, it } from "vitest";

import { COMMANDS } from "./index.js";

describe("command definitions", () => {
    const json = COMMANDS.map((c) => c.data.toJSON());

    it("have unique, valid names and short descriptions", () => {
        const names = json.map((c) => c.name);
        expect(new Set(names).size).toBe(names.length);
        expect(names).toEqual(["docs", "products", "apps", "games", "pricing", "status", "blog", "help"]);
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
});
