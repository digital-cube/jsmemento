import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { connect, type DatabaseHandle, type Executor, runMigrations } from "../src/db/index.js";
import { MIGRATION_LOCK } from "../src/db/postgres.js";
import { auth, onSqlite, setupApp, testDatabase } from "./helpers.js";

/**
 * A PostgreSQL connection that breaks under the pool (TCKNXJRFHM): PostgreSQL restarting, a
 * failover, an administrator terminating backends (57P01), a network drop. node-postgres
 * reports it as an `error` event — on the pool for an idle client, on the client itself while
 * a transaction or the migration lock holds it — and an `error` event nobody listens to is an
 * uncaught exception: one lost connection took the whole process down. Here the backend is
 * terminated from a second connection (`admin`) in each of those states.
 *
 * Every pool under test has ONE connection, so the query that follows a termination can only
 * succeed on a connection opened after it. SQLite has no connection to lose.
 */
describe.skipIf(onSqlite)("a PostgreSQL connection terminated under the pool", () => {
  let admin: DatabaseHandle;
  let handle: DatabaseHandle;
  /** What reached `onError`. */
  let errors: Error[];
  /** What reached the process instead: the crash of a server. */
  const uncaught: unknown[] = [];
  const crashed = (error: unknown) => uncaught.push(error);

  beforeAll(() => {
    admin = testDatabase();
    process.on("uncaughtException", crashed);
    process.on("unhandledRejection", crashed);
  });
  afterAll(async () => {
    process.off("uncaughtException", crashed);
    process.off("unhandledRejection", crashed);
    await admin.close();
  });
  beforeEach(() => {
    errors = [];
    uncaught.length = 0;
    handle = connect(loadConfig().testDatabaseUrl, {
      max: 1,
      onError: (error) => errors.push(error),
    });
  });
  afterEach(async () => {
    await handle.close();
  });

  /** The backend `executor` runs on. */
  async function backendOf(executor: Executor): Promise<number> {
    const result = (await executor.execute(sql`select pg_backend_pid() as pid`)) as unknown as {
      rows: { pid: number }[];
    };
    return (result.rows[0] as { pid: number }).pid;
  }

  /** Terminates backend `pid` and resolves once PostgreSQL has let it go. */
  async function terminate(pid: number): Promise<void> {
    await admin.db.execute(sql`select pg_terminate_backend(${pid})`);
    await vi.waitFor(
      async () => {
        const alive = (await admin.db.execute(
          sql`select 1 from pg_stat_activity where pid = ${pid}`,
        )) as unknown as { rows: unknown[] };
        expect(alive.rows).toEqual([]);
      },
      { timeout: 5000, interval: 20 },
    );
  }

  /** The node-postgres pool behind `handle`. */
  const pool = () => (handle.db as unknown as { $client: { idleCount: number } }).$client;

  /** Lets the events of a connection that just closed reach their listeners. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

  it("idle: nothing is thrown, onError gets the error, the next query runs on a new connection", async () => {
    const pid = await backendOf(handle.db);
    expect(pool().idleCount).toBe(1);

    await terminate(pid);
    await vi.waitFor(() => expect(errors.length + uncaught.length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    await settled();

    expect(uncaught).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "57P01" });
    const next = await backendOf(handle.db);
    expect(next).not.toBe(pid);
  });

  it("in the middle of a query: the query rejects, nothing is thrown, the next one runs", async () => {
    const pid = await backendOf(handle.db);
    const query = handle.db.execute(sql`select pg_sleep(30)`);
    const outcome = query.then(
      () => "resolved",
      (error: unknown) => error,
    );
    await vi.waitFor(
      async () => {
        const active = (await admin.db.execute(
          sql`select 1 from pg_stat_activity where pid = ${pid} and state = 'active'`,
        )) as unknown as { rows: unknown[] };
        expect(active.rows).toHaveLength(1);
      },
      { timeout: 5000, interval: 20 },
    );

    await terminate(pid);

    expect(await outcome).toBeInstanceOf(Error);
    await settled();
    expect(uncaught).toEqual([]);
    expect(await backendOf(handle.db)).not.toBe(pid);
  });

  it("in a transaction, between two queries: the next query of the transaction rejects, nothing is thrown", async () => {
    let pid = 0;
    const outcome = await handle.db
      .transaction(async (tx) => {
        pid = await backendOf(tx);
        await terminate(pid);
        await settled();
        await tx.execute(sql`select 1`);
      })
      .then(
        () => "committed",
        (error: unknown) => error,
      );

    expect(outcome).toBeInstanceOf(Error);
    await settled();
    expect(uncaught).toEqual([]);
    // The client was checked out: the pool had no listener of its own on it.
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "57P01" });
    expect(await backendOf(handle.db)).not.toBe(pid);
  });

  it("in a transaction, in the middle of a query: the transaction rejects, nothing is thrown", async () => {
    let pid = 0;
    const outcome = handle.db
      .transaction(async (tx) => {
        pid = await backendOf(tx);
        await tx.execute(sql`select pg_sleep(30)`);
      })
      .then(
        () => "committed",
        (error: unknown) => error,
      );
    await vi.waitFor(
      async () => {
        const active = (await admin.db.execute(
          sql`select 1 from pg_stat_activity where pid = ${pid} and state = 'active'`,
        )) as unknown as { rows: unknown[] };
        expect(active.rows).toHaveLength(1);
      },
      { timeout: 5000, interval: 20 },
    );

    await terminate(pid);

    expect(await outcome).toBeInstanceOf(Error);
    await settled();
    expect(uncaught).toEqual([]);
    expect(await backendOf(handle.db)).not.toBe(pid);
  });

  it("waiting for the migration lock: the migration rejects, nothing is thrown", async () => {
    const pid = await backendOf(handle.db);
    // Another process holds the lock, so this one waits for it on its one connection.
    const outcome = await admin.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${MIGRATION_LOCK.toString()})`);
      const migration = runMigrations(handle.db).then(
        () => "migrated",
        (error: unknown) => error,
      );
      await vi.waitFor(
        async () => {
          const waiting = (await admin.db.execute(
            sql`select 1 from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'`,
          )) as unknown as { rows: unknown[] };
          expect(waiting.rows).toHaveLength(1);
        },
        { timeout: 5000, interval: 20 },
      );
      await terminate(pid);
      return migration;
    });

    expect(outcome).toBeInstanceOf(Error);
    await settled();
    expect(uncaught).toEqual([]);
    expect(errors).toHaveLength(1);
    await runMigrations(handle.db);
    expect(await backendOf(handle.db)).not.toBe(pid);
  });

  it("under a request: that request answers 500, the next one 200", async () => {
    const fx = await setupApp(handle);
    try {
      const list = () =>
        fx.app.inject({ method: "GET", url: "/memento/events", headers: auth(fx.keys.read) });
      expect((await list()).statusCode).toBe(200);

      // The request's query waits on a table lock held here, and its backend is terminated
      // while it waits.
      const failed = await admin.db.transaction(async (tx) => {
        await tx.execute(sql`lock table memento_event in access exclusive mode`);
        const pending = list();
        let pid = 0;
        await vi.waitFor(
          async () => {
            const waiting = (await admin.db.execute(
              sql`select pid from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock'`,
            )) as unknown as { rows: { pid: number }[] };
            expect(waiting.rows).toHaveLength(1);
            pid = (waiting.rows[0] as { pid: number }).pid;
          },
          { timeout: 5000, interval: 20 },
        );
        await terminate(pid);
        return pending;
      });

      expect(failed.statusCode).toBe(500);
      expect(failed.json()).toMatchObject({ error: { code: "internal_error" } });
      await settled();
      expect(uncaught).toEqual([]);
      expect((await list()).statusCode).toBe(200);
    } finally {
      await fx.app.close();
    }
  });
});
