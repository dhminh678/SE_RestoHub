import pg from 'pg';

export type Connection = Pick<pg.PoolClient, 'query'>;
export interface Database extends Connection {
  transaction<T>(run: (client: Connection) => Promise<T>): Promise<T>;
}

export function createDatabase(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return {
    query: pool.query.bind(pool) as Connection['query'],
    async transaction<T>(run: (client: Connection) => Promise<T>) {
      const client = await pool.connect();
      let discard = false;
      try {
        await client.query('BEGIN');
        const result = await run(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); }
        catch { discard = true; }
        throw error;
      } finally {
        client.release(discard);
      }
    },
    close: () => pool.end(),
  };
}
