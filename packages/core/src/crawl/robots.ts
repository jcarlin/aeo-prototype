import robotsParserModule from "robots-parser";
import { staticFetch } from "./static.js";

// robots-parser's TS shipping is awkward in NodeNext+esModuleInterop; both the
// default and the namespace can resolve as the function. Coerce to a callable.
type RobotsParserFn = (url: string, body: string) => RobotsParser;
const _mod = robotsParserModule as unknown as RobotsParserFn & { default?: RobotsParserFn };
const robotsParser: RobotsParserFn = _mod.default ?? _mod;

export interface RobotsParser {
  isAllowed(url: string, ua?: string): boolean | undefined;
  isDisallowed(url: string, ua?: string): boolean | undefined;
  getMatchingLineNumber(url: string, ua?: string): number;
  getCrawlDelay(ua?: string): number | undefined;
  getSitemaps(): string[];
  getPreferredHost(): string | null;
}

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
