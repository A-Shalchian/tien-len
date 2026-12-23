export function createTableStore(db, site) {
  return {
    async save(tables) {
      if (tables.length === 0) return;
      await db.query(
        `insert into hokm_tables (site, code, state)
         select $1, t ->> 'code', t from jsonb_array_elements($2::jsonb) t
         on conflict (site, code) do update set state = excluded.state, saved_at = now()`,
        [site, JSON.stringify(tables)],
      );
    },
    async claim() {
      const { rows } = await db.query(
        `delete from hokm_tables where site = $1
         returning state, saved_at > now() - interval '1 hour' as fresh`,
        [site],
      );
      return rows.filter((r) => r.fresh).map((r) => r.state);
    },
  };
}
