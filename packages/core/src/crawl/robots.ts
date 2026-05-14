import robotsParserModule from "robots-parser";
import { staticFetch } from "./static.js";

export interface RobotsParser {
  isAllowed(url: string, ua?: string): boolean | undefined;
  isDisallowed(url: string, ua?: string): boolean | undefined;
  getMatchingLineNumber(url: string, ua?: string): number;
  getCrawlDelay(ua?: string): number | undefined;
  getSitemaps(): string[];
  getPreferredHost(): string | null;
}

type RobotsParserFn = (url: string, body: string) => RobotsParser;

// robots-parser ships as a CJS module whose `module.exports` is the parser
// function itself. Under NodeNext + esModuleInterop the default import may be
// either the function or `{default: fn}` depending on the resolution mode.
// Normalize once here and export a single typed callable to every consumer.
const _candidate = robotsParserModule as RobotsParserFn | { default: RobotsParserFn };
export const robotsParser: RobotsParserFn =
  typeof _candidate === "function" ? _candidate : _candidate.default;

export interface RobotsResult {
  readonly url: string;
  readonly status: number;
  readonly text: string | null;
  readonly parser: RobotsParser | null;
}

export async function fetchRobots(origin: string): Promise<RobotsResult> {
  const url = `${origin.replace(/\/$/, "")}/robots.txt`;
  try {
    const res = await staticFetch(url, { timeoutMs: 5_000 });
    if (res.status >= 200 && res.status < 300 && res.body.length > 0) {
      return {
        url,
        status: res.status,
        text: res.body,
        parser: robotsParser(url, res.body),
      };
    }
    return { url, status: res.status, text: null, parser: null };
  } catch {
    return { url, status: 0, text: null, parser: null };
  }
}
