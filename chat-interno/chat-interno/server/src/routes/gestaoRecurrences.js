// server/src/routes/gestaoRecurrences.js
// Rotinas do Painel Gestão — cadastro geral (a "receita") + lista de afazeres
// diária por pessoa (feito/não feito), isolado do resto do sistema.

const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { upload } = require('../middleware/upload');

router.use(requireAuth, requireAdmin);

// -------------------------------------------------------------
// Justificativa de rotinas não feitas (alerta no 1º acesso do dia)
// -------------------------------------------------------------
let justPronta = false;
async function garantirJustificativas() {
  if (justPronta) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS rotina_justificativas (
    id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data DATE NOT NULL, previstas INTEGER NOT NULL, pendentes INTEGER NOT NULL, rotinas JSONB NOT NULL DEFAULT '[]',
    texto TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aceita','recusada')),
    avaliado_por INTEGER REFERENCES users(id), avaliado_nome TEXT, avaliado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (user_id, data))`);
  justPronta = true;
}
const diasAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return chaveDia(d); };

// Primeiro dia recente (até 3 dias atrás) com rotina pendente e sem justificativa
async function pendenteDeJustificar(userId) {
  await garantirJustificativas();
  const { rows: dias } = await pool.query(
    `SELECT DISTINCT to_char(rc.occurrence_date,'YYYY-MM-DD') AS data
       FROM routine_completions rc JOIN task_recurrences r ON r.id = rc.recurrence_id
      WHERE rc.user_id=$1 AND rc.done=false AND rc.occurrence_date BETWEEN $2 AND $3
        AND NOT EXISTS (SELECT 1 FROM rotina_justificativas j WHERE j.user_id=rc.user_id AND j.data=rc.occurrence_date)
      ORDER BY 1`, [userId, diasAtras(3), diasAtras(1)]);
  if (!dias.length) return null;
  const data = dias[0].data;
  const { rows: lista } = await pool.query(
    `SELECT r.title, to_char(r.start_time,'HH24:MI') AS hora, rc.done
       FROM routine_completions rc JOIN task_recurrences r ON r.id = rc.recurrence_id
      WHERE rc.user_id=$1 AND rc.occurrence_date=$2 ORDER BY r.start_time NULLS LAST, r.title`, [userId, data]);
  const pend = lista.filter((x) => !x.done);
  return { data, previstas: lista.length, pendentes: pend.length, rotinas: pend.map((x) => ({ title: x.title, hora: x.hora })) };
}

router.get('/justificativa/pendente', async (req, res) => {
  try { res.json({ pendente: await pendenteDeJustificar(req.user.id) }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao verificar pendências' }); }
});

router.post('/justificativa', async (req, res) => {
  try {
    const texto = String(req.body?.texto || '').trim();
    if (texto.length < 10) return res.status(400).json({ error: 'Escreva a justificativa (mín. 10 caracteres).' });
    const p = await pendenteDeJustificar(req.user.id);
    if (!p) return res.json({ ok: true });
    await pool.query(
      `INSERT INTO rotina_justificativas(user_id,data,previstas,pendentes,rotinas,texto) VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id,data) DO NOTHING`, [req.user.id, p.data, p.previstas, p.pendentes, JSON.stringify(p.rotinas), texto]);
    try {
      const io = req.app.get('io');
      io?.emit('justificativas:updated');
      const chave = responsavelDe(req.user.name);
      const { rows: us } = await pool.query('SELECT id, name FROM users WHERE active = true');
      const gestor = us.find((u) => chaveGestor(u) === chave);
      if (gestor) io?.to(`user-${gestor.id}`).emit('gestao:notify', { titulo: 'Nova justificativa para avaliar', corpo: `${req.user.name} enviou uma justificativa de rotinas.` });
    } catch {}
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao salvar justificativa' }); }
});

// Gestores que avaliam justificativas / descontos (Kamila, André, Cássia e Vitória)
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const chaveGestor = (u) => {
  const n = semAcento(u?.name);
  if (/^kamila/.test(n)) return 'kamila';
  if (/^andre andrade/.test(n)) return 'andre';
  if (/^cassia/.test(n)) return 'cassia';
  if (/^vitoria/.test(n)) return 'vitoria';
  return null;
};
const ehGestor = (u) => !!chaveGestor(u);
const soGestor = (req, res, next) => (ehGestor(req.user) ? next() : res.status(403).json({ error: 'Apenas os gestores responsáveis.' }));
// Quem avalia cada pessoa: André → Fernando, Dubiel, Martins · Vitória → Erica ·
// Cássia → Jessica, Milena, Juliana, Brenda · Kamila → todos os demais (e a Kamila é avaliada pelo André)
function responsavelDe(nome) {
  const n = semAcento(nome);
  if (/^(fernando|dubiel|martins)\b/.test(n)) return 'andre';
  if (/^erica\b/.test(n)) return 'vitoria';
  if (/^(jessica|milena|juliana|brenda)\b/.test(n)) return 'cassia';
  if (/^kamila/.test(n)) return 'andre';
  return 'kamila';
}
// André master (usuário "admin") enxerga tudo; os demais só a própria equipe
const veTudo = (u) => u?.username === 'admin';
const podeVer = (u, nomePessoa) => veTudo(u) || responsavelDe(nomePessoa) === chaveGestor(u);

// Relatório das rotinas não realizadas de um dia (base do e-mail diário)
async function relatorioNaoFeitas(data) {
  await garantirJustificativas();
  const hoje = chaveDia(new Date());
  const horaAgora = new Date().toTimeString().slice(0, 5);
  const { rows } = await pool.query(
    `SELECT u.id AS user_id, u.name, r.title, to_char(r.start_time,'HH24:MI') AS hora, rc.done
       FROM routine_completions rc JOIN task_recurrences r ON r.id=rc.recurrence_id JOIN users u ON u.id=rc.user_id
      WHERE rc.occurrence_date=$1 ORDER BY u.name, r.start_time NULLS LAST, r.title`, [data]);
  const just = (await pool.query('SELECT user_id, status, texto FROM rotina_justificativas WHERE data=$1', [data])).rows;
  const por = {};
  for (const x of rows) {
    const p = (por[x.user_id] = por[x.user_id] || { user_id: x.user_id, nome: x.name, previstas: 0, feitas: 0, pendentes: [] });
    p.previstas++;
    if (x.done) p.feitas++;
    else if (data < hoje || !x.hora || x.hora <= horaAgora) p.pendentes.push({ title: x.title, hora: x.hora });
  }
  const pessoas = Object.values(por).filter((p) => p.pendentes.length).map((p) => {
    const j = just.find((z) => z.user_id === p.user_id);
    return { ...p, justificativa: j ? { status: j.status, texto: j.texto } : null };
  }).sort((a, b) => b.pendentes.length - a.pendentes.length);
  const previstas = rows.length, feitas = rows.filter((x) => x.done).length;
  return { data, previstas, feitas, pendentes: pessoas.reduce((n, p) => n + p.pendentes.length, 0), pessoas };
}
router.get('/relatorio-nao-feitas', soGestor, async (req, res) => {
  try {
    const data = /^\d{4}-\d{2}-\d{2}$/.test(req.query.data || '') ? req.query.data : chaveDia(new Date());
    const rel = await relatorioNaoFeitas(data);
    rel.pessoas = rel.pessoas.filter((p) => podeVer(req.user, p.nome));
    rel.pendentes = rel.pessoas.reduce((n, p) => n + p.pendentes.length, 0);
    res.json(rel);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao gerar relatório' }); }
});

// Gestão: lista, filtro por mês (AAAA-MM) e avaliação
// Descontos acumulados por pessoa (só justificativas recusadas), com o detalhe de cada uma
router.get('/descontos', soGestor, async (req, res) => {
  try {
    await garantirJustificativas();
    const { rows } = await pool.query(
      `SELECT j.id, j.user_id, u.name AS user_name, to_char(j.data,'YYYY-MM-DD') AS data, j.previstas, j.pendentes, j.rotinas,
              j.texto, j.avaliado_nome, j.avaliado_em
         FROM rotina_justificativas j JOIN users u ON u.id=j.user_id WHERE j.status='recusada' ORDER BY j.data DESC`);
    const por = {};
    for (const r of rows) {
      const p = (por[r.user_id] = por[r.user_id] || { user_id: r.user_id, nome: r.user_name, rotinas: 0, itens: [] });
      p.rotinas += r.pendentes; p.itens.push(r);
    }
    const pessoas = Object.values(por).filter((p) => podeVer(req.user, p.nome)).map((p) => ({ ...p, total: p.rotinas * 10 })).sort((a, b) => b.total - a.total);
    res.json({ valor_por_rotina: 10, total: pessoas.reduce((n, p) => n + p.total, 0), pessoas });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao calcular descontos' }); }
});

router.get('/justificativas', soGestor, async (req, res) => {
  try {
    await garantirJustificativas();
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : chaveDia(new Date()).slice(0, 7);
    const { rows } = await pool.query(
      `SELECT j.id, j.user_id, u.name AS user_name, to_char(j.data,'YYYY-MM-DD') AS data, j.previstas, j.pendentes, j.rotinas,
              j.texto, j.status, j.avaliado_nome, j.avaliado_em, j.criado_em
         FROM rotina_justificativas j JOIN users u ON u.id=j.user_id
        WHERE to_char(j.data,'YYYY-MM')=$1 ORDER BY (j.status='pendente') DESC, j.data DESC, u.name`, [mes]);
    res.json({ mes, valor_por_rotina: 10, justificativas: rows.filter((j) => podeVer(req.user, j.user_name)) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao listar justificativas' }); }
});

router.patch('/justificativas/:id', soGestor, async (req, res) => {
  try {
    const status = req.body?.status;
    if (!['aceita', 'recusada', 'pendente'].includes(status)) return res.status(400).json({ error: 'Status inválido' });
    const { rows: alvo } = await pool.query(`SELECT u.name FROM rotina_justificativas j JOIN users u ON u.id=j.user_id WHERE j.id=$1`, [req.params.id]);
    if (!alvo[0]) return res.status(404).json({ error: 'Justificativa não encontrada' });
    if (!podeVer(req.user, alvo[0].name)) return res.status(403).json({ error: 'Essa justificativa é avaliada por outro gestor.' });
    await pool.query(`UPDATE rotina_justificativas SET status=$2, avaliado_por=$3, avaliado_nome=$4, avaliado_em=now() WHERE id=$1`,
      [req.params.id, status, req.user.id, req.user.name]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erro ao avaliar' }); }
});

const DIAS_A_FRENTE = 14; // até quantos dias no futuro gera ocorrências de uma vez

// -------------------------------------------------------------
// Helpers de data (comparando ano/mês/dia, sem depender de fuso horário)
// -------------------------------------------------------------
function chaveDia(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function somarDias(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

// Intervalo [inicio, fim] do filtro de período: day = hoje, week = segunda até hoje,
// month = dia 1 até hoje, ou datas específicas (de/ate).
function intervaloPeriodo(query, padrao = 'day') {
  const hoje = new Date();
  const fim = query.ate || chaveDia(hoje);
  if (query.de) return { inicio: query.de, fim, periodo: 'custom' };
  const periodo = ['day', 'week', 'month'].includes(query.periodo) ? query.periodo : padrao;
  if (periodo === 'day') return { inicio: chaveDia(hoje), fim, periodo };
  if (periodo === 'week') {
    const dow = hoje.getDay(); // 0=domingo
    return { inicio: chaveDia(somarDias(hoje, -((dow + 6) % 7))), fim, periodo };
  }
  return { inicio: chaveDia(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), fim, periodo };
}

// A rotina "bate" com esse dia?
function diaCombina(recorrencia, date) {
  const diaSemana = date.getDay(); // 0=domingo ... 6=sábado
  switch (recorrencia.recurrence_type) {
    case 'daily':
      return true;
    case 'weekdays':
      return diaSemana >= 1 && diaSemana <= 5;
    case 'specific_days':
      return (recorrencia.days_of_week || []).includes(diaSemana);
    case 'monthly':
      return date.getDate() === recorrencia.day_of_month;
    case 'monthly_days':
      return (recorrencia.days_of_week || []).includes(date.getDate());
    case 'second_saturday':
      return diaSemana === 6 && date.getDate() >= 8 && date.getDate() <= 14;
    default:
      return false;
  }
}

/**
 * Limpa "a fazer" que não fazem mais sentido: de pessoas que saíram da rotina,
 * de rotinas desativadas e, se pedido, as pendentes de hoje em diante (quando
 * dia/horário/período mudou — depois elas são geradas de novo certinho).
 * Nunca mexe no que já foi marcado como feito (histórico).
 */
async function limparOcorrenciasObsoletas(recurrenceId = null, refazerFuturas = false) {
  const filtro = recurrenceId ? 'AND rc.recurrence_id = $1' : '';
  const params = recurrenceId ? [recurrenceId] : [];
  await pool.query(
    `DELETE FROM routine_completions rc
     WHERE rc.done = FALSE ${filtro}
       AND (
         NOT EXISTS (SELECT 1 FROM recurrence_assignees ra WHERE ra.recurrence_id = rc.recurrence_id AND ra.user_id = rc.user_id)
         OR NOT EXISTS (SELECT 1 FROM task_recurrences r WHERE r.id = rc.recurrence_id AND r.active = TRUE)
         OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = rc.user_id AND u.active = TRUE)
         OR EXISTS (SELECT 1 FROM task_recurrences r WHERE r.id = rc.recurrence_id AND r.end_date IS NOT NULL AND rc.occurrence_date > r.end_date)
         ${refazerFuturas ? "OR rc.occurrence_date >= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date" : ''}
       )`,
    params
  );
}

/** Gera as linhas de "a fazer" (routine_completions) dos próximos dias, uma por
 * responsável, pra cada dia que a rotina deveria acontecer. Pode rodar quantas
 * vezes for — o índice único (recurrence_id, user_id, occurrence_date) impede duplicar.
 */
async function gerarOcorrenciasDaRotina(recorrencia) {
  await limparOcorrenciasObsoletas(recorrencia.id);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const inicio = new Date(recorrencia.start_date) > hoje ? new Date(recorrencia.start_date) : hoje;
  const fimJanela = somarDias(hoje, DIAS_A_FRENTE);
  const fimRotina = recorrencia.end_date ? new Date(recorrencia.end_date) : null;

  const assignees = await pool.query(
    'SELECT user_id FROM recurrence_assignees WHERE recurrence_id = $1',
    [recorrencia.id]
  );
  if (assignees.rows.length === 0) return 0;

  let criadas = 0;
  for (let d = new Date(inicio); d <= fimJanela; d = somarDias(d, 1)) {
    if (fimRotina && d > fimRotina) break;
    if (!diaCombina(recorrencia, d)) continue;

    for (const a of assignees.rows) {
      const resultado = await pool.query(
        `INSERT INTO routine_completions (recurrence_id, user_id, occurrence_date)
         VALUES ($1, $2, $3)
         ON CONFLICT (recurrence_id, user_id, occurrence_date) DO NOTHING
         RETURNING id`,
        [recorrencia.id, a.user_id, chaveDia(d)]
      );
      if (resultado.rows[0]) criadas++;
    }
  }
  return criadas;
}

/** Gera ocorrências de TODAS as rotinas ativas. Chamada pelo servidor sozinho e também sob demanda. */
async function gerarTodasAsOcorrencias() {
  await limparOcorrenciasObsoletas();
  const { rows } = await pool.query('SELECT * FROM task_recurrences WHERE active = TRUE');
  let total = 0;
  for (const r of rows) total += await gerarOcorrenciasDaRotina(r);
  return total;
}

async function hydrateRecurrence(id) {
  const { rows } = await pool.query(
    `SELECT r.*, u.name AS created_by_name FROM task_recurrences r
     JOIN users u ON u.id = r.created_by WHERE r.id = $1`,
    [id]
  );
  const rec = rows[0];
  if (!rec) return null;

  const assignees = await pool.query(
    `SELECT usr.id, usr.name, usr.avatar_url FROM recurrence_assignees ra
     JOIN users usr ON usr.id = ra.user_id WHERE ra.recurrence_id = $1 ORDER BY usr.name`,
    [id]
  );
  return { ...rec, assignees: assignees.rows };
}

// -------------------------------------------------------------
// GET /api/gestao/recurrences — cadastro geral de rotinas (visível a qualquer ADM)
// -------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT id FROM task_recurrences ORDER BY created_at DESC');
    const recorrencias = [];
    for (const r of rows) recorrencias.push(await hydrateRecurrence(r.id));
    res.json({ recurrences: recorrencias });
  } catch (err) {
    console.error('Erro ao listar rotinas:', err);
    res.status(500).json({ error: 'Erro ao listar rotinas' });
  }
});

// -------------------------------------------------------------
// POST /api/gestao/recurrences — criar rotina (já gera as próximas ocorrências)
// -------------------------------------------------------------
router.post('/', async (req, res) => {
  try {
    const { title, description, priority, recurrence_type, days_of_week, day_of_month, start_time, start_date, end_date, assignee_ids } = req.body;

    if (!title || !title.trim()) return res.status(400).json({ error: 'Título é obrigatório' });
    if (priority && !['low', 'medium', 'high'].includes(priority)) {
      return res.status(400).json({ error: 'Prioridade inválida' });
    }
    if (!['daily', 'weekdays', 'specific_days', 'monthly', 'monthly_days', 'second_saturday'].includes(recurrence_type)) {
      return res.status(400).json({ error: 'Tipo de repetição inválido' });
    }
    if (recurrence_type === 'specific_days' && (!days_of_week || days_of_week.length === 0)) {
      return res.status(400).json({ error: 'Escolha pelo menos um dia da semana' });
    }
    if (recurrence_type === 'monthly_days' && (!Array.isArray(days_of_week) || days_of_week.length === 0)) {
      return res.status(400).json({ error: 'Escolha pelo menos um dia do mês' });
    }
    if (recurrence_type === 'monthly' && !day_of_month) {
      return res.status(400).json({ error: 'Escolha o dia do mês' });
    }
    if (!Array.isArray(assignee_ids) || assignee_ids.length === 0) {
      return res.status(400).json({ error: 'Escolha ao menos um responsável' });
    }

    const result = await pool.query(
      `INSERT INTO task_recurrences
        (title, description, priority, recurrence_type, days_of_week, day_of_month, start_time, start_date, end_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        title.trim(), description || null, priority || 'medium', recurrence_type,
        (recurrence_type === 'specific_days' || recurrence_type === 'monthly_days') ? days_of_week : [],
        recurrence_type === 'monthly' ? day_of_month : null,
        start_time || null, start_date || new Date().toISOString().slice(0, 10), end_date || null,
        req.user.id,
      ]
    );
    const recurrenceId = result.rows[0].id;

    for (const userId of assignee_ids) {
      await pool.query(
        'INSERT INTO recurrence_assignees (recurrence_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [recurrenceId, userId]
      );
    }

    const { rows: recRows } = await pool.query('SELECT * FROM task_recurrences WHERE id = $1', [recurrenceId]);
    const criadas = await gerarOcorrenciasDaRotina(recRows[0]);

    res.status(201).json({ recurrence: await hydrateRecurrence(recurrenceId), ocorrencias_criadas: criadas });
  } catch (err) {
    console.error('Erro ao criar rotina:', err);
    res.status(500).json({ error: 'Erro ao criar rotina' });
  }
});

