const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const storable = (key, value) => (typeof value === 'string' ? value.replaceAll('\0', '').replace(LONE_SURROGATE, '') : value);

export function createTableStore(db, name, site) {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Bad table name ${name}`);
  return {
    async save(tables) {
      if (tables.length === 0) return;
      await db.query(
        `insert into ${name} (site, code, state)
         select $1, t ->> 'code', t from jsonb_array_elements($2::jsonb) t
         on conflict (site, code) do update set state = excluded.state, saved_at = now()`,
        [site, JSON.stringify(tables, storable)],
      );
    },
    async claim() {
      const { rows } = await db.query(
        `delete from ${name} where site = $1
         returning state, saved_at > now() - interval '1 hour' as fresh`,
        [site],
      );
      return rows.filter((r) => r.fresh).map((r) => r.state);
    },
  };
}
