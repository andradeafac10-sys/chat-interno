import { useEffect, useMemo, useState, useCallback } from "react";
import { LifeBuoy, Plus, Trash2, Search, X, Star, Check, Paperclip, FileText } from "lucide-react";
import { limparChamadosNovos } from "../../chamadoNovoStore";
import PageHeader from "../PageHeader";
import { api, fileUrl } from "../../api";
import { getSocket } from "../../socket";
import { useAuth } from "../../context/AuthContext";

const P = "#7C3AED";
const PRIO = {
  alta: { label: "Alta", bg: "rgba(220,38,38,.15)", cor: "#DC2626", ordem: 0 },
  media: { label: "Média", bg: "rgba(245,158,11,.18)", cor: "#D97706", ordem: 1 },
  baixa: { label: "Baixa", bg: "rgba(22,163,74,.15)", cor: "#16A34A", ordem: 2 },
};
// V verde = feito, X vermelho = não feito. Os dois encerram o chamado; clicar de novo no marcado reabre.
function Resultado({ c, onSet }) {
  const btn = (tipo, cor, Icone, titulo) => {
    const on = c.resultado === tipo;
    return (
      <button title={on ? `${titulo} (clique para reabrir)` : titulo} onClick={() => onSet(on ? null : tipo)}
        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
        style={{ background: on ? cor : "transparent", border: `2px solid ${cor}`, color: on ? "#fff" : cor, opacity: c.resultado && !on ? 0.3 : 1 }}>
        <Icone size={16} strokeWidth={3} />
      </button>
    );
  };
  return <div className="flex items-center gap-2">{btn("nao_feito", "#DC2626", X, "Não feito — encerra o chamado")}{btn("feito", "#16A34A", Check, "Feito — encerra o chamado")}</div>;
}

const STATUS = { aberto: "Aberto", andamento: "Em andamento", concluido: "Concluído" };
const inp = { background: "var(--pagina-fundo)", border: "1px solid var(--pagina-borda)", color: "var(--pagina-texto-1)" };

