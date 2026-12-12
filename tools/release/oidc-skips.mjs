#!/usr/bin/env node
/*
 * Which packages did `pnpm -r publish` send WITHOUT trusted publishing? Run on the publish
 * step's output in the `npm` job of .github/workflows/release.yml: `node oidc-skips.mjs <log>`.
 *
 * pnpm (11.21) exchanges the job's OIDC token for a publish token per package. When that fails
 * it prints `Skipped OIDC: <reason>` and silently goes on with NPM_TOKEN. The reason usually
 * does not name the package (a refused exchange is "Failed token exchange request with body
 * message: …"), but the line comes right BEFORE that package's own `📦 <name>@<version> → …`
 * line, so each skip belongs to the next package line.
 *
 * Every reason becomes one `::warning::` naming its packages. A warning is an annotation of the
 * run, readable without the job log, and it is only a warning: whether the packages arrived is
 * the business of npm-check.mjs. Exit code 0 always.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { escapeCommand } from "./npm-check.mjs";

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI colour codes are what is removed
const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * @param {string} text the output of `pnpm -r publish`
 * @returns {{ skipped: { name: string | null, reason: string }[], trusted: string[] }}
 *   `skipped`: the packages sent without OIDC and pnpm's reason (`name` null: pnpm stopped before
 *   naming it); `trusted`: the packages sent with no skip before them
 */
export function oidcSkips(text) {
  const skipped = [];
  const trusted = [];
  let reason = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(ANSI, "").replace(/\r$/, "");
    const skip = /Skipped OIDC:\s*(.*)$/.exec(line);
    if (skip) {
      if (reason !== null) skipped.push({ name: null, reason });
      reason = skip[1].trim();
      continue;
    }
    const sent = /📦\s+(@?[^@\s]+)@\S+/u.exec(line);
    if (!sent) continue;
    if (reason === null) trusted.push(sent[1]);
    else skipped.push({ name: sent[1], reason });
    reason = null;
  }
  if (reason !== null) skipped.push({ name: null, reason });
  return { skipped, trusted };
}

/** One `::warning::` per reason, naming the packages it is about. */
export function warnings({ skipped }) {
  const byReason = new Map();
  for (const { name, reason } of skipped) {
    byReason.set(reason, [...(byReason.get(reason) ?? []), name ?? "a package pnpm did not name"]);
  }
  return [...byReason].map(([reason, names]) => {
    const many = names.length > 1;
    return `::warning::Trusted publishing (OIDC) was skipped for ${names.join(", ")} — pnpm: "${escapeCommand(reason)}". ${many ? "They were" : "It was"} sent with NPM_TOKEN instead, or not at all. On npmjs.com, check ${many ? "each one's" : "its"} trusted publisher: digital-cube / jsmemento / release.yml, no environment, 'Allow npm publish', not expired (a new one expires after 2 days without a publish).`;
  });
}

function main() {
  const file = process.argv[2];
  if (!file || !existsSync(file)) {
    console.log(`oidc-skips: no publish output at ${file ?? "(no file given)"}, nothing to read.`);
    return;
  }
  const found = oidcSkips(readFileSync(file, "utf8"));
  if (found.trusted.length > 0) {
    console.log(`Sent through trusted publishing (OIDC): ${found.trusted.join(", ")}`);
  }
  for (const line of warnings(found)) console.log(line);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
