import { pool } from './db.js';

export async function hasAcceptedTerms(userId) {
  const { rows } = await pool.query('select terms_accepted_at from profiles where user_id = $1', [userId]);
  return Boolean(rows[0]?.terms_accepted_at);
}
