const { pool } = require("../db");
// Todo ADM ativo fica sempre no(s) grupo(s) da liderança (nome com "liderança"). Idempotente.
async function sincronizarLideranca() {
  try {
    await pool.query(
      `INSERT INTO group_members (group_id, user_id)
       SELECT g.id, u.id FROM groups g CROSS JOIN users u
       WHERE u.role = 'admin' AND u.active = true
         AND translate(lower(g.name), 'çãáâéêíóôõú', 'caaaeeiooou') LIKE '%lideranca%'
       ON CONFLICT DO NOTHING`
    );
  } catch (e) { console.error("[lideranca]", e.message); }
}
module.exports = { sincronizarLideranca };
