/**
 * The UDC auth hook decides by the route the router matched, never by the URL's text: the
 * router percent-decodes a path before it picks the route, so `/memento/%75dc/list` is
 * `POST /memento/udc/list` and needs the same credential.
 */
import { ACTION_NAMES } from "@jsudc/core";
import { eq } from "drizzle-orm";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type BuildAppOptions, type MementoPluginOptions, mementoPlugin } from "../src/app.js";
import { runWithTenant, type TenantContext } from "../src/context.js";
import { apiKeys, apiKeyUsage } from "../src/db/schema.js";
import { MemoryMailer } from "../src/mail/mailer.js";
import { QuotaGuard } from "../src/quota.js";
import { markUserVerified, setUserAdmin } from "../src/services/accounts.js";
import { adminUsersSource, apiKeysSource } from "../src/udc/accounts.js";
import { DEFAULT_MENU_PATH } from "../src/udc/menu.js";
import { UsageMeter } from "../src/usage.js";
import { auth, type Fixture, push, setupApp, testDatabase } from "./helpers.js";

const handle = testDatabase();
let apps: FastifyInstance[] = [];

afterEach(async () => {
  for (const app of apps) await app.close();
  apps = [];
});
afterAll(async () => {
  await handle.close();
});

const ACCOUNTS = { serviceUrl: "https://service.test", mailer: new MemoryMailer() };
const MODES = [
  { mode: "accounts on", options: { accounts: ACCOUNTS, menu: DEFAULT_MENU_PATH } },
  { mode: "accounts off", options: { menu: DEFAULT_MENU_PATH } },
] satisfies { mode: string; options: Partial<BuildAppOptions> }[];

async function setup(options: Partial<BuildAppOptions>): Promise<Fixture> {
  const fx = await setupApp(handle, options);
  apps.push(fx.app);
  await push(fx.app, fx.keys.write, {
    event_type: "USER_LOGIN",
    instance_type: "user",
    instance_id: "42",
    actor_id: "igor",
  });
  return fx;
}

/** `text` with the character at `index` as a percent escape. */
const escaped = (text: string, index: number, upper = true) => {
  const hex = text.charCodeAt(index).toString(16);
  return `${text.slice(0, index)}%${upper ? hex.toUpperCase() : hex}${text.slice(index + 1)}`;
};

/** Other spellings of `/memento/udc/<action>` the router takes for the same route. */
const spellings = (action: string): string[] => [
  `/memento/${escaped("udc", 0)}/${action}`,
  `/memento/${escaped("udc", 1)}/${action}`,
  `/memento/${escaped("udc", 2)}/${action}`,
  `/memento/%75%64%63/${action}`,
  `/memento/udc/${escaped(action, 0)}`,
  `/memento/udc/${escaped(action, 0, false)}`,
  `/memento/%75dc/${escaped(action, action.length - 1)}`,
  // `m`, `n` and `o` have a letter in their code: upper and lower case hex.
  `/%6Deme%6Et%6F/%75dc/${action}`,
  `/%6deme%6et%6f/%75dc/${action}`,
  `/memento/%75dc/${action}?x=/udc/`,
  // Another action in the query string: the scope is the route's, not the one this names.
  `/memento/%75dc/${action}?x=/udc/list`,
];

const BODIES: [action: string, body: Record<string, unknown>][] = [
  ["collections", {}],
  ["describe", { collection: "events" }],
  ["list", { collection: "events" }],
  ["list", { collection: "menu" }],
  ["read", { collection: "events", id: "00000000-0000-4000-8000-000000000000" }],
  ["distinct", { collection: "events", field: "event_type" }],
  ["source.read", { collection: "menu" }],
  ["mutate", { collection: "events", op: "delete", id: "x" }],
  ["mutate_many", { collection: "events", op: "delete", ids: ["x"] }],
  [
    "schema.add_field",
    { collection: "events", name: "x", fielddef: { type: "string" }, expected_version: 1 },
  ],
];
const ACCOUNT_BODIES: typeof BODIES = [
  ["describe", { collection: "admin_users" }],
  ["list", { collection: "admin_users" }],
  ["list", { collection: "admin_api_keys" }],
  ["list", { collection: "api_keys" }],
  ["distinct", { collection: "admin_users", field: "email" }],
  ["mutate", { collection: "admin_users", op: "delete", id: "x" }],
];

