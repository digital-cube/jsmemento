/*
 * tools/release/npm-check.mjs without the network: the registry is a fake fetch with a fake
 * clock, or (for the command itself) a local HTTP server.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkRegistry, publicPackages, report, stateOf } from "../npm-check.mjs";

const SCRIPT = fileURLToPath(new URL("../npm-check.mjs", import.meta.url));
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const VERSION = "1.2.0";
const REGISTRY = "https://registry.test";
const NAMES = ["@jsmemento/cli", "@jsmemento/core", "@jsmemento/lookups"];

const tarballOf = (name, version, registry = REGISTRY) =>
  `${registry}/${name}/-/${name.split("/")[1]}-${version}.tgz`;

/** A registry document that has `versions` (each with a tarball, 1.1.0 without provenance). */
function documentOf(name, versions, registry = REGISTRY) {
  const doc = { name, "dist-tags": { latest: versions.at(-1) }, versions: {} };
  for (const version of versions) {
    doc.versions[version] = {
      name,
      version,
      dist: {
        tarball: tarballOf(name, version, registry),
        ...(version === "1.1.0"
          ? {}
          : {
              attestations: {
                url: `${registry}/-/npm/v1/attestations/${name.replace("/", "%2f")}@${version}`,
              },
            }),
      },
    };
  }
  return doc;
}

/**
 * A registry and a clock. `at[name]` is the second at which `VERSION` goes live for that package
 * (absent: never); before that the document has `before[name]` (default: 1.1.0 only; `null` is a
 * 404). `sleep` advances the clock, so a test of ten minutes takes no time.
 */
function fakeRegistry({ at = {}, before = {}, answer } = {}) {
  let ms = 0;
  const calls = [];
  const live = (name) => at[name] !== undefined && ms >= at[name] * 1000;
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", second: ms / 1000 });
    const custom = answer?.(url, init, ms / 1000);
    if (custom !== undefined) {
      if (custom instanceof Error) throw custom;
      return custom;
    }
    const tarball = NAMES.find((name) => url.startsWith(`${REGISTRY}/${name}/-/`));
    if (tarball) return new Response(null, { status: live(tarball) ? 200 : 404 });
    const name = decodeURIComponent(url.slice(REGISTRY.length + 1));
    if (live(name)) return Response.json(documentOf(name, ["1.1.0", VERSION]));
    const doc = name in before ? before[name] : documentOf(name, ["1.1.0"]);
    return doc === null
      ? Response.json({ error: "Not found" }, { status: 404 })
      : Response.json(doc);
  };
  return {
    calls,
    options: {
      names: NAMES,
      version: VERSION,
      registry: REGISTRY,
      budgetMs: 600_000,
      intervalMs: 10_000,
      fetch,
      now: () => ms,
      sleep: async (wait) => {
        ms += wait;
      },
      log: () => {},
    },
  };
}

const states = (results) => Object.fromEntries(results.map((r) => [r.name, r.state]));

test("the checked packages are the five public ones of packages/*", () => {
  assert.deepEqual(publicPackages(ROOT), [
    "@jsmemento/cli",
    "@jsmemento/core",
    "@jsmemento/lookups",
    "@jsmemento/react",
    "@jsmemento/server",
  ]);
});

test("a registry document: published, staged or missing at a version", () => {
  const name = "@jsmemento/core";
  assert.deepEqual(stateOf(documentOf(name, ["1.1.0", VERSION]), VERSION), {
    state: "published",
    provenance: true,
    tarball: tarballOf(name, VERSION),
  });
  assert.equal(stateOf(documentOf(name, ["1.1.0"]), "1.1.0").provenance, false);
  // an existing package whose new version is not listed: staged or never sent, the public
  // document cannot say which
  assert.deepEqual(stateOf(documentOf(name, ["1.1.0"]), VERSION), { state: "missing" });
  // a 404: the package does not exist on npm
  assert.deepEqual(stateOf(null, VERSION), { state: "missing" });
  // a new package that was only staged: npm shows its placeholder and nothing else (1.1.0)
  assert.deepEqual(stateOf(documentOf(name, ["0.0.0-stage"]), VERSION), { state: "staged" });
  // the registry's own list of staged versions, when a document carries it
  assert.deepEqual(
    stateOf(
      { ...documentOf(name, ["1.1.0"]), stagedVersions: { versions: { [VERSION]: {} } } },
      VERSION,
    ),
    { state: "staged" },
  );
  // the placeholder next to real versions says nothing about this version
  assert.deepEqual(stateOf(documentOf(name, ["0.0.0-stage", "1.1.0"]), VERSION), {
    state: "missing",
  });
});