// -------------------------------------------------------------
// PATCH /api/gestao/recurrences/:id — editar / pausar / reativar
// -------------------------------------------------------------
router.patch('/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await pool.query('SELECT * FROM task_recurrences WHERE id = $1', [id]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Rotina não encontrada' });

    const { title, description, priority, recurrence_type, days_of_week, day_of_month, start_time, start_date, end_date, active, assignee_ids } = req.body;

    const fields = [];
    const params = [];
    let i = 1;
    const set = (coluna, valor) => { fields.push(`${coluna} = $${i++}`); params.push(valor); };

    if (title !== undefined) set('title', title.trim());
    if (description !== undefined) set('description', description || null);
    if (priority !== undefined) set('priority', priority);
    if (recurrence_type !== undefined) set('recurrence_type', recurrence_type);
    if (days_of_week !== undefined) set('days_of_week', days_of_week);
    if (day_of_month !== undefined) set('day_of_month', day_of_month);
    if (start_time !== undefined) set('start_time', start_time);
    if (start_date !== undefined) set('start_date', start_date);
    if (end_date !== undefined) set('end_date', end_date);
    if (active !== undefined) set('active', active);

    if (fields.length > 0) {
      fields.push('updated_at = NOW()');
      params.push(id);
      await pool.query(`UPDATE task_recurrences SET ${fields.join(', ')} WHERE id = $${i}`, params);
    }

    if (Array.isArray(assignee_ids)) {
      await pool.query('DELETE FROM recurrence_assignees WHERE recurrence_id = $1', [id]);
      for (const userId of assignee_ids) {
        await pool.query(
          'INSERT INTO recurrence_assignees (recurrence_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [id, userId]
        );
      }
    }

    const { rows: atualizada } = await pool.query('SELECT * FROM task_recurrences WHERE id = $1', [id]);
    const mudouAgenda = [recurrence_type, days_of_week, day_of_month, start_time, start_date, end_date].some((v) => v !== undefined);
    await limparOcorrenciasObsoletas(id, mudouAgenda);
    if (atualizada[0].active) await gerarOcorrenciasDaRotina(atualizada[0]);

    res.json({ recurrence: await hydrateRecurrence(id) });
  } catch (err) {
    console.error('Erro ao atualizar rotina:', err);
    res.status(500).json({ error: 'Erro ao atualizar rotina' });
  }
});

