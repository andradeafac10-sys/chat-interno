const express = require("express");
const { pool } = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// ADMs + Vitória (RH) + Cássia
const pode = (u) => u?.role === "admin" || /vitoria|cassia/.test(norm(u?.name));

// Etapas do POP "Admissão e Desenvolvimento de Operadores"
const ETAPAS = [
  { n: 1, nome: "Recrutar e triar", resp: "RH (Vitória)" },
  { n: 2, nome: "Entrevistar", resp: "Supervisor" },
  { n: 3, nome: "Realizar vivência", resp: "RH + supervisor + operador referência" },
  { n: 4, nome: "Apresentar proposta", resp: "RH" },
  { n: 5, nome: "Formalizar admissão", resp: "RH" },
  { n: 6, nome: "Preparar o primeiro dia", resp: "Cássia + supervisor + TI" },
  { n: 7, nome: "Treinar por 7 dias", resp: "Cássia" },
  { n: 8, nome: "Certificar e liberar", resp: "Cássia + supervisor" },
  { n: 9, nome: "Acompanhar a operação", resp: "Supervisor + monitor de qualidade" },
  { n: 10, nome: "Avaliar aos 15, 30 e 60 dias", resp: "Cássia + supervisor + RH" },
];
const MODELO = {
  1: ["Divulgar a vaga", "Analisar planilha de candidaturas e pré-selecionar", "Registrar lista de candidatos e critérios de triagem"],
  2: ["Conduzir entrevista estruturada", "Registrar perguntas padrão"],
  3: ["RH agendou a vivência", "Ficha de vivência preenchida", "Decisão registrada"],
  4: ["Proposta enviada (função, carteira, jornada, remuneração, metas)", "Aceite coletado"],
  5: ["Documentação conferida", "Exame admissional", "Contrato assinado", "Registros legais"],
  6: ["Usuários e permissões solicitados (Cássia)", "Acessos liberados (TI)", "Posto e equipamentos prontos (supervisor)", "Kit onboarding pronto"],
  7: ["Dia 1 · Integração", "Dia 2 · Atendimento", "Dia 3 · Negociação", "Dia 4 · Políticas da carteira", "Dia 5 · Acordos", "Dia 6 · Prática", "Dia 7 · Certificação"],
  8: ["Prova teórica aplicada", "Simulação final aplicada", "Termo de liberação para operação"],
  9: ["Monitoria das primeiras ligações", "Feedback dado", "Plano de ação"],
  10: ["Avaliação 15 dias", "Avaliação 30 dias", "Avaliação 60 dias", "Decisão de continuidade / prazo do contrato (RH)"],
};

let pronta = false;
async function garantir() {
  if (pronta) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS admissao_colaboradores (
    id SERIAL PRIMARY KEY, nome TEXT NOT NULL, carteira TEXT NOT NULL DEFAULT '',
    data_inicio DATE, inicio_contrato DATE, arquivado BOOLEAN NOT NULL DEFAULT false,
    criado_por INTEGER REFERENCES users(id), criado_em TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS admissao_itens (
    id SERIAL PRIMARY KEY, colaborador_id INTEGER NOT NULL REFERENCES admissao_colaboradores(id) ON DELETE CASCADE,
    etapa INTEGER NOT NULL, titulo TEXT NOT NULL, ordem INTEGER NOT NULL DEFAULT 0,
    feito BOOLEAN NOT NULL DEFAULT false, feito_por INTEGER REFERENCES users(id), feito_por_nome TEXT, feito_em TIMESTAMPTZ)`);
  pronta = true;
}

router.use(requireAuth, async (req, res, next) => {
  if (!pode(req.user)) return res.status(403).json({ error: "Sem acesso à Admissão." });
  try { await garantir(); next(); } catch (e) { console.error(e); res.status(500).json({ error: "Erro interno." }); }
});
const emitir = (req) => { try { req.app.get("io")?.emit("admissao:updated"); } catch {} };

router.get("/", async (req, res) => {
  const cols = (await pool.query("SELECT * FROM admissao_colaboradores WHERE arquivado = false ORDER BY id")).rows;
  const itens = (await pool.query("SELECT * FROM admissao_itens WHERE colaborador_id = ANY($1) ORDER BY etapa, ordem, id", [cols.map((c) => c.id)])).rows;
  res.json({ etapas: ETAPAS, colaboradores: cols.map((c) => ({ ...c, itens: itens.filter((i) => i.colaborador_id === c.id) })) });
});

router.post("/", async (req, res) => {
  const { nome, carteira, data_inicio } = req.body || {};
  if (!String(nome || "").trim()) return res.status(400).json({ error: "Informe o nome." });
  const { rows } = await pool.query("INSERT INTO admissao_colaboradores(nome,carteira,data_inicio,criado_por) VALUES($1,$2,$3,$4) RETURNING id",
    [String(nome).trim(), carteira || "", data_inicio || null, req.user.id]);
  let ordem = 0;
  for (const [etapa, lista] of Object.entries(MODELO)) {
    for (const t of lista) await pool.query("INSERT INTO admissao_itens(colaborador_id,etapa,titulo,ordem) VALUES($1,$2,$3,$4)", [rows[0].id, Number(etapa), t, ordem++]);
  }
  emitir(req); res.json({ id: rows[0].id });
});

router.patch("/:id", async (req, res) => {
  const { nome, carteira, data_inicio, inicio_contrato, arquivado } = req.body || {};
  await pool.query(`UPDATE admissao_colaboradores SET nome=COALESCE($2,nome), carteira=COALESCE($3,carteira),
    data_inicio=COALESCE($4,data_inicio), inicio_contrato=COALESCE($5,inicio_contrato), arquivado=COALESCE($6,arquivado) WHERE id=$1`,
    [req.params.id, nome ?? null, carteira ?? null, data_inicio ?? null, inicio_contrato ?? null, arquivado ?? null]);
  emitir(req); res.json({ ok: true });
});

router.post("/:id/itens", async (req, res) => {
  const { etapa, titulo } = req.body || {};
  if (!String(titulo || "").trim() || !etapa) return res.status(400).json({ error: "Informe a etapa e o item." });
  await pool.query("INSERT INTO admissao_itens(colaborador_id,etapa,titulo,ordem) VALUES($1,$2,$3,9999)", [req.params.id, Number(etapa), String(titulo).trim()]);
  emitir(req); res.json({ ok: true });
});

router.patch("/itens/:itemId", async (req, res) => {
  const { feito } = req.body || {};
  await pool.query(`UPDATE admissao_itens SET feito=$2, feito_por=$3, feito_por_nome=$4, feito_em=$5 WHERE id=$1`,
    [req.params.itemId, !!feito, feito ? req.user.id : null, feito ? req.user.name : null, feito ? new Date() : null]);
  emitir(req); res.json({ ok: true });
});

router.delete("/itens/:itemId", async (req, res) => {
  await pool.query("DELETE FROM admissao_itens WHERE id=$1", [req.params.itemId]);
  emitir(req); res.json({ ok: true });
});

module.exports = router;
