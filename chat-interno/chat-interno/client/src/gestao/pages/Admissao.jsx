import { useEffect, useMemo, useState, useCallback } from "react";
import { UserPlus, X, Plus, Trash2, Check } from "lucide-react";
import { api } from "../../api";
import { getSocket } from "../../socket";

const P = "#7C3AED";
const COLUNAS = [
  { id: "selecao", nome: "Seleção", etapas: [1, 2, 3] },
  { id: "contratacao", nome: "Contratação", etapas: [4, 5, 6] },
  { id: "treinamento", nome: "Treinamento", etapas: [7, 8] },
  { id: "acompanhamento", nome: "Acompanhamento", etapas: [9, 10] },
  { id: "concluido", nome: "Concluídos", etapas: [] },
];
const inp = { background: "var(--pagina-fundo)", border: "1px solid var(--pagina-borda)", color: "var(--pagina-texto-1)" };

// Etapa atual = a primeira que ainda tem item sem marcar. Todas marcadas = concluído.
function situacao(c) {
  const por = {};
  c.itens.forEach((i) => { (por[i.etapa] = por[i.etapa] || []).push(i); });
  const etapas = Object.keys(por).map(Number).sort((a, b) => a - b);
  const feitos = c.itens.filter((i) => i.feito).length;
  const total = c.itens.length || 1;
  const atual = etapas.find((e) => por[e].some((i) => !i.feito));
  const col = atual ? COLUNAS.find((x) => x.etapas.includes(atual)).id : "concluido";
  return { atual, col, feitos, total, pct: Math.round((feitos / total) * 100), por };
}

