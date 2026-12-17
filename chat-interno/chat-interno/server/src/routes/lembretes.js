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
  await pool.query("ALTER TABLE lembretes ADD COLUMN IF NOT EXISTS criado_por INTEGER REFERENCES users(id) ON DELETE SET NULL");
  await pool.query("ALTER TABLE lembretes ADD COLUMN IF NOT EXISTS repetir_min INTEGER");
  await pool.query("ALTER TABLE lembretes ADD COLUMN IF NOT EXISTS ate TEXT");
  await pool.query("ALTER TABLE lembrete_estado ADD COLUMN IF NOT EXISTS slot_ciente TEXT");
  pronta = true;
}

// Repetir no mesmo dia: horários = hora, hora+N, ... até "ate". Devolve o horário atual (o último que já chegou).
const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const toHM = (m) => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
function slotAtual(l, hm) {
  if (l.hora > hm) return null;
  if (!l.repetir_min) return l.hora;
  const ini = toMin(l.hora), fim = Math.max(ini, toMin(l.ate || "18:00")), agora = toMin(hm);
  const k = Math.floor((Math.min(agora, fim) - ini) / l.repetir_min);
  return toHM(ini + k * l.repetir_min);
}
const repetirOk = (b) => {
  if (!b.repetir_min) return null;
  const n = Number(b.repetir_min);
  if (![15, 30, 60, 90, 120, 180, 240].includes(n)) return "Intervalo inválido.";
  if (!/^\d{2}:\d{2}$/.test(b.ate || "") || b.ate <= b.hora) return "Informe até que horas repetir (depois do horário inicial).";
  return null;
};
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
  // todos os lembretes da empresa (de usuários ativos) ficam visíveis pra todo mundo;
  // só quem criou (ou o dono, se criou pra si) consegue editar/apagar/desligar.
  const { rows } = await pool.query(
    `SELECT l.*, u.name AS para_nome, c.name AS de_nome FROM lembretes l
       JOIN users u ON u.id=l.user_id LEFT JOIN users c ON c.id=l.criado_por
      WHERE u.active = true ORDER BY l.hora, l.id`);
  res.json({ lembretes: rows.map((l) => ({ ...l, meu: l.user_id === req.user.id, pode_editar: l.criado_por === req.user.id || (l.user_id === req.user.id && !l.criado_por) })) });
});

// Pessoas que podem receber lembretes (só administradores escolhem outras pessoas)
router.get("/pessoas", async (req, res) => {
  if (req.user.role !== "admin") return res.json([]);
  const { rows } = await pool.query("SELECT id, name FROM users WHERE active=true ORDER BY name");
  res.json(rows);
});

function validar(b) {
  const titulo = String(b?.titulo || "").trim();
  if (!titulo) return "Escreva o lembrete.";
  if (!/^\d{2}:\d{2}$/.test(b?.hora || "")) return "Informe o horário.";
  if (!TIPOS.includes(b?.tipo)) return "Repetição inválida.";
  if ((b.tipo === "semana" || b.tipo === "mes") && !(b.dias || []).length) return "Escolha pelo menos um dia.";
  if (b.tipo === "uma_vez" && !/^\d{4}-\d{2}-\d{2}$/.test(b.data || "")) return "Informe a data.";
  return repetirOk(b);
}