// POST /api/gestao/recurrences/import-lideranca -> apaga TODAS as rotinas atuais e sobe as da liderança
// (documento "Rotina liderança"). Só mexe em algo se TODAS as pessoas forem encontradas pelo nome.
router.post('/import-lideranca', async (req, res) => {
  const { SEG_SEX, SEMANAIS, SABADO_TREINAMENTO, PESSOAS } = require('./rotinasLideranca');
  const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const client = await pool.connect();
  try {
    const { rows: usuarios } = await client.query("SELECT id, name FROM users WHERE active = true AND role = 'admin'");
    const ids = {};
    const problemas = [];
    for (const [chave, busca] of Object.entries(PESSOAS)) {
      const achados = usuarios.filter((u) => norm(u.name).includes(busca));
      if (achados.length === 1) ids[chave] = achados[0].id;
      else problemas.push({ pessoa: chave, encontrados: achados.map((u) => u.name) });
    }
    if (problemas.length) {
      return res.status(409).json({ error: 'Não achei exatamente 1 usuário administrador ativo para: ' + problemas.map((p) => `${p.pessoa} (${p.encontrados.length ? p.encontrados.join(' / ') : 'nenhum'})`).join('; ') + '. Nada foi alterado.', problemas });
    }

    const hoje = new Date().toISOString().slice(0, 10);
    const novas = [];
    for (const [pessoa, itens] of Object.entries(SEG_SEX)) {
      for (const [ini, fim, titulo, desc] of itens) {
        novas.push({ pessoa, titulo, desc: [fim ? `Das ${ini} às ${fim}` : null, desc].filter(Boolean).join(' — ') || null, tipo: 'weekdays', dias: [], hora: ini });
      }
    }
    for (const [pessoa, itens] of Object.entries(SEMANAIS)) {
      for (const [dias, hora, titulo, desc] of itens) {
        novas.push({ pessoa, titulo, desc: desc || null, tipo: dias.length === 5 ? 'weekdays' : 'specific_days', dias: dias.length === 5 ? [] : dias, hora });
      }
      novas.push({ pessoa, titulo: SABADO_TREINAMENTO, desc: null, tipo: 'second_saturday', dias: [], hora: null });
    }

    await client.query('BEGIN');
    const { rowCount: apagadas } = await client.query('DELETE FROM task_recurrences');
    for (const n of novas) {
      const { rows } = await client.query(
        `INSERT INTO task_recurrences (title, description, priority, recurrence_type, days_of_week, start_time, start_date, created_by)
         VALUES ($1,$2,'medium',$3,$4,$5,$6,$7) RETURNING id`,
        [n.titulo, n.desc, n.tipo, n.dias, n.hora, hoje, req.user.id]
      );
      await client.query('INSERT INTO recurrence_assignees (recurrence_id, user_id) VALUES ($1,$2)', [rows[0].id, ids[n.pessoa]]);
    }
    await client.query('COMMIT');
    gerarTodasAsOcorrencias().catch((e) => console.error('[rotinas] erro ao gerar após importação:', e));
    res.json({ ok: true, apagadas, criadas: novas.length });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao importar rotinas da liderança:', err);
    res.status(500).json({ error: 'Erro ao importar as rotinas. Nada foi alterado.' });
  } finally {
    client.release();
  }
});

