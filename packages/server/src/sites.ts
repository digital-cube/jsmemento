/**
 * One process serving more than one site (the examples site and the service site on SQLite,
 * where only one server process may open the file): a request belongs to a site by its `Host`
 * header. The proxy in front must pass the original one (nginx: `proxy_set_header Host $host`).
 */

const PORT_RE = /:\d+$/;

/** A configured host, lower-cased, without a trailing dot. */
export function normalizeHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/\.(?=:\d+$|$)/, "");
}

/**
 * The configured host a request's `Host` header names, or `null`. A configured host without a
 * port matches the header on any port (`service.localhost` matches `service.localhost:3000`);
 * one with a port only that port. `hosts` must be normalized (`normalizeHost`).
 */
export function matchHost(
  header: string | string[] | undefined,
  hosts: readonly string[],
): string | null {
  if (hosts.length === 0) return null;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const full = normalizeHost(raw);
  const bare = full.replace(PORT_RE, "");
  for (const host of hosts) {
    if (host === (PORT_RE.test(host) ? full : bare)) return host;
  }
  return null;
}