router.post("/", async (req, res) => {
  const erro = validar(req.body); if (erro) return res.status(400).json({ error: erro });
  const { titulo, hora, tipo, dias, data } = req.body;
  let alvos = [req.user.id];
  if (req.user.role === "admin" && Array.isArray(req.body.para) && req.body.para.length) {
    const ids = [...new Set(req.body.para.map(Number).filter(Boolean))];
    const ok = (await pool.query("SELECT id FROM users WHERE active=true AND id = ANY($1)", [ids])).rows.map((r) => r.id);
    if (ok.length) alvos = ok;
  }
  for (const uid of alvos) {
    await pool.query("INSERT INTO lembretes(user_id,titulo,hora,tipo,dias,data,criado_por,repetir_min,ate) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [uid, titulo.trim(), hora, tipo, (tipo === "semana" || tipo === "mes") ? dias.map(Number) : [], tipo === "uma_vez" ? data : null, uid === req.user.id ? null : req.user.id, req.body.repetir_min ? Number(req.body.repetir_min) : null, req.body.repetir_min ? req.body.ate : null]);
  }
  res.json({ ok: true, criados: alvos.length });
});

router.patch("/:id", async (req, res) => {
  const b = req.body || {};
  if (Object.keys(b).length === 1 && "ativo" in b) {
    await pool.query("UPDATE lembretes SET ativo=$3 WHERE id=$1 AND (user_id=$2 OR criado_por=$2)", [req.params.id, req.user.id, !!b.ativo]);
    return res.json({ ok: true });
  }
  const erro = validar(b); if (erro) return res.status(400).json({ error: erro });
  await pool.query("UPDATE lembretes SET titulo=$3, hora=$4, tipo=$5, dias=$6, data=$7, repetir_min=$8, ate=$9 WHERE id=$1 AND (criado_por=$2 OR (user_id=$2 AND criado_por IS NULL))",
    [req.params.id, req.user.id, b.titulo.trim(), b.hora, b.tipo, (b.tipo === "semana" || b.tipo === "mes") ? b.dias.map(Number) : [], b.tipo === "uma_vez" ? b.data : null, b.repetir_min ? Number(b.repetir_min) : null, b.repetir_min ? b.ate : null]);
  res.json({ ok: true });
});

router.delete("/:id", async (req, res) => {
  await pool.query("DELETE FROM lembretes WHERE id=$1 AND (criado_por=$2 OR (user_id=$2 AND criado_por IS NULL))", [req.params.id, req.user.id]);
  res.json({ ok: true });
});

// Lembretes que já devem tocar agora (hora chegou, não deu ciente hoje, soneca vencida)

// ---------------------------------------------------------------
// Criar lembrete escrevendo uma frase ("lembrete ao André e Martins passar na minha sala hoje às 15:00")
// Com ANTHROPIC_API_KEY usa IA; sem a chave (ou se falhar) usa o leitor por regras.
// ---------------------------------------------------------------
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const DIAS_SEM = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const STOP = new Set(["minha", "sala", "hoje", "amanha", "lembrete", "colocar", "criar", "para", "pra", "pro", "ao", "aos", "as", "dia", "dias", "todo", "toda", "todos", "por", "favor", "que", "com", "uma", "um", "de", "da", "do", "na", "no", "em", "me", "eu"]);

function lerPorRegras(texto, usuarios, hoje) {
  let t = ` ${texto.trim()} `;
  const n = norm(t);
  // hora
  let hora = null, mh = n.match(/(?:as\s+)?\b(\d{1,2})\s*(?::|h)\s*(\d{2})?\b/) || n.match(/\bas\s+(\d{1,2})\b/);
  if (mh) { const h = Number(mh[1]), m = Number(mh[2] || 0); if (h < 24 && m < 60) hora = `${p2(h)}:${p2(m)}`; }
  // repetição / data
  let tipo = "uma_vez", dias = [], data = hojeStr(hoje);
  const dm = n.match(/\bdia\s+(\d{1,2})\b/);
  const semanais = Object.keys(DIAS_SEM).filter((d) => new RegExp(`\\b${d}s?\\b`).test(n));
  if (/\b(todos os dias|todo dia(?!\s+\d)|diariamente)\b/.test(n)) tipo = "diario";
  else if (/\b(dias uteis|segunda a sexta|seg a sex)\b/.test(n)) tipo = "uteis";
  else if (/\btod[oa]s?\b.*\bdia\s+\d{1,2}\b/.test(n) && dm) { tipo = "mes"; dias = [Number(dm[1])]; }
  else if (semanais.length && /\b(toda|todo|todas|todos|as|aos)\b/.test(n) && !/\bhoje|amanha\b/.test(n)) { tipo = "semana"; dias = semanais.map((d) => DIAS_SEM[d]); }
  else if (/\bamanha\b/.test(n)) { const d = new Date(hoje); d.setDate(d.getDate() + 1); data = hojeStr(d); }
  else if (semanais.length) { const alvo = DIAS_SEM[semanais[0]]; const d = new Date(hoje); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== alvo); data = hojeStr(d); }
  else if (dm) { const d = new Date(hoje); d.setDate(Number(dm[1])); if (d < new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) d.setMonth(d.getMonth() + 1); data = hojeStr(d); }
  // pessoas
  const mapa = {};
  for (const u of usuarios) for (const w of new Set(norm(u.name).split(/\s+/).filter((x) => x.length >= 3 && !STOP.has(x)))) (mapa[w] = mapa[w] || []).push(u);
  const pessoas = [], ambiguos = [], usados = new Set();
  const falaDeSi = /\b(me lembre|me lembra|me avisa|me avise|lembrar eu)\b/.test(n);
  for (const w of n.split(/[^a-z0-9]+/).filter(Boolean)) {
    if (!mapa[w] || usados.has(w) || STOP.has(w)) continue;
    usados.add(w);
    const opcoes = mapa[w];
    const ja = opcoes.find((u) => pessoas.some((p) => p.id === u.id));
    if (ja) continue;
    if (opcoes.length === 1) pessoas.push({ id: opcoes[0].id, name: opcoes[0].name });
    else ambiguos.push({ termo: w, opcoes: opcoes.map((u) => ({ id: u.id, name: u.name })) });
  }
  // título: apaga do texto original (mantendo acentos) nomes, hora e expressões de data
  const orig = texto.trim();
  const w = [...orig].map((c) => c.normalize("NFD")[0].toLowerCase()).join("");
  const keep = Array(orig.length).fill(true);
  const apaga = (re) => { for (const m of w.matchAll(re)) for (let i = m.index; i < m.index + m[0].length; i++) keep[i] = false; };
  apaga(/\b(colocar|criar|fazer)\s+(um\s+)?lembrete\b|\blembrete\b|\bme\s+lembr(a|e|ar)\b/g);
  for (const nome of usados) apaga(new RegExp(`\\b(?:(?:ao|aos|para|pra|pro|a)\\s+)?${nome}\\b(?:\\s+e\\b)?`, "g"));
  apaga(/\b(?:as|a)\s+\d{1,2}\s*(?::|h)\s*\d{0,2}\b/g); apaga(/\b\d{1,2}\s*(?::|h)\s*\d{0,2}\b/g); apaga(/\bas\s+\d{1,2}\b/g);
  apaga(/\b(hoje|amanha|todos os dias|todo dia|diariamente|dias uteis|segunda a sexta)\b/g);
  apaga(/\b(?:toda|todo|todas|todos|nas|nos|as|aos)?\s*(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)s?(?:-feira)?\b/g);
  apaga(/\b(?:todo\s+)?dia\s+\d{1,2}\b/g);
  let titulo = [...orig].filter((_, i) => keep[i]).join("").replace(/\s+/g, " ").trim();
  titulo = titulo.replace(/^(que|de|pra|para|e|ao|aos|a)\s+/i, "").replace(/\s+(as|às|a|e|em|no|na)$/i, "");
  if (titulo) titulo = titulo[0].toUpperCase() + titulo.slice(1);
  if (!hora) hora = ""; // o cartão pede
  if (tipo === "uma_vez" && hora && data === hojeStr(hoje) && hora <= `${p2(hoje.getHours())}:${p2(hoje.getMinutes())}` && !/\bhoje\b/.test(n)) { const d = new Date(hoje); d.setDate(d.getDate() + 1); data = hojeStr(d); }
  return { proposta: { titulo, hora, tipo, dias, data: tipo === "uma_vez" ? data : "" }, pessoas, ambiguos, falaDeSi };
}

