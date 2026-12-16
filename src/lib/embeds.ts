/** VaultScope brand colour (#3A01A9, the storefront's --brand). */
export const BRAND_COLOR = 0x3a01a9;
export const WARN_COLOR = 0xd97706;
export const DOWN_COLOR = 0xdc2626;

/** Shortens text to `max` characters with an ellipsis. */
export function clip(text: string, max: number): string {
    const s = text.trim();
    return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Escapes Discord markdown in text that came from elsewhere: emphasis, code, spoilers and
 * link brackets anywhere, and headings, quotes and list markers at the start of a line.
 */
export function escapeMd(text: string): string {
    return text.replace(/([\\*_`~|[\]])/g, "\\$1").replace(/^(\s*)([#>-])/gm, "$1\\$2");
}

export function euro(price: string | number): string {
    const n = typeof price === "number" ? price : Number.parseFloat(price);
    if (!Number.isFinite(n)) return String(price);
    return `€${n.toFixed(2)}`;
}
