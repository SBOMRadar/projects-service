import pino from "pino";

export type Logger = pino.Logger;

/**
 * Logger raíz del servicio: JSON por la salida estándar.
 * El nivel se controla con LOG_LEVEL (por defecto `info`).
 */
export const logger: Logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
});