// -------------------------------------------------------------
// DELETE /api/gestao/recurrences/:id
// -------------------------------------------------------------
router.delete('/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM task_recurrences WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Rotina não encontrada' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao apagar rotina:', err);
    res.status(500).json({ error: 'Erro ao apagar rotina' });
  }
});

// -------------------------------------------------------------
// POST /api/gestao/recurrences/generate — gera na hora (botão manual)
// -------------------------------------------------------------
router.post('/generate', async (req, res) => {
  try {
    const total = await gerarTodasAsOcorrencias();
    res.json({ ok: true, ocorrencias_criadas: total });
  } catch (err) {
    console.error('Erro ao gerar ocorrências:', err);
    res.status(500).json({ error: 'Erro ao gerar ocorrências' });
  }
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/minhas — "Minha Rotina": só as MINHAS ocorrências,
// de hoje (e um resumo dos últimos dias) — nunca as de outra pessoa.
// -------------------------------------------------------------
router.get('/minhas', async (req, res) => {
  try {
    const hoje = chaveDia(new Date());
    const { rows } = await pool.query(
      `SELECT rc.id, rc.occurrence_date, rc.done, rc.done_at, r.id AS recurrence_id, r.title, r.description, r.priority, r.start_time
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       WHERE rc.user_id = $1 AND rc.occurrence_date = $2
       ORDER BY r.start_time NULLS LAST, r.title`,
      [req.user.id, hoje]
    );

    // Resumo dos últimos 7 dias (pra pessoa ver como andou a semana)
    const { rows: semana } = await pool.query(
      `SELECT occurrence_date, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE done)::int AS feitas
       FROM routine_completions
       WHERE user_id = $1 AND occurrence_date BETWEEN $2 AND $3
       GROUP BY occurrence_date ORDER BY occurrence_date`,
      [req.user.id, chaveDia(somarDias(new Date(), -6)), hoje]
    );

    res.json({ hoje: rows, resumoSemana: semana });
  } catch (err) {
    console.error('Erro ao buscar minhas rotinas:', err);
    res.status(500).json({ error: 'Erro ao buscar suas rotinas' });
  }
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/minhas/atrasadas-count — pro contador vermelho
// no menu lateral (Chat) e na faixa de avisos.
// -------------------------------------------------------------
router.get('/minhas/atrasadas-count', async (req, res) => {
  try {
    const hoje = chaveDia(new Date());
    const horaAgora = new Date().toTimeString().slice(0, 5);
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       WHERE rc.user_id = $1 AND rc.occurrence_date = $2 AND rc.done = false
         AND r.start_time IS NOT NULL AND r.start_time <= $3`,
      [req.user.id, hoje, horaAgora]
    );
    res.json({ count: rows[0].total });
  } catch (err) {
    console.error('Erro ao contar rotinas atrasadas:', err);
    res.status(500).json({ error: 'Erro ao contar rotinas atrasadas' });
  }
});

// GET /minhas/pendentes-count — quantas rotinas de hoje ainda faltam (contador do menu)
router.get('/minhas/pendentes-count', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM routine_completions
       WHERE user_id = $1 AND occurrence_date = $2 AND done = false`,
      [req.user.id, chaveDia(new Date())]
    );
    res.json({ count: rows[0].total });
  } catch (err) {
    console.error('Erro ao contar rotinas pendentes:', err);
    res.status(500).json({ error: 'Erro ao contar rotinas pendentes' });
  }
});

// -------------------------------------------------------------
// PATCH /api/gestao/recurrences/completions/:id — marcar feito / não feito
// (só a própria pessoa marca a própria rotina). Aceita "nota" (relato) opcional
// e avisa todo mundo quando conclui, igual uma notificação de mensagem.
// -------------------------------------------------------------
router.patch('/completions/:id', async (req, res) => {
  try {
    const { done, nota, anexo_url, anexo_nome } = req.body;
    const campos = ['done = $1', 'done_at = $2'];
    const valores = [!!done, done ? new Date() : null];
    let i = 3;
    if (nota !== undefined) { campos.push(`nota = $${i++}`); valores.push(nota || null); }
    if (anexo_url !== undefined) { campos.push(`anexo_url = $${i++}`); valores.push(anexo_url || null); }
    if (anexo_nome !== undefined) { campos.push(`anexo_nome = $${i++}`); valores.push(anexo_nome || null); }
    valores.push(req.params.id, req.user.id);
    const { rows } = await pool.query(
      `UPDATE routine_completions SET ${campos.join(', ')}
       WHERE id = $${i++} AND user_id = $${i} RETURNING *`,
      valores
    );
    if (!rows[0]) return res.status(404).json({ error: 'Rotina não encontrada ou não é sua.' });

    // Quando marca como FEITA, avisa todo mundo — igual uma notificação de mensagem
    if (done) {
      const io = req.app.get('io');
      if (io) {
        const { rows: infoRotina } = await pool.query(
          `SELECT r.title FROM task_recurrences r WHERE r.id = (
             SELECT recurrence_id FROM routine_completions WHERE id = $1
           )`,
          [req.params.id]
        );
        io.emit('gestao:notify', {
          titulo: 'Rotina concluída',
          corpo: `${req.user.name} concluiu: ${infoRotina[0]?.title || 'uma rotina'}`,
        });
      }
    }

    res.json({ completion: rows[0] });
  } catch (err) {
    console.error('Erro ao marcar rotina:', err);
    res.status(500).json({ error: 'Erro ao marcar rotina' });
  }
});

// POST /api/gestao/recurrences/completions/upload -> sobe um arquivo pra anexar numa rotina do dia
router.post('/completions/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
  res.json({ url: `/uploads/${req.file.filename}`, name: req.file.originalname });
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/equipe-hoje
// Cumprimento de rotina de HOJE por pessoa (quem fez, quem não fez, %) mais a
// lista completa de quem está atrasado. Usado pelo Dashboard, aba "Toda a
// equipe". Não substitui nada — é adicional às rotas que já existiam.
// -------------------------------------------------------------
router.get('/equipe-hoje', async (req, res) => {
  try {
    const { rows: porPessoa } = await pool.query(
      `SELECT u.id, u.name, u.avatar_url, u.color,
              COUNT(rc.id)::int AS total,
              COUNT(rc.id) FILTER (WHERE rc.done)::int AS feitas
       FROM users u
       LEFT JOIN routine_completions rc
         ON rc.user_id = u.id AND rc.occurrence_date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
       WHERE u.active = true
       GROUP BY u.id, u.name, u.avatar_url, u.color
       HAVING COUNT(rc.id) > 0
       ORDER BY u.name`
    );

    const { rows: pendentes } = await pool.query(
      `SELECT rc.id, rc.done, r.title, r.start_time,
              u.id AS user_id, u.name AS user_name, u.avatar_url
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       JOIN users u ON u.id = rc.user_id
       WHERE rc.occurrence_date = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AND rc.done = false
       ORDER BY r.start_time NULLS LAST, u.name`
    );

    // "Atrasada" é a que já passou do horário marcado e continua sem fazer
    const agora = new Date();
    const jaPassou = (horaStr) => {
      if (!horaStr) return false;
      const [h, m] = horaStr.split(':').map(Number);
      const limite = new Date();
      limite.setHours(h, m, 0, 0);
      return agora > limite;
    };

    res.json({
      por_pessoa: porPessoa.map((p) => ({
        ...p,
        percentual: p.total > 0 ? Math.round((p.feitas / p.total) * 100) : 0,
      })),
      pendentes: pendentes.map((p) => ({ ...p, atrasada: jaPassou(p.start_time) })),
    });
  } catch (err) {
    console.error('Erro ao montar visão da equipe:', err);
    res.status(500).json({ error: 'Erro ao montar visão da equipe' });
  }
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/visao-geral-hoje?assignee_id=opcional
// Dados reais de HOJE pra tela Visão Geral/Dashboard: quantos planejados/
// concluídos/atrasados, quais precisam de atenção, quais ainda vêm, e o que
// foi concluído recentemente — mais os KPIs extras de tarefas, alinhamentos
// e treinamentos. Tudo calculado na hora, nada é guardado à parte.
// -------------------------------------------------------------
router.get('/visao-geral-hoje', async (req, res) => {
  try {
    const assigneeId = req.query.assignee_id ? Number(req.query.assignee_id) : null;
    const { inicio, fim, periodo } = intervaloPeriodo(req.query, 'day');
    const { rows } = await pool.query(
      `SELECT rc.id, rc.done, rc.done_at, rc.occurrence_date, r.title, r.start_time, u.id AS user_id, u.name AS user_name, u.avatar_url
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       JOIN users u ON u.id = rc.user_id
       WHERE rc.occurrence_date >= $2::date AND rc.occurrence_date <= $3::date
         AND ($1::int IS NULL OR rc.user_id = $1)
       ORDER BY rc.occurrence_date, r.start_time NULLS LAST, r.title`,
      [assigneeId, inicio, fim]
    );

    const agora = new Date();
    const hojeChave = chaveDia(agora);
    const diaDe = (r) => (r.occurrence_date instanceof Date ? chaveDia(r.occurrence_date) : String(r.occurrence_date).slice(0, 10));
    // Atrasada: dia anterior a hoje não feito, ou hoje depois do horário marcado
    const jaPassou = (r) => {
      const dia = diaDe(r);
      if (dia < hojeChave) return true;
      if (dia > hojeChave || !r.start_time) return false;
      const [h, m] = r.start_time.split(':').map(Number);
      const limite = new Date();
      limite.setHours(h, m, 0, 0);
      return agora > limite;
    };

    const planejadas = rows.length;
    const concluidas = rows.filter((r) => r.done).length;
    const atrasadasRows = rows.filter((r) => !r.done && jaPassou(r));
    const atrasadas = atrasadasRows.length;

    const proximasRows = rows.filter((r) => !r.done && !jaPassou(r) && r.start_time && diaDe(r) === hojeChave);

    const recentesRows = rows
      .filter((r) => r.done && r.done_at)
      .sort((a, b) => new Date(b.done_at) - new Date(a.done_at));

    const formatar = (r) => ({
      id: r.id, title: r.title, start_time: r.start_time,
      user_name: r.user_name, avatar_url: r.avatar_url, done_at: r.done_at,
    });

    // KPIs extras — tarefas em aberto, alinhamentos e treinamentos pendentes.
    // Ficam dentro deste mesmo endpoint pra tela ler tudo numa chamada só.
    const filtroUser = assigneeId ? 'AND EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = $1)' : '';
    const { rows: tarefasRows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM tasks t
       WHERE t.status NOT IN ('done','canceled') ${filtroUser}`,
      assigneeId ? [assigneeId] : []
    );

    const filtroFeedback = assigneeId
      ? 'WHERE f.id IN (SELECT feedback_id FROM feedback_recipients WHERE user_id = $1)'
      : '';
    const { rows: feedbacksRows } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM feedback_recipients fr WHERE fr.feedback_id = f.id AND fr.acknowledged_at IS NULL
         ))::int AS concluidos,
         COUNT(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM feedback_recipients fr WHERE fr.feedback_id = f.id AND fr.acknowledged_at IS NULL
         ))::int AS pendentes
       FROM feedbacks f ${filtroFeedback}`,
      assigneeId ? [assigneeId] : []
    );

    const filtroTrilha = assigneeId ? 'AND tp.user_id = $1' : '';
    const { rows: trilhaRows } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE tp.concluido_em IS NOT NULL)::int AS concluidos,
         COUNT(*) FILTER (WHERE tp.concluido_em IS NULL)::int AS pendentes
       FROM trilha_progresso tp
       WHERE 1=1 ${filtroTrilha}`,
      assigneeId ? [assigneeId] : []
    );

    res.json({
      periodo,
      inicio,
      fim,
      planejadas,
      concluidas,
      atrasadas,
      percentual: planejadas > 0 ? Math.round((concluidas / planejadas) * 100) : 0,
      atencao: atrasadasRows.slice(0, 5).map(formatar),
      proximas: proximasRows.slice(0, 5).map(formatar),
      recentes: recentesRows.slice(0, 5).map(formatar),
      tarefasPendentes: tarefasRows[0]?.total || 0,
      feedbacksPendentes: feedbacksRows[0]?.pendentes || 0,
      feedbacksConcluidos: feedbacksRows[0]?.concluidos || 0,
      treinamentosPendentes: trilhaRows[0]?.pendentes || 0,
      treinamentosConcluidos: trilhaRows[0]?.concluidos || 0,
    });
  } catch (err) {
    console.error('Erro ao montar visão geral de hoje:', err);
    res.status(500).json({ error: 'Erro ao montar visão geral de hoje' });
  }
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/pessoa-resumo?assignee_id=&periodo=day|week|month
// OU &de=&ate= — lista as rotinas feitas e pendentes de UMA pessoa no
// período. Usado no "Resumo de atividades" que abre ao clicar numa pessoa
// em "Desempenho da equipe".
// -------------------------------------------------------------
router.get('/pessoa-resumo', async (req, res) => {
  try {
    const assigneeId = Number(req.query.assignee_id);
    if (!assigneeId) return res.status(400).json({ error: 'Pessoa não informada' });

    const hoje = new Date();
    const { inicio: dataInicio, fim: dataFim } = intervaloPeriodo(req.query, 'day');

    const { rows } = await pool.query(
      `SELECT rc.id, rc.done, rc.done_at, rc.occurrence_date,
              r.title, r.priority, r.start_time
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       WHERE rc.user_id = $1 AND rc.occurrence_date >= $2 AND rc.occurrence_date <= $3
       ORDER BY rc.occurrence_date DESC, r.start_time NULLS LAST, r.title`,
      [assigneeId, dataInicio, dataFim]
    );

    // occurrence_date vem como Date do Postgres — a tela espera "AAAA-MM-DD"
    const normalizar = (r) => ({
      id: r.id,
      title: r.title,
      priority: r.priority,
      start_time: r.start_time,
      occurrence_date: r.occurrence_date instanceof Date ? chaveDia(r.occurrence_date) : String(r.occurrence_date).slice(0, 10),
    });

    const feitas = rows.filter((r) => r.done).map(normalizar);
    const pendentes = rows.filter((r) => !r.done).map(normalizar);

    res.json({
      total: rows.length,
      feitas,
      pendentes,
      percentual: rows.length > 0 ? Math.round((feitas.length / rows.length) * 100) : 0,
    });
  } catch (err) {
    console.error('Erro ao montar resumo da pessoa:', err);
    res.status(500).json({ error: 'Erro ao montar resumo da pessoa' });
  }
});

// -------------------------------------------------------------
// GET /api/gestao/recurrences/ranking/dados?periodo=day|week|month OU de=&ate=
// &assignee_id=opcional — ranking de cumprimento das rotinas (feitas ÷
// previstas). Aceita tanto um período pronto quanto datas específicas.
// -------------------------------------------------------------
router.get('/ranking/dados', async (req, res) => {
  try {
    const { inicio: dataInicio, fim: dataFim } = intervaloPeriodo(req.query, 'week');

    const filtroAssignee = req.query.assignee_id ? 'AND u.id = $3' : '';
    const params = [dataInicio, dataFim];
    if (req.query.assignee_id) params.push(req.query.assignee_id);

    // Só considera dias que já passaram (ou hoje) — não faz sentido cobrar rotina do futuro
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.avatar_url, u.color,
              COUNT(rc.*)::int AS total,
              COUNT(*) FILTER (WHERE rc.done)::int AS feitas
       FROM routine_completions rc
       JOIN users u ON u.id = rc.user_id
       WHERE rc.occurrence_date >= $1 AND rc.occurrence_date <= $2 ${filtroAssignee}
       GROUP BY u.id
       ORDER BY (COUNT(*) FILTER (WHERE rc.done))::float / GREATEST(COUNT(rc.*), 1) DESC, feitas DESC`,
      params
    );

    const ranking = rows.map((r) => ({
      ...r,
      percentual: r.total > 0 ? Math.round((r.feitas / r.total) * 100) : 0,
    }));

    res.json({ periodo: req.query.periodo || 'custom', ranking });
  } catch (err) {
    console.error('Erro ao montar ranking:', err);
    res.status(500).json({ error: 'Erro ao montar ranking' });
  }
});

// -------------------------------------------------------------
// Lembretes automáticos: 15 e 5 minutos antes do horário marcado de uma
// rotina ainda não feita. Chamado pelo servidor a cada minuto.
// -------------------------------------------------------------
async function verificarLembretesRotinas(io) {
  const janelas = [
    { coluna: 'reminder_15_sent', de: '14 minutes', ate: '16 minutes', texto: 'Faltam 15 minutos' },
    { coluna: 'reminder_5_sent', de: '4 minutes', ate: '6 minutes', texto: 'Faltam 5 minutos' },
  ];

  for (const j of janelas) {
    const { rows } = await pool.query(
      `SELECT rc.id, rc.user_id, r.title
       FROM routine_completions rc
       JOIN task_recurrences r ON r.id = rc.recurrence_id
       WHERE r.start_time IS NOT NULL AND rc.done = false AND rc.${j.coluna} = false
         AND (rc.occurrence_date + r.start_time) BETWEEN now() + interval '${j.de}' AND now() + interval '${j.ate}'`
    );
    if (rows.length === 0) continue;

    for (const r of rows) {
      io?.to(`user-${r.user_id}`).emit('gestao:notify', {
        titulo: 'Lembrete de rotina',
        corpo: `${j.texto}: ${r.title}`,
      });
    }
    const ids = [...new Set(rows.map((r) => r.id))];
    await pool.query(`UPDATE routine_completions SET ${j.coluna} = true WHERE id = ANY($1::int[])`, [ids]);
  }
}

module.exports = { router, limparOcorrenciasObsoletas, gerarTodasAsOcorrencias, gerarOcorrenciasDaRotina, verificarLembretesRotinas };