interface Credential {
  key?: string;
  cookie?: string;
}

async function call(app: FastifyInstance, url: string, body: unknown, credential: Credential = {}) {
  const response = await app.inject({
    method: "POST",
    url,
    headers: {
      "content-type": "application/json",
      "x-udc-message-id": "m1",
      ...(credential.key ? auth(credential.key) : {}),
    },
    ...(credential.cookie ? { cookies: { memento_session: credential.cookie } } : {}),
    payload: JSON.stringify(body),
  });
  expect(response.statusCode, `${url}: ${response.body}`).toBe(200);
  // biome-ignore lint/suspicious/noExplicitAny: the tests read deep into protocol payloads
  return response.json() as { kind: string; id: string; payload: Record<string, any> };
}

/** Registers a verified user; returns the session cookie. */
async function register(app: FastifyInstance, email: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/memento/auth/register",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ email, password: "correct horse battery", name: "A", terms: true }),
  });
  expect(response.statusCode, response.body).toBe(201);
  await markUserVerified(handle.db, email);
  return response.cookies.find((c) => c.name === "memento_session")?.value as string;
}

describe.each(MODES)("a UDC request without a credential, $mode", ({ options }) => {
  const bodies = "accounts" in options ? [...BODIES, ...ACCOUNT_BODIES] : BODIES;

  it("is refused on every spelling of the path", async () => {
    const { app } = await setup(options);
    if ("accounts" in options) await register(app, "ana@example.com");
    const answers: string[] = [];
    for (const [action, body] of bodies) {
      for (const url of [`/memento/udc/${action}`, ...spellings(action)]) {
        const { kind, payload } = await call(app, url, body);
        if (kind !== `udc.${action}.err` || payload.code !== "forbidden") {
          answers.push(`${url} ${JSON.stringify(body)} → ${kind} ${payload.code ?? ""}`);
        }
      }
    }
    expect(answers).toEqual([]);
  });

  it("is refused for an action nobody serves, an escaped slash in it included", async () => {
    const { app } = await setup(options);
    for (const action of ["nope", "list%2Fx", "list%2fx", "%2Flist", "mut%2561te"]) {
      for (const udc of ["udc", "%75dc"]) {
        const { payload } = await call(app, `/memento/${udc}/${action}`, { collection: "events" });
        expect(payload.code, `${udc}/${action}`).toBe("forbidden");
      }
    }
  });

  it("finds no route behind an escaped slash before the action", async () => {
    const { app, keys } = await setup(options);
    for (const url of ["/memento%2Fudc/list", "/memento%2fudc/list", "/memento/udc%2Flist"]) {
      const response = await app.inject({
        method: "POST",
        url,
        headers: auth(keys.read),
        payload: { collection: "events" },
      });
      expect(response.statusCode, url).toBe(404);
    }
  });
});

describe("every route of the UDC plugin", () => {
  it.each(MODES)("needs a credential, except the health check ($mode)", async ({ options }) => {
    const fx = await setup(options);
    const routes: { method: string; url: string }[] = [];
    const app = Fastify();
    apps.push(app);
    app.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) routes.push({ method, url: route.url });
    });
    await app.register(mementoPlugin, {
      db: handle.db,
      publisher: fx.publisher,
      prefix: "/memento",
      ...options,
    } as MementoPluginOptions & { prefix: string });
    await app.ready();

    const udc = routes.filter((r) => /\/udc\/|\/healthz$/.test(r.url));
    // What @jsudc/server registers today; a route a release adds fails here until it is looked at.
    expect(udc.map((r) => `${r.method} ${r.url}`).sort()).toEqual(
      [
        "GET /memento/healthz",
        "HEAD /memento/healthz",
        "GET /memento/udc/files/blob",
        "HEAD /memento/udc/files/blob",
        "POST /memento/udc/:action",
        ...ACTION_NAMES.map((action) => `POST /memento/udc/${action}`),
      ].sort(),
    );
    for (const { method, url } of udc) {
      const path = url.replace(":action", "nope").replace("/udc/", "/%75dc/");
      const response = await app.inject({
        method: method as "GET",
        url: `${path}?collection=events&path=a`,
        ...(method === "POST" ? { payload: { collection: "events" } } : {}),
      });
      if (url.endsWith("/healthz")) {
        expect(response.statusCode, url).toBe(200);
        if (method === "GET") expect(response.json()).toEqual({ ok: true });
      } else if (method === "HEAD") {
        // No body to read: a refusal is the JSON envelope, the route itself answers 404 here.
        expect(response.statusCode, url).toBe(200);
      } else {
        expect(response.json().payload, `${method} ${url}`).toMatchObject({ code: "forbidden" });
      }
    }
  });

  it("answers the health check on an escaped path too", async () => {
    const { app } = await setup({});
    for (const url of ["/memento/healthz", "/memento/h%65althz", "/%6Demento/healthz?x=/udc/"]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.json(), url).toEqual({ ok: true });
    }
  });
});

