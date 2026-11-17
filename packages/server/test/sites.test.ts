import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { DatabaseHandle } from "../src/db/index.js";
import { MemoryMailer } from "../src/mail/mailer.js";
import { matchHost, normalizeHost } from "../src/sites.js";
import { DEFAULT_SERVICE_MENU_PATH } from "../src/udc/menu.js";
import { auth, type Fixture, setupApp, testDatabase } from "./helpers.js";

/**
 * One process, two sites (TCK5UX566Y): the examples site for every Host, the service site for
 * `service.test` — static files, pages and the `menu` collection each by the request's Host.
 */

const EXAMPLES_HOST = "examples.test";
const SERVICE_HOST = "service.test";
const page = (name: string) =>
  `<!doctype html><html><body><div id="root">${name}</div><script src="/assets/${name}.js"></script></body></html>`;
const menu = (code: string) =>
  `- code: ${code}\n  translation_key: MENU_HOME\n  icon: lucide:house\n  url: /\n`;

let dir: string;
let handle: DatabaseHandle;
let fixture: Fixture;
let app: FastifyInstance;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "memento-sites-"));
  for (const site of ["examples", "service"]) {
    mkdirSync(join(dir, site, "assets"), { recursive: true });
    writeFileSync(join(dir, site, "index.html"), page(site));
    writeFileSync(join(dir, site, "assets", `${site}.js`), `console.log("${site}");`);
    writeFileSync(join(dir, `menu-${site}.yaml`), menu(`${site.toUpperCase()}_HOME`));
  }
  handle = testDatabase();
  fixture = await setupApp(handle);
  await fixture.app.close();
  app = await buildApp({
    db: handle.db,
    logger: false,
    accounts: { serviceUrl: `http://${SERVICE_HOST}`, mailer: new MemoryMailer() },
    demoApiKey: fixture.keys.read,
    menu: join(dir, "menu-examples.yaml"),
    hostMenus: { [SERVICE_HOST]: join(dir, "menu-service.yaml") },
    ui: {
      root: join(dir, "examples"),
      hosts: { [SERVICE_HOST]: { root: join(dir, "service") } },
    },
  });
});

afterAll(async () => {
  await app?.close();
  await handle.close();
  rmSync(dir, { recursive: true, force: true });
});

const get = (url: string, host: string, headers: Record<string, string> = {}) =>
  app.inject({ method: "GET", url, headers: { host, ...headers } });

const menuCodes = async (host: string, headers: Record<string, string>) => {
  const response = await app.inject({
    method: "POST",
    url: "/memento/udc/list",
    headers: { host, "content-type": "application/json", ...headers },
    payload: { collection: "menu" },
  });
  const body = response.json() as { kind: string; payload: { rows?: { code: string }[] } };
  expect(body.kind).toBe("udc.list.ok");
  return (body.payload.rows ?? []).map((row) => row.code);
};

describe("matchHost", () => {
  it("matches a configured host on any port, case-insensitively", () => {
    const hosts = [normalizeHost("Service.Localhost")];
    expect(matchHost("service.localhost", hosts)).toBe("service.localhost");
    expect(matchHost("SERVICE.localhost:3000", hosts)).toBe("service.localhost");
    expect(matchHost("service.localhost.:3000", hosts)).toBe("service.localhost");
    expect(matchHost("localhost:3000", hosts)).toBeNull();
    expect(matchHost(undefined, hosts)).toBeNull();
    expect(matchHost("service.localhost", [])).toBeNull();
  });

  it("matches a host with a port only on that port", () => {
    const hosts = ["127.0.0.1:9311", "[::1]"];
    expect(matchHost("127.0.0.1:9311", hosts)).toBe("127.0.0.1:9311");
    expect(matchHost("127.0.0.1:9310", hosts)).toBeNull();
    expect(matchHost("[::1]:9310", hosts)).toBe("[::1]");
  });
});

