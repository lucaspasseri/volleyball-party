import "server-only";
import { Pool } from "pg";

let pool: Pool | undefined;

export function databaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function databasePool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw Object.assign(new Error("Banco não configurado"), { code: "PESCA_DB_CONFIGURATION" });
  pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
    allowExitOnIdle: true,
  });
  // An idle connection can close when the Neon compute suspends.
  pool.on("error", () =>
    console.warn("Conexão ociosa ao PostgreSQL encerrada."),
  );
  return pool;
}

export async function queryValue(
  statement: string,
  params: readonly unknown[] = [],
): Promise<unknown> {
  const { rows } = await databasePool().query<{ value: unknown }>(statement, [
    ...params,
  ]);
  return rows[0]?.value;
}

// Only an authenticated analytics read uses this transaction and server-side
// timeout. A failed query releases its connection after rollback.
export async function queryAnalyticsValue(statement: string, params: readonly unknown[] = []): Promise<unknown> {
  const client = await databasePool().connect();
  let discardConnection = false;
  try {
    await client.query("begin read only");
    await client.query("set local statement_timeout = '5s'");
    const { rows } = await client.query<{ value: unknown }>(statement, [...params]);
    await client.query("commit");
    return rows[0]?.value;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      discardConnection = true;
    }
    throw error;
  } finally {
    client.release(discardConnection);
  }
}

export class StaleEventError extends Error {
  constructor() {
    super("O evento mudou. Recarregue a página para continuar.");
  }
}

export async function queryEventValue(
  eventId: string,
  statement: string,
  params: readonly unknown[] = [],
  writing = false,
): Promise<unknown> {
  const client = await databasePool().connect();
  let discardConnection = false;
  try {
    await client.query(writing ? "begin" : "begin isolation level repeatable read read only");
    const { rows } = await client.query<{ matches: boolean }>(
      "select pesca.use_active_event($1, $2) as matches", [eventId, writing],
    );
    if (!rows[0]?.matches) throw new StaleEventError();
    const result = await client.query<{ value: unknown }>(statement, [...params]);
    await client.query("commit");
    return result.rows[0]?.value;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      discardConnection = true;
    }
    throw error;
  } finally {
    client.release(discardConnection);
  }
}