describe("a UDC request with a credential", () => {
  it("is answered on every spelling of the path as on the plain one", async () => {
    const { app, keys } = await setup({ accounts: ACCOUNTS, menu: DEFAULT_MENU_PATH });
    const admin = await register(app, "admin@example.com");
    const user = await register(app, "bob@example.com");
    await setUserAdmin(handle.db, "admin@example.com", true);
    const credentials: Record<string, Credential> = {
      admin: { cookie: admin },
      user: { cookie: user },
      read: { key: keys.read },
      write: { key: keys.write },
      unknown: { key: "mk_nope_nope" },
    };
    const plain: Record<string, string> = {};
    for (const [who, credential] of Object.entries(credentials)) {
      for (const [action, body] of [...BODIES, ...ACCOUNT_BODIES]) {
        const expected = await call(app, `/memento/udc/${action}`, body, credential);
        plain[`${who} ${action} ${body.collection ?? ""}`.trim()] =
          expected.payload.code ?? expected.kind;
        // `last_used_at` moves with the calls themselves.
        const stable = (answer: typeof expected) =>
          JSON.parse(JSON.stringify(answer, (k, v) => (k === "last_used_at" ? null : v)));
        for (const url of spellings(action)) {
          const answer = await call(app, url, body, credential);
          expect(stable(answer), `${who} ${url}`).toEqual(stable(expected));
        }
      }
    }
    // And the plain path still says what it always did.
    expect(plain).toMatchObject({
      "admin list admin_users": "udc.list.ok",
      "admin list admin_api_keys": "udc.list.ok",
      "admin list api_keys": "udc.list.ok",
      "admin list events": "forbidden",
      "user list admin_users": "forbidden",
      "user list admin_api_keys": "forbidden",
      "user list api_keys": "udc.list.ok",
      "user list menu": "udc.list.ok",
      "read list events": "udc.list.ok",
      "read list admin_users": "forbidden",
      "read mutate events": "forbidden",
      "read mutate_many events": "forbidden",
      "read schema.add_field events": "forbidden",
      "write mutate events": "unsupported_op",
      "write list admin_users": "forbidden",
      "unknown list events": "forbidden",
    });
  }, 30_000);

  it("is metered on an escaped path: the request and the rows a list returned", async () => {
    const { app, keys } = await setup({ accounts: ACCOUNTS });
    const body = { collection: "events" };
    const bytes = Buffer.byteLength(JSON.stringify(body));
    for (const url of ["/memento/udc/list", "/memento/%75dc/list", "/memento/udc/l%69st"]) {
      expect((await call(app, url, body, { key: keys.read })).payload.rows).toHaveLength(1);
    }
    await app.close(); // preClose flushes the meter
    const [usage] = await handle.db
      .select({ row: apiKeyUsage })
      .from(apiKeyUsage)
      .innerJoin(apiKeys, eq(apiKeys.id, apiKeyUsage.apiKeyId))
      .where(eq(apiKeys.name, "acme-read"));
    expect(usage?.row).toMatchObject({ requests: 3, rowsRead: 3, bytesIn: 3 * bytes });
  });
});

