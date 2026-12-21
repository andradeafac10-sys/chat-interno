const express = require("express");
const { pool } = require("../db");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { upload } = require("../middleware/upload");

const router = express.Router();

// Chamados: só usuários ADM do painel enxergam e mexem (todos os ADM veem tudo).
let pronta = false;
async function garantir() {
  if (pronta) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS chamados (
    id SERIAL PRIMARY KEY, titulo TEXT NOT NULL, obrigacao TEXT NOT NULL DEFAULT '',
    prioridade TEXT NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta','media','baixa')),
    prazo TIMESTAMPTZ, status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','andamento','concluido')),
    concluido_em TIMESTAMPTZ, created_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS chamado_responsaveis (
    chamado_id INTEGER NOT NULL REFERENCES chamados(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, PRIMARY KEY (chamado_id, user_id))`);
  await pool.query(`ALTER TABLE chamados ADD COLUMN IF NOT EXISTS resultado TEXT`);
  await pool.query(`ALTER TABLE chamados ADD COLUMN IF NOT EXISTS anexos JSONB NOT NULL DEFAULT '[]'::jsonb`);
  pronta = true;
}

router.use(requireAuth, requireAdmin, async (req, res, next) => {
  try { await garantir(); next(); } catch (e) { console.error(e); res.status(500).json({ error: "Erro ao carregar chamados." }); }
});

const SELECT = `SELECT c.id, c.titulo, c.obrigacao, c.prioridade, c.prazo, c.status, c.resultado, c.anexos, c.concluido_em, c.created_at,
  (SELECT name FROM users WHERE id = c.created_by) AS criado_por,
  COALESCE((SELECT json_agg(json_build_object('id',u.id,'name',u.name) ORDER BY u.name)
    FROM chamado_responsaveis r JOIN users u ON u.id=r.user_id WHERE r.chamado_id=c.id), '[]'::json) AS responsaveis
  FROM chamados c`;

async function setResp(id, ids) {
  await pool.query("DELETE FROM chamado_responsaveis WHERE chamado_id=$1", [id]);
  for (const uid of [...new Set((ids || []).map(Number).filter(Boolean))]) {
    await pool.query("INSERT INTO chamado_responsaveis(chamado_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, uid]);
  }
}
// Avisa (em tempo real) quem acabou de virar responsável, exceto quem fez a ação
async function avisar(req, ids, titulo, prazo) {
  try {
    const io = req.app.get("io");
    for (const uid of ids) {
      if (uid === req.user.id || semAviso((await pool.query("SELECT name FROM users WHERE id=$1", [uid])).rows[0]?.name)) continue;
      io?.to(`user-${uid}`).emit("chamado:novo", {
        titulo: "Novo chamado para você",
        corpo: `${req.user.name}: ${titulo}`,
      });
    }
  } catch {}
}
// Avisa TODOS os administradores ativos (menos quem criou) de um chamado novo
async function avisarAdmins(req, chamado) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    const { rows } = await pool.query("SELECT id, name FROM users WHERE role='admin' AND active=true");
    const para = (chamado.responsaveis || []).map((r) => r.name || r.nome).filter(Boolean).join(", ") || "sem responsável";
    const payload = { id: chamado.id, titulo: chamado.titulo, para, criador: req.user.name, prazo: chamado.prazo || null };
    for (const u of rows) { if (u.id !== req.user.id && !semAviso(u.name)) io.to(`user-${u.id}`).emit("chamado:novo-admin", payload); }
  } catch {}
}
// Usuários que não recebem avisos de chamados (pedido do André): Kamila
const semAviso = (nome) => /kamila/i.test(String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
const um = async (id) => (await pool.query(SELECT + " WHERE c.id=$1", [id])).rows[0];
const emitir = (req) => { try { req.app.get("io")?.emit("chamados:updated"); } catch {} };
const PRIO = ["alta", "media", "baixa"];
// Aceita JSON puro ou multipart (com anexos). No multipart, listas vêm como texto JSON.
const lista = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch { return []; } } return Array.isArray(v) ? v : []; };
const novosAnexos = (req) => (req.files || []).map((f) => ({ url: `/uploads/${f.filename}`, nome: f.originalname, tipo: f.mimetype }));
const anexosUpload = upload.array("anexos", 8);
const STATUS = ["aberto", "andamento", "concluido"];

router.get("/", async (req, res) => {
  const { rows } = await pool.query(
    SELECT + ` ORDER BY (c.status = 'concluido'), c.prazo NULLS LAST,
      CASE c.prioridade WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, c.id`);
  res.json({ chamados: rows });
});

// Só administradores ativos podem ser responsáveis
router.get("/pessoas", async (req, res) => {
  const { rows } = await pool.query("SELECT id, name FROM users WHERE role = 'admin' AND active = true ORDER BY name");
  res.json(rows);
});

// Para a faixa de avisos: chamados em aberto que vencem em até 2 dias (ou já venceram) e são meus
router.get("/vencendo-count", async (req, res) => {
  if (semAviso(req.user.name)) return res.json({ count: 0 });
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM chamados c
     WHERE c.status <> 'concluido' AND c.prazo IS NOT NULL AND c.prazo <= now() + interval '2 days'
       AND EXISTS (SELECT 1 FROM chamado_responsaveis r WHERE r.chamado_id = c.id AND r.user_id = $1)`, [req.user.id]);
  res.json({ count: rows[0].count });
});

