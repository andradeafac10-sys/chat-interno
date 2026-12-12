const express = require("express");
const { pool } = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

// Lembretes pessoais (despertador): cada pessoa vê e mexe só nos seus.
let pronta = false;
async function garantir() {
  if (pronta) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS lembretes (
    id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL, hora TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'uteis',
    dias INTEGER[] NOT NULL DEFAULT '{}', data TEXT, ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS lembrete_estado (
    lembrete_id INTEGER NOT NULL REFERENCES lembretes(id) ON DELETE CASCADE, data TEXT NOT NULL,
    ciente BOOLEAN NOT NULL DEFAULT false, soneca_ate TIMESTAMPTZ, PRIMARY KEY (lembrete_id, data))`);
  pronta = true;
}
router.use(async (req, res, next) => { try { await garantir(); next(); } catch (e) { console.error(e); res.status(500).json({ error: "Erro interno." }); } });

const p2 = (n) => String(n).padStart(2, "0");
const hojeStr = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const TIPOS = ["diario", "uteis", "semana", "mes", "uma_vez"];

function venceHoje(l, d) {
  const dow = d.getDay();
  if (l.tipo === "diario") return true;
  if (l.tipo === "uteis") return dow >= 1 && dow <= 5;
  if (l.tipo === "semana") return (l.dias || []).includes(dow);
  if (l.tipo === "mes") return (l.dias || []).includes(d.getDate());
  if (l.tipo === "uma_vez") return l.data === hojeStr(d);
  return false;
}

router.get("/", async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM lembretes WHERE user_id=$1 ORDER BY hora, id", [req.user.id]);
  res.json({ lembretes: rows });
});

function validar(b) {
  const titulo = String(b?.titulo || "").trim();
  if (!titulo) return "Escreva o lembrete.";
  if (!/^\d{2}:\d{2}$/.test(b?.hora || "")) return "Informe o horário.";
  if (!TIPOS.includes(b?.tipo)) return "Repetição inválida.";
  if ((b.tipo === "semana" || b.tipo === "mes") && !(b.dias || []).length) return "Escolha pelo menos um dia.";
  if (b.tipo === "uma_vez" && !/^\d{4}-\d{2}-\d{2}$/.test(b.data || "")) return "Informe a data.";
  return null;
}

router.post("/", async (req, res) => {
  const erro = validar(req.body); if (erro) return res.status(400).json({ error: erro });
  const { titulo, hora, tipo, dias, data } = req.body;
  const { rows } = await pool.query("INSERT INTO lembretes(user_id,titulo,hora,tipo,dias,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [req.user.id, titulo.trim(), hora, tipo, (tipo === "semana" || tipo === "mes") ? dias.map(Number) : [], tipo === "uma_vez" ? data : null]);
  res.json(rows[0]);
});

router.patch("/:id", async (req, res) => {
  const b = req.body || {};
  if (Object.keys(b).length === 1 && "ativo" in b) {
    await pool.query("UPDATE lembretes SET ativo=$3 WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id, !!b.ativo]);
    return res.json({ ok: true });
  }
  const erro = validar(b); if (erro) return res.status(400).json({ error: erro });
  await pool.query("UPDATE lembretes SET titulo=$3, hora=$4, tipo=$5, dias=$6, data=$7 WHERE id=$1 AND user_id=$2",
    [req.params.id, req.user.id, b.titulo.trim(), b.hora, b.tipo, (b.tipo === "semana" || b.tipo === "mes") ? b.dias.map(Number) : [], b.tipo === "uma_vez" ? b.data : null]);
  res.json({ ok: true });
});

router.delete("/:id", async (req, res) => {
  await pool.query("DELETE FROM lembretes WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// Lembretes que já devem tocar agora (hora chegou, não deu ciente hoje, soneca vencida)
router.get("/devidos", async (req, res) => {
  const agora = new Date(), hoje = hojeStr(agora), hm = `${p2(agora.getHours())}:${p2(agora.getMinutes())}`;
  const { rows } = await pool.query(
    `SELECT l.*, e.ciente, e.soneca_ate FROM lembretes l
       LEFT JOIN lembrete_estado e ON e.lembrete_id=l.id AND e.data=$2
      WHERE l.user_id=$1 AND l.ativo=true ORDER BY l.hora, l.id`, [req.user.id, hoje]);
  const devidos = rows.filter((l) => venceHoje(l, agora) && l.hora <= hm && !l.ciente && (!l.soneca_ate || new Date(l.soneca_ate) <= agora))
    .map((l) => ({ id: l.id, titulo: l.titulo, hora: l.hora }));
  res.json({ devidos });
});

router.post("/:id/ciente", async (req, res) => {
  const { rows } = await pool.query("SELECT id FROM lembretes WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
  if (!rows.length) return res.status(404).json({ error: "Não encontrado." });
  await pool.query(`INSERT INTO lembrete_estado(lembrete_id,data,ciente) VALUES($1,$2,true)
    ON CONFLICT (lembrete_id,data) DO UPDATE SET ciente=true, soneca_ate=NULL`, [req.params.id, hojeStr()]);
  res.json({ ok: true });
});

router.post("/:id/soneca", async (req, res) => {
  const min = [5, 10, 15].includes(Number(req.body?.min)) ? Number(req.body.min) : 5;
  const { rows } = await pool.query("SELECT id FROM lembretes WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
  if (!rows.length) return res.status(404).json({ error: "Não encontrado." });
  await pool.query(`INSERT INTO lembrete_estado(lembrete_id,data,soneca_ate) VALUES($1,$2,now() + ($3 || ' minutes')::interval)
    ON CONFLICT (lembrete_id,data) DO UPDATE SET soneca_ate=now() + ($3 || ' minutes')::interval`, [req.params.id, hojeStr(), String(min)]);
  res.json({ ok: true });
});

module.exports = router;
