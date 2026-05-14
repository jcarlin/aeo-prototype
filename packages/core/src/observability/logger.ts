import pino from "pino";

const isProd = process.env["NODE_ENV"] === "production";
const isTest = process.env["NODE_ENV"] === "test" || process.env["VITEST"] === "true";

export const logger = pino({
  level: process.env["LOG_LEVEL"] ?? (isTest ? "silent" : "info"),
  base: { service: "aeo-pipeline" },
  ...(isProd || isTest
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "HH:MM:ss" },
        },
      }),
});

export type Logger = typeof logger;
