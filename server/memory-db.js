import { PGlite } from '@electric-sql/pglite';
import { pool } from './db.js';

export async function useMemoryDatabase() {
  const pg = await PGlite.create();
  const query = async (text, params) => {
    const sql = typeof text === 'string' ? text : text.text;
    const values = params ?? text.values;
    const result = values?.length ? await pg.query(sql, values) : (await pg.exec(sql)).at(-1);
    const rows = result?.rows ?? [];
    return { rows, rowCount: result?.affectedRows || rows.length, command: sql.trim().split(/\s/, 1)[0].toUpperCase() };
  };
  pool.query = query;
  pool.connect = async () => ({ query, release: () => {}, on: () => {}, removeListener: () => {} });
  return pg;
}
