import pg from "pg";
import type { PoolClient, Pool } from "pg";

export function createPool(connectionString: string): Pool {
  const url = new URL(connectionString);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2
  )
    throw new Error("Invalid database configuration.");
  const pool = new pg.Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 15000,
  });
  pool.on("error", () => {
    console.error("Idle database connection failed.");
  });
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function testDatabaseUrl(
  connectionString: string,
  options: { allowCompose?: boolean } = {},
): string {
  const url = new URL(connectionString);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  // Only explicitly authorized test processes may use the Compose service
  // endpoint. This is an operator-controlled hostname, not network isolation.
  const compose =
    options.allowCompose === true &&
    url.hostname === "db" &&
    url.port === "5432";
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname !== "/framepilot" ||
    (!loopback && !compose) ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Test database requires a loopback or explicitly allowed Compose framepilot DATABASE_URL without query options.",
    );
  url.pathname = "/framepilot_test";
  return url.toString();
}
