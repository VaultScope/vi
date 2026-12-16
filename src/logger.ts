import chalk from "chalk";

export type LogLevel = "debug" | "info" | "warn" | "error";
type LogType = LogLevel | "success";

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const styles: Record<LogType, (s: string) => string> = {
    debug: chalk.gray.bold,
    info: chalk.blue.bold,
    success: chalk.green.bold,
    warn: chalk.yellow.bold,
    error: chalk.red.bold,
};

let threshold: LogLevel = "info";

export function setLogLevel(level: LogLevel): void {
    threshold = level;
}

function write(type: LogType, message: string, extra?: unknown): void {
    const level: LogLevel = type === "success" ? "info" : type;
    if (ORDER[level] < ORDER[threshold]) return;
    const line = `${chalk.gray(new Date().toISOString())} ${styles[type](`[${type.toUpperCase()}]`)} ${message}`;
    const out = level === "error" || level === "warn" ? console.error : console.log;
    if (extra === undefined) out(line);
    else out(line, extra instanceof Error ? extra.message : extra);
}

export const log = {
    debug: (message: string, extra?: unknown) => write("debug", message, extra),
    info: (message: string, extra?: unknown) => write("info", message, extra),
    success: (message: string, extra?: unknown) => write("success", message, extra),
    warn: (message: string, extra?: unknown) => write("warn", message, extra),
    error: (message: string, extra?: unknown) => write("error", message, extra),
};

export default log;
