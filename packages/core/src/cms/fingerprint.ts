import type { CmsFingerprint, CmsName } from "../types/crawl.js";

interface Rule {
  readonly name: CmsName;
  readonly pattern: RegExp;
  readonly score: number;
  readonly label: string;
}

const RULES: readonly Rule[] = [
  // WordPress
  { name: "wordpress", pattern: /wp-content\//, score: 3, label: "wp-content path" },
  { name: "wordpress", pattern: /wp-includes\//, score: 3, label: "wp-includes path" },
  {
    name: "wordpress",
    pattern: /<meta name=["']generator["'] content=["']WordPress/i,
    score: 5,
    label: "generator meta",
  },
  // Wix
  { name: "wix", pattern: /static\.wixstatic\.com/, score: 3, label: "wixstatic CDN" },
  {
    name: "wix",
    pattern: /<meta name=["']generator["'] content=["']Wix\.com/i,
    score: 5,
    label: "Wix generator",
  },
  { name: "wix", pattern: /window\.wix/i, score: 2, label: "window.Wix" },
  { name: "wix", pattern: /viewer-model/, score: 2, label: "wix viewer-model" },
  // Squarespace
  {
    name: "squarespace",
    pattern: /Static\.SQUARESPACE_CONTEXT/,
    score: 5,
    label: "SQUARESPACE_CONTEXT",
  },
  { name: "squarespace", pattern: /squarespace-cdn\.com/, score: 3, label: "Squarespace CDN" },
  {
    name: "squarespace",
    pattern: /<meta name=["']generator["'] content=["']Squarespace/i,
    score: 5,
    label: "Squarespace generator",
  },
  // Webflow
  { name: "webflow", pattern: /data-wf-page=/, score: 3, label: "data-wf-page" },
  { name: "webflow", pattern: /webflow\.com/, score: 2, label: "webflow.com asset" },
  {
    name: "webflow",
    pattern: /<meta name=["']generator["'] content=["']Webflow/i,
    score: 5,
    label: "Webflow generator",
  },
  // Shopify
  { name: "shopify", pattern: /Shopify\.theme/, score: 4, label: "Shopify.theme" },
  { name: "shopify", pattern: /cdn\.shopify\.com/, score: 3, label: "Shopify CDN" },
  // GoHighLevel
  { name: "ghl", pattern: /msgsndr\.com/, score: 4, label: "GHL msgsndr.com" },
  { name: "ghl", pattern: /gohighlevel/i, score: 4, label: "GoHighLevel reference" },
];

export function fingerprintCmsFromHtml(html: string): CmsFingerprint {
  const scores = new Map<CmsName, number>();
  const evidence: string[] = [];
  for (const rule of RULES) {
    if (rule.pattern.test(html)) {
      scores.set(rule.name, (scores.get(rule.name) ?? 0) + rule.score);
      evidence.push(`${rule.name}: ${rule.label}`);
    }
  }
  if (scores.size === 0) {
    return { name: "unknown", confidence: 0, evidence: [] };
  }
  let bestName: CmsName = "unknown";
  let bestScore = 0;
  for (const [name, score] of scores) {
    if (score > bestScore) {
      bestName = name;
      bestScore = score;
    }
  }
  return {
    name: bestName,
    confidence: Math.min(1, bestScore / 8),
    evidence,
  };
}

export function fingerprintCmsFromHtmlSamples(htmls: readonly string[]): CmsFingerprint {
  const merged: CmsFingerprint[] = htmls.map(fingerprintCmsFromHtml);
  const scoreByName = new Map<CmsName, number>();
  const evidenceByName = new Map<CmsName, Set<string>>();
  for (const fp of merged) {
    if (fp.name === "unknown") continue;
    scoreByName.set(fp.name, (scoreByName.get(fp.name) ?? 0) + fp.confidence);
    const set = evidenceByName.get(fp.name) ?? new Set();
    for (const e of fp.evidence) set.add(e);
    evidenceByName.set(fp.name, set);
  }
  if (scoreByName.size === 0) return { name: "unknown", confidence: 0, evidence: [] };
  let bestName: CmsName = "unknown";
  let bestScore = 0;
  for (const [n, s] of scoreByName) {
    if (s > bestScore) {
      bestName = n;
      bestScore = s;
    }
  }
  return {
    name: bestName,
    confidence: Math.min(1, bestScore / htmls.length),
    evidence: Array.from(evidenceByName.get(bestName) ?? []),
  };
}
