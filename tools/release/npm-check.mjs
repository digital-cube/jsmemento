#!/usr/bin/env node
/*
 * Is every public package of packages/* installable from npm at VERSION? The last step of the
 * `npm` job of .github/workflows/release.yml; exit 0 only when all of them are.
 *
 * A green `pnpm publish` is not proof. When the credential it used may only STAGE (a trusted
 * publisher without "Allow npm publish"), npm answers the same 200, pnpm prints "Published",
 * and the version stays hidden until a maintainer approves it under Staged packages with 2FA.
 * That is how 1.1.0's job went green with nothing installable, and how 1.2.0's went red with
 * everything installable: all five were staged at 09:30:42-52Z, approved by hand at
 * 09:32:10-09:33:20Z, and the check of that day gave each package its own 60 s, one after
 * another, so cli (asked until 09:32:02) and core (until 09:33:10) were given up on 8 and 10
 * seconds before they went live.
 *
 * So:
 *   - The registry document itself is asked (GET <registry>/<name>, `versions[VERSION]`), then
 *     the version's tarball (HEAD, 200). No npm CLI and no npm cache in between.
 *   - ONE budget for all packages together: BUDGET_S = 600 s (10 min), every package still
 *     missing asked again every INTERVAL_S = 10 s. A direct publish is readable within seconds;
 *     the budget is for a maintainer approving staged versions while the job runs. Whatever is
 *     not there when it ends fails the job.
 *   - A staged or missing package is an ERROR, never a warning: the message says to approve it
 *     under Staged packages and re-run the job (`pnpm -r publish` skips what is already there).
 *
 * States, per package:
 *   published    listed and its tarball answers 200 (a warning when it has no provenance)
 *   staged       only npm's `0.0.0-stage` placeholder exists (a NEW package that was staged), or
 *                the document lists the version under `stagedVersions`
 *   missing      not listed, or a 404. For a package that already has versions this is also what
 *                a staged version looks like from outside: the public document does not show it
 *   no-tarball   listed, but the tarball does not answer 200
 *   unknown      the registry never answered (5xx, timeout, offline)
 *
 * Environment: VERSION (required); NPM_CHECK_REGISTRY (default https://registry.npmjs.org),
 * NPM_CHECK_BUDGET_S and NPM_CHECK_INTERVAL_S for the tests (tools/release/test).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const BUDGET_S = 600;
export const INTERVAL_S = 10;
/** One request may take this long before it counts as "no answer" for that round. */
const REQUEST_TIMEOUT_MS = 15_000;
const STAGE_PLACEHOLDER = "0.0.0-stage";

/**
 * @typedef {"published" | "staged" | "missing" | "no-tarball" | "unknown"} State
 * @typedef {{ name: string, state: State, provenance?: boolean, waitedMs: number, detail?: string }} Result
 */

