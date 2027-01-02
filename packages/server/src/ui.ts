import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import { ERROR_CODES, fail } from "@jsmemento/core";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply } from "fastify";
import { localizedClientZips } from "./client-zips.js";
import { matchHost, normalizeHost } from "./sites.js";

/** One built single-page app and how it is served. */
export interface UiSiteOptions {
  /** A built single-page app (`vite build` output): a directory with `index.html`. */
  root: string;
  /**
   * Paths the app's `index.html` answers under, besides `/`. Default `["/en"]`. Assets are
   * served from `/` (Vite's default `base`), so each mount only needs the page itself.
   */
  mounts?: string[];
  /**
   * This instance's service site (`MEMENTO_SERVICE_URL`). When set, the client programs'
   * zips under `/clients/*.zip` default to it instead of the origin their sources name
   * (`CLIENTS_SERVICE_URL`, production): stage's zips name stage. Unset → served as built.
   */
  serviceUrl?: string;
}

export interface UiOptions extends UiSiteOptions {
  /** The API prefix (e.g. `/memento`): unknown paths under it stay JSON 404s, never the page. */
  apiPrefix?: string;
  /**
   * Further sites of the same process, by the request's `Host` (`sites.ts`): a request whose
   * Host is one of these keys gets that site's files and page, never the default site's; every
   * other request gets the default site (`root`). The service site next to the examples site
   * (`MEMENTO_SERVICE_UI_DIR` + `MEMENTO_SERVICE_HOST`). Default: none — one site for every Host.
   */
  hosts?: Record<string, UiSiteOptions>;
}

/** The route constraint that tells the sites of one process apart (`hosts`). */
export const SITE_CONSTRAINT = "mementoSite";
/** The `SITE_CONSTRAINT` value of every request whose Host names no other site. */
const DEFAULT_SITE = "@default";

/** `index.html` is revalidated on every load; hashed `assets/*` are cached for a year. */
function cacheHeaders(reply: FastifyReply, path: string): void {
  reply.header(
    "cache-control",
    /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache",
  );
}

/** Adds the `SITE_CONSTRAINT` strategy: a request's site is the configured host it names. */
function addSiteConstraint(app: FastifyInstance, hosts: readonly string[]): void {
  app.addConstraintStrategy({
    name: SITE_CONSTRAINT,
    storage() {
      const handlers = new Map<string, unknown>();
      return {
        get: (site: string) => (handlers.get(site) ?? null) as never,
        set: (site: string, handler: unknown) => {
          handlers.set(site, handler);
        },
      };
    },
    deriveConstraint: (request: { headers: Record<string, string | string[] | undefined> }) =>
      matchHost(request.headers.host, hosts) ?? DEFAULT_SITE,
    // Routes without the constraint (the API) answer every site.
    mustMatchWhenDerived: false,
  } as Parameters<FastifyInstance["addConstraintStrategy"]>[0]);
}

/** One site's static files, client zips and mounts; `constraints` pin them to its Host. */
function siteRoutes(
  site: UiSiteOptions,
  constraints: Record<string, string> | undefined,
): FastifyPluginAsync {
  return async (app) => {
    const mounts = (site.mounts ?? ["/en"]).map((mount) => `/${mount.replace(/^\/+|\/+$/g, "")}`);

    // The client zips localized once, at start (eight small files), and answered instead of
    // the static file of the same path: the hook is added before the static routes, and runs
    // only for this site's routes (its own context). Same cache rule as that file (no-cache).
    const zips = site.serviceUrl
      ? localizedClientZips(site.root, site.serviceUrl)
      : new Map<string, Buffer>();
    if (zips.size > 0) {
      app.addHook("onRequest", async (request, reply) => {
        if (request.method !== "GET" && request.method !== "HEAD") return;
        // The matched static route, not `request.url`: an escaped path is the same file.
        const zip = zips.get(request.routeOptions.url ?? "");
        if (!zip) return;
        return reply.header("cache-control", "no-cache").type("application/zip").send(zip);
      });
    }

    await app.register(fastifyStatic, {
      root: site.root,
      prefix: "/",
      wildcard: false,
      index: ["index.html"],
      setHeaders: cacheHeaders,
      // The parent's `sendFile` (with this site's root) serves the pages.
      decorateReply: false,
      ...(constraints ? { constraints } : {}),
    });

    const options = constraints ? { constraints } : {};
    for (const mount of mounts) {
      app.get(mount, options, (_request, reply) => reply.redirect(`${mount}/`, 301));
      app.get(`${mount}/*`, options, (_request, reply) => reply.sendFile("index.html", site.root));
    }
  };
}

/**
 * Serves a built React app (the examples site, `apps/examples`) at `/` and every mount (default
 * `/en/`), with an `index.html` fallback for client-side routes — and, with `hosts`, further
 * apps (the service site) to the requests whose Host names them. Register it at the root of
 * the app, next to the memento plugin; it never answers under `apiPrefix`.
 */
export const uiRoutes: FastifyPluginAsync<UiOptions> = async (app, options) => {
  const { hosts: hostSites = {}, apiPrefix: prefix, ...defaultSite } = options;
  const others = Object.entries(hostSites).map(
    ([host, site]) => [normalizeHost(host), site] as const,
  );
  for (const site of [defaultSite, ...others.map(([, site]) => site)]) {
    if (!existsSync(join(site.root, "index.html"))) {
      throw new Error(`UI directory ${site.root} has no index.html`);
    }
  }
  const apiPrefix = (prefix ?? "/memento").replace(/\/+$/, "");
  const hosts = others.map(([host]) => host);
  const roots = new Map<string, string>(others.map(([host, site]) => [host, site.root]));

  // `reply.sendFile` for the pages (each site's static routes are registered without it).
  await app.register(fastifyStatic, {
    root: defaultSite.root,
    serve: false,
    setHeaders: cacheHeaders,
  });

  if (hosts.length === 0) {
    await app.register(siteRoutes(defaultSite, undefined));
  } else {
    addSiteConstraint(app, hosts);
    await app.register(siteRoutes(defaultSite, { [SITE_CONSTRAINT]: DEFAULT_SITE }));
    for (const [host, site] of others) {
      await app.register(siteRoutes(site, { [SITE_CONSTRAINT]: host }));
    }
  }

  // Client-side routes (and paths with no file) get the page of the request's site; API
  // paths and non-page requests keep a plain 404.
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    const underApi = path === apiPrefix || path.startsWith(`${apiPrefix}/`);
    const wantsPage = (request.headers.accept ?? "").includes("text/html");
    if ((request.method === "GET" || request.method === "HEAD") && wantsPage && !underApi) {
      const host = matchHost(request.headers.host, hosts);
      return reply.sendFile("index.html", (host && roots.get(host)) || defaultSite.root);
    }
    return reply
      .status(ERROR_CODES.not_found)
      .send(fail("not_found", `route ${request.method} ${path} not found`));
  });
};
