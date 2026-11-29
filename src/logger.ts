import chalk from "chalk";

interface LoggerOptions {
  type: "info" | "warn" | "error" | "debug" | "success";
  message: string;
  date?: boolean;
}

async function logger(options: LoggerOptions) {
  const { type, message, date = false } = options;

  const styles = {
    info: chalk.blue.bold,
    warn: chalk.yellow.bold,
    error: chalk.red.bold,
    debug: chalk.gray.bold,
    success: chalk.green.bold,
  };

  const prefix = styles[type](`[${type.toUpperCase()}]`);
  const timestamp = date
    ? `${chalk.gray(new Date().toISOString())} `
    : "";

  console.log(`${timestamp}${prefix} ${message}`);
}

export default logger;