router.post("/", anexosUpload, async (req, res) => {
  const { titulo, obrigacao, prioridade, prazo } = req.body || {};
  const responsaveis = lista(req.body?.responsaveis);
  if (!String(titulo || "").trim()) return res.status(400).json({ error: "Informe o chamado." });
  if (prioridade && !PRIO.includes(prioridade)) return res.status(400).json({ error: "Prioridade inválida." });
  const { rows } = await pool.query(
    "INSERT INTO chamados(titulo,obrigacao,prioridade,prazo,created_by,anexos) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id",
    [String(titulo).trim(), obrigacao || "", prioridade || "media", prazo || null, req.user.id, JSON.stringify(novosAnexos(req))]);
  await setResp(rows[0].id, responsaveis);
  emitir(req);
  avisar(req, [...new Set((responsaveis || []).map(Number).filter(Boolean))], String(titulo).trim());
  const novo = await um(rows[0].id);
  avisarAdmins(req, novo);
  res.json(novo);
});

router.patch("/:id", anexosUpload, async (req, res) => {
  const id = Number(req.params.id);
  const b = { ...(req.body || {}) };
  if (b.responsaveis !== undefined) b.responsaveis = lista(b.responsaveis);
  const sets = [], vals = [];
  const add = (c, v) => { vals.push(v); sets.push(`${c}=$${vals.length}`); };
  if (b.titulo !== undefined) { if (!String(b.titulo).trim()) return res.status(400).json({ error: "Informe o chamado." }); add("titulo", String(b.titulo).trim()); }
  if (b.obrigacao !== undefined) add("obrigacao", b.obrigacao || "");
  if (b.prioridade !== undefined) { if (!PRIO.includes(b.prioridade)) return res.status(400).json({ error: "Prioridade inválida." }); add("prioridade", b.prioridade); }
  if (b.prazo !== undefined) add("prazo", b.prazo || null);
  // V verde (feito) ou X vermelho (não feito) encerram o chamado; null reabre.
  if (b.resultado !== undefined) {
    if (b.resultado === null) { b.status = "aberto"; add("resultado", null); }
    else if (["feito", "nao_feito"].includes(b.resultado)) { b.status = "concluido"; add("resultado", b.resultado); }
    else return res.status(400).json({ error: "Resultado inválido." });
  }
  if (b.status !== undefined) {
    if (!STATUS.includes(b.status)) return res.status(400).json({ error: "Status inválido." });
    add("status", b.status);
    add("concluido_em", b.status === "concluido" ? new Date() : null);
  }
  // Anexos: "manter" = lista dos que continuam; novos arquivos entram no fim
  if (b.manter !== undefined || (req.files || []).length) {
    const atual = (await pool.query("SELECT anexos FROM chamados WHERE id=$1", [id])).rows[0]?.anexos || [];
    const manter = b.manter !== undefined ? atual.filter((a) => lista(b.manter).includes(a.url)) : atual;
    add("anexos", JSON.stringify([...manter, ...novosAnexos(req)]));
    sets[sets.length - 1] = `anexos=$${vals.length}::jsonb`;
  }
  sets.push("updated_at=now()");
  vals.push(id);
  await pool.query(`UPDATE chamados SET ${sets.join(",")} WHERE id=$${vals.length}`, vals);
  let novos = [];
  if (b.responsaveis !== undefined) {
    const antes = (await pool.query("SELECT user_id FROM chamado_responsaveis WHERE chamado_id=$1", [id])).rows.map((r) => r.user_id);
    await setResp(id, b.responsaveis);
    novos = [...new Set(b.responsaveis.map(Number).filter(Boolean))].filter((u) => !antes.includes(u));
  }
  emitir(req);
  const c = await um(id);
  if (c && novos.length) avisar(req, novos, c.titulo);
  if (!c) return res.status(404).json({ error: "Chamado não encontrado." });
  res.json(c);
});

router.delete("/:id", async (req, res) => {
  await pool.query("DELETE FROM chamados WHERE id=$1", [Number(req.params.id)]);
  emitir(req);
  res.json({ ok: true });
});

module.exports = router;
