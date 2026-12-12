/*
 * tools/release/oidc-skips.mjs: which packages pnpm published without trusted publishing, read
 * from the output of `pnpm -r publish` (the lines below are pnpm 11.21.0's own).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { oidcSkips, warnings } from "../oidc-skips.mjs";

const SCRIPT = fileURLToPath(new URL("../oidc-skips.mjs", import.meta.url));
const EXCHANGE =
  "ERR_PNPM_AUTH_TOKEN_EXCHANGE: Failed token exchange request with body message: OIDC token exchange error - package not found (status code 404)";
const PERMISSIONS =
  "ERR_PNPM_ID_TOKEN_GITHUB_WORKFLOW_INCORRECT_PERMISSIONS: Incorrect permissions for idToken within GitHub Workflows";

/** pnpm's output for one package: the OIDC line (when skipped) comes before the package's own. */
const published = (name, skipped) =>
  [
    ...(skipped ? [`[WARN] Skipped OIDC: ${skipped}`] : []),
    `📦 ${name}@1.2.0 → https://registry.npmjs.org/`,
    `✅ Published package ${name}@1.2.0`,
  ].join("\n");

test("no 'Skipped OIDC' line: every package went through trusted publishing", () => {
  const log = [published("@jsmemento/core"), published("@jsmemento/cli")].join("\n");
  assert.deepEqual(oidcSkips(log), {
    skipped: [],
    trusted: ["@jsmemento/core", "@jsmemento/cli"],
  });
  assert.deepEqual(warnings(oidcSkips(log)), []);
});

test("a skipped package is the one whose 📦 line follows the 'Skipped OIDC' line", () => {
  const log = [
    published("@jsmemento/core"),
    published("@jsmemento/lookups", EXCHANGE),
    published("@jsmemento/react"),
    published("@jsmemento/server"),
    published("@jsmemento/cli", EXCHANGE),
  ].join("\n");
  const found = oidcSkips(log);
  assert.deepEqual(found.skipped, [
    { name: "@jsmemento/lookups", reason: EXCHANGE },
    { name: "@jsmemento/cli", reason: EXCHANGE },
  ]);
  assert.deepEqual(found.trusted, ["@jsmemento/core", "@jsmemento/react", "@jsmemento/server"]);
  assert.deepEqual(warnings(found), [
    `::warning::Trusted publishing (OIDC) was skipped for @jsmemento/lookups, @jsmemento/cli — pnpm: "${EXCHANGE}". They were sent with NPM_TOKEN instead, or not at all. On npmjs.com, check each one's trusted publisher: digital-cube / jsmemento / release.yml, no environment, 'Allow npm publish', not expired (a new one expires after 2 days without a publish).`,
  ]);
});

test("one warning per reason, each naming its packages", () => {
  const log = [
    published("@jsmemento/core", PERMISSIONS),
    published("@jsmemento/lookups", EXCHANGE),
    published("@jsmemento/react", PERMISSIONS),
  ].join("\n");
  const lines = warnings(oidcSkips(log));
  assert.equal(lines.length, 2);
  assert.match(
    lines[0],
    /was skipped for @jsmemento\/core, @jsmemento\/react — pnpm: "ERR_PNPM_ID_TOKEN/,
  );
  assert.match(
    lines[1],
    /was skipped for @jsmemento\/lookups — pnpm: "ERR_PNPM_AUTH_TOKEN_EXCHANGE/,
  );
  assert.match(lines[1], /It was sent with NPM_TOKEN instead/);
});

test("colours, carriage returns and a prefix before the line do not hide it", () => {
  const log = [
    `\u001b[33m WARN \u001b[39m Skipped OIDC: ${EXCHANGE}\r`,
    "packages/core: \u001b[1m📦 @jsmemento/core@1.2.0\u001b[22m → https://registry.npmjs.org/\r",
  ].join("\n");
  assert.deepEqual(oidcSkips(log).skipped, [{ name: "@jsmemento/core", reason: EXCHANGE }]);
});

test("a skip with no package line after it (the publish died there) is still reported", () => {
  const log = [published("@jsmemento/core"), `[WARN] Skipped OIDC: ${EXCHANGE}`, "ERR_PNPM_X"].join(
    "\n",
  );
  const found = oidcSkips(log);
  assert.deepEqual(found.skipped, [{ name: null, reason: EXCHANGE }]);
  assert.match(warnings(found)[0], /was skipped for a package pnpm did not name — pnpm: "/);
});

test("a reason cannot break out of the workflow command", () => {
  const found = {
    skipped: [{ name: "@jsmemento/core", reason: "50% done\r\n::error::x" }],
    trusted: [],
  };
  assert.match(warnings(found)[0], /pnpm: "50%25 done%0D%0A::error::x"/);
});

test("the command prints the warnings and never fails the step", () => {
  const dir = mkdtempSync(join(tmpdir(), "oidc-skips-"));
  try {
    const file = join(dir, "publish.log");
    writeFileSync(
      file,
      [published("@jsmemento/core", EXCHANGE), published("@jsmemento/cli")].join("\n"),
    );
    const out = execFileSync(process.execPath, [SCRIPT, file], { encoding: "utf8" });
    assert.deepEqual(out.trim().split("\n"), [
      "Sent through trusted publishing (OIDC): @jsmemento/cli",
      warnings(oidcSkips(published("@jsmemento/core", EXCHANGE)))[0],
    ]);
    // nothing published (a re-run): nothing to say
    writeFileSync(file, "There are no new packages that should be published\n");
    assert.equal(execFileSync(process.execPath, [SCRIPT, file], { encoding: "utf8" }), "");
    // no log at all (the publish step never got that far): a note, exit 0
    const missing = execFileSync(process.execPath, [SCRIPT, join(dir, "nope.log")], {
      encoding: "utf8",
    });
    assert.match(missing, /no publish output/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
