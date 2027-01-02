# Changelog

All notable changes to JSMemento. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Every `@jsmemento/*` package and the Docker image
share one version.

## [Unreleased]

## [1.6.1] - 2027-01-02

**A security release: upgrade every server from 1.1.0 to 1.6.0.** A request without an API key
or a session could reach the UDC collections (`POST /memento/udc/<action>`) by writing the path
another way. With self-service accounts on, that listed every user and every API key record.

**Upgrading from 1.6.0 needs no migration and no configuration change**, and no change to code
that embeds `@jsmemento/server`, unless it calls the two administrators' sources directly (last
entry under Security). `@jsmemento/core`, `react`, `cli` and `lookups` have no change of
their own; they share the version.

The tag `v1.6.1` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.6.1`, `:1.6`,
`:1` and `:latest` (`:1.6.0` stays the previous release), and `@jsmemento/core`, `server`,
`cli`, `react` and `lookups` 1.6.1 on npm.

### Security

- **Authentication bypass on the UDC routes of `@jsmemento/server`** (CWE-288).
  CVE: not assigned yet.
  The check in front of those routes looked for `/udc/` in the text of the URL, while the router
  decodes percent escapes before it picks the route. A path with one letter of `udc` escaped
  therefore reached the collection with no credential checked, and was not metered. The check now
  reads the route the router matched; only `GET /healthz` answers without a credential.
  - **Affected:** 1.1.0 to 1.6.0, the npm package and the Docker image, on PostgreSQL and on
    SQLite. Fixed in 1.6.1; older release lines get no fix of their own.
  - **With `MEMENTO_ACCOUNTS=true`** (off by default; the `service` container of
    `docker-compose.yaml` turns it on): every row of `admin_users` and `admin_api_keys` could be
    read, that is users' emails, names and tenants, and the keys' owners, names, prefixes, scopes,
    limits and usage. Full key values were not in the answer: memento stores only their hash.
  - **With accounts off:** the names of the collections, the schema of `events` and the other
    event collections, and the menu file when one is configured. Events themselves were not
    readable in either case: those collections refuse a request without a tenant.
  - **A host that serves its own collections** (`mementoPlugin`'s `udc` option): what they answer
    or change without a tenant context was reachable the same way, writes included. Check those
    sources.
  - **Until you can upgrade:** set `MEMENTO_ACCOUNTS=false`, which removes `admin_users` and
    `admin_api_keys`. What is listed under "accounts off" stays reachable.
  - **To see whether it was used:** look in the proxy's access log for a `POST` whose path holds
    a `%` and ends in a UDC action, such as `/memento/%75dc/list`.
  - Reported privately by **F1Security Team HLML (@HLMLSAMDO)**. Thank you.
- **`admin_users` and `admin_api_keys` refuse anyone but an administrator by themselves**, not
  only through the check in front of them. Code that calls the exported `adminUsersSource` or
  `apiKeysSource(…, true)` directly has to run it in the context of an administrator
  (`runWithTenant` with `isAdmin: true`); without one they answer `forbidden`.

### Deprecated

- **`actionOf(url)`** of `@jsmemento/server` still works and is no longer used: it reads the text
  of a URL, which is not what the router matched. In a hook of your own read
  `request.routeOptions.url`.

### Fixed

- **The client zips of the service site** (`/clients/<language>.zip`) are the ones that name this
  instance on an escaped path too; it used to get the file as built, which names the production
  service.

## [1.6.0] - 2026-12-30

**`@jsudc/*` 0.26, and the buttons' borders.** The three jsudc packages move from 0.25.0 to
0.26.0, and the outline buttons of the examples and service sites get back the light border that
1.5.0 lost. That is the whole release: memento's own code behaves as it did in 1.5.0.

**Upgrading from 1.5.0 needs no migration**: the database schema is the same on PostgreSQL and
on SQLite, and so are the collections, the rows they serve, the HTTP API and what the image
holds. Code that embeds `@jsmemento/server` with its own `CollectionRegistry` has to move its
`@jsudc/core` and `@jsudc/server` to 0.26, and its `@jsudc/react` with them where it draws those
collections in the same project; nobody else has to do anything. Code that uses
`@jsmemento/react`, `core`, `cli` or `lookups`, a producer on the HTTP API, and a deployment of
the image need nothing.

The tag `v1.6.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.6.0`, `:1.6`,
`:1` and `:latest` (`:1.5.0` and `:1.5` stay the previous release), and `@jsmemento/core`,
`server`, `cli`, `react` and `lookups` 1.6.0 on npm.

### Changed

- **`@jsudc/*` 0.26.0** (`@jsudc/core`, `@jsudc/server` and `@jsudc/react` 0.25.0 → 0.26.0,
  pinned exactly as before). One jsudc release, all of it options for `@jsudc/react`'s planner,
  which memento's sites do not draw. Memento's collections, the rows they serve and the database
  are unchanged, and no test of memento changed for the bump. What a host sees:
  - **Embedding `@jsmemento/server` (`mementoPlugin`'s `udc` option, your own
    `CollectionRegistry`):** your `@jsudc/core` and `@jsudc/server` have to be 0.26 too (their
    peer range is `^0.26.0`). Neither has a change of its own in 0.26.0: no new protocol action,
    no new view key. A `Source` and a view of yours need no change.
  - **`@jsmemento/react`, `core`, `cli` and `lookups` do not depend on jsudc**: nothing changes
    for code that uses them. A page of yours that draws memento's collections with
    `@jsudc/react` moves it on its own schedule; `describe` answers byte for byte what it did.
  - **A page of yours that draws jsudc's planner**: read "Upgrading from 0.25.0" in
    `@jsudc/react`'s changelog. `onViewChange` is now called while the Week scrolls, and a
    hand-written `PlannerHandle` or `PlannerView` (a test's mock) needs the new members.

### Fixed

- **Outline buttons on the examples and service sites have their 1.4.0 border back** (*Filter*,
  *Pause*, *Clear all filters*): light grey in light, dark grey in dark, where 1.5.0
  drew near black and near white. The bug is `@jsudc/react`'s, whose `styles.css` reads
  `--color-border-strong` without declaring it, and it is still there in 0.26.0; the two sites
  now declare the token themselves, in the stylesheet they share. Compared side by side with
  1.5.0 on the same data (tables, toolbar, search, sorting, filter builder, date picker, pager,
  dialogs, charts, both sites, light and dark), nothing else looks different. **A page of your
  own that imports `@jsudc/react/styles.css` 0.24.0 to 0.26.0 still needs the rule**, after that
  import: `:root, .dark { --color-border-strong: var(--border-strong); }`.

## [1.5.0] - 2026-12-25

**`@jsudc/*` 0.25.** The three jsudc packages move from 0.21.0 to 0.25.0, four releases in one
step, and that is the whole release: memento's own code behaves as it did in 1.4.0. The two sites
get darker borders on some buttons, a jsudc bug that a later release fixes (*Known issues*).

**Upgrading from 1.4.0 needs no migration**: the database schema is the same on PostgreSQL and
on SQLite, and so are the collections, the rows they serve, the HTTP API and what the image
holds. Code that embeds `@jsmemento/server` with its own `CollectionRegistry` has to move its
`@jsudc/core` and `@jsudc/server` to 0.25, and its `@jsudc/react` with them where it draws those
collections in the same project; nobody else has to do anything. Code that uses
`@jsmemento/react`, `core`, `cli` or `lookups`, a producer on the HTTP API, and a deployment of
the image need nothing.

The tag `v1.5.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.5.0`, `:1.5`,
`:1` and `:latest` (`:1.4.0` and `:1.4` stay the previous release), and `@jsmemento/core`,
`server`, `cli`, `react` and `lookups` 1.5.0 on npm.

### Changed

- **`@jsudc/*` 0.25.0** (`@jsudc/core`, `@jsudc/server` and `@jsudc/react` 0.21.0 → 0.25.0,
  pinned exactly as before). Four jsudc releases in one step: options for the pager, the footer,
  the toolbar, dialogs, the kanban, the planner and pinned columns, a person's own order of a
  table's columns, and design tokens for the kit. Every option is opt-in and memento sets none
  of them. Memento's collections, the rows they serve and the database are unchanged, and no
  code or test of memento changed for the bump. What a host sees:
  - **Embedding `@jsmemento/server` (`mementoPlugin`'s `udc` option, your own
    `CollectionRegistry`):** your `@jsudc/core` and `@jsudc/server` have to be 0.25 too (their
    peer range is `^0.25.0`). `@jsudc/server` itself has no change in the four releases, and
    there is no new protocol action. A `Source` and a view of yours need no change: the new view
    keys (`page_size_pages`, `column_order`, a column's `cell_color` and `pin_above`,
    `kanban_options.lanes.narrow`, `sort_indicator: user`) are optional, with no default written.
  - **`@jsmemento/react`, `core`, `cli` and `lookups` do not depend on jsudc**: nothing changes
    for code that uses them. A page of yours that draws memento's collections with
    `@jsudc/react` moves it on its own schedule; `describe` answers byte for byte what it did.
  - **The two sites look different in two places**, compared side by side with 1.4.0 on the same
    data (tables, toolbar, search, sorting, filter builder, date picker, pager, charts, both
    sites, light and dark): the borders under *Known issues*, and the pager's gap, which is an
    icon instead of the text "…". Everything else is the same to the pixel.
  - **The pager** wraps on a narrow screen instead of running off the right edge, and shows
    fewer page numbers there; the number of the page you are on takes no click any more.
  - **The markup gains attributes and classes**: `data-height` on the data view, `data-part` on
    the infinite footer and on the search icon, and many of the kit's classes now read `--udc-*`
    tokens with the former values as fallbacks. Test ids, roles and texts are unchanged except
    for the pager's gap. A snapshot of yours over a jsudc view sees it; a selector on a test id
    or a role does not.
  - Each site's script and its stylesheet are about 19 kB larger each (6 kB and 3 kB gzipped).

### Known issues

- **Outline buttons have a dark border** on the examples and service sites (*Filter*, *Pause*,
  *Clear all filters*): near black in light, near white in dark, where 1.4.0 drew light grey and
  dark grey. Nothing else about the buttons changes. It is a bug of `@jsudc/react` 0.24.0 and
  0.25.0, whose `styles.css` reads `--color-border-strong` without declaring it; the fix is
  written and comes with a later jsudc release. A page of yours that imports
  `@jsudc/react/styles.css` in those versions has it too, and gets the former border with
  `:root, .dark { --color-border-strong: var(--border-strong); }`.

## [1.4.0] - 2026-12-18

**`@jsudc/*` 0.21.** The three jsudc packages move from 0.19.0 to 0.21.0, two additive
releases in one step, and that is the whole release: memento's own code behaves as it did in
1.3.0. jsudc's new `udc.distinct` action arrives with it; memento's own collections do not
answer it yet and say so in `describe`.

**Upgrading from 1.3.0 needs no migration**: the database schema is the same on PostgreSQL and
on SQLite, and so are the collections, the rows they serve, the HTTP API and what the image
holds. Code that embeds `@jsmemento/server` with its own `CollectionRegistry` has to move its
`@jsudc/core` and `@jsudc/server` to 0.21, and, if it writes jsudc's parsed view types by hand
in TypeScript, add the keys *Changed* lists; nobody else has to do anything. Code that uses
`@jsmemento/react`, `core`, `cli` or `lookups`, a producer on the HTTP API, and a deployment
of the image need nothing. The two sites look as they did.

The tag `v1.4.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.4.0`, `:1.4`,
`:1` and `:latest` (`:1.3.0` and `:1.3` stay the previous release), and `@jsmemento/core`,
`server`, `cli`, `react` and `lookups` 1.4.0 on npm.

### Changed

- **`@jsudc/*` 0.21.0** (`@jsudc/core`, `@jsudc/server` and `@jsudc/react` 0.19.0 → 0.21.0,
  pinned exactly as before). Two jsudc releases in one step, both additive: 0.20.0 adds the
  `udc.distinct` action and options for the kanban and the planner, 0.21.0 more of those, bar
  charts that lie down, and kit components (`Sheet`, `Stepper`, `FileDropzone`). Every option
  is opt-in and memento sets none of them. Memento's collections, the rows they serve and the
  database are unchanged, and no behaviour of memento's code changed for the bump: the only
  edit is in the tests, where the one that places every jsudc action under a scope now lists
  `distinct` as a read. What a host sees:
  - **Embedding `@jsmemento/server` (`mementoPlugin`'s `udc` option, your own
    `CollectionRegistry`):** your `@jsudc/core` and `@jsudc/server` have to be 0.21 too (their
    peer range is `^0.21.0`). A `Source` of your own needs no change. TypeScript only: code of
    yours that writes one of core's *parsed* types by hand has to add what 0.21 added.
    `ChartOptions` has four more required keys (`orientation`, `sort`, `value_labels`,
    `table_toggle`), the parsed kanban options carry `buckets.show_more`, the parsed planner
    options `unplaced.sections`, `TableHeaderSettings` carries `required_markers`, and
    `lanes.hide_empty` is `boolean | "no-value"`. A view that goes through the schema's
    `parse(…)`, as memento's own do, is not affected: memento had no such code to change.
  - **`@jsmemento/react`, `core`, `cli` and `lookups` do not depend on jsudc**: nothing changes
    for code that uses them.
  - **`udc.distinct` exists, and memento's own collections do not answer it.**
    `POST /memento/udc/distinct` (the values found in one field, for a filter chip) is a new
    action, and `describe` says who answers it in `capabilities.distinct`. `events`,
    `cpu_load` and `activity`, and the service site's `api_keys`, `api_key_events`,
    `api_key_history`, `api_key_activity`, `api_key_usage`, `admin_users` and `admin_api_keys`
    are served by memento's own sources (`EventCollectionSource`, `ActivityCollectionSource`,
    `TableCollectionSource`), which have no `distinct`: they report `distinct: false` and the
    action answers `unsupported_op` ("collection events does not support distinct"). `menu`
    is jsudc's `yaml_menu` source and reports `distinct: true`, except where one process
    serves both sites (`MEMENTO_SERVICE_UI_DIR`): there memento's per-Host wrapper around it
    has no `distinct`, and it reports `false`. A collection of your own on a built-in jsudc
    source (`postgres_jsonb`, `postgres_table`, `sqlite_table`, `memory`, …) answers it; a
    `Source` of your own without a `distinct` method reports `false`, like memento's. Under
    1.3.0 the action did not exist ("unsupported action: distinct"), so nothing that worked
    stops working; `@jsudc/react`'s new `useUdcFieldValues` reads `supported: false` for
    memento's collections and sends no request. The action needs the `read` scope, like
    `list`, and a collection's credential (key, session, admin) applies to it as to every
    other action.
  - **`describe` gains keys and loses none**: `capabilities.distinct` on every collection, and
    the `chart_options` of the four collections that have a chart (`activity`, `cpu_load`,
    `api_key_activity`, `api_key_usage`) carry 0.21's four keys at their defaults
    (`orientation: "vertical"`, `sort: "none"`, `value_labels: false`, `table_toggle: false`).
    A browser bundle built with `@jsudc/react` 0.19 reads both: the 1.3.0 examples site, served
    by this server, draws its tables and charts as before.
  - **Nothing looks different on the two sites.** 0.19.0 and 0.21.0 were compared side by side
    on the same data: the tables, the toolbar, search, sorting, the filter builder and its date
    picker, the toolbar chips, the pager, the CPU monitor's chart, the activity and usage
    charts with their read-outs, both sites at 1440 px and at 390 px, in light and in dark.
    The screenshots are the same to the pixel and the read-outs word for word. Of what jsudc
    0.21.0 lists as changed, the narrow planner, touch drag on the planner and Ctrl+Home /
    Ctrl+End in `Command` are about components neither site draws; the chart read-out's new
    wording ("N rows in this category") is for a chart over categories, and memento's four
    charts are over time.
  - **The markup gains attributes, and the segmented control's classes change**: the kit's
    segmented control (the "Pages · Infinite" toggle, the renderer tabs, the language switch
    in the top bar, the filter builder's mode switch) carries `data-part="segmented"` and
    `data-part="segmented-item"`, and its classes now read `--udc-segmented-*` tokens with the
    former values as fallbacks, so it looks the same and can be themed. The chart's root gains
    `data-orientation`, `data-sort` and `data-value-labels`, the chart tab `data-view`. Test
    ids, roles and texts are unchanged. A snapshot of yours over a jsudc view sees the new
    attributes and class names; a selector on a test id or a role does not care.
  - **The stylesheet and the dictionaries grow, nothing in them changes**: seventeen new
    strings (the chart as a table, a file drop zone, the kanban's "Show fewer", a count with
    the unfiltered total, a columns reset), in en, sr, de and it; none of the existing ones
    changed or went away. Each site's script is about 26 kB larger (7 kB gzipped) and its
    stylesheet 18 kB (3 kB gzipped).

## [1.3.0] - 2026-12-16

**`@jsudc/*` 0.19, and a server that outlives a lost PostgreSQL connection.** The three jsudc
packages move from 0.16.0 to 0.19.0; a connection PostgreSQL closes under the pool no longer
ends the server or a long-running `memento` command, and `connect(url, { onError })` is the new
way to hear of one; the arm64 half of the image is cross-built instead of emulated. The rest is
about the release workflow and the two production deploy scripts.

**Upgrading from 1.2.0 needs no migration**: the database schema is the same on PostgreSQL and
on SQLite, and so are the collections, their wire format, the HTTP API and what the image
holds. Code that embeds `@jsmemento/server` with its own `CollectionRegistry` has to move its
`@jsudc/core` and `@jsudc/server` to 0.19, as *Changed* lists; nobody else has to do anything.
On the two sites one thing looks different: where the "Nothing matches" panel of an empty
table sits.

The tag `v1.3.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.3.0`, `:1.3`,
`:1` and `:latest` (`:1.2.0` and `:1.2` stay the previous release), and `@jsmemento/core`,
`server`, `cli`, `react` and `lookups` 1.3.0 on npm.

### Added

- **`connect(url, { onError })` in `@jsmemento/server`**: `onError(error)` is called for a
  PostgreSQL connection the pool lost (PostgreSQL restarted, a backend was terminated, the
  network dropped), at most once per connection. It is for your log: the pool has already
  dropped the connection and opens another when it needs one, and without `onError` the loss
  is silent. It must not throw. The options of `connect` are now the exported type
  `ConnectOptions` (`max`, as before, and `onError`); SQLite has no connection to lose and
  ignores both. The fix this belongs to is under *Fixed*.

### Changed

- **`@jsudc/*` 0.19.0** (`@jsudc/core`, `@jsudc/server` and `@jsudc/react` 0.16.0 → 0.19.0,
  pinned exactly as before). Three jsudc releases in one step. 0.17.0 and 0.18.0 are about two
  renderers memento does not use, the planner and the kanban: memento's collections list
  `table` and `chart` only and the two sites register those two. 0.19.0 is about the table and
  its toolbar, which both sites draw, and every option it adds is opt-in: memento sets none of
  them. Memento's collections, their wire format and the database are unchanged, no source or
  test of memento changed for the bump, and `@jsudc/server` has no code change in any of the
  three releases. What a host sees:
  - **Embedding (`mementoPlugin`'s `udc` option, your own `CollectionRegistry`):** your
    `@jsudc/core` and `@jsudc/server` have to be 0.19 too (their peer range is `^0.19.0`).
    Nothing else changes there: the imports are the ones 1.2.0 describes.
  - **One thing looks different on the two sites: a table with no rows.** The "Nothing
    matches" panel is now a row inside the table, under its header, and no longer a block below
    the `<table>` (0.19, `data-testid="table-empty-row"` around the unchanged
    `data-testid="table-empty"`). Unscrolled it sits where it sat. In a table wider than its
    frame (the examples site's `events`), scrolling sideways used to carry the panel away with
    the columns; it now stays centred under the header. The service site's own tables (keys,
    users) draw their own empty line and are as they were, as is the chart's empty state.
  - **Everything else the two sites draw is unchanged**: the table, the toolbar, the search
    box (still named "Search", debounced 300 ms), a header click (ascending, descending, none),
    the resize handles, the filter builder and its date picker, the toolbar chips, the pager
    and the chart, in light and in dark, with the same strings in English and in Serbian.
  - **The markup gains attributes, and loses none** (0.19): `data-part` on the toolbar and its
    groups (`toolbar`, `toolbar-search`, `toolbar-filters`, `toolbar-info`), on the table's
    root (`table`, which also carries `--udc-table-row-height`, here `40px`), on its scroller
    (`table-scroll`) and on the empty row (`empty-row`); `data-layout="fixed"` on the `<table>`
    and `data-col-id` on every `<th>`. Classes, test ids and texts are unchanged. A snapshot of
    yours over a jsudc table sees the new attributes; a selector on a test id or a role does not
    care.
  - **The stylesheet and the dictionaries grow, nothing in them changes**: planner and kanban
    rules and strings (0.17, 0.18), and four strings for a columns menu memento does not switch
    on (`APP.COLUMNS_MENU`, `COLUMNS_MENU_TITLE`, `COLUMNS_SHOW_ALL`, `COLUMNS_NOT_HIDEABLE`;
    0.19), in en, sr, de and it. The search box takes its accessible name from
    `TBL_<COLLECTION>.SEARCH_LABEL` when your messages have that key (0.19); memento's have
    none, so it stays `APP.SEARCH`. Each site's script is about 13 kB larger (4 kB gzipped).
  - **If you parse view blocks of your own with `@jsudc/core`** (available, not used here): a
    parsed `planner_options.unplaced` now always carries `side: "end"` (0.17), and a
    `planner_options.unplaced.side` other than `start` or `end` stops `@jsudc/server`'s
    registry at startup, naming the `view.yaml`; a parsed `kanban_options.buckets` always
    carries `show_color_dot: true` (0.18). `kanban_options.board.buckets_foldable` is in the
    parsed block only when the view sets it. A test of yours that `toEqual`s such a block sees
    the new keys. 0.19's keys (`search.debounce_ms`, `column_visibility`, `sort_cycle`,
    `column_resize.layout`, a column's `hideable`, `hidden_by_default`, `max_width` and
    `row_height`) are in a parsed view only when it sets them; a view that sets none of all
    these loads and draws as before.
  - **If you build on `@jsudc/react` yourself**, its own changelog has the three releases in
    full. Without a new option: a planner whose unplaced column lists undated items counts them
    in the toolbar (0.17); a kanban with `buckets_editable: false` and `buckets_sortable: true`
    gets a column menu with Move left / Move right, its Delete entry always labelled "Delete
    bucket" (0.18); the table's empty state is the row described above (0.19). The headless
    model's `onCount` is `onRendererCount` now, with `onCount` kept as a deprecated alias
    (0.19; memento does not use the headless model). `PlannerCardContext` has one more field,
    `day`, the UI kit's `DropdownMenuItem` takes an optional `title` and its checkbox an
    optional `disabled`, and the kit's `Popover` is a thin wrapper around Radix's with the same
    props (a UI kit of your own compiles as before; memento's sites pass none of these).
  - No new dependency and no new peer; `pnpm install` reports no peer problem.
    `pnpm-workspace.yaml`'s `minimumReleaseAgeExclude` names the three new versions (0.19.0
    reached npm on 2026-12-16, inside pnpm's release-age gate).
- **`deploy/examples/prod.sh` deploys `v1.3.0` by default** (`DEFAULT_REF`, moved with the
  release's version bump); `--ref v1.2.0` is the rollback. Production of the examples and
  service sites moves only when somebody runs the script.

### Fixed

- **The release workflow no longer fails a release that was published.** The `npm` job's last
  step gave each package its own 60 seconds, one after another; 1.2.0's five packages were
  staged by npm and approved by hand while it ran, two of them seconds after their turn had
  passed, and the job ended red with everything installable. The check is now
  `tools/release/npm-check.mjs`: it asks the registry document and the tarball of every public
  package, all of them every 10 seconds, for at most 10 minutes in total, and still fails the
  job for a version that is staged or missing when that time is up. A package that is there at
  the first look is reported without a wait whatever the clock did in between: when a
  millisecond passed between the start and that look, its line ended in "(after 0.0 s)", which
  failed the check's own test in CI once (2026-12-16, on a commit that did not touch it).
- **The "trusted publishing did not work" warning names the packages and the reason.**
  `tools/release/oidc-skips.mjs` reads pnpm's `Skipped OIDC` lines from the publish step, also
  when the publish failed, and raises one warning per reason with the packages it is about.
  Both scripts are tested offline (`pnpm test:tools`, part of CI).
- **`deploy/website/prod.sh` and `deploy/examples/prod.sh` can install Node 26, and leave the
  VM's default Node alone.** On a VM without Node 26 both died before the build with
  `timeout: failed to execute process` (exit 127): the step was `timeout 600 nvm install 26`,
  and nvm is a shell function, which `timeout` cannot run. Installed by hand on 2026-12-12,
  `nvm install 26` then moved the default Node of `digitalcube-production-websites` from 24 to
  26 for every new shell: it rewrites `~/.nvm/alias/lts/*` from nodejs.org, and the default
  there is `lts/*`. The scripts now run the VM's nvm in a bash of its own under the same 10
  minutes, with `<site>/nvm` as its `NVM_DIR`: Node 26 lands there, `node/` links to it, and
  `~/.nvm` is only read. A Node 26 already under `~/.nvm` is still the one picked. An nvm with
  no `versions/` directory yet no longer ends the script without a word. Tested for real in a
  throwaway `HOME` (`pnpm test:deploy`, needs the network; not part of CI).
- **A PostgreSQL connection lost under the pool no longer takes the process down.** PostgreSQL
  restarting, a failover, a backend terminated by an administrator (`57P01`) or a network drop
  reaches node-postgres as an `error` event, and the pool `connect()` opens had no listener for
  it: the server, and every long-running `memento` command, died of an uncaught exception
  over one connection — an idle one, or one held by a transaction or by the migration lock
  (the pool takes its own listener off a client it hands out). Both have a listener now. The
  pool drops the connection, the request that was using it answers `500`, and the next query
  opens a new one; nothing is retried. The new `connect(url, { onError })` (*Added*) hears of
  each lost connection once: the server logs it as a warning (`postgres connection error`),
  the CLI and code that passes no `onError` stay silent. SQLite has no connection to lose.
- **The arm64 image is cross-built: the release no longer runs Node under QEMU.** The
  `Dockerfile`'s build stage ran on the target platform, so on GitHub's amd64 runners the arm64
  half of every image build executed `pnpm install`, turbo, Vite and tsc under emulation. Since
  Node 26 that died now and then with `qemu: uncaught target signal 4 (Illegal instruction)`
  (one of the four builds of 2026-12-12), and on a tag a failed image job holds back the GitHub
  release and the npm packages until somebody re-runs it. The stages that run a command are now
  on the build platform and run once for both architectures; a `bundle` stage installs the
  production trees for the target (`pnpm deploy --prod --os=linux --cpu=<x64|arm64>
  --libc=glibc`), `docker/check-native.mjs` fails the build unless every `*.node` file in them
  (`@node-rs/argon2`'s binding, the only one) is an ELF for that CPU and for glibc, and the
  runtime stage is `COPY` only. `release.yml` sets up no emulator any more, so a step that would
  execute on arm64 fails instead of being emulated, and CI's image job cross-builds
  `linux/arm64` as well. The image holds the same files, environment and entrypoints as
  before, and `docker build` / `podman build` for the machine's own platform work as they did;
  Docker's legacy builder (`DOCKER_BUILDKIT=0`) cannot build it, it does not set
  `BUILDPLATFORM`.

## [1.2.0] - 2026-12-12

**`@jsudc/*` 0.16 and Node 26 LTS**, with what was built since 1.1.0: a dark theme for the
examples site and the service site, both sites from one process (for SQLite), and the
production deployments of the three sites with a daily backup of the database.

**Upgrading from 1.1.0 needs no migration**: the database schema is the same on PostgreSQL and
on SQLite, and so are the collections and their wire format. The image runs Node 26 instead of
Node 24; the packages still ask for Node 24 or newer. Code that embeds `@jsmemento/server`
with its own `CollectionRegistry` has to move its `@jsudc/core` and `@jsudc/server` to 0.16,
as *Changed* lists, and `POST /keys` now refuses a user whose address is not verified
(*Fixed*).

The tag `v1.2.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.2.0`, `:1.2`,
`:1` and `:latest` (`:1.1.0` and `:1.1` stay the previous release), and `@jsmemento/core`,
`server`, `cli`, `react` and `lookups` 1.2.0 on npm.

### Added

- **A dark theme for the examples site and the service site**: a light / dark switch in the
  header next to EN / SR (`ThemeSwitch` of `@jsmemento/ui-shell`, `@jsudc/react`'s
  `ThemeProvider` / `useTheme()`, kept in localStorage `udc-theme`, `html.dark` set before the
  first paint). `@jsmemento/ui-shell`'s `shell.css` has a `.dark` block for its `--cm-*` tokens
  plus `--cm-on-accent`, `--cm-shadow`, `--cm-sunken`; the service site's source files are
  highlighted with `github-dark` too. `@jsmemento/react`'s `styles.css` gets two tokens for what
  was a literal white, `--memento-field` (inputs, chat bubbles) and `--memento-on-ink` (button
  text), both `#fff` by default, so a dark theme can set them.
- **The examples site and the service site from one process** (for SQLite, where only one
  server process may open the file): `MEMENTO_SERVICE_UI_DIR` serves the service site to the
  requests whose `Host` is `MEMENTO_SERVICE_HOST` (default: the host of `MEMENTO_SERVICE_URL`),
  every other host still the examples site (`MEMENTO_UI_DIR`); the `menu` collection answers
  each host with its own file (`MEMENTO_SERVICE_MENU_PATH`, the image's
  `/app/config/menu-service.yaml`). Static files and pages are pinned to their site, the API is
  the same on both. All optional: the one-site setup is unchanged
  ([SQLITE.md § Both sites from one process](docs/SQLITE.md#both-sites-from-one-process)).

- **Production of the examples and service sites**: `https://examples.memento-service.org` and
  `https://service.memento-service.org` run release 1.1.0 natively on
  `digitalcube-production-websites` — `deploy/examples/prod.sh` (one script for both: a release
  tag in `src/`, the deploy files from `main` in `ops/`, `--install`, `--ref` for an upgrade or a
  rollback, `--import-env`), the systemd user units `memento-prod`, `memento-service-prod`,
  `memento-prod-cpu-monitor`, `memento-prod-simulator` and the daily
  `memento-prod-retention.timer`, and the vhosts `deploy/examples/nginx/*.memento-service.org.conf`
  ([DEPLOYMENT.md "Production"](docs/DEPLOYMENT.md#production)). The pushers run at 5 s / 10 s
  instead of stage's 1 s / 3 s, so production's database grows by ~20 MB a day, not ~90 MB.
- **Daily backup of production's database**: `memento-prod-backup.timer` (02:30 UTC) runs
  `deploy/examples/backup.sh` — `pg_dump -Fc memento` into
  `~/sites/examples.memento-service.org/backups/memento-<date>.dump` (mode 600), kept only when
  `pg_restore --list` reads it, 7 daily + 4 weekly dumps; installed by `prod.sh --install`, and
  every deploy reports the newest dump. The restore is in
  [DEPLOYMENT.md "Production"](docs/DEPLOYMENT.md#production-backup). The dumps stay on the VM.
- **Production of the website**: `https://memento-service.org` serves `apps/website` at release
  1.1.0 from `digitalcube-production-websites`, and `https://www.memento-service.org` answers a
  301 to it — `deploy/website/prod.sh` (the newest release tag in `src/` by default, `--ref` for a
  pinned build or a rollback, the script and the vhost from `main` in `ops/`, build-and-swap,
  three releases kept, `--install`) and the vhost `deploy/website/nginx/memento-service.org.conf`
  ([DEPLOYMENT.md "The website"](docs/DEPLOYMENT.md#production-memento-serviceorg)).

### Changed

- **Built, tested and run on Node 26 LTS** instead of Node 24: the Docker image
  (`ARG NODE_VERSION=26`, base `node:26-bookworm-slim`), CI and the release workflow, and the
  native deploys (`deploy/examples/prod.sh` and `deploy/website/prod.sh` link the newest
  `~/.nvm/versions/node/v26.*` and run `nvm install 26` when there is none, at the next deploy;
  `deploy/website/stage.sh` defaults to the nvm Node 26). `@types/node` is `^26`. Node 25 and
  later ship **without corepack**, so the image's build stage installs it from npm
  (`ARG COREPACK_VERSION`), and the two `prod.sh` do the same for the nvm Node they pick when it
  has none. **What a package needs is unchanged**: `engines.node` stays `>=24` for
  `@jsmemento/server`, `@jsmemento/cli` and `@jsmemento/lookups`, and the client programs in
  `clients/` still promise Node 22 or newer.
- **`@jsudc/*` 0.16.0** (`@jsudc/core` 0.3.0 → 0.16.0, `@jsudc/server` 0.3.0 → 0.16.0,
  `@jsudc/react` 0.3.1 → 0.16.0, pinned exactly as before; the three share one version line
  since 0.10). memento's collections, their wire format and the database are unchanged:
  `@jsudc/server`'s own migrations are the same three files as in 0.3.0, and memento never ran
  them (it has no `postgres_jsonb` collection). What a host sees:
  - **Embedding (`mementoPlugin`'s `udc` option, your own `CollectionRegistry`):** your
    `@jsudc/core` and `@jsudc/server` have to be 0.16 too (their peer range is `^0.16.0`), and
    since `@jsudc/server` 0.7 everything that needs PostgreSQL (`connect`, `ensureUdcSchema`,
    `PostgresJsonbSource`, `PostgresTableSource`, `seedCollection`, a `makeSource` that makes
    the Postgres kinds, …) is imported from `@jsudc/server/postgres`, not from the root entry.
    memento's own code needed no change there: it imports only `CollectionRegistry`,
    `createDispatcher`, `udcPlugin`, `YamlMenuSource` and types.
  - **`mutate_many` needs the `write` scope.** The bulk mutation jsudc added in 0.5 is a write
    for `POST /memento/udc/mutate_many`, like `mutate`: a `read` key and a signed-in reader of
    `menu` get `forbidden`, a `write` key `unsupported_op` (every collection is read-only). A
    test places every action of `@jsudc/core`'s `ACTION_NAMES` as a read or a write, so an
    action a later jsudc adds fails there instead of being served to a `read` key.
  - **The header still offers EN and SR.** `@jsudc/react` has German and Italian dictionaries
    since 0.12 and would offer them; the two sites pass `locales={SITE_LOCALES}`
    (`@jsmemento/ui-shell`) to `UdcI18nProvider`, and a stored locale the sites do not have
    opens in English.
  - **`<html lang>` is the full tag**, `en-US` and `sr-Latn-RS` instead of `en` and `sr`
    (`@jsudc/react` 0.12: a bare `sr` reads as Cyrillic).
  - **Every column of a jsudc table has a resize handle** (0.16): 8 px on the right edge of
    the header (`data-testid="col-resize-<field>"`, `role="separator"`, "Resize column …"),
    invisible until hovered or focused. Drag it, or focus it and press Left / Right / Home /
    End; a double click or Enter drops the dragged width. The width is kept in the browser per
    collection (localStorage `udc:table:widths:<collection>`), and the handle is one more tab
    stop per header. On the examples site: the `/udc/<collection>` pages, the CPU monitor and
    the Activity chart's Table tab; on the service site: the Table tab of a key's Activity and
    Usage. The service site's own tables (keys, users) have none. Neither site switches it off
    (`column_resize: false` in a view, `columnResize={false}` on `UdcDataView`, would).
  - **The table header reads CSS tokens** (`--udc-table-header-height`, `-bg`, `-weight`,
    `-line`, `-shadow`, `--udc-table-cell-px`, …), each with the old value as its fallback: the
    same pixels in both themes (36 px, weight 500, `--muted`, a 1 px line). The class names
    changed: header cells no longer carry `udc:h-9`, `udc:bg-muted`, `udc:font-medium`,
    `udc:border-b`, header labels and body cells no longer `udc:px-3`. A stylesheet or a test
    of yours that selects them has to follow; memento's select none.
  - **A date in the filter builder is jsudc's `DatePicker`**, not the browser's
    `<input type="date">` (`fb-value-N` is a button that opens a calendar; `between` is one
    `DateRangePicker`, there is no `fb-value2-N` for a date). It shows the UI locale's medium
    date (`Dec 10, 2026`) instead of the browser's own format and writes the same ISO value.
  - **Kanban tags and the `planner` renderer** (available, not used here): a kanban card whose
    `tags_field` is a scalar draws it as one tag, a lookup `tags_field` draws labels instead
    of keys, and `planner` is a renderer name (`@jsudc/react/planner`, `view.planner_options`;
    `RENDERERS` of `@jsudc/react/all` holds eight). memento's collections list `table` and
    `chart` only, and the two sites register those two. If you parse view blocks of your own
    with `@jsudc/core`, a parsed `kanban_options` now carries `card.tags_color`,
    `buckets.count_style`, `buckets.name_overflow` and `lanes.count_label`, and a parsed
    `planner_options` carries `unplaced`.
  - No new dependency: the peers 0.16 adds (`leaflet`, `@dnd-kit/*`, `better-sqlite3`,
    `@fastify/swagger`, `@fastify/swagger-ui`, `fastify-type-provider-zod`) are optional and
    belong to renderers and sources memento does not use (map, kanban, `sqlite_table`, the
    OpenAPI page); the required ones were already satisfied. `pnpm install` reports no peer
    problem. `pnpm-workspace.yaml`'s `minimumReleaseAgeExclude` names the three new versions.
- The website's `EXAMPLE_URL` and `SERVICE_URL` default to production,
  `https://examples.memento-service.org` and `https://service.memento-service.org`;
  `deploy/website/stage.sh` keeps passing stage's.
- **npm releases through Trusted Publishing (OIDC).** The `npm` job of
  `.github/workflows/release.yml` publishes `@jsmemento/*` with the workflow's OIDC identity
  instead of the `NPM_TOKEN` secret, which npm revokes in January 2027. The token stays as a
  fallback until the first release through OIDC has succeeded, with a warning when it is used.
  Packages get a provenance statement again: pnpm 11 ignores `NPM_CONFIG_PROVENANCE`, so 1.1.0
  went out without one, and the job now passes `--provenance`. A new last step checks the
  registry for every package at the release's version, because 1.1.0's job was green while npm
  had only staged the packages.
- **`deploy/examples/prod.sh` deploys `v1.2.0` by default** (`DEFAULT_REF`, moved with the
  release's version bump); `--ref v1.1.0` is the rollback.

### Fixed

- **`POST /keys` answers `403 forbidden` while the signed-in user's address is unverified**
  ("verify your address first"; no key, no event). Only the service site's Keys page hid
  "New API key" until then, and the route made a working key for any registered session. Keys
  that such users already hold stay valid ([API.md](docs/API.md)).
- **The client programs and the website's quick start name production, not stage**: the eight
  programs of `clients/` default `MEMENTO_URL` to `https://service.memento-service.org/memento`
  and send you to its `/keys`. The server answers the service site's `/clients/<lang>.zip` with
  its own `MEMENTO_SERVICE_URL` in place of that origin (`localizeZip` in
  `@jsmemento/server`), and the `/clients` page shows the site's origin, so stage's zips name
  stage and production's name production. On the website, the client snippets and programs
  (`?raw` imports of `snippets/` and `clients/`) show the build's `SERVICE_URL`, the prose links
  it, and `scripts/check-hosts.mjs`, the last step of `build`, fails a build whose `SERVICE_URL`
  is not stage's when a page still names a stage service host. The README, `.env.example`,
  `docker-compose.yaml`, `menu-service.yaml` and the service site's package description name
  production too.

## [1.1.0] - 2026-11-17

**SQLite as a database option**, and everything built since the untagged 1.0.0 baseline:
self-service accounts and API keys with daily limits, the service site, client programs in
eight languages, the website, UDC collections on `@jsudc/*` 0.3. A small installation on one
host runs memento on a single SQLite file (`DATABASE_URL=file:<path>`), with no database
service and no Redis; PostgreSQL stays the default.

**The first tagged release**, and the first under the npm scope `@jsmemento/*`: the tag
`v1.1.0` publishes the image `ghcr.io/digital-cube/jsmemento` as `:1.1.0`, `:1.1`, `:1` and
`:latest`, and `@jsmemento/core`, `server`, `cli`, `react` and `lookups` 1.1.0 on npm.
`[1.0.0]` below is the baseline of 2026-10-31, which was never tagged or published.

Code that embeds `@jsmemento/server`, probes the health check or reads the error codes has to
change, as *Breaking for code that embeds the server* lists. The version is still minor
because no package was ever published under `@memento/*` or `@jsmemento/*` and no release was
ever tagged, so nobody can depend on the old names or the old behaviour.

### Breaking for code that embeds the server

Against 1.0.0, the untagged baseline:

- **The package names.** The npm packages are `@jsmemento/core`, `server`, `cli`, `react` and
  `lookups`, no longer in the `@memento` scope, which on npm belongs to someone else: change
  the dependency names and imports. The `memento` command, the image, the `MEMENTO_*`
  variables and the `/memento` prefix stay as they are.
- **`DatabaseHandle`** carries `dialect` (the new `Dialect` type) instead of `pool`
  (node-postgres' `pg.Pool`).
- **`Database`** is drizzle's query builder without a driver in its type,
  `PgDatabase<PgQueryResultHKT, typeof schema>` instead of `NodePgDatabase<typeof schema>`, so
  it has no `$client`. Code that reached for `handle.pool` or `db.$client` uses `handle.db`
  for queries and `handle.close()` on shutdown.
- **`connect(url)`** picks the database from the URL's scheme: `postgres://` /
  `postgresql://`, or SQLite for `file:<path>`, `file:///abs/path` and `:memory:`. Any other
  URL throws an error naming only the scheme (before, every URL went to node-postgres). One
  process speaks one dialect: a `connect` to the other database while a handle is open throws.
- **`schema`** is the tables of the connected database (PostgreSQL until `connect` opens a
  SQLite file, which swaps in twins with the same row types). Read a table when a query is
  built, not into a module-level constant. The PostgreSQL tables live in
  `db/schema-postgres.ts`.
- **`runMigrations(db)`** applies the migration set of the process's database:
  `MIGRATIONS_FOLDER` (`drizzle/`) for PostgreSQL, the new `SQLITE_MIGRATIONS_FOLDER`
  (`drizzle-sqlite/`) for SQLite. On PostgreSQL it runs under an advisory lock.
- **Ids** of new rows are generated by the application as UUID v7 (`uuidv7()`), no longer by
  the database's `gen_random_uuid()`, which stays the column default (no migration).
- **The health check** moved from `GET <prefix>/health` to `GET <prefix>/api/health`
  (default `/memento/api/health`). The image's `memento-healthcheck` follows it; external
  monitors and load-balancer probes have to be pointed at the new path.
- **Error codes:** a framework `415` (unsupported content type) answers with the code
  `unsupported_media_type` instead of `bad_request`, and a `429` with `rate_limited`.
- **Text sorts** (`listTemplates`, `listTenants`, the retention sweep, every UDC sort on a text
  field) are in Unicode code-point order on every database: `USER_LOGIN` before `_generic`,
  upper case before lower case (see *Fixed*).

Against the image of `main` between 1.0.0 and this release (`:main`, `:edge`), for code that
used what was added there:

- **A boolean UDC field** (`is_admin`, `verified`, `disabled`, …) filters on `true` / `false`
  (a JSON boolean or the string) and refuses anything else with `validation_error`. Before,
  the value went to PostgreSQL as a string and its cast decided (`t`, `1` and `yes` passed).
  The rows answer a JSON boolean on both databases.
- **The UDC field maps** `EVENTS_FIELDS`, `CPU_LOAD_FIELDS` and `API_KEY_EVENT_FIELD` read
  their columns when a query is built (the tables of the connected database), and
  `FieldKind` gains `"bool"`. `isoOf` takes epoch milliseconds too.
- **`@jsudc/*` 0.3:** an application that builds or extends the UDC registry itself (the `udc`
  option, `MementoRegistry`, `eventCollections`, `EventCollectionSource`) with its own
  `@jsudc/core` / `@jsudc/server` has to be on 0.3 too. The registry, its sources and their
  schemas are `@jsudc` 0.3 types, and 0.3 stops the start when a `lookup` field or `row_link`
  names a collection nobody serves. `@jsmemento/react` does not depend on `@jsudc/*`, and no
  `@jsmemento/*` package has `@jsudc/*` as a peer dependency.
- **Metering:** a key of a tenant with an account member is metered and held to its daily
  limit on every server process, not only on one with `MEMENTO_ACCOUNTS` (see *Fixed*). An
  embedding application without accounts now answers `429 quota_exceeded` for such a key past
  its limit.

### Added

- **`memento --version`** (also `-V`, `@jsmemento/cli`) prints the package's version, read from
  its `package.json`; in the image, `docker run --rm ghcr.io/digital-cube/jsmemento:1.1.0
  memento --version` prints `1.1.0`.

- **The website says how fresh it is.** The footer of every page (the home page beside
  "MIT licence.", the docs under Starlight's footer) shows the version, the date of its release
  tag (the `CHANGELOG.md` heading while there is no tag), when the site was built (UTC) and the
  commit; the Packages list and table show when each package's newest version went to npm, and
  that version when it is not the repository's (*not on npm yet* while a package has never been
  published); beside the image, the release tag's date. Read once per build
  (`apps/website/src/build-info.mjs`); the registry never fails the build, and `SITE_NPM=off`
  builds without asking it ([apps/website/README.md](apps/website/README.md#build-info-the-footer-line-and-on-npm)).
  `deploy/website/stage.sh` fetches the tags and rebuilds when a release tag lands on a built
  commit.
- **SQLite as a database option** for installations that must not depend on a database
  service (the first user: a customer's local machine with neither PostgreSQL nor Redis):
  `DATABASE_URL=file:<path>` (or `file:///abs/path`, `:memory:` for tests) instead of
  `postgresql://…`. PostgreSQL stays the default. On SQLite everything works — events,
  queries, rendering, chats, UDC collections with the same answers, the `/ws` stream, accounts,
  quotas, usage, retention, the CLI — with one limit: **one server process on one host** per
  file, so that process serves either the examples site or the service site, not both. Redis
  is optional there as on PostgreSQL and not needed at all: without it the stream runs on the
  in-process bus, the quota counter reads the usage table and the rate limits live in memory;
  with it, still one server process. The guide, from an empty directory to a running server
  (which database fits, the quick start, the image and a Compose file without `postgres` and
  `redis`, embedding, accounts, the CLI next to the server, backups and the limits), is
  [docs/SQLITE.md](docs/SQLITE.md); the README and `docs/DEPLOYMENT.md` link to it.
  - The driver is Node's built-in `node:sqlite` under drizzle's `sqlite-proxy`, no native
    dependency. One writer connection behind an in-process FIFO gate (every transaction
    `BEGIN IMMEDIATE`, a nested one a savepoint), a read-only second connection for reads, WAL,
    `foreign_keys = ON`; another process holding the write lock (a `memento` CLI command next to
    the server) is waited for on a timer, up to 10 s, without stopping the server.
  - Its own migration set, `packages/server/drizzle-sqlite/` (with the event immutability
    triggers), shipped in the package next to `drizzle/`; `pnpm db:generate` writes both, the
    server at start and `memento migrate` apply the set of the URL's database.
  - `DATABASE_URL` / `TEST_DATABASE_URL` accept `file:<path>`, `file:///abs/path` and
    `:memory:`. The tables of `db/schema.ts` are those of the connected database
    (`db/schema-postgres.ts` or `db/schema-sqlite.ts`, the same row types, checked at compile
    time); a process speaks one dialect. New exports: `dialectOf`, `describeDatabase`,
    `SQLITE_MIGRATIONS_FOLDER`.
  - The server and CLI suites run on both databases (vitest projects, `MEMENTO_TEST_DIALECT`,
    `test:pg` / `test:sqlite`); `test/parity.test.ts` pins what both must answer alike.

- **The website** (`apps/website`, `@jsmemento/website`, [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#the-website)):
  Astro + Starlight with memento's own identity (ink and bone, the red thread, Bodoni Moda),
  dark and light, Pagefind search, a home hero (one `USER_LOGIN` and its EN / SR sentence),
  the sidebar Get started / Concepts / Reference / Examples / Clients / Packages (an index each
  for now) and its own 404. `SITE_URL`, `EXAMPLE_URL`, `SERVICE_URL` at build time;
  `starlight-links-validator` fails the build on a broken internal link (CI job *Website
  build*). Served at `stage.memento-service.org` by `deploy/website/stage.sh`
  (build-and-swap, nginx vhost in `deploy/website/nginx/`). Not part of the image.
  The home page below the hero: one event read back every way (entity history, en / sr,
  Filter DSL, a `/ws` frame), the eight examples as real screenshots, the API, four quick
  starts and the packages; **Get started** with Docker, a client and embedded in Node. Its code
  is repository files imported raw (`apps/website/snippets/`, `clients/`): requests and answers
  recorded by `npm run capture`, screenshots by `npm run shots`, the snippets compiled by
  `check:snippets` in `typecheck`.
  The rest of the sidebar: **Concepts** (events and instances, tenants and keys, rendering,
  streaming, chats, UDC collections, accounts and retention, deployment modes), **Reference**
  generated from `docs/` by `npm run gen` (the HTTP API, the Filter DSL, streaming, chats, the
  CLI, the environment variables; not in git, each page naming its file and commit),
  **Examples** (the examples site, one page per example with its screenshot, the service site),
  **Clients** (`clients/` rendered at build time: the READMEs and the programs' sources, a page
  per language) and **Packages** (versions from the workspace, the image tags, which ones you
  install, the changelog generated from this file).

- **The `/clients` page of the service site** (`apps/service`, [docs/CLIENTS.md](docs/CLIENTS.md#the-clients-page-of-the-service-site)):
  public, a tab per language at `/clients/<lang>` (remembered in localStorage), the two
  environment lines with this origin and a `mk_…` placeholder (Copy; the hint links to `/keys`),
  the README's install / variables / run, the source with line numbers, Copy and the manifest as
  a second tab, and **Download `<lang>.zip`**. Built by `vite-plugin-clients.ts` from
  `clients/` at build time: `virtual:clients` (shiki-highlighted HTML, no grammars in the
  browser) and `dist/clients/<lang>.zip` (fflate; without `node_modules`, `target`, `build`).
  Logged out, the header links to it. No key is ever embedded.

- **Client programs** (`clients/<lang>`, [docs/CLIENTS.md](docs/CLIENTS.md)): one complete
  program each in JavaScript, TypeScript, Python, PHP, Java, Rust, Go and C++ — push a
  `USER_LOGIN` event, query the last ten of `user/<you>`, tail the stream for 10 s (not in PHP
  and C++) — with `MEMENTO_API_KEY` / `MEMENTO_URL` from the environment, exit 2 without a key
  and 1 on an HTTP error, and a README each; the service site serves them for download.
  `clients/check.sh` runs one against a local server, and the `Client programs` workflow
  (`.github/workflows/clients.yml`) runs all eight on every change.

- **API keys users manage** (`@jsmemento/server`, `MEMENTO_ACCOUNTS`): session routes
  `POST /keys` (`{name, scopes: read|write, expires_at?, daily_limit?}` → the plaintext once;
  `409 limit_reached` past `max_keys`), `PATCH /keys/:id` (name, `daily_limit`),
  `POST /keys/:id/disable|enable` (pause / resume), `DELETE /keys/:id` (soft delete). Disabled
  and deleted keys fail auth like revoked ones; `revoke-key` (CLI) unchanged. Admin routes
  `POST /admin/users/:id/disable|enable` (disabling deletes the user's sessions) and
  `POST /admin/keys/:id/disable|enable`.
- **Lifecycle events**: `APIKEY_CREATED`, `APIKEY_DISABLED`, `APIKEY_ENABLED`,
  `APIKEY_DELETED`, `APIKEY_LIMIT_CHANGED` (instance type `api_key`, instance id the prefix,
  actor the user's email) in `lookups.yaml`, `translations.csv` and EN + SR templates.
- **`api_key_id` on events**: every event stored with a key records it (`EventSchema` gains an
  optional `api_key_id`); the `events` UDC collection gains `api_key` (the prefix, filterable).
- **Daily limits** per key (`daily_limit ?? MEMENTO_DEFAULT_DAILY_LIMIT` events per UTC day):
  `429 quota_exceeded` with `{limit, used, resets_at}`, `quota_warning` (80 %) and
  `quota_exceeded` mails once a day each (EN + SR, via the mailer); counters in Redis
  (`memento:quota:<key>:<day>`) or summed from the usage table.
- **Usage meter** (`UsageMeter`): requests, bytes in, events written, rows read and stream
  seconds per key and hour, flushed to `memento_apikey_usage` every 5 s and on close.
- **Self-service UDC collections**: `api_keys`, `api_key_events`, `api_key_activity`,
  `api_key_usage` (session) and `admin_users`, `admin_api_keys` (admin), on the new
  `TableCollectionSource` (a read-only UDC source over any SQL query).
- **Retention**: `memento retention [--tenant slug] [--dry-run]` archives events older than a
  tenant's `retention_days` in batches of 10 000; a `retention` service (profile `demo`) in
  `docker-compose.yaml` runs it daily.
- Migration `0005_apikey_lifecycle`; error codes `quota_exceeded` (429), `limit_reached` (409);
  `ApiKey` gains `status`, `daily_limit`, `used_today`, `created_by`; compose passes
  `DEFAULT_MAX_KEYS`, `DEFAULT_DAILY_LIMIT`, `MAX_DAILY_LIMIT`.

- **Self-service accounts, server side** (`@jsmemento/server`, behind `MEMENTO_ACCOUNTS`, off by
  default): `POST /auth/register` (a user, a tenant of their own `t-xxxxxxxx`, the `owner`
  membership, a verify mail, a session), `/auth/verify`, `/auth/resend`, `/auth/login`,
  `/auth/logout`, `/auth/forgot`, `/auth/reset`, `GET`/`PATCH /auth/me`. Passwords argon2id
  (`@node-rs/argon2`); single-use mail tokens stored as SHA-256 (verify 24 h, reset 1 h);
  rate limits (`@fastify/rate-limit`, Redis store with `REDIS_URL`) 10 per IP per 15 min,
  login also per email. Migration `0004_accounts`: `memento_user`, `memento_tenant_user`,
  `memento_session`, `memento_user_token`, and `plan` / `max_keys` / `retention_days` on
  `memento_tenant`.
- **The session credential**: cookie `memento_session` (HttpOnly, SameSite=Lax, Secure over
  https, sliding `MEMENTO_SESSION_DAYS`), `config.auth: "session" | "admin"` on routes next
  to `config.scope` — the two never accept each other's credential; cookie writes need
  `Content-Type: application/json` (415 otherwise). `TenantContext` gains `userId`,
  `userEmail`, `isAdmin`; `apiKeyId` is `null` for a session. UDC collections registered in
  the new `MementoRegistry` with `auth: "session" | "admin"` are read with the cookie.
- **Mail** (`@jsmemento/server`): `Mailer`, `BrevoMailer` (Brevo transactional API; a refusal is
  logged, never fails the request), `LogMailer`, `MemoryMailer`; templates
  `packages/server/mail/{verify,reset}.{en,sr}.hbs` (first line the subject) rendered with the
  event templates' Handlebars sandbox.
- **Config**: `MEMENTO_ACCOUNTS`, `MEMENTO_SERVICE_URL`, `MEMENTO_BREVO_API_KEY`,
  `MEMENTO_MAIL_FROM`, `MEMENTO_TRUST_PROXY`, `MEMENTO_SESSION_DAYS`,
  `MEMENTO_DEFAULT_MAX_KEYS`, `MEMENTO_DEFAULT_DAILY_LIMIT`, `MEMENTO_MAX_DAILY_LIMIT`;
  `docker-compose.yaml` passes `ACCOUNTS`, `SERVICE_URL`, `BREVO_API_KEY`, `MAIL_FROM`,
  `TRUST_PROXY`. `buildApp({ trustProxy, accounts })`.
- **CLI** (`@jsmemento/cli`): `list-users`, `make-admin` / `revoke-admin`, `disable-user` /
  `enable-user`, `verify-user`.
- **Error codes** (`@jsmemento/core`): `unsupported_media_type` (415), `rate_limited` (429).

- **`activity` UDC collection** (`@jsmemento/server`): the tenant's events counted per minute and
  per `event_type`, computed per request with a `GROUP BY` over `memento_event` (no migration,
  no new index: the inner query is bounded on `occurred_at` and reads the tenant/time index).
  Fields `minute`, `event_type`, `count`, plus one integer column per event type of
  `lookups.yaml` and `other` (the chart's series). Last 60 minutes unless the filter names
  `minute`; Filter DSL, sort, offset paging, `total` = buckets. Chart (default) + table.
  `EventCollectionSource`'s filter compiler is now `SqlFilterCompiler`, shared by both.
- **Examples site: the Activity chart** (`/examples/chart`, replaces its planned page — the
  last one): `UdcDataView` on `activity`, chart tab first, a window selector (15 min / 1 h /
  6 h / 24 h) that writes the `minute` range into `?f=` and slides with the clock, refreshed
  by the stream at most once per 5 s.
- **Examples site: the Chat page** (`/examples/chat`, replaces its planned page): the
  simulator's demo room in `MementoChat`, read as one participant picked in a selector
  (`?as=`), with seen markers, "X was added" lines in the header's language, a disabled
  composer ("read-only demo key"), live over the WebSocket; an empty state with the compose
  command while the room does not exist.
- **`memento simulate` chat scene** (`@jsmemento/cli`): makes sure `chat-demo-room` exists
  (created with four of the cast, an existing one reused) and plays messages about the
  desk's tickets in English and Serbian, read markers and the odd new member; `--no-chat`
  turns it off. `TicketDesk.nextStep()` returns events and chat calls; `next()` stays the
  event-only story.
- **`MementoChat` `readOnly`, `seenMarkers`, `systemEvents`** (`@jsmemento/react`), with
  `useMementoChat(…, { seen, system })` returning `participants` and `notices`, and the
  helpers `seenMarkers()` / `applyChatEvent()`.
- **`MementoClient.createChat()`, `.listChats()`, `.markSeen()`, `.addParticipant()`** and
  `chatMessages({ event_type })` (`@jsmemento/core`).
- **UDC collections** (`@jsmemento/server`): `POST <prefix>/udc/<action>` serves the tenant's
  events through `@jsudc/server` 0.2.1 — `events` (every event) and `cpu_load` (`CPU_LOAD`
  events with the load averages as columns, table + chart). Filter DSL, sort, offset paging
  and exact totals over SQL, tenant-scoped by the API key (`read`; refused in-protocol with
  `forbidden`). `mementoPlugin({ udc })` takes another `CollectionRegistry`, or `false`.
- **`memento cpu-monitor`** (`@jsmemento/cli`): pushes `os.loadavg()` as `CPU_LOAD` events every
  `--interval` seconds; logs and retries network/server failures, stops on a refused key.
- **`cpu-monitor` service** in `docker-compose.yaml` (compose profile `demo`, off by
  default): runs `memento cpu-monitor` from the same image against `memento:3000`, with
  `restart: unless-stopped`, so the CPU monitor demo stays live across server and host
  restarts. Configured by `CPU_MONITOR_API_KEY` (write scope), `CPU_MONITOR_TENANT`,
  `CPU_MONITOR_INTERVAL` and `CPU_MONITOR_INSTANCE_ID`; see docs/DEPLOYMENT.md "Demo pusher".
- **`memento simulate`** (`@jsmemento/cli`): plays a ticket desk — a cast of six users and a
  `desk-bot` logging in and out, creating, modifying, noting and closing tickets
  (`ticket/T-<n>`), newcomers (`USER_CREATED`) now and then — one event every `--interval`
  seconds (default 3), deterministic from `--seed`, `--once` for one scene. Payloads carry the
  fields the bundled templates read, so every event renders as a sentence. Flags and env like
  `cpu-monitor`.
- **`simulator` service** in `docker-compose.yaml` (profile `demo`): `memento simulate` from the
  same image, key `SIMULATOR_API_KEY` (write; may be the CPU monitor's), `SIMULATOR_TENANT`,
  `SIMULATOR_INTERVAL`; see docs/DEPLOYMENT.md "Demo pusher".
- **`X-Memento-Locale`** on `POST /udc/*` (`@jsmemento/server`): the `events` and `cpu_load`
  rows' `rendered` text in that locale, like `?locale=` of `GET /events`; a malformed value is
  refused in-protocol with `validation_error`.
- **Examples site: the Activity feed** (`/examples/activity`): the tenant's events except
  `CPU_LOAD` as rendered sentences, newest first, infinite paging over the `events` UDC
  collection, refreshed by the stream, in the header's language (EN / SR). **Every example of the
  series** is in `menu.yaml`; the ones not built yet open a "planned" page.
- **`MementoClient.pushEvent()` and `.describe()`** (`@jsmemento/core`).
- **`apps/examples`** (`@jsmemento/examples`, replaces `apps/cpu-monitor`): the examples site,
  served by the server at `/` and `/en/`. A sidebar drawn from the `menu` UDC collection
  (ported from the jsudc example's shell: tree, expand state, en/sr labels), react-router routes
  (`/examples/cpu-monitor`, `/udc/:collection`), and the CPU monitor as its first example —
  `UdcDataView` over `cpu_load`, refreshed by the WebSocket stream, with a live/offline health
  indicator. Connects by itself with the server's demo key; settings (base URL, own key) in the
  header.
- **`menu` UDC collection** (`@jsmemento/server`): `menu.yaml` at the repository root
  (`MEMENTO_MENU_PATH`; image `/app/config/menu.yaml`) served by `@jsudc/server`'s `yaml_menu`
  source, `udc:collections` resolved against the live registry. `mementoPlugin({ menu })`.
- **`GET <prefix>/api/demo`** (`@jsmemento/server`, no auth): the read-only demo key of
  `MEMENTO_DEMO_API_KEY` (compose: `DEMO_API_KEY`) for the examples site; 404 without one. The
  server refuses to start when that key is unknown, revoked or not exactly `read`.
- Vocabulary: event type `CPU_LOAD`, instance type `SERVER`, and the `CPU_LOAD` templates
  (`Server {{instance_id}} — CPU: …`).

### Changed

- **`@jsmemento/server`**: the database layer goes through one dialect seam (what breaks for
  embedding code is listed above). Everything PostgreSQL-only sits behind `db/dialect.ts` (the
  `Dialect` interface) and `db/postgres.ts`: SQLSTATE 23505, the `::` casts, `jsonb_typeof` /
  `->>`, `ILIKE`, `date_trunc`, `to_char`, `greatest`, `array_to_string`, `is distinct from`,
  `nulls last`, `now() - interval`, with `db/sqlite.ts` as the second implementation. The SQL
  each PostgreSQL helper renders is the SQL the services ran before (`test/dialect.test.ts`).
  `db/client.ts` is now `db/index.ts`.

- The CLI's `send-message` writes with `apiKeyId: null` (was the placeholder `"cli"`): events
  now reference `memento_apikey`, and the CLI uses no key.

- Docs read as the website's Reference pages: the "(Phase N)" suffixes are gone from the titles,
  `docs/CLI.md` lists `simulate` (with its own section) and `retention`, `docs/TEMPLATES.md` the
  `CPU_LOAD` and `APIKEY_*` templates, and `docs/ARCHITECTURE.md` the standalone entry
  `dist/server.js` and the UDC collections and accounts as implemented.

- **`@jsudc/*` 0.3** (`@jsudc/core` 0.3.0, `@jsudc/server` 0.3.0, `@jsudc/react` 0.3.1, the
  lookups and `row_link` release) in `@jsmemento/server`, `@jsmemento/ui-shell`, the examples site
  and the service site. Nothing changes on the wire: the rows, filters, sorts and paging of
  `events`, `cpu_load`, `activity`, `menu` and the self-service collections are as before.
  `@jsudc/server` 0.3 checks at startup that every `lookup` field and `row_link` of the
  registry names a served collection with the named fields; memento has neither (its
  `lookups.yaml` values — event, instance and actor types — are plain `string` fields), so the
  check stays on and passes (`test/udc.test.ts`), and a collection an embedder registers with
  a lookup into a collection nobody serves now stops the start. 0.3 still ships no transport
  for `capabilities.subscribe` (memento's sources answer `subscribe: false`); the live updates
  keep riding memento's own `/ws` stream ([docs/STREAMING.md](docs/STREAMING.md)).

### Fixed

- **Text sorts no longer depend on the database's collation.** `listTemplates` (by event type
  then locale), `listTenants` and the retention sweep (by slug) and every UDC sort on a text
  field (`event_type`, `source`, an API key's `name`, …) order in Unicode code-point order on
  PostgreSQL and SQLite alike — `USER_LOGIN` before `_generic`, upper before lower case —
  through the new `dialect.bytewise` (`COLLATE "C"` / `COLLATE BINARY`). Before, a PostgreSQL
  created with a linguistic collation (the `postgres` image's `en_US.utf8` default) listed
  `_generic` first, since such a collation ignores punctuation.
- **Two server processes can start together on PostgreSQL.** The startup migrations run under
  a session-level advisory lock (`pg_advisory_lock`, on one connection of the pool): one process
  migrates, the others wait and find nothing pending. Before, two processes on a database with
  pending migrations (two replicas, or `memento` and `service` started by one
  `docker compose up`) both ran the same `CREATE …` and one exited with a unique violation.
  SQLite is unchanged (one process per file).
- **A self-service key is metered and held to its daily limit on every server process**, not
  only on one with `MEMENTO_ACCOUNTS`. Stage runs `service` (accounts on) and `memento`
  (accounts off) on one database, and a key made on the service site works on both: events
  written through `memento` were missing from the key's usage and "today" count, and its daily
  limit did not apply there. Now a key of a tenant with an account member is metered and
  limited wherever it writes (one count in Redis when `REDIS_URL` is set); a process with
  accounts still meters every key, and one without leaves other keys (CLI keys of operator
  tenants) alone. A process without accounts sends the quota mails when it has
  `MEMENTO_SERVICE_URL`, and without it leaves the day's mail to one that can. New plugin
  options `metering` (`redis`, `usage`, `mail`, `now`) and `limits`; `accounts.redis`,
  `.usage` and `.now` still work.

## [1.0.0] - 2026-10-31

The untagged baseline: never tagged and never published to npm; 1.1.0 is the first tagged
release and the first under `@jsmemento/*`. (The `@memento/*` names below are the ones of the
time.)

First stable release: a self-hosted, tenant-isolated activity ledger with an HTTP API,
real-time WebSocket streaming, chats, Handlebars rendering, a CLI and React components.

### Added

- **Docker image** `ghcr.io/digital-cube/jsmemento` (Node 24 LTS, non-root): migrates on start,
  then serves on port 3000; bundles the `memento` CLI and a `memento-healthcheck` probe.
- **`docker-compose.yaml`**: production-like stack — memento + PostgreSQL 18 + Redis 7 with
  health checks and named volumes. `compose.yaml` stays the development infrastructure.
- **E2E suite** (`@memento/e2e`, `pnpm test:e2e`): two processes of the built server against
  real PostgreSQL + Redis — push → query → WebSocket stream across processes, chat
  create → send → live delivery + read receipts, tenant isolation (queries, stream, chats).
  Runs against any deployed server with `MEMENTO_E2E_URL`.
- **CI/CD** (GitHub Actions): on every PR lint, type check, unit tests with coverage
  (≥ 80 % per package, HTML report as an artifact), E2E, and the Docker image tested through
  `docker-compose.yaml`; merges to `main` push `:main`/`:edge`/`:sha-…` images to ghcr.io;
  tags `vX.Y.Z` push `:X.Y.Z`, `:X.Y`, `:X`, `:latest`, create the GitHub release and publish
  `@memento/*` to npm.
- `pnpm test:coverage` (alias of `test:cov`) with text, HTML and JSON-summary reports.
- Docs: [DEPLOYMENT.md](docs/DEPLOYMENT.md), [CONTRIBUTING.md](docs/CONTRIBUTING.md).

### Changed

- The standalone server entry is now `packages/server/src/server.ts` → `node dist/server.js`
  (was `main.ts` / `dist/main.js`).
- Packages carry `repository`, `publishConfig.access=public` and `engines` metadata.

### Earlier phases (unreleased 0.x, all part of 1.0.0)

- **Phase 5 — React UI**: `@memento/react` (`MementoProvider`, live `MementoDataView`,
  `MementoChat`, `MementoSearch`, hooks), `MementoClient` and `MementoStream` in
  `@memento/core`, `apps/example`, CLI colours, prompts, `setup` wizard and `memento tail`.
- **Phase 4 — real-time streaming**: `GET /memento/ws` with subprotocol auth, exact filters,
  per-tenant Redis channels, heartbeat, slow-consumer protection (4008).
- **Phase 3 — chats**: chats and messages as memento events (`CHAT_MESSAGE_SENT`, `…_SEEN`,
  `…_PARTICIPANT_ADDED`), participants with read watermarks, permissions, CLI.
- **Phase 2 — templates & lookups**: sandboxed Handlebars rendering with locale fallback,
  tenant template overrides, `lookups.yaml` + CSV translations, candidate recording, codegen.
- **Phase 1 — core API & multitenancy**: pnpm/Turbo monorepo, Zod protocol, Drizzle schema
  with immutable events, API keys with scopes, events / query / entity history / describe.

[Unreleased]: https://github.com/digital-cube/jsmemento/compare/v1.6.1...HEAD
[1.6.1]: https://github.com/digital-cube/jsmemento/releases/tag/v1.6.1
[1.6.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.6.0
[1.5.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.5.0
[1.4.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.4.0
[1.3.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.3.0
[1.2.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.2.0
[1.1.0]: https://github.com/digital-cube/jsmemento/releases/tag/v1.1.0