test("published: every package is there on the first round, nothing waits", async () => {
  const registry = fakeRegistry({ at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 } });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(
    results.map((r) => [r.name, r.state, r.provenance, r.waitedMs]),
    NAMES.map((name) => [name, "published", true, 0]),
  );
  assert.equal(report(results, VERSION).exitCode, 0);
  // the document and the tarball, once each
  assert.equal(registry.calls.length, 6);
});

test("published on the first round while the clock moves between two readings: still no wait", async () => {
  // CI run 49686389275: the wall clock ticked between the start and the first round, so every
  // line ended in "(after 0.0 s)" and the command's own test failed. Here it ticks on every
  // reading, which the fake clock above (it only moves in `sleep`) never does.
  const registry = fakeRegistry({ at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 } });
  let ms = 0;
  const results = await checkRegistry({ ...registry.options, now: () => ms++ });
  assert.deepEqual(
    results.map((r) => [r.state, r.waitedMs]),
    NAMES.map(() => ["published", 0]),
  );
  assert.deepEqual(
    report(results, VERSION).lines,
    NAMES.map((name) => `${name}@${VERSION} is on npm, with provenance`),
  );
});

test("published late: the 1.2.0 release, approved by hand 76-146 s after the publish step", async () => {
  // run 48957862013: cli went live 76 s after the check started, lookups 88 s, core 146 s. The
  // old check gave each package its own 60 s, one after another, and never looked at cli again.
  const registry = fakeRegistry({ at: { [NAMES[0]]: 76, [NAMES[1]]: 146, [NAMES[2]]: 88 } });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(
    results.map((r) => [r.name, r.state, r.waitedMs]),
    [
      [NAMES[0], "published", 80_000],
      [NAMES[1], "published", 150_000],
      [NAMES[2], "published", 90_000],
    ],
  );
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 0);
  assert.deepEqual(lines, [
    "@jsmemento/cli@1.2.0 is on npm, with provenance (after 80 s)",
    "@jsmemento/core@1.2.0 is on npm, with provenance (after 150 s)",
    "@jsmemento/lookups@1.2.0 is on npm, with provenance (after 90 s)",
  ]);
  // a package that is there is not asked again
  assert.equal(
    registry.calls.filter((c) => c.url.endsWith("cli") && c.second > 80).length,
    0,
    "cli was asked after it was found",
  );
});

test("one package late, one never: the late one still counts, the other fails the job", async () => {
  const registry = fakeRegistry({ at: { [NAMES[0]]: 300, [NAMES[2]]: 0 } });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(states(results), {
    [NAMES[0]]: "published",
    [NAMES[1]]: "missing",
    [NAMES[2]]: "published",
  });
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 1);
  assert.equal(
    lines[1],
    "::error::@jsmemento/core@1.2.0 is not on npm after 600 s. If npmjs.com lists it under Staged packages, approve it there (2FA) and re-run this job; otherwise read the Publish step above.",
  );
});

test("missing: the whole budget is used, and not more", async () => {
  const registry = fakeRegistry();
  const results = await checkRegistry(registry.options);
  assert.deepEqual(states(results), {
    [NAMES[0]]: "missing",
    [NAMES[1]]: "missing",
    [NAMES[2]]: "missing",
  });
  assert.deepEqual(
    results.map((r) => r.waitedMs),
    [600_000, 600_000, 600_000],
  );
  assert.equal(registry.options.now(), 600_000);
  // every package is asked on every round: at 0 s, 10 s, … 600 s
  assert.equal(registry.calls.filter((c) => c.url.endsWith("core")).length, 61);
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 1);
  assert.equal(lines.filter((line) => line.startsWith("::error::")).length, 3);
});