/** An embedding host decides how its router matches: the hook follows the route, not the text. */
describe("in a host with its own router options", () => {
  async function host(
    routerOptions: NonNullable<FastifyServerOptions["routerOptions"]>,
    prefix = "/memento",
  ) {
    const fx = await setup({});
    const app = Fastify({ routerOptions });
    apps.push(app);
    await app.register(mementoPlugin, { db: handle.db, publisher: fx.publisher, prefix });
    return { app, keys: fx.keys };
  }
  const BULK = { collection: "events", op: "delete", ids: ["x"] };
  const NO_WRITE = { code: "forbidden", message: 'this API key lacks the "write" scope' };

  it.each([
    [
      "caseSensitive: false",
      { caseSensitive: false },
      "/memento/UDC/list",
      "/memento/udc/MUTATE_MANY",
    ],
    [
      "ignoreDuplicateSlashes: true",
      { ignoreDuplicateSlashes: true },
      "/memento/udc//list",
      "/memento//udc//mutate_many",
    ],
    [
      "ignoreTrailingSlash: true",
      { ignoreTrailingSlash: true },
      "/memento/%75dc/list/",
      "/memento/%75dc/mutate_many/",
    ],
  ])("%s: refuses without a key, and checks the scope", async (_, options, list, bulk) => {
    const { app, keys } = await host(options);
    expect((await call(app, list, { collection: "events" })).payload.code).toBe("forbidden");
    expect((await call(app, list, { collection: "events" }, { key: keys.read })).kind).toBe(
      "udc.list.ok",
    );
    expect((await call(app, bulk, BULK, { key: keys.read })).payload).toEqual(NO_WRITE);
  });

  it.each(["/udc/app", "/", "/memento/", ""])(
    "mounted at %j: reads the action after its own prefix",
    async (prefix) => {
      const { app, keys } = await host({}, prefix);
      const base = prefix.replace(/\/$/, "");
      const health = await app.inject({ method: "GET", url: `${base}/healthz` });
      expect(health.json()).toEqual({ ok: true });
      const list = `${base}/udc/list`;
      expect((await call(app, list, { collection: "events" })).payload.code).toBe("forbidden");
      expect((await call(app, list, { collection: "events" }, { key: keys.read })).kind).toBe(
        "udc.list.ok",
      );
      const bulk = `${base}/udc/mutate_many`;
      expect((await call(app, bulk, BULK, { key: keys.read })).payload).toEqual(NO_WRITE);
    },
  );
});

/** Behind the hook: a source that answers for every tenant asks who is asking by itself. */
describe("the administrators' sources", () => {
  const context = (isAdmin?: boolean): TenantContext => ({
    tenantId: "00000000-0000-4000-8000-000000000000",
    tenantSlug: "acme",
    tenantName: "Acme",
    apiKeyId: null,
    scopes: ["admin"],
    ...(isAdmin === undefined ? {} : { isAdmin }),
  });

  it("refuse without a tenant context and for anyone but an administrator", async () => {
    const { app } = await setup({ accounts: ACCOUNTS });
    await register(app, "ana@example.com");
    const usage = new UsageMeter({ db: handle.db, log: app.log });
    const quota = new QuotaGuard({
      db: handle.db,
      usage,
      redis: null,
      defaultDailyLimit: 10,
      log: app.log,
    });
    const sources = {
      admin_users: adminUsersSource(handle.db),
      admin_api_keys: apiKeysSource(handle.db, quota, 10, true),
    };
    for (const [name, source] of Object.entries(sources)) {
      const first = await runWithTenant(context(true), () => source.list({}));
      expect(first.rows.length, name).toBeGreaterThan(0);
      const id = first.rows[0]?.__meta.id as string;
      const read = await runWithTenant(context(true), () => source.read(id));
      expect(read.__meta.id, name).toBe(id);

      const refused = { code: "forbidden" };
      await expect(source.list({}), name).rejects.toMatchObject(refused);
      await expect(source.read(id), name).rejects.toMatchObject(refused);
      for (const isAdmin of [undefined, false]) {
        const as = context(isAdmin);
        await expect(
          runWithTenant(as, () => source.list({})),
          name,
        ).rejects.toMatchObject(refused);
        await expect(
          runWithTenant(as, () => source.read(id)),
          name,
        ).rejects.toMatchObject(refused);
      }
    }
    await usage.close();
  });
});