export default function Admissao() {
  const [dados, setDados] = useState({ etapas: [], colaboradores: [] });
  const [aberto, setAberto] = useState(null);
  const [novo, setNovo] = useState(false);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try { const { data } = await api.get("/admissao"); setDados(data); setErro(""); }
    catch (e) { setErro(e.response?.data?.error || "Não foi possível carregar."); }
  }, []);
  useEffect(() => {
    carregar();
    let s; const f = () => carregar();
    try { s = getSocket(); s?.on("admissao:updated", f); } catch {}
    return () => { try { s?.off("admissao:updated", f); } catch {} };
  }, [carregar]);

  const cards = useMemo(() => dados.colaboradores.map((c) => ({ ...c, sit: situacao(c) })), [dados]);
  const abertoCard = cards.find((c) => c.id === aberto);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-6 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "var(--pagina-texto-1)" }}>Admissão de operadores</div>
          <div style={{ fontSize: 13, color: "var(--pagina-texto-2)" }}>Checklist do POP por novo colaborador · cada marcação fica registrada (quem e quando)</div>
        </div>
        <button onClick={() => setNovo(true)} className="rounded-lg px-4 py-2 text-sm font-semibold text-white flex items-center gap-2" style={{ background: P }}>
          <UserPlus size={15} /> Novo colaborador
        </button>
      </div>
      {erro && <div className="px-6 text-sm" style={{ color: "#DC2626" }}>{erro}</div>}
      <div className="flex-1 overflow-auto px-6 pb-6">
        <div className="flex gap-3 min-w-[900px] h-full">
          {COLUNAS.map((col) => {
            const lista = cards.filter((c) => c.sit.col === col.id);
            return (
              <div key={col.id} className="flex-1 rounded-xl p-2.5 min-w-[200px]" style={{ background: "var(--pagina-borda-suave)" }}>
                <div className="text-[12px] font-bold mb-2" style={{ color: "#5B21B6" }}>{col.nome.toUpperCase()} · {lista.length}</div>
                {lista.map((c) => (
                  <button key={c.id} onClick={() => setAberto(c.id)} className="w-full text-left rounded-lg p-3 mb-2 shadow-sm"
                    style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
                    <div className="text-[13px] font-semibold" style={{ color: "var(--pagina-texto-1)" }}>{c.nome}</div>
                    <div className="text-[11px]" style={{ color: "var(--pagina-texto-2)" }}>
                      {c.carteira || "Sem carteira"}{c.data_inicio ? ` · início ${new Date(c.data_inicio).toLocaleDateString("pt-BR", { timeZone: "UTC" })}` : ""}
                    </div>
                    <div className="h-1.5 rounded-full mt-2" style={{ background: "var(--pagina-borda)" }}>
                      <div className="h-full rounded-full" style={{ width: `${c.sit.pct}%`, background: c.sit.pct === 100 ? "#16A34A" : P }} />
                    </div>
                    <div className="text-[10.5px] mt-1" style={{ color: "var(--pagina-texto-2)" }}>
                      {c.sit.atual ? `Etapa ${c.sit.atual}/10 · ${dados.etapas.find((e) => e.n === c.sit.atual)?.nome}` : "Processo concluído"} · {c.sit.feitos}/{c.sit.total}
                    </div>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      {novo && <NovoModal onClose={() => setNovo(false)} onSaved={() => { setNovo(false); carregar(); }} />}
      {abertoCard && <Detalhe c={abertoCard} etapas={dados.etapas} onClose={() => setAberto(null)} onChange={carregar} />}
    </div>
  );
}

function NovoModal({ onClose, onSaved }) {
  const [f, setF] = useState({ nome: "", carteira: "", data_inicio: "" });
  const [erro, setErro] = useState("");
  const salvar = async () => {
    try { await api.post("/admissao", f); onSaved(); } catch (e) { setErro(e.response?.data?.error || "Erro ao salvar."); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ background: "rgba(0,0,0,.5)" }} onClick={onClose}>
      <div className="rounded-2xl w-full max-w-sm p-5" style={{ background: "var(--pagina-cartao)" }} onClick={(e) => e.stopPropagation()}>
        <div className="font-bold mb-3" style={{ color: "var(--pagina-texto-1)" }}>Novo colaborador</div>
        <input autoFocus placeholder="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} className="w-full rounded-lg px-3 py-2 text-sm mb-2" style={inp} />
        <input placeholder="Carteira (ex.: Hapvida)" value={f.carteira} onChange={(e) => setF({ ...f, carteira: e.target.value })} className="w-full rounded-lg px-3 py-2 text-sm mb-2" style={inp} />
        <label className="text-[11px]" style={{ color: "var(--pagina-texto-2)" }}>Início previsto (opcional)</label>
        <input type="date" value={f.data_inicio} onChange={(e) => setF({ ...f, data_inicio: e.target.value })} className="w-full rounded-lg px-3 py-2 text-sm mb-3" style={inp} />
        {erro && <div className="text-xs mb-2" style={{ color: "#DC2626" }}>{erro}</div>}
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm" style={inp}>Cancelar</button>
          <button onClick={salvar} className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: P }}>Criar</button>
        </div>
      </div>
    </div>
  );
}

function Detalhe({ c, etapas, onClose, onChange }) {
  const [novoItem, setNovoItem] = useState({ etapa: null, texto: "" });
  const marcar = async (i) => { await api.patch(`/admissao/itens/${i.id}`, { feito: !i.feito }); onChange(); };
  const remover = async (i) => { await api.delete(`/admissao/itens/${i.id}`); onChange(); };
  const adicionar = async () => {
    if (!novoItem.texto.trim()) return;
    await api.post(`/admissao/${c.id}/itens`, { etapa: novoItem.etapa, titulo: novoItem.texto }); setNovoItem({ etapa: null, texto: "" }); onChange();
  };
  const arquivar = async () => { if (window.confirm?.("Arquivar este colaborador?") !== false) { await api.patch(`/admissao/${c.id}`, { arquivado: true }); onClose(); onChange(); } };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ background: "rgba(0,0,0,.5)" }} onClick={onClose}>
      <div className="rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5" style={{ background: "var(--pagina-cartao)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-1">
          <div>
            <div className="text-[17px] font-bold" style={{ color: "var(--pagina-texto-1)" }}>{c.nome}</div>
            <div className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>{c.carteira || "Sem carteira"} · {c.sit.feitos}/{c.sit.total} itens ({c.sit.pct}%)</div>
          </div>
          <button onClick={onClose}><X size={18} /></button>
        </div>
        {etapas.map((e) => {
          const itens = c.sit.por[e.n] || [];
          const travada = c.sit.atual && e.n > c.sit.atual;
          return (
            <div key={e.n} className="mt-4" style={{ opacity: travada ? 0.55 : 1 }}>
              <div className="text-[11.5px] font-bold" style={{ color: P }}>{String(e.n).padStart(2, "0")} · {e.nome.toUpperCase()} <span style={{ color: "var(--pagina-texto-2)", fontWeight: 600 }}>— {e.resp}</span></div>
              {itens.map((i) => (
                <div key={i.id} className="flex items-center gap-2 py-1.5 group">
                  <button onClick={() => marcar(i)} className="w-[18px] h-[18px] rounded flex items-center justify-center shrink-0"
                    style={{ border: `1.5px solid ${i.feito ? "#16A34A" : "var(--pagina-borda)"}`, background: i.feito ? "#16A34A" : "transparent" }}>
                    {i.feito && <Check size={12} color="#fff" />}
                  </button>
                  <span className="text-[13px] flex-1" style={{ color: "var(--pagina-texto-1)", textDecoration: i.feito ? "line-through" : "none" }}>{i.titulo}</span>
                  {i.feito && <span className="text-[10.5px]" style={{ color: "var(--pagina-texto-2)" }}>{i.feito_por_nome} · {new Date(i.feito_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
                  <button onClick={() => remover(i)} className="opacity-0 group-hover:opacity-60" title="Remover item"><Trash2 size={13} /></button>
                </div>
              ))}
              {novoItem.etapa === e.n ? (
                <div className="flex gap-2 mt-1">
                  <input autoFocus value={novoItem.texto} onChange={(ev) => setNovoItem({ ...novoItem, texto: ev.target.value })} onKeyDown={(ev) => ev.key === "Enter" && adicionar()}
                    placeholder="Novo item…" className="flex-1 rounded-lg px-3 py-1.5 text-[13px]" style={inp} />
                  <button onClick={adicionar} className="rounded-lg px-3 text-sm font-semibold text-white" style={{ background: P }}>Adicionar</button>
                </div>
              ) : (
                <button onClick={() => setNovoItem({ etapa: e.n, texto: "" })} className="text-[11.5px] flex items-center gap-1 mt-1" style={{ color: "var(--pagina-texto-2)" }}><Plus size={12} /> adicionar item</button>
              )}
            </div>
          );
        })}
        <button onClick={arquivar} className="text-[11.5px] mt-5" style={{ color: "#DC2626" }}>Arquivar colaborador</button>
      </div>
    </div>
  );
}
