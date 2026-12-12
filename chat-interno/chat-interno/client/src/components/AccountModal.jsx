import React, { useRef, useState } from "react";
import { X, ShieldCheck, Camera, Trash2, AlertTriangle } from "lucide-react";
import { api, fileUrl } from "../api";
import { useAuth } from "../context/AuthContext";
import { useLogo, recarregarLogo } from "../branding";

const fmtBytes = (b) => {
  if (b == null) return "—";
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
};
const fmtN = (n) => (n ?? 0).toLocaleString("pt-BR");

// Uso do sistema: só o administrador principal vê.
function UsoSistema() {
  const [d, setD] = React.useState(null);
  const [erro, setErro] = React.useState("");
  React.useEffect(() => {
    api.get("/maintenance/uso").then(({ data }) => setD(data)).catch(() => setErro("Não foi possível carregar o uso."));
  }, []);
  const Item = ({ t, v, sub }) => (
    <div className="rounded-lg px-3 py-2" style={{ background: "rgba(124,58,237,.12)" }}>
      <div className="text-[11px] text-slate-500">{t}</div>
      <div className="text-[16px] font-bold">{v}</div>
      {sub && <div className="text-[10.5px] text-slate-500">{sub}</div>}
    </div>
  );
  return (
    <div className="mt-6 pt-5 border-t border-slate-200">
      <div className="text-[12px] font-semibold mb-2">Uso do sistema</div>
      {erro && <div className="text-[12px] text-slate-500">{erro}</div>}
      {!d && !erro && <div className="text-[12px] text-slate-500">Carregando…</div>}
      {d && d.capacidade && (() => {
        const pct = Math.min(100, (d.capacidade.usado / d.capacidade.total) * 100);
        const cor = pct >= 90 ? "#DC2626" : pct >= 70 ? "#D97706" : "#16A34A";
        return (
          <div className="mb-3">
            <div className="flex justify-between text-[12px] mb-1"><span>Armazenamento de arquivos</span><b style={{ color: cor }}>{pct.toFixed(0)}%</b></div>
            <div className="h-3 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,.12)" }}><div className="h-full rounded-full" style={{ width: `${pct}%`, background: cor }} /></div>
            <div className="text-[11px] text-slate-500 mt-1">{fmtBytes(d.capacidade.usado)} de {fmtBytes(d.capacidade.total)} ({d.capacidade.fonte === "disco" ? "tamanho real do disco" : "capacidade configurada"}){pct >= 90 ? " · quase cheio!" : ""}</div>
          </div>
        );
      })()}
      {d && (
        <div className="grid grid-cols-2 gap-2">
          <Item t="Mensagens enviadas" v={fmtN(d.mensagens.total)} sub={`${fmtN(d.mensagens.hoje)} hoje · ${fmtN(d.mensagens.mes)} no mês`} />
          <Item t="Imagens" v={fmtN(d.mensagens.imagens)} sub={fmtBytes(d.arquivos.imagens_bytes)} />
          <Item t="Arquivos e áudios" v={fmtN(d.mensagens.arquivos + d.mensagens.audios)} sub={`${fmtN(d.mensagens.arquivos)} arquivos · ${fmtN(d.mensagens.audios)} áudios`} />
          <Item t="Arquivos no disco" v={fmtBytes(d.arquivos.bytes)} sub={`${fmtN(d.arquivos.qtd)} arquivos`} />
          <Item t="Banco de dados" v={fmtBytes(d.banco_bytes)} />
          <Item t="Total em uso" v={fmtBytes(d.banco_bytes + d.arquivos.bytes)} sub="banco + arquivos" />
        </div>
      )}
    </div>
  );
}

