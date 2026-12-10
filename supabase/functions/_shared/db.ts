// A pooled direct database connection for work that must hold a row lock: every change to
// an event's state is made inside one transaction that first locks the event's row, so
// actions on one event are applied one at a time in the order they arrive.
//
// Reads that need no lock (snapshots, event views) go through the HTTP data API instead,
// so they never queue behind a transaction waiting for a lock.
import postgres from 'npm:postgres@3.4.5';

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

let pool: Sql | null = null;

function connection(): Sql {
  if (pool) return pool;
  const url = Deno.env.get('SUPABASE_DB_URL');
  if (!url) throw new Error('The database connection is not configured.');
  pool = postgres(url, {
    // The pooler in front of Postgres does not keep prepared statements per client.
    prepare: false,
    max: Number(Deno.env.get('EVENT_DB_POOL_SIZE') ?? 5),
    idle_timeout: 60,
    connect_timeout: 10,
    onnotice: () => {},
  });
  return pool;
}

/** Runs `work` in one transaction, retried once on a deadlock or serialisation failure. */
export async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return (await connection().begin((tx) => work(tx))) as T;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (attempt === 0 && (code === '40P01' || code === '40001')) continue;
      throw error;
    }
  }
}

/** Locks the tournament's row, for changes that affect which events or players exist. */
export async function lockTournament(tx: Tx, gameNightId: string): Promise<void> {
  await tx`select 1 from public.game_nights where id = ${gameNightId} for update`;
}

/**
 * Asks every screen to refetch the tournament's snapshot when `tx` commits, at most once
 * per transaction. Changes to the tournament's own tables ask for this by trigger; use it
 * for a change the triggers do not see.
 */
export async function notifyTournament(tx: Tx, gameNightId: string) {
  await tx`select public.notify_tournament(${gameNightId}::uuid)`;
}

/** Sends a live-update message on the tournament's private channel when `tx` commits. */
export async function sendLiveUpdate(tx: Tx, shareCodeHash: string, payload: unknown) {
  await tx`select realtime.send(${tx.json(payload as postgres.JSONValue)}, 'state_changed', ${`game-night:${shareCodeHash}`}, true)`;
}