/** The names of the non-private packages of `<root>/packages/*`, sorted. */
export function publicPackages(root) {
  const names = [];
  for (const entry of readdirSync(join(root, "packages"), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    let manifest;
    try {
      manifest = JSON.parse(
        readFileSync(join(root, "packages", entry.name, "package.json"), "utf8"),
      );
    } catch {
      continue; // a directory without a package.json
    }
    if (!manifest.private && manifest.name) names.push(manifest.name);
  }
  return names.sort();
}

/**
 * What a registry document (`null`: the registry answered 404) says about `version`.
 * @returns {{ state: "published", provenance: boolean, tarball: string } | { state: "staged" } | { state: "missing" }}
 */
export function stateOf(doc, version) {
  const listed = doc?.versions?.[version];
  if (listed) {
    return {
      state: "published",
      provenance: Boolean(listed.dist?.attestations?.url),
      tarball: listed.dist?.tarball,
    };
  }
  const versions = Object.keys(doc?.versions ?? {});
  const placeholderOnly = versions.length === 1 && versions[0] === STAGE_PLACEHOLDER;
  if (placeholderOnly || doc?.stagedVersions?.versions?.[version]) return { state: "staged" };
  return { state: "missing" };
}

/** One look at one package: its state now, or `{ error }` when the registry gave no answer. */
async function look(name, { version, registry, fetch }) {
  const request = () => ({ cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  let doc;
  try {
    const url = `${registry.replace(/\/+$/, "")}/${name.replace("/", "%2f")}`;
    const response = await fetch(url, { ...request(), headers: { accept: "application/json" } });
    if (response.status === 404) doc = null;
    else if (response.ok) doc = await response.json();
    else return { error: `HTTP ${response.status}` };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const found = stateOf(doc, version);
  if (found.state !== "published") return found;
  try {
    const response = await fetch(found.tarball, { ...request(), method: "HEAD" });
    if (response.status === 200) return found;
    return { state: "no-tarball", detail: `HTTP ${response.status}` };
  } catch (error) {
    return { state: "no-tarball", detail: error instanceof Error ? error.message : String(error) };
  }
}

const seconds = (ms) => (ms % 1000 === 0 ? String(ms / 1000) : (ms / 1000).toFixed(1));

/**
 * Asks the registry for every package until all are published or the budget is spent.
 * @returns {Promise<Result[]>} one result per name, in the order of `names`
 */
export async function checkRegistry({
  names,
  version,
  registry = "https://registry.npmjs.org",
  budgetMs = BUDGET_S * 1000,
  intervalMs = INTERVAL_S * 1000,
  fetch = globalThis.fetch,
  now = Date.now,
  sleep = delay,
  log = console.log,
}) {
  const started = now();
  /** @type {Map<string, Result>} */
  const results = new Map(names.map((name) => [name, { name, state: "unknown", waitedMs: 0 }]));
  let pending = [...names];
  let announced = false;
  for (let round = 0; ; round++) {
    // how long a package was waited for is when its round was asked, not when it was answered;
    // the first round is asked at the start: 0, also when the clock ticked since `started`
    const waitedMs = round === 0 ? 0 : now() - started;
    const looks = await Promise.all(
      pending.map((name) => look(name, { version, registry, fetch })),
    );
    pending = pending.filter((name, index) => {
      const seen = looks[index];
      const result = results.get(name);
      // no answer this round: what an earlier round learnt stands, only the reason is kept
      if ("error" in seen) result.detail = seen.error;
      else {
        result.state = seen.state;
        result.detail = seen.detail;
        if (seen.state === "published") result.provenance = seen.provenance;
      }
      result.waitedMs = waitedMs;
      return result.state !== "published";
    });
    const left = budgetMs - (now() - started);
    if (pending.length === 0 || left <= 0) break;
    if (!announced) {
      announced = true;
      const [it, goes] = pending.length === 1 ? ["it", "it"] : ["them", "them"];
      log(
        `::notice::Not on npm yet: ${pending.map((name) => `${name}@${version}`).join(", ")}. Asking the registry every ${seconds(intervalMs)} s for up to ${seconds(budgetMs)} s. If npmjs.com lists ${it} under Staged packages, approve ${goes} now (2FA) and this step goes green.`,
      );
    }
    await sleep(Math.min(intervalMs, left));
  }
  // what is still missing was waited for exactly the budget, not "the budget and a request"
  for (const name of pending) results.get(name).waitedMs = budgetMs;
  return names.map((name) => results.get(name));
}

/** `%`, CR and LF would end or forge a workflow command. */
export const escapeCommand = (text) =>
  String(text).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

/**
 * The lines for the job log (GitHub workflow commands for what a person must see) and the exit
 * code: 1 as soon as one package is not published.
 * @param {Result[]} results
 */
export function report(results, version) {
  const lines = results.map((result) => {
    const id = `${result.name}@${version}`;
    const waited = seconds(result.waitedMs);
    const detail = result.detail ? ` (${escapeCommand(result.detail)})` : "";
    switch (result.state) {
      case "published": {
        const after = result.waitedMs > 0 ? ` (after ${waited} s)` : "";
        return result.provenance
          ? `${id} is on npm, with provenance${after}`
          : `::warning::${id} is on npm without a provenance statement${after}`;
      }
      case "staged":
        return `::error::${id} is STAGED on npm, not published (waited ${waited} s). Approve it on npmjs.com under Staged packages (2FA) and re-run this job.`;
      case "missing":
        return `::error::${id} is not on npm after ${waited} s. If npmjs.com lists it under Staged packages, approve it there (2FA) and re-run this job; otherwise read the Publish step above.`;
      case "no-tarball":
        return `::error::${id} is listed on npm, but its tarball is not downloadable after ${waited} s${detail}. Re-run this job; if it stays, read the Publish step above.`;
      default:
        return `::error::${id}: the registry did not answer for ${waited} s${detail}, so nothing is known about it. Re-run this job.`;
    }
  });
  return { lines, exitCode: results.every((result) => result.state === "published") ? 0 : 1 };
}

async function main() {
  const version = process.env.VERSION;
  if (!version) {
    console.error("npm-check: VERSION is not set (the version every package must have on npm).");
    return 2;
  }
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const results = await checkRegistry({
    names: publicPackages(root),
    version,
    registry: process.env.NPM_CHECK_REGISTRY || undefined,
    budgetMs: Number(process.env.NPM_CHECK_BUDGET_S || BUDGET_S) * 1000,
    intervalMs: Number(process.env.NPM_CHECK_INTERVAL_S || INTERVAL_S) * 1000,
  });
  const { lines, exitCode } = report(results, version);
  for (const line of lines) console.log(line);
  return exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
