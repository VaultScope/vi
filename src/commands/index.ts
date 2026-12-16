import { apps } from "./apps.js";
import { docs } from "./docs.js";
import { games } from "./games.js";
import { blog, help, pricing, status } from "./info.js";
import { products } from "./products.js";
import type { Command } from "./types.js";

export const COMMANDS: readonly Command[] = [docs, products, apps, games, pricing, status, blog, help];

export const COMMANDS_BY_NAME: ReadonlyMap<string, Command> = new Map(COMMANDS.map((c) => [c.data.name, c]));