test("staged: a placeholder-only package and a 404 both fail the job, each with its reason", async () => {
  const registry = fakeRegistry({
    at: { [NAMES[2]]: 0 },
    before: { [NAMES[0]]: documentOf(NAMES[0], ["0.0.0-stage"]), [NAMES[1]]: null },
  });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(states(results), {
    [NAMES[0]]: "staged",
    [NAMES[1]]: "missing",
    [NAMES[2]]: "published",
  });
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 1);
  assert.equal(
    lines[0],
    "::error::@jsmemento/cli@1.2.0 is STAGED on npm, not published (waited 600 s). Approve it on npmjs.com under Staged packages (2FA) and re-run this job.",
  );
  assert.match(lines[1], /^::error::@jsmemento\/core@1\.2\.0 is not on npm after 600 s\. /);
});

test("staged, then approved while the check waits: published", async () => {
  const registry = fakeRegistry({
    at: { [NAMES[0]]: 240, [NAMES[1]]: 0, [NAMES[2]]: 0 },
    before: { [NAMES[0]]: documentOf(NAMES[0], ["0.0.0-stage"]) },
  });
  const seen = [];
  const results = await checkRegistry({ ...registry.options, log: (line) => seen.push(line) });
  assert.equal(states(results)[NAMES[0]], "published");
  assert.equal(report(results, VERSION).exitCode, 0);
  // the wait is announced once, with what to do meanwhile
  assert.deepEqual(seen, [
    "::notice::Not on npm yet: @jsmemento/cli@1.2.0. Asking the registry every 10 s for up to 600 s. If npmjs.com lists it under Staged packages, approve it now (2FA) and this step goes green.",
  ]);
});

test("without provenance: a warning, not a failure", async () => {
  const registry = fakeRegistry({ at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 } });
  const results = await checkRegistry({ ...registry.options, version: "1.1.0" });
  const { exitCode, lines } = report(results, "1.1.0");
  assert.equal(exitCode, 0);
  assert.equal(
    lines[0],
    "::warning::@jsmemento/cli@1.1.0 is on npm without a provenance statement",
  );
});

test("listed, but the tarball does not answer yet: not installable, asked again", async () => {
  let tarballAsked = 0;
  const registry = fakeRegistry({
    at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 },
    answer: (url) => {
      if (url !== tarballOf(NAMES[1], VERSION)) return undefined;
      tarballAsked += 1;
      return new Response(null, { status: tarballAsked < 3 ? 404 : 200 });
    },
  });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(
    results.map((r) => [r.state, r.waitedMs]),
    [
      ["published", 0],
      ["published", 20_000],
      ["published", 0],
    ],
  );
  assert.equal(registry.calls.filter((c) => c.method === "HEAD").length, 5);
});

test("a tarball that never answers 200 fails the job and says so", async () => {
  const registry = fakeRegistry({
    at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 },
    answer: (url) =>
      url === tarballOf(NAMES[1], VERSION) ? new Response(null, { status: 403 }) : undefined,
  });
  const results = await checkRegistry(registry.options);
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 1);
  assert.equal(
    lines[1],
    "::error::@jsmemento/core@1.2.0 is listed on npm, but its tarball is not downloadable after 600 s (HTTP 403). Re-run this job; if it stays, read the Publish step above.",
  );
});

test("the registry does not answer: neither published nor missing, and the job fails", async () => {
  const registry = fakeRegistry({
    at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 },
    answer: (url) => {
      if (url.endsWith("cli")) return new Response("bad gateway", { status: 502 });
      if (url.endsWith("core")) return new TypeError("fetch failed");
      return undefined;
    },
  });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(states(results), {
    [NAMES[0]]: "unknown",
    [NAMES[1]]: "unknown",
    [NAMES[2]]: "published",
  });
  const { exitCode, lines } = report(results, VERSION);
  assert.equal(exitCode, 1);
  assert.equal(
    lines[0],
    "::error::@jsmemento/cli@1.2.0: the registry did not answer for 600 s (HTTP 502), so nothing is known about it. Re-run this job.",
  );
  assert.match(lines[1], /\(fetch failed\)/);
});

