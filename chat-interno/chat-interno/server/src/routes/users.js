const express = require("express");
const bcrypt = require("bcryptjs");
const { pool } = require("../db");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { sincronizarLideranca } = require("../utils/lideranca");

const router = express.Router();

// GET /api/users -> lista todos os operadores (usado pelo ADM p/ montar grupos e ver a lista de conversas)
router.get("/", requireAuth, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT id, name, username, role, color, avatar_url, active FROM users WHERE role = 'operator' AND active = true ORDER BY name"
  );
  res.json({ users: rows });
});

// GET /api/users/directory -> lista básica de todo mundo ativo (id, nome, foto, cargo),
// aberta pra qualquer pessoa logada — usada só pelo painel de "quem está online".
// Não expõe username nem outros dados de gestão de conta.
router.get("/directory", requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT id, name, role, color, avatar_url FROM users WHERE active = true ORDER BY name"
  );
  res.json({ users: rows });
});

// GET /api/users/manage -> lista TODOS os usuários (admins + operadores) para a tela de gestão de acessos
router.get("/manage", requireAuth, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT id, name, username, role, color, avatar_url, active, created_at, last_seen_at, last_login_at, auto_inativado_em FROM users ORDER BY role DESC, name"
  );
  res.json({ users: rows });
});

// POST /api/users -> ADM cria um novo usuário (operador ou outro admin)
router.post("/", requireAuth, requireAdmin, async (req, res) => {
  const { name, username, password, role, color } = req.body || {};
  if (!name || !username || !password || !["admin", "operator"].includes(role)) {
    return res.status(400).json({ error: "Preencha nome, usuário, senha e um cargo válido." });
  }
  const password_hash = await bcrypt.hash(password, 10);
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (name, username, password_hash, role, color)
       VALUES ($1, $2, $3, $4, COALESCE($5, '#2F6FED'))
       RETURNING id, name, username, role, color, active`,
      [name, username.trim().toLowerCase(), password_hash, role, color || null]
    );
    if (rows[0].role === "admin") await sincronizarLideranca();
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Já existe um usuário com esse username." });
    console.error(err);
    res.status(500).json({ error: "Erro ao criar usuário." });
  }
});

// PATCH /api/users/:id -> ADM edita o nome (e opcionalmente usuário/cor) de qualquer pessoa, inclusive a si mesmo
router.patch("/:id", requireAuth, requireAdmin, async (req, res) => {
  // O usuário de login é fixo: não pode ser alterado depois de criado (ignora qualquer "username" enviado)
  const { name, color, role } = req.body || {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "O nome não pode ficar vazio." });
  }
  if (role && role !== "admin" && role !== "operator") {
    return res.status(400).json({ error: "Tipo de usuário inválido." });
  }
  // Ninguém pode trocar o próprio tipo — evita a pessoa se rebaixar (ou promover)
  // sem querer e ficar sem acesso de ADM pra desfazer.
  if (role && Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: "Você não pode trocar o próprio tipo de usuário." });
  }
  try {
    const { rows } = await pool.query(
      `UPDATE users SET
         name = $1,
         color = COALESCE(NULLIF($2, ''), color),
         role = COALESCE(NULLIF($3, ''), role)
       WHERE id = $4
       RETURNING id, name, username, role, color, active`,
      [name.trim(), color || null, role || null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Usuário não encontrado." });
    if (rows[0].role === "admin") await sincronizarLideranca();
    res.json({ user: rows[0] });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Já existe um usuário com esse username." });
    console.error(err);
    res.status(500).json({ error: "Erro ao atualizar usuário." });
  }
});

// PATCH /api/users/:id/active -> ativar/desativar usuário
router.patch("/:id/active", requireAuth, requireAdmin, async (req, res) => {
  const { active } = req.body || {};
  if (Number(req.params.id) === req.user.id && !active) {
    return res.status(400).json({ error: "Você não pode desativar a si mesmo." });
  }
  // Ao reativar, o prazo de inatividade recomeça a contar a partir de agora
  await pool.query(
    "UPDATE users SET active = $1, last_seen_at = CASE WHEN $1 THEN now() ELSE last_seen_at END, auto_inativado_em = NULL WHERE id = $2",
    [!!active, req.params.id]
  );
  if (active) await sincronizarLideranca();
  res.json({ ok: true });
});

// PATCH /api/users/:id/reset-password -> ADM define uma nova senha para qualquer usuário (não precisa saber a antiga)
router.patch("/:id/reset-password", requireAuth, requireAdmin, async (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: "A nova senha precisa ter pelo menos 6 caracteres." });
  }
  const password_hash = await bcrypt.hash(newPassword, 10);
  await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [password_hash, req.params.id]);
  res.json({ ok: true });
});

module.exports = router;
