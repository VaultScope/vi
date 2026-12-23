import { ACCOUNT_COMMANDS } from "./account.js";
import { apps } from "./apps.js";
import { docs, kb } from "./docs.js";
import { games } from "./games.js";
import { blog, help, pricing, status } from "./info.js";
import { products } from "./products.js";
import type { Command } from "./types.js";

export const PUBLIC_COMMANDS: readonly Command[] = [docs, kb, products, apps, games, pricing, status, blog, help];

export const COMMANDS: readonly Command[] = [...PUBLIC_COMMANDS, ...ACCOUNT_COMMANDS];

export const COMMANDS_BY_NAME: ReadonlyMap<string, Command> = new Map(COMMANDS.map((c) => [c.data.name, c]));
