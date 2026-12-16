// Entrada automática da "parcial" (imagem do Painel AquiCob) como comunicado para todos.
// Protegida por chave (env PARCIAL_KEY). Chamada por um script do Gmail, de hora em hora.
const express = require("express");
const crypto = require("crypto");
const { pool } = require("../db");
const { upload } = require("../middleware/upload");

const router = express.Router();
let pronto = false;
async function garantir() {
  if (pronto) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS parcial_refs (ref TEXT PRIMARY KEY, announcement_id INT, created_at TIMESTAMPTZ DEFAULT NOW())`);
  pronto = true;
}

function chaveOk(req, res, next) {
  const esperada = process.env.PARCIAL_KEY || "";
  const recebida = String(req.get("x-api-key") || "");
  const a = crypto.createHash("sha256").update(esperada).digest();
  const b = crypto.createHash("sha256").update(recebida).digest();
  if (!esperada || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Chave inválida." });
  next();
}

// POST /api/integracoes/parcial  (multipart: image, ref?, message?)
router.post("/parcial", chaveOk, upload.single("image"), async (req, res) => {
  try {
    if (!req.file || !/^image\//.test(req.file.mimetype || "")) return res.status(400).json({ error: "Envie a imagem." });
    await garantir();
    const ref = String(req.body.ref || "").slice(0, 200);
    if (ref) {
      const { rows } = await pool.query("SELECT announcement_id FROM parcial_refs WHERE ref = $1", [ref]);
      if (rows[0]) return res.json({ ok: true, duplicado: true, id: rows[0].announcement_id });
    }
    const { rows: us } = await pool.query(
      `SELECT id, name FROM users WHERE username = 'admin' AND active = true LIMIT 1`
    );
    if (!us[0]) return res.status(500).json({ error: "Usuário autor não encontrado." });
    const msg = String(req.body.message || "").trim() || "Segue parcial atualizada";
    const { rows } = await pool.query(
      `INSERT INTO announcements (message, image_url, audience, created_by) VALUES ($1, $2, 'all', $3) RETURNING *`,
      [msg, `/uploads/${req.file.filename}`, us[0].id]
    );
    if (ref) await pool.query("INSERT INTO parcial_refs (ref, announcement_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [ref, rows[0].id]);
    req.app.get("io").emit("announcement:new", { ...rows[0], created_by_name: us[0].name });
    res.status(201).json({ ok: true, id: rows[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro ao publicar a parcial." });
  }
});

module.exports = router;