describe("the examples site and the service site in one process", () => {
  it("serves each site's page at / and /en/ by Host", async () => {
    for (const [host, site] of [
      [EXAMPLES_HOST, "examples"],
      ["localhost:3000", "examples"],
      [SERVICE_HOST, "service"],
      [`${SERVICE_HOST}:3000`, "service"],
    ] as const) {
      const root = await get("/", host);
      expect(root.statusCode).toBe(200);
      expect(root.body).toBe(page(site));
      expect(root.headers["cache-control"]).toBe("no-cache");
      expect((await get("/en/", host)).body).toBe(page(site));
      const bare = await get("/en", host);
      expect(bare.statusCode).toBe(301);
      expect(bare.headers.location).toBe("/en/");
    }
  });

  it("serves each site's files to its Host only", async () => {
    const own = await get("/assets/service.js", SERVICE_HOST);
    expect(own.statusCode).toBe(200);
    expect(own.body).toContain("service");
    expect(own.headers["cache-control"]).toContain("immutable");
    expect((await get("/assets/examples.js", EXAMPLES_HOST)).statusCode).toBe(200);

    const foreign = await get("/assets/examples.js", SERVICE_HOST);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect((await get("/assets/service.js", EXAMPLES_HOST)).statusCode).toBe(404);
  });

  it("answers a client route with the page of the request's site", async () => {
    const html = { accept: "text/html" };
    expect((await get("/keys/abc?x=1", SERVICE_HOST, html)).body).toBe(page("service"));
    expect((await get("/cpu", EXAMPLES_HOST, html)).body).toBe(page("examples"));
    // A file of the other site is a client route here, not that file.
    expect((await get("/assets/examples.js", SERVICE_HOST, html)).body).toBe(page("service"));
  });

  it("serves the same API on both Hosts", async () => {
    for (const host of [EXAMPLES_HOST, SERVICE_HOST]) {
      const health = await get("/memento/api/health", host);
      expect(health.statusCode).toBe(200);
      const missing = await get("/memento/nope", host, { accept: "text/html" });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toMatchObject({ ok: false, error: { code: "not_found" } });
    }
  });

  it("serves each site its own menu, with a key or the session cookie", async () => {
    expect(await menuCodes(EXAMPLES_HOST, auth(fixture.keys.read))).toEqual(["EXAMPLES_HOME"]);
    expect(await menuCodes(SERVICE_HOST, auth(fixture.keys.read))).toEqual(["SERVICE_HOME"]);

    const registered = await app.inject({
      method: "POST",
      url: "/memento/auth/register",
      headers: { host: SERVICE_HOST, "content-type": "application/json" },
      payload: {
        email: "ana@example.com",
        password: "correct horse battery",
        name: "Ana",
        terms: true,
      },
    });
    expect(registered.statusCode).toBe(201);
    const cookie = registered.cookies.find((c) => c.name === "memento_session");
    expect(cookie).toBeDefined();
    const session = { cookie: `memento_session=${cookie?.value}` };
    expect(await menuCodes(SERVICE_HOST, session)).toEqual(["SERVICE_HOME"]);
  });

  it("leaves the examples site as it is: the demo key, no cookie", async () => {
    const demo = await get("/memento/api/demo", EXAMPLES_HOST);
    expect(demo.statusCode).toBe(200);
    expect(demo.json()).toMatchObject({ ok: true, data: { api_key: fixture.keys.read } });
    expect(demo.headers["set-cookie"]).toBeUndefined();
    const key = (demo.json() as { data: { api_key: string } }).data.api_key;
    expect(await menuCodes(EXAMPLES_HOST, auth(key))).toEqual(["EXAMPLES_HOME"]);
    const events = await app.inject({
      method: "POST",
      url: "/memento/udc/list",
      headers: { host: EXAMPLES_HOST, "content-type": "application/json", ...auth(key) },
      payload: { collection: "events" },
    });
    expect(events.json()).toMatchObject({ kind: "udc.list.ok" });
    expect(events.headers["set-cookie"]).toBeUndefined();
  });
});

describe("MEMENTO_SERVICE_UI_DIR", () => {
  const base = {
    MEMENTO_UI_DIR: "/app/ui",
    MEMENTO_ACCOUNTS: "true",
    MEMENTO_SERVICE_URL: "https://Service.Example.org/",
  };

  it("is off by default: one site per process", () => {
    expect(loadConfig({}).serviceSite).toBeNull();
    expect(loadConfig({ ...base, MEMENTO_SERVICE_HOST: "x.test" }).serviceSite).toBeNull();
  });

  it("takes the host of MEMENTO_SERVICE_URL unless MEMENTO_SERVICE_HOST names one", () => {
    expect(loadConfig({ ...base, MEMENTO_SERVICE_UI_DIR: "/app/ui-service" }).serviceSite).toEqual({
      host: "service.example.org",
      uiDir: "/app/ui-service",
      menuPath: DEFAULT_SERVICE_MENU_PATH,
    });
    const explicit = loadConfig({
      ...base,
      MEMENTO_SERVICE_UI_DIR: "/app/ui-service",
      MEMENTO_SERVICE_MENU_PATH: "/app/config/menu-service.yaml",
      MEMENTO_SERVICE_HOST: "Service.Localhost:9310",
    }).serviceSite;
    expect(explicit).toEqual({
      host: "service.localhost:9310",
      uiDir: "/app/ui-service",
      menuPath: "/app/config/menu-service.yaml",
    });
  });

  it("needs MEMENTO_UI_DIR and accounts", () => {
    const service = { MEMENTO_SERVICE_UI_DIR: "/app/ui-service" };
    expect(() => loadConfig({ ...base, ...service, MEMENTO_UI_DIR: "" })).toThrow(/MEMENTO_UI_DIR/);
    expect(() => loadConfig({ ...base, ...service, MEMENTO_ACCOUNTS: "false" })).toThrow(
      /MEMENTO_ACCOUNTS/,
    );
    expect(() =>
      loadConfig({ ...base, ...service, MEMENTO_SERVICE_HOST: "http://service.test/" }),
    ).toThrow();
  });
});
