import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceGroup, type ViewConfigInput, ViewConfigSchema } from "@jsudc/core";
import {
  type Collection,
  type CollectionRegistry,
  type Source,
  type SourceAddField,
  type SourceListRequest,
  type SourceMutation,
  type SourceUpdateField,
  YamlMenuSource,
} from "@jsudc/server";
import { currentTenant } from "../context.js";
import { matchHost, normalizeHost } from "../sites.js";

/** `menu.yaml` at the repository root, next to `lookups.yaml` (same depth from `src/` and `dist/`). */
export const DEFAULT_MENU_PATH = fileURLToPath(new URL("../../../../menu.yaml", import.meta.url));

/** `menu-service.yaml` next to it: the service site's sidebar (`MEMENTO_SERVICE_MENU_PATH`). */
export const DEFAULT_SERVICE_MENU_PATH = fileURLToPath(
  new URL("../../../../menu-service.yaml", import.meta.url),
);

/** The UDC collection the examples site draws its sidebar from. */
export const MENU_COLLECTION = "menu";

/** The icon of each collection's node in the `udc:collections` branch; the rest get `lucide:table`. */
export const MENU_COLLECTION_ICONS: Record<string, string> = {
  events: "lucide:database",
  cpu_load: "lucide:chart-line",
  activity: "lucide:activity",
  menu: "lucide:list-tree",
};

/** The menu as data (`/udc/menu`): a tree, and a table of the flat rows. */
export const MENU_VIEW: ViewConfigInput = {
  default_renderer: "table",
  available_renderers: ["table"],
  pagination: "infinite",
  page_size_default: 200,
  columns: [
    { field: "icon", render: "icon", width: 56, align: "center" },
    { field: "translation_key", width: 220 },
    { field: "code", width: 200 },
    { field: "url", width: 240 },
    { field: "order", align: "right", width: 80 },
    { field: "depth", align: "right", width: 80 },
    { field: "children_count", align: "right", width: 130 },
    { field: "is_dynamic", render: "bool", align: "center", width: 110 },
  ],
  search: { fields: ["translation_key", "code", "url"] },
};

export interface MenuCollectionOptions {
  /** The menu YAML (absolute). It must exist: a missing or invalid file throws here. */
  file: string;
  /** The registry the `udc:collections` branch lists, asked again on every read. */
  registry: CollectionRegistry;
  /**
   * Menus by the request's `Host` (`sites.ts`): a request whose Host is one of these keys reads
   * that file instead of `file` — the service site's sidebar when one process serves both
   * sites. Each file must exist. Default: none — `file` for every Host.
   */
  hostFiles?: Record<string, string>;
}

/**
 * The menu of the request's site: one `YamlMenuSource` per configured Host, the default one for
 * every other Host. The Host comes from the tenant context (`udcRoutes` puts it there).
 */
export class HostMenuSource implements Source {
  readonly kind = "yaml_menu" as const;
  private readonly hosts: string[];

  constructor(
    private readonly fallback: YamlMenuSource,
    private readonly byHost: ReadonlyMap<string, YamlMenuSource>,
  ) {
    this.hosts = [...byHost.keys()];
  }

  get capabilities() {
    return this.fallback.capabilities;
  }

  /** The source of the current request's Host. */
  pick(): YamlMenuSource {
    const host = matchHost(currentTenant()?.host, this.hosts);
    return (host && this.byHost.get(host)) || this.fallback;
  }

  describe() {
    return this.pick().describe();
  }
  list(req: SourceListRequest) {
    return this.pick().list(req);
  }
  read(id: string) {
    return this.pick().read(id);
  }
  mutate(op: SourceMutation) {
    return this.pick().mutate(op);
  }
  addField(req: SourceAddField) {
    return this.pick().addField(req);
  }
  updateField(req: SourceUpdateField) {
    return this.pick().updateField(req);
  }
  softDeleteField(field: string) {
    return this.pick().softDeleteField(field);
  }
  readSource() {
    return this.pick().readSource();
  }
}

/**
 * The `menu` collection: a YAML file served as flat tree rows by `@jsudc/server`'s
 * `yaml_menu` source, `dynamic`, so `children: "udc:collections"` lists the registry's
 * collections live (this one included). Not tenant data: the source never reads the tenant,
 * every key with the `read` scope sees the same menu — of its site, with `hostFiles`.
 */
export function menuCollection({
  file,
  registry,
  hostFiles = {},
}: MenuCollectionOptions): Collection {
  const yamlMenu = (path: string, displayPath: string) =>
    new YamlMenuSource({
      file: path,
      displayPath,
      dynamic: true,
      collectionIcons: MENU_COLLECTION_ICONS,
      collections: () =>
        registry
          .list()
          .map((c) => ({ name: c.name, group: sourceGroup(c.source.kind ?? "postgres_jsonb") })),
    });
  const fallback = yamlMenu(file, "menu.yaml");
  const byHost = new Map(
    Object.entries(hostFiles).map(
      ([host, path]) => [normalizeHost(host), yamlMenu(path, basename(path))] as const,
    ),
  );
  return {
    name: MENU_COLLECTION,
    label: "Menu",
    source: byHost.size > 0 ? new HostMenuSource(fallback, byHost) : fallback,
    view: ViewConfigSchema.parse(MENU_VIEW),
  };
}