async function lerPorIA(texto, usuarios, hoje) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || typeof fetch !== "function") return null;
  const sis = `Você transforma frases em lembretes. Hoje é ${hojeStr(hoje)} (${["domingo","segunda","terça","quarta","quinta","sexta","sábado"][hoje.getDay()]}), agora ${p2(hoje.getHours())}:${p2(hoje.getMinutes())}. Responda SOMENTE um JSON: {"titulo":"texto curto do que lembrar, sem nomes nem horário","hora":"HH:MM","tipo":"uma_vez|diario|uteis|semana|mes","dias":[números: dias da semana 0=domingo..6 para semana, dias do mês para mes],"data":"AAAA-MM-DD só para uma_vez","pessoas":["nomes citados exatamente como na lista, vazio se for só para quem escreve"]}. Pessoas disponíveis: ${usuarios.map((u) => u.name).join("; ")}.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: process.env.LEMBRETE_IA_MODELO || "claude-haiku-4-5", max_tokens: 400, system: sis, messages: [{ role: "user", content: texto }] }),
  });
  if (!r.ok) return null;
  const j = await r.json();
  const bruto = (j.content?.[0]?.text || "").match(/\{[\s\S]*\}/)?.[0];
  if (!bruto) return null;
  const o = JSON.parse(bruto);
  if (!TIPOS.includes(o.tipo) || !/^\d{2}:\d{2}$/.test(o.hora || "")) return null;
  const pessoas = [], ambiguos = [];
  for (const nome of o.pessoas || []) {
    const alvo = norm(nome).split(/\s+/).filter((x) => x.length >= 3);
    const ach = usuarios.filter((u) => alvo.every((w) => norm(u.name).split(/\s+/).includes(w)));
    if (ach.length === 1) pessoas.push({ id: ach[0].id, name: ach[0].name });
    else if (ach.length > 1) ambiguos.push({ termo: nome, opcoes: ach.map((u) => ({ id: u.id, name: u.name })) });
  }
  return { proposta: { titulo: String(o.titulo || "").trim(), hora: o.hora, tipo: o.tipo, dias: (o.dias || []).map(Number), data: o.tipo === "uma_vez" ? (o.data || hojeStr(hoje)) : "" }, pessoas, ambiguos };
}

router.post("/interpretar", async (req, res) => {
  try {
    const texto = String(req.body?.texto || "").trim();
    if (texto.length < 3) return res.status(400).json({ error: "Escreva o lembrete." });
    const hoje = new Date();
    const usuarios = req.user.role === "admin" ? (await pool.query("SELECT id, name FROM users WHERE active=true")).rows : [];
    let out = null, via = "regras";
    try { out = await lerPorIA(texto, usuarios, hoje); if (out) via = "ia"; } catch (e) { console.error("[lembretes] IA falhou:", e.message); }
    if (!out) out = lerPorRegras(texto, usuarios, hoje);
    res.json({ ...out, via, para_outros: req.user.role === "admin" });
  } catch (e) { console.error(e); res.status(500).json({ error: "Não consegui interpretar." }); }
});

router.get("/devidos", async (req, res) => {
  const agora = new Date(), hoje = hojeStr(agora), hm = `${p2(agora.getHours())}:${p2(agora.getMinutes())}`;
  const { rows } = await pool.query(
    `SELECT l.*, c.name AS de_nome, e.ciente, e.slot_ciente, e.soneca_ate FROM lembretes l
       LEFT JOIN users c ON c.id=l.criado_por
       LEFT JOIN lembrete_estado e ON e.lembrete_id=l.id AND e.data=$2
      WHERE l.user_id=$1 AND l.ativo=true ORDER BY l.hora, l.id`, [req.user.id, hoje]);
  const devidos = rows.map((l) => ({ l, slot: slotAtual(l, hm) }))
    .filter(({ l, slot }) => {
      if (!venceHoje(l, agora) || !slot) return false;
      const ack = l.slot_ciente || (l.ciente ? l.hora : null);
      return (!ack || slot > ack) && (!l.soneca_ate || new Date(l.soneca_ate) <= agora);
    })
    .map(({ l, slot }) => ({ id: l.id, titulo: l.titulo, hora: slot, de: l.de_nome || null }));
  res.json({ devidos });
});

router.post("/:id/ciente", async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM lembretes WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
  if (!rows.length) return res.status(404).json({ error: "Não encontrado." });
  const ag = new Date();
  const slot = slotAtual(rows[0], `${p2(ag.getHours())}:${p2(ag.getMinutes())}`) || rows[0].hora;
  await pool.query(`INSERT INTO lembrete_estado(lembrete_id,data,ciente,slot_ciente) VALUES($1,$2,true,$3)
    ON CONFLICT (lembrete_id,data) DO UPDATE SET ciente=true, slot_ciente=$3, soneca_ate=NULL`, [req.params.id, hojeStr(), slot]);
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
