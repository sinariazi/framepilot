import type { Pool, PoolClient } from "pg";
import { transaction } from "./database.ts";

// Both native reservation and managed queue claims serialize their decision
// in the same PostgreSQL transaction. No session-scoped lock or TTL is used.
export async function lockWorkloadDecision(client: PoolClient) {
  await client.query("SELECT pg_advisory_xact_lock(741056018)");
}

export async function nativeWorkloadReserved(client: PoolClient) {
  const result = await client.query(
    "SELECT 1 FROM native_workload_reservation WHERE singleton",
  );
  return result.rowCount !== 0;
}

function checkedToken(token: string) {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      token,
    )
  )
    throw new Error("Expected an explicit random native workload token.");
  return token;
}

// Caller must retain the token before acquisition and prove the native
// service is quiescent before release. A failed or ambiguous acquisition or
// execution must never trigger automatic release or inference resubmission.
export class NativeWorkloadReservation {
  constructor(private readonly pool: Pool) {}

  async tryAcquire(token: string): Promise<boolean> {
    const owner = checkedToken(token);
    return transaction(this.pool, async (client) => {
      await lockWorkloadDecision(client);
      if (await nativeWorkloadReserved(client)) return false;
      const active = await client.query(
        "SELECT 1 FROM jobs WHERE status IN ('queued','running') LIMIT 1",
      );
      if (active.rowCount !== 0) return false;
      const result = await client.query(
        "INSERT INTO native_workload_reservation(singleton,token) VALUES (true,$1::uuid) ON CONFLICT (singleton) DO NOTHING",
        [owner],
      );
      return result.rowCount === 1;
    });
  }

  // A cooperating supervisor retains ownership until the native process and
  // provider are confirmed stopped. This assertion is not a process lock.
  async assertOwned(token: string): Promise<void> {
    const owner = checkedToken(token);
    await transaction(this.pool, async (client) => {
      await lockWorkloadDecision(client);
      const result = await client.query(
        "SELECT 1 FROM native_workload_reservation WHERE singleton AND token=$1::uuid",
        [owner],
      );
      if (result.rowCount !== 1)
        throw new Error("Native workload reservation ownership mismatch.");
      const running = await client.query(
        "SELECT 1 FROM jobs WHERE status='running' LIMIT 1",
      );
      if (running.rowCount !== 0)
        throw new Error("Unexpected running managed workload.");
    });
  }

  async release(token: string): Promise<void> {
    const owner = checkedToken(token);
    await transaction(this.pool, async (client) => {
      await lockWorkloadDecision(client);
      const running = await client.query(
        "SELECT 1 FROM jobs WHERE status='running' LIMIT 1",
      );
      if (running.rowCount !== 0)
        throw new Error("Unexpected running managed workload.");
      const result = await client.query(
        "DELETE FROM native_workload_reservation WHERE singleton AND token=$1::uuid",
        [owner],
      );
      if (result.rowCount !== 1)
        throw new Error("Native workload reservation ownership mismatch.");
    });
  }
}

export type NativeWorkloadStatus = {
  state: "schema-unavailable" | "idle" | "busy" | "reserved" | "conflict";
  queuedJobs: number | null;
  runningJobs: number | null;
  acquiredAt: string | null;
};

// A consistent read-only snapshot for operators. It is not a reservation,
// authentication check, or permission to start/release native work.
export async function inspectNativeWorkload(
  pool: Pool,
): Promise<NativeWorkloadStatus> {
  return transaction(pool, async (client) => {
    await client.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
    );
    const schema = await client.query<{ installed: boolean }>(
      "SELECT to_regclass('public.native_workload_reservation') IS NOT NULL AND to_regclass('public.framepilot_migrations') IS NOT NULL AND to_regclass('public.jobs') IS NOT NULL AS installed",
    );
    const unavailable: NativeWorkloadStatus = {
      state: "schema-unavailable",
      queuedJobs: null,
      runningJobs: null,
      acquiredAt: null,
    };
    if (schema.rows[0]?.installed !== true) return unavailable;
    const migration = await client.query(
      "SELECT 1 FROM public.framepilot_migrations WHERE version=12",
    );
    if (migration.rowCount !== 1) return unavailable;
    // Do not select or serialize the owner token.
    const reservation = await client.query<{ acquired_at: Date }>(
      "SELECT acquired_at FROM public.native_workload_reservation WHERE singleton",
    );
    const jobs = await client.query<{ queued: number; running: number }>(
      "SELECT count(*) FILTER (WHERE status='queued')::int AS queued,count(*) FILTER (WHERE status='running')::int AS running FROM public.jobs WHERE status IN ('queued','running')",
    );
    const counts = jobs.rows[0];
    if (!counts || reservation.rows.length > 1)
      throw new Error("Unexpected native workload status.");
    const held = reservation.rows[0];
    return {
      state: held
        ? counts.running > 0
          ? "conflict"
          : "reserved"
        : counts.queued > 0 || counts.running > 0
          ? "busy"
          : "idle",
      queuedJobs: counts.queued,
      runningJobs: counts.running,
      acquiredAt: held ? held.acquired_at.toISOString() : null,
    };
  });
}