export default function AccountModal({ onClose }) {
  const { user, updateUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [cleaning, setCleaning] = useState("");
  const [cleanMsg, setCleanMsg] = useState("");
  const logoAtual = useLogo();
  const logoInputRef = useRef(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoMsg, setLogoMsg] = useState("");

  const enviarLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLogoBusy(true);
    setLogoMsg("");
    try {
      const form = new FormData();
      form.append("logo", file);
      await api.post("/branding/logo", form, { headers: { "Content-Type": "multipart/form-data" } });
      await recarregarLogo();
      setLogoMsg("Logo atualizada.");
    } catch (err) {
      setLogoMsg(err.response?.data?.error || "Não foi possível enviar a logo.");
    } finally {
      setLogoBusy(false);
    }
  };

  const removerLogo = async () => {
    if (!window.confirm("Remover a logo do sistema?")) return;
    setLogoBusy(true);
    setLogoMsg("");
    try {
      await api.delete("/branding/logo");
      await recarregarLogo();
      setLogoMsg("Logo removida.");
    } catch (err) {
      setLogoMsg(err.response?.data?.error || "Não foi possível remover a logo.");
    } finally {
      setLogoBusy(false);
    }
  };

  // Só o usuário "admin" (dono do sistema) vê as ações de limpeza
  const isSuperAdmin = user.role === "admin" && user.username === "admin";

  const limpar = async (tipo) => {
    const label = tipo === "messages" ? "TODAS as mensagens de TODAS as conversas" : "TODOS os comunicados";
    if (!window.confirm(`Tem certeza que quer apagar ${label}? Isso NÃO pode ser desfeito.`)) return;
    if (!window.confirm("Confirmando de novo: essa ação é definitiva. Deseja continuar?")) return;

    setCleaning(tipo);
    setCleanMsg("");
    try {
      await api.delete(`/maintenance/${tipo}`);
      setCleanMsg(tipo === "messages" ? "Mensagens apagadas." : "Comunicados apagados.");
    } catch (err) {
      setCleanMsg(err.response?.data?.error || "Não foi possível concluir a limpeza.");
    } finally {
      setCleaning("");
    }
  };
  const fileInputRef = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("A confirmação não bate com a nova senha.");
      return;
    }
    setSaving(true);
    try {
      await api.patch("/auth/password", { currentPassword, newPassword });
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err.response?.data?.error || "Não foi possível trocar a senha.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const { data } = await api.post("/auth/avatar", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      updateUser({ avatar_url: data.avatar_url });
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-xl w-[380px] max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-slate-800 font-semibold text-base">Minha conta</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>

        <div className="flex flex-col items-center mb-5">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="relative w-16 h-16 rounded-full flex items-center justify-center text-white text-lg font-semibold overflow-hidden"
            style={{ background: user.color }}
          >
            {user.avatar_url ? (
              <img src={fileUrl(user.avatar_url)} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()
            )}
            <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
              <Camera size={18} color="white" />
            </div>
          </button>
          <span className="text-[11px] text-slate-400 mt-1.5">{uploadingAvatar ? "Enviando..." : "Trocar foto"}</span>
          <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarPick} />

          <div className="text-sm font-medium text-slate-800 mt-3">{user.name}</div>
          <div className="flex items-center gap-1 text-[11px] text-slate-500">
            {user.role === "admin" && <ShieldCheck size={11} />}
            {user.username} · {user.role === "admin" ? "Administrador" : "Operador"}
          </div>
        </div>

        <form onSubmit={submit}>
          <label className="text-xs font-medium text-slate-500 mb-1 block">Senha atual</label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            required
          />
          <label className="text-xs font-medium text-slate-500 mb-1 block">Nova senha</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            required
            minLength={6}
          />
          <label className="text-xs font-medium text-slate-500 mb-1 block">Confirmar nova senha</label>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            required
            minLength={6}
          />

          {error && <div className="text-red-500 text-xs mb-3">{error}</div>}
          {success && <div className="text-emerald-600 text-xs mb-3">Senha alterada com sucesso.</div>}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg py-2.5 text-sm font-medium text-white disabled:opacity-50"
            style={{ background: "#7C3AED" }}
          >
            {saving ? "Salvando..." : "Trocar senha"}
          </button>
        </form>

        {isSuperAdmin && (
          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="text-[12px] font-semibold text-slate-700 mb-1">Logo do sistema</div>
            <p className="text-[11px] text-slate-500 mb-2">
              Aparece no topo do menu e na tela de login. Use PNG com fundo transparente e letras brancas (até 2MB).
            </p>
            <div className="rounded-lg p-3 mb-2 flex items-center justify-center min-h-[56px]" style={{ background: "#2E1065" }}>
              <img src={logoAtual || "/logo-painel-nacional.svg"} alt="Logo" className="max-h-12 max-w-full object-contain rounded-lg" />
            </div>
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={enviarLogo} className="hidden" />
            <div className="flex gap-2">
              <button type="button" onClick={() => logoInputRef.current?.click()} disabled={logoBusy}
                className="flex-1 rounded-lg py-2 text-[13px] font-medium text-white disabled:opacity-50" style={{ background: "#7C3AED" }}>
                {logoBusy ? "Enviando..." : logoAtual ? "Trocar logo" : "Enviar logo"}
              </button>
              {logoAtual && (
                <button type="button" onClick={removerLogo} disabled={logoBusy}
                  className="rounded-lg px-3 py-2 text-[13px] font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                  Remover
                </button>
              )}
            </div>
            {logoMsg && <div className="text-[12px] mt-2 text-slate-500">{logoMsg}</div>}
          </div>
        )}

        {isSuperAdmin && <UsoSistema />}

        {isSuperAdmin && (
          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-red-600 mb-1">
              <AlertTriangle size={14} /> Zona de risco
            </div>
            <p className="text-[11px] text-slate-500 mb-3">
              Ações definitivas, disponíveis só para o administrador principal.
            </p>

            <button
              onClick={() => limpar("messages")}
              disabled={!!cleaning}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 mb-2"
            >
              <Trash2 size={14} /> {cleaning === "messages" ? "Apagando..." : "Limpar todas as mensagens"}
            </button>

            <button
              onClick={() => limpar("announcements")}
              disabled={!!cleaning}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 size={14} /> {cleaning === "announcements" ? "Apagando..." : "Apagar todos os comunicados"}
            </button>

            {cleanMsg && <div className="text-[12px] text-slate-600 mt-2">{cleanMsg}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