test("the registry stumbles once: asked again, published", async () => {
  let asked = 0;
  const registry = fakeRegistry({
    at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 },
    answer: (url) => {
      if (!url.endsWith("lookups")) return undefined;
      asked += 1;
      return asked === 1 ? new Response("", { status: 503 }) : undefined;
    },
  });
  const results = await checkRegistry(registry.options);
  assert.deepEqual(
    results.map((r) => [r.state, r.waitedMs]),
    [
      ["published", 0],
      ["published", 0],
      ["published", 10_000],
    ],
  );
});

test("the registry is asked for the document itself, by its scoped name, with no cache", async () => {
  const registry = fakeRegistry({ at: { [NAMES[0]]: 0, [NAMES[1]]: 0, [NAMES[2]]: 0 } });
  const inits = [];
  const fetch = registry.options.fetch;
  await checkRegistry({
    ...registry.options,
    registry: `${REGISTRY}/`,
    fetch: (url, init) => {
      inits.push(init);
      return fetch(url, init);
    },
  });
  assert.equal(registry.calls[0].url, "https://registry.test/@jsmemento%2fcli");
  assert.equal(inits[0].cache, "no-store");
  assert.ok(inits[0].signal instanceof AbortSignal, "a request without a timeout");
});

/* ---- the command, against a local HTTP registry ---- */

/** Serves `documents` ({ name: document | null }) and a 200 for every tarball of a listed version. */
async function httpRegistry(documentsOf) {
  const server = createServer((request, response) => {
    const address = `http://127.0.0.1:${server.address().port}`;
    const documents = documentsOf(address);
    const path = decodeURIComponent(request.url.slice(1));
    if (path.endsWith(".tgz")) {
      const listed = Object.values(documents).some(
        (doc) =>
          doc && Object.values(doc.versions).some((v) => v.dist.tarball === address + request.url),
      );
      response.writeHead(listed ? 200 : 404).end();
      return;
    }
    const doc = documents[path];
    response.writeHead(doc ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(doc ?? { error: "Not found" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

function run(env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [SCRIPT],
      { env: { PATH: process.env.PATH, ...env }, cwd: ROOT },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
}

test("the command: exit 0 and one line per package when all five are published", async () => {
  const names = publicPackages(ROOT);
  const registry = await httpRegistry((address) =>
    Object.fromEntries(names.map((n) => [n, documentOf(n, ["1.1.0", "9.9.9"], address)])),
  );
  try {
    const result = await run({ VERSION: "9.9.9", NPM_CHECK_REGISTRY: registry.url });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.deepEqual(
      result.stdout.trim().split("\n"),
      names.map((n) => `${n}@9.9.9 is on npm, with provenance`),
    );
  } finally {
    registry.close();
  }
});

test("the command: exit 1 with an error per staged or missing package, after its budget", async () => {
  const names = publicPackages(ROOT);
  // core is a 404, cli has only the placeholder, the other three are published
  const registry = await httpRegistry((address) =>
    Object.fromEntries(
      names.map((n) => [
        n,
        n.endsWith("/core")
          ? null
          : documentOf(n, n.endsWith("/cli") ? ["0.0.0-stage"] : ["9.9.9"], address),
      ]),
    ),
  );
  try {
    const result = await run({
      VERSION: "9.9.9",
      NPM_CHECK_REGISTRY: registry.url,
      NPM_CHECK_BUDGET_S: "0.2",
      NPM_CHECK_INTERVAL_S: "0.1",
    });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    const errors = result.stdout.split("\n").filter((line) => line.startsWith("::error::"));
    assert.equal(errors.length, 2);
    assert.match(errors[0], /^::error::@jsmemento\/cli@9\.9\.9 is STAGED on npm, not published/);
    assert.match(errors[1], /^::error::@jsmemento\/core@9\.9\.9 is not on npm after 0\.2 s\./);
    assert.equal(result.stdout.match(/is on npm, with provenance/g).length, 3);
  } finally {
    registry.close();
  }
});

test("the command: without VERSION it refuses to guess", async () => {
  const result = await run({ NPM_CHECK_REGISTRY: "http://127.0.0.1:9" });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /VERSION/);
});