const dia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
// "Hoje · 17:00", "Amanhã · 09:00", "28/10 · 14:00"
function formatarPrazo(iso) {
  if (!iso) return { texto: "—", urgente: false };
  const d = new Date(iso), agora = new Date();
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const amanha = new Date(agora); amanha.setDate(amanha.getDate() + 1);
  let texto;
  if (dia(d) === dia(agora)) texto = `Hoje · ${hora}`;
  else if (dia(d) === dia(amanha)) texto = `Amanhã · ${hora}`;
  else texto = `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} · ${hora}`;
  return { texto, urgente: d <= amanha || d < agora, vencido: d < agora };
}
const paraInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Modal({ titulo, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,10,40,.55)" }} onMouseDown={onClose}>
      <div className="w-full max-w-lg rounded-2xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto" style={{ background: "var(--pagina-cartao)", color: "var(--pagina-texto-1)" }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3"><h3 className="font-semibold">{titulo}</h3><button onClick={onClose}><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

// Anexos de um chamado: imagem vira miniatura (clica pra abrir), outros arquivos viram link
function Anexos({ lista }) {
  if (!lista?.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mt-1.5">
      {lista.map((a) => (/^image\//.test(a.tipo || "")
        ? <a key={a.url} href={fileUrl(a.url)} target="_blank" rel="noreferrer" title={a.nome}><img src={fileUrl(a.url)} alt={a.nome} className="h-16 w-16 object-cover rounded-lg" style={{ border: "1px solid var(--pagina-borda)" }} /></a>
        : <a key={a.url} href={fileUrl(a.url)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12px] rounded-lg px-2 py-1" style={{ border: "1px solid var(--pagina-borda)", color: P }}><FileText size={13} />{a.nome}</a>))}
    </div>
  );
}

function Form({ inicial, pessoas, onSalvar, onClose }) {
  const [f, setF] = useState(inicial || { titulo: "", obrigacao: "", prioridade: "media", prazo: "", responsaveis: [] });
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [existentes, setExistentes] = useState(inicial?.anexos || []);
  const [novos, setNovos] = useState([]); // File[]
  const addArquivos = (lst) => setNovos((n) => [...n, ...Array.from(lst || [])].slice(0, 8));
  const colar = (e) => { const fs = Array.from(e.clipboardData?.files || []); if (fs.length) { e.preventDefault(); addArquivos(fs); } };
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visiveis = pessoas.filter((p) => norm(p.name).includes(norm(filtro.trim())));
  async function salvar() {
    if (!f.titulo.trim()) return setErro("Informe o chamado.");
    if (f.responsaveis.length === 0) return setErro("Escolha ao menos um responsável.");
    setSalvando(true);
    try {
      const fd = new FormData();
      fd.append("titulo", f.titulo); fd.append("obrigacao", f.obrigacao || ""); fd.append("prioridade", f.prioridade || "media");
      fd.append("prazo", f.prazo ? new Date(f.prazo).toISOString() : "");
      fd.append("responsaveis", JSON.stringify(f.responsaveis));
      if (inicial) fd.append("manter", JSON.stringify(existentes.map((a) => a.url)));
      novos.forEach((file) => fd.append("anexos", file));
      await onSalvar(fd); onClose();
    }
    catch (e) { setErro(e?.response?.data?.error || "Não foi possível salvar."); setSalvando(false); }
  }
  return (
    <Modal titulo={inicial ? "Editar chamado" : "Novo chamado"} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div>
          <label className="text-xs opacity-70">Responsável(eis)</label>
          <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Digite o nome da pessoa…" className="w-full rounded-lg px-3 py-2 mt-1 mb-1.5 text-sm" style={inp} />
          {f.responsaveis.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {pessoas.filter((p) => f.responsaveis.includes(p.id)).map((p) => (
                <button key={p.id} type="button" onClick={() => setF({ ...f, responsaveis: f.responsaveis.filter((x) => x !== p.id) })}
                  className="text-[11px] font-semibold rounded-full px-2.5 py-1 text-white" style={{ background: P }}>{p.name} ×</button>
              ))}
            </div>
          )}
          {filtro.trim() !== "" && (
            <div className="rounded-lg max-h-44 overflow-y-auto" style={inp}>
              {visiveis.filter((p) => !f.responsaveis.includes(p.id)).length === 0 && <div className="px-3 py-2 text-xs opacity-70">Ninguém encontrado.</div>}
              {visiveis.filter((p) => !f.responsaveis.includes(p.id)).map((p) => (
                <button key={p.id} type="button" className="block w-full text-left px-3 py-2 text-sm" style={{ borderBottom: "1px solid var(--pagina-borda-suave)" }}
                  onClick={() => { setF({ ...f, responsaveis: [...f.responsaveis, p.id] }); setFiltro(""); }}>{p.name}</button>
              ))}
            </div>
          )}
        </div>
        <div><label className="text-xs opacity-70">Chamado (escreva tudo aqui)</label><textarea rows={5} className="w-full rounded-lg px-3 py-2 mt-1" style={inp} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} onPaste={colar} /></div>
        <div>
          <label className="text-xs opacity-70">Anexos (imagem ou arquivo · também pode colar com Ctrl+V)</label>
          <div className="flex flex-wrap gap-2 mt-1.5">
            {existentes.map((a) => (
              <span key={a.url} className="flex items-center gap-1 text-[12px] rounded-full px-2.5 py-1" style={{ border: "1px solid var(--pagina-borda)" }}><Paperclip size={12} />{a.nome}
                <button type="button" onClick={() => setExistentes(existentes.filter((x) => x.url !== a.url))}><X size={12} /></button></span>
            ))}
            {novos.map((file, i) => (
              <span key={i} className="flex items-center gap-1.5 text-[12px] rounded-full px-2.5 py-1" style={{ border: "1px solid var(--pagina-borda)" }}>
                {file.type.startsWith("image/") ? <img src={URL.createObjectURL(file)} alt="" className="h-5 w-5 rounded object-cover" /> : <Paperclip size={12} />}{file.name}
                <button type="button" onClick={() => setNovos(novos.filter((_, k) => k !== i))}><X size={12} /></button></span>
            ))}
            <label className="flex items-center gap-1 text-[12px] rounded-full px-3 py-1 cursor-pointer text-white" style={{ background: P }}>
              <Paperclip size={12} /> Anexar
              <input type="file" multiple className="hidden" onChange={(e) => { addArquivos(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <div><label className="text-xs opacity-70">Prazo</label><input type="datetime-local" className="block rounded-lg px-3 py-2 mt-1" style={inp} value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} /></div>
        </div>
        {erro && <p className="text-red-500 text-xs">{erro}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="px-4 py-2 rounded-lg" style={{ border: "1px solid var(--pagina-borda)" }}>Cancelar</button>
          <button onClick={salvar} disabled={salvando} className="px-4 py-2 rounded-lg text-white font-medium" style={{ background: P }}>{salvando ? "Salvando…" : "Salvar"}</button>
        </div>
      </div>
    </Modal>
  );
}

export default function Chamados() {
  const [lista, setLista] = useState([]);
  const [pessoas, setPessoas] = useState([]);
  const [busca, setBusca] = useState("");
  const [quem, setQuem] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("abertos"); // abertos | todos | concluido
  const { user } = useAuth();
  const [soMeus, setSoMeus] = useState(() => { try { return localStorage.getItem("chamados:soMeus") === "1"; } catch { return false; } });
  const alternarMeus = () => setSoMeus((v) => { const n = !v; try { localStorage.setItem("chamados:soMeus", n ? "1" : "0"); } catch {} return n; });
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try { const { data } = await api.get("/chamados"); setLista(data.chamados); setErro(""); }
    catch { setErro("Não foi possível carregar os chamados."); }
  }, []);
  useEffect(() => {
    limparChamadosNovos();
    carregar();
    api.get("/chamados/pessoas").then((r) => setPessoas(r.data)).catch(() => {});
    const t = setInterval(carregar, 30000);
    let s; try { s = getSocket(); s?.on("chamados:updated", carregar); } catch {}
    return () => { clearInterval(t); try { s?.off("chamados:updated", carregar); } catch {} };
  }, [carregar]);

  const patch = async (id, body) => { const { data } = await api.patch(`/chamados/${id}`, body, { timeout: 120000 }); setLista((l) => l.map((c) => (c.id === id ? data : c))); window.dispatchEvent(new Event("chamado:atualizado")); };
  const criar = async (f) => { await api.post("/chamados", f, { timeout: 120000 }); window.dispatchEvent(new Event("chamado:atualizado")); carregar(); };
  const remover = async (c) => { if (!window.confirm("Excluir este chamado?")) return; await api.delete(`/chamados/${c.id}`); window.dispatchEvent(new Event("chamado:atualizado")); carregar(); };

  const vis = useMemo(() => {
    const q = busca.toLowerCase();
    return lista.filter((c) =>
      (filtroStatus === "todos" || (filtroStatus === "concluido" ? c.status === "concluido" : c.status !== "concluido")) &&
      (!soMeus || c.responsaveis.some((r) => r.id === user.id)) &&
      (!quem || c.responsaveis.some((r) => String(r.id) === quem)) &&
      (!q || `${c.titulo} ${c.obrigacao} ${c.responsaveis.map((r) => r.name).join(" ")}`.toLowerCase().includes(q)));
  }, [lista, busca, quem, filtroStatus, soMeus, user.id]);

  const meusAbertos = lista.filter((c) => c.status !== "concluido" && c.responsaveis.some((r) => r.id === user.id)).length;
  const abertos = lista.filter((c) => c.status !== "concluido");
  const vencendo = abertos.filter((c) => c.prazo && new Date(c.prazo) <= new Date(Date.now() + 2 * 86400000)).length;
  const mes = new Date(); mes.setDate(1); mes.setHours(0, 0, 0, 0);
  const concluidosMes = lista.filter((c) => c.status === "concluido" && c.concluido_em && new Date(c.concluido_em) >= mes).length;

  const Card = ({ n, t, cor }) => (
    <div className="flex-1 min-w-[calc(50%-6px)] md:min-w-[140px] rounded-2xl p-3.5" style={{ border: "1px solid var(--pagina-borda-suave)", background: "var(--pagina-cartao)" }}>
      <div className="text-[22px] font-bold" style={{ color: cor || "var(--pagina-texto-1)" }}>{n}</div>
      <div className="text-[11.5px]" style={{ color: "var(--pagina-texto-2)" }}>{t}</div>
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0 flex-1 w-full min-w-0">
      <PageHeader icon={LifeBuoy} title="Chamados" subtitle="Visível apenas para administradores · responsável e prazo" />
      <div className="flex-1 overflow-auto p-3 md:p-5">
        <div className="flex flex-wrap gap-3 mb-4">
          <Card n={abertos.length} t="Em aberto" />
          <Card n={vencendo} t="Vencendo em até 2 dias" cor="#DC2626" />
          <Card n={concluidosMes} t="Concluídos no mês" cor="#16A34A" />
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <button onClick={alternarMeus} className="px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5"
            style={soMeus ? { background: P, color: "#fff", boxShadow: "0 0 0 3px rgba(124,58,237,.25)" } : { ...inp, color: P }}>
            <Star size={14} /> Meus chamados
            <span className="text-[11px] rounded-full px-1.5" style={soMeus ? { background: "#fff", color: P } : { background: "rgba(124,58,237,.15)", color: P }}>{meusAbertos}</span>
          </button>
          <div className="relative w-full md:w-auto">
            <Search size={14} className="absolute left-2.5 top-2.5 opacity-50" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar chamado…" className="pl-8 pr-3 py-2 rounded-lg text-sm w-full md:w-auto" style={inp} />
          </div>
          <select value={quem} onChange={(e) => setQuem(e.target.value)} className="px-3 py-2 rounded-lg text-sm" style={inp}>
            <option value="">Todos os responsáveis</option>
            {pessoas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} className="px-3 py-2 rounded-lg text-sm" style={inp}>
            <option value="abertos">Em aberto</option><option value="concluido">Concluídos</option><option value="todos">Todos</option>
          </select>
          <div className="flex-1" />
          <button onClick={() => setModal({ t: "novo" })} className="px-3 py-2 rounded-lg text-sm text-white font-medium flex items-center gap-1.5" style={{ background: P }}><Plus size={14} /> Novo chamado</button>
        </div>
        {erro && <p className="text-red-500 text-sm mb-3">{erro}</p>}
        <div className="hidden md:block rounded-2xl overflow-x-auto" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda-suave)" }}>
          <table className="w-full text-sm min-w-[860px]" style={{ color: "var(--pagina-texto-1)" }}>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide" style={{ background: "#5B21B6", color: "#fff" }}>
                <th className="px-3 py-2.5 w-44">Responsável</th><th className="px-3 py-2.5">Chamado</th>
                <th className="px-3 py-2.5 w-32">Prazo</th><th className="px-3 py-2.5 w-36">Status</th><th className="w-24" />
              </tr>
            </thead>
            <tbody>
              {vis.map((c) => {
                const pz = formatarPrazo(c.prazo), feito = c.status === "concluido";
                return (
                  <tr key={c.id} style={{ borderTop: "1px solid var(--pagina-borda-suave)", opacity: feito ? 0.55 : 1 }}>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">{c.responsaveis.map((r) => <span key={r.id} className="text-[11.5px] rounded-full px-2 py-0.5" style={{ background: "rgba(124,58,237,.15)", color: "var(--pagina-texto-1)" }}>{r.name}</span>)}</div>
                    </td>
                    <td className="px-3 py-2.5"><div className={`font-semibold ${feito ? "line-through" : ""}`}>{c.titulo}</div>{c.obrigacao && <div className="text-[12.5px] whitespace-pre-wrap" style={{ color: "var(--pagina-texto-2)" }}>{c.obrigacao}</div>}<Anexos lista={c.anexos} />{c.criado_por && <div className="text-[11.5px]" style={{ color: "var(--pagina-texto-2)" }}>Aberto por {c.criado_por}</div>}</td>
                    <td className="px-3 py-2.5" style={{ color: pz.urgente && !feito ? "#DC2626" : undefined, fontWeight: pz.urgente && !feito ? 700 : undefined }}>{pz.texto}{pz.vencido && !feito ? " (vencido)" : ""}</td>
                    <td className="px-3 py-2.5">
                      <Resultado c={c} onSet={(r) => patch(c.id, { resultado: r })} />
                    </td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap">
                      <button className="text-xs mr-2 underline" style={{ color: P }} onClick={() => setModal({ t: "edit", c })}>Editar</button>
                      <button onClick={() => remover(c)} title="Excluir"><Trash2 size={14} className="opacity-60" /></button>
                    </td>
                  </tr>
                );
              })}
              {!vis.length && <tr><td colSpan={5} className="px-3 py-10 text-center opacity-50">Nenhum chamado por aqui.</td></tr>}
            </tbody>
          </table>
        </div>
        {/* Celular: cada chamado vira um cartão, sem tabela com rolagem lateral */}
        <div className="md:hidden flex flex-col gap-3">
          {vis.map((c) => {
            const pz = formatarPrazo(c.prazo), feito = c.status === "concluido";
            return (
              <div key={c.id} className="rounded-2xl p-3.5" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda-suave)", opacity: feito ? 0.55 : 1 }}>
                <div className="flex items-start justify-between gap-2">
                  <div className={`font-semibold text-[15px] leading-snug ${feito ? "line-through" : ""}`} style={{ color: "var(--pagina-texto-1)" }}>{c.titulo}</div>
                </div>
                {c.criado_por && <div className="text-[11.5px] mt-0.5" style={{ color: "var(--pagina-texto-2)" }}>Aberto por {c.criado_por}</div>}
                {c.obrigacao && <p className="text-[13px] mt-2 whitespace-pre-wrap break-words" style={{ color: "var(--pagina-texto-2)" }}>{c.obrigacao}</p>}
                <Anexos lista={c.anexos} />
                <div className="flex flex-wrap gap-1 mt-2.5">{c.responsaveis.map((r) => <span key={r.id} className="text-[11.5px] rounded-full px-2 py-0.5" style={{ background: "rgba(124,58,237,.15)", color: "var(--pagina-texto-1)" }}>{r.name}</span>)}</div>
                <div className="flex items-center justify-between gap-2 mt-3 pt-3" style={{ borderTop: "1px solid var(--pagina-borda-suave)" }}>
                  <div className="text-[13px]" style={{ color: pz.urgente && !feito ? "#DC2626" : "var(--pagina-texto-1)", fontWeight: pz.urgente && !feito ? 700 : 500 }}>
                    {pz.texto}{pz.vencido && !feito ? " (vencido)" : ""}
                  </div>
                  <Resultado c={c} onSet={(r) => patch(c.id, { resultado: r })} />
                </div>
                <div className="flex items-center justify-end gap-4 mt-2.5">
                  <button className="text-xs underline" style={{ color: P }} onClick={() => setModal({ t: "edit", c })}>Editar</button>
                  <button onClick={() => remover(c)} title="Excluir"><Trash2 size={15} className="opacity-60" /></button>
                </div>
              </div>
            );
          })}
          {!vis.length && <div className="py-10 text-center opacity-50 text-sm">Nenhum chamado por aqui.</div>}
        </div>
      </div>
      {modal?.t === "novo" && <Form pessoas={pessoas} onSalvar={criar} onClose={() => setModal(null)} />}
      {modal?.t === "edit" && <Form pessoas={pessoas} inicial={{ titulo: modal.c.titulo, obrigacao: modal.c.obrigacao, prioridade: modal.c.prioridade, prazo: paraInput(modal.c.prazo), responsaveis: modal.c.responsaveis.map((r) => r.id), anexos: modal.c.anexos || [] }}
        onSalvar={(f) => patch(modal.c.id, f)} onClose={() => setModal(null)} />}
    </div>
  );
}
