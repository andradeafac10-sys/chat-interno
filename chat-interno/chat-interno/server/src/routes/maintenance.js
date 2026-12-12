const express = require("express");
const fs = require("fs");
const path = require("path");
const { pool } = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

// Só o usuário "admin" (o dono do sistema) pode usar essas ações destrutivas.
function requireSuperAdmin(req, res, next) {
  if (req.user.role !== "admin" || req.user.username !== "admin") {
    return res.status(403).json({ error: "Apenas o administrador principal pode fazer isso." });
  }
  next();
}

// Remove do disco os arquivos que não são mais referenciados por nada
async function limparArquivosOrfaos() {
  const uploadDir = path.join(__dirname, "..", "..", "uploads");
  if (!fs.existsSync(uploadDir)) return;

  const emUso = new Set();
  const coletar = (rows, campo) => rows.forEach((r) => r[campo] && emUso.add(path.basename(r[campo])));

  coletar((await pool.query("SELECT file_url FROM messages WHERE file_url IS NOT NULL")).rows, "file_url");
  coletar((await pool.query("SELECT image_url FROM announcements WHERE image_url IS NOT NULL")).rows, "image_url");
  coletar((await pool.query("SELECT avatar_url FROM users WHERE avatar_url IS NOT NULL")).rows, "avatar_url");
  coletar((await pool.query("SELECT avatar_url FROM groups WHERE avatar_url IS NOT NULL")).rows, "avatar_url");
  coletar((await pool.query("SELECT file_url FROM group_attachments")).rows, "file_url");

  for (const nome of fs.readdirSync(uploadDir)) {
    if (nome.startsWith(".")) continue;
    if (!emUso.has(nome)) {
      try { fs.unlinkSync(path.join(uploadDir, nome)); } catch (err) { /* ignora */ }
    }
  }
}

// GET /api/maintenance/uso -> números de uso do sistema (só o administrador principal)
router.get("/uso", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const q = async (sql) => (await pool.query(sql)).rows[0];
    const msgs = await q(`SELECT COUNT(*)::int total,
      COUNT(*) FILTER (WHERE type='text')::int texto, COUNT(*) FILTER (WHERE type='image')::int imagens,
      COUNT(*) FILTER (WHERE type='file')::int arquivos, COUNT(*) FILTER (WHERE type='audio')::int audios,
      COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int hoje,
      COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int mes
      FROM messages`);
    const banco = await q(`SELECT pg_database_size(current_database())::bigint AS bytes`);
    const usuarios = await q(`SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE active)::int ativos FROM users`).catch(() => null);
    // Tamanho dos arquivos enviados (imagens, áudios, documentos) guardados no disco
    const dir = path.join(__dirname, "..", "..", "uploads");
    let arquivosQtd = 0, arquivosBytes = 0, imagensBytes = 0;
    if (fs.existsSync(dir)) {
      for (const nome of fs.readdirSync(dir)) {
        if (nome.startsWith(".")) continue;
        try {
          const st = fs.statSync(path.join(dir, nome));
          if (!st.isFile()) continue;
          arquivosQtd++; arquivosBytes += st.size;
          if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(nome)) imagensBytes += st.size;
        } catch (e) { /* ignora */ }
      }
    }
    // Capacidade: CAPACIDADE_GB (variável do Railway) se existir; senão o tamanho real do disco/volume.
    let capacidade = null, usadoDisco = null, fonte = null;
    const capEnv = Number(process.env.CAPACIDADE_GB);
    if (capEnv > 0) { capacidade = capEnv * 1024 ** 3; usadoDisco = arquivosBytes; fonte = "configurada"; }
    else {
      try {
        const st = fs.statfsSync(dir);
        capacidade = st.blocks * st.bsize; usadoDisco = (st.blocks - st.bfree) * st.bsize; fonte = "disco";
      } catch (e) { /* sem informação */ }
    }
    res.json({ capacidade: capacidade ? { total: capacidade, usado: usadoDisco, fonte } : null, mensagens: msgs, banco_bytes: Number(banco.bytes), usuarios, arquivos: { qtd: arquivosQtd, bytes: arquivosBytes, imagens_bytes: imagensBytes } });
  } catch (err) {
    console.error("Erro no uso do sistema:", err);
    res.status(500).json({ error: "Não foi possível calcular o uso agora." });
  }
});

// DELETE /api/maintenance/messages -> apaga TODAS as mensagens de TODAS as conversas
router.delete("/messages", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM message_reactions");
    await pool.query("DELETE FROM messages");
    await limparArquivosOrfaos();

    const io = req.app.get("io");
    io.emit("maintenance:messages-cleared");

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro ao limpar as mensagens." });
  }
});

// DELETE /api/maintenance/announcements -> apaga TODOS os comunicados
router.delete("/announcements", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM announcement_acks");
    await pool.query("DELETE FROM announcement_targets");
    await pool.query("DELETE FROM announcements");
    await limparArquivosOrfaos();

    const io = req.app.get("io");
    io.emit("maintenance:announcements-cleared");

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro ao limpar os comunicados." });
  }
});

module.exports = router;
