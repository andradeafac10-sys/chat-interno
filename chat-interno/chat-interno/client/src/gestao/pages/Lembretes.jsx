import { useEffect, useState, useCallback } from "react";
import { Plus, Trash2, Pencil, X, Sparkles } from "lucide-react";
import { api } from "../../api";

const P = "#7C3AED";
const inp = { background: "var(--pagina-fundo)", border: "1px solid var(--pagina-borda)", color: "var(--pagina-texto-1)" };
const SEM = ["D", "S", "T", "Q", "Q", "S", "S"];
const TIPOS = { diario: "Todos os dias", uteis: "Dias úteis (seg a sex)", semana: "Dias da semana", mes: "Dias do mês", uma_vez: "Uma vez só" };
const NOMES_SEM = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function descrever(l) {
  if (l.tipo === "semana") return (l.dias || []).slice().sort().map((d) => NOMES_SEM[d]).join(", ");
  if (l.tipo === "mes") return `Dias ${(l.dias || []).slice().sort((a, b) => a - b).join(", ")} do mês`;
  if (l.tipo === "uma_vez") return `Dia ${new Date(l.data + "T12:00:00").toLocaleDateString("pt-BR")}`;
  return TIPOS[l.tipo];
}

// Junta lembretes iguais (mesmo texto, horário e frequência) numa linha só,
// listando todas as pessoas — evita lista poluída quando o mesmo lembrete vai pra vários.
function agrupar(lista) {
  const mapa = new Map();
  for (const l of lista) {
    const k = [l.titulo, l.hora, l.tipo, (l.dias || []).slice().sort().join(","), l.data || "", l.repetir_min || "", l.ate || "", l.ativo, l.meu, l.de_nome || ""].join("|");
    if (!mapa.has(k)) mapa.set(k, { ...l, _ids: [l.id], _nomes: l.meu ? [] : [l.para_nome] });
    else { const g = mapa.get(k); g._ids.push(l.id); if (!l.meu) g._nomes.push(l.para_nome); g.pode_editar = g.pode_editar && l.pode_editar; }
  }
  return [...mapa.values()];
}
function juntarNomes(n) { return n.length <= 1 ? (n[0] || "") : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`; }

export default function Lembretes() {
  const [lista, setLista] = useState([]);
  const [edit, setEdit] = useState(null); // null | {} (novo) | lembrete
  const [frase, setFrase] = useState("");
  const [lendo, setLendo] = useState(false);
  const [erroFrase, setErroFrase] = useState("");
  const interpretar = async () => {
    if (frase.trim().length < 3) return;
    setLendo(true); setErroFrase("");
    try {
      const { data } = await api.post("/lembretes/interpretar", { texto: frase });
      setEdit({ ...data.proposta, _para: data.pessoas.map((p) => p.id), _ambiguos: data.ambiguos, _via: data.via, _confirmar: true });
      setFrase("");
    } catch (e) { setErroFrase(e.response?.data?.error || "Não consegui interpretar."); }
    setLendo(false);
  };
  const carregar = useCallback(() => api.get("/lembretes").then(({ data }) => setLista(data.lembretes)).catch(() => {}), []);
  useEffect(() => { carregar(); }, [carregar]);
  const alternar = async (l) => { await Promise.all((l._ids || [l.id]).map((id) => api.patch(`/lembretes/${id}`, { ativo: !l.ativo }))); carregar(); };
  const apagar = async (l) => { const ids = l._ids || [l.id]; if (window.confirm(ids.length > 1 ? `Apagar "${l.titulo}" para ${ids.length} pessoas?` : `Apagar "${l.titulo}"?`)) { await Promise.all(ids.map((id) => api.delete(`/lembretes/${id}`))); carregar(); } };

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ background: "var(--pagina-fundo)" }}>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "var(--pagina-texto-1)" }}>Lembretes</div>
          <div style={{ fontSize: 13, color: "var(--pagina-texto-2)" }}>Despertador: toca na hora marcada, com a tela aberta · todos veem os lembretes de todos, mas cada um só edita os seus</div>
        </div>
        <button onClick={() => setEdit({})} className="rounded-lg px-4 py-2 text-sm font-semibold text-white flex items-center gap-2" style={{ background: P }}><Plus size={15} /> Novo lembrete</button>
      </div>
      <div className="rounded-xl p-3 mb-4" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
        <div className="flex gap-2">
          <input value={frase} onChange={(e) => setFrase(e.target.value)} onKeyDown={(e) => e.key === "Enter" && interpretar()}
            placeholder="Digite o lembrete que deseja, com as pessoas, o dia, o horário e a frequência."
            className="flex-1 rounded-lg px-3 py-2 text-[13px]" style={inp} />
          <button onClick={interpretar} disabled={lendo} className="rounded-lg px-4 py-2 text-sm font-semibold text-white flex items-center gap-2" style={{ background: P, opacity: lendo ? 0.6 : 1 }}>
            <Sparkles size={14} /> {lendo ? "Lendo…" : "Montar"}
          </button>
        </div>
        {erroFrase && <div className="text-xs mt-1" style={{ color: "#DC2626" }}>{erroFrase}</div>}
      </div>
      {lista.length === 0 && <div className="text-sm" style={{ color: "var(--pagina-texto-2)" }}>Nenhum lembrete ainda.</div>}
      {agrupar(lista).map((l) => (
        <div key={l.id} className="rounded-xl p-3.5 mb-2.5 flex items-center gap-3" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)", opacity: l.ativo ? 1 : 0.55 }}>
          <div className="text-[20px] font-extrabold w-16" style={{ color: l.ativo ? P : "var(--pagina-texto-2)" }}>{l.hora}</div>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-semibold" style={{ color: "var(--pagina-texto-1)" }}>{l.titulo}</div>
            <div className="text-[11.5px]" style={{ color: "var(--pagina-texto-2)" }}>{descrever(l)}{l.repetir_min ? ` · repete a cada ${l.repetir_min >= 60 ? (l.repetir_min % 60 ? `${Math.floor(l.repetir_min / 60)}h${l.repetir_min % 60}` : `${l.repetir_min / 60}h`) : `${l.repetir_min} min`} até ${l.ate}` : ""}{!l.meu ? ` · para ${juntarNomes(l._nomes)}` : l.de_nome ? ` · de ${l.de_nome}` : ""}</div>
          </div>
          {l.pode_editar && <button onClick={() => setEdit(l)} title="Editar"><Pencil size={15} /></button>}
          {l.pode_editar && <button onClick={() => apagar(l)} title="Apagar"><Trash2 size={15} /></button>}
          <button onClick={() => l.pode_editar && alternar(l)} title={l.ativo ? "Desligar" : "Ligar"} style={{ cursor: l.pode_editar ? "pointer" : "default" }} className="w-10 h-6 rounded-full relative shrink-0" style={{ background: l.ativo ? P : "var(--pagina-borda)" }}>
            <span className="absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white" style={{ left: l.ativo ? 19 : 3 }} />
          </button>
        </div>
      ))}
      {edit && <Form l={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); carregar(); }} />}
    </div>
  );
}

function Form({ l, onClose, onSaved }) {
  const [f, setF] = useState({ titulo: l.titulo || "", hora: l.hora || "09:00", tipo: l.tipo || "uteis", dias: l.dias || [], data: l.data || "", repetir_min: l.repetir_min || "", ate: l.ate || "17:00" });
  const [erro, setErro] = useState("");
  const [pessoas, setPessoas] = useState([]);
  const [para, setPara] = useState([]);
  const [busca, setBusca] = useState("");
  useEffect(() => { if (l._para) setPara(l._para); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!l.id) api.get("/lembretes/pessoas").then(({ data }) => setPessoas(data)).catch(() => {}); }, [l.id]);
  const togglePara = (id) => setPara((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggle = (d) => setF((p) => ({ ...p, dias: p.dias.includes(d) ? p.dias.filter((x) => x !== d) : [...p.dias, d] }));
  const salvar = async () => {
    try { if (l.id) await Promise.all((l._ids || [l.id]).map((id) => api.patch(`/lembretes/${id}`, f))); else await api.post("/lembretes", { ...f, para }); onSaved(); }
    catch (e) { setErro(e.response?.data?.error || "Erro ao salvar."); }
  };
  const bt = (ativo) => ({ padding: "6px 0", borderRadius: 8, fontSize: 12, border: "1px solid var(--pagina-borda)", background: ativo ? P : "var(--pagina-cartao)", color: ativo ? "#fff" : "var(--pagina-texto-1)" });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ background: "rgba(0,0,0,.5)" }} onClick={onClose}>
      <div className="rounded-2xl w-full max-w-sm p-5" style={{ background: "var(--pagina-cartao)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between mb-3"><b style={{ color: "var(--pagina-texto-1)" }}>{l.id ? "Editar lembrete" : "Novo lembrete"}</b><button onClick={onClose}><X size={18} /></button></div>
        <input autoFocus placeholder="Ex.: Baixar a base do BI" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} className="w-full rounded-lg px-3 py-2 text-sm mb-2" style={inp} />
        <div className="flex gap-2 mb-2">
          <input type="time" value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} className="rounded-lg px-3 py-2 text-sm" style={inp} />
          <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })} className="flex-1 rounded-lg px-3 py-2 text-sm" style={inp}>
            {Object.entries(TIPOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </div>
        <div className="flex gap-2 mb-2 items-center">
          <select value={f.repetir_min} onChange={(e) => setF({ ...f, repetir_min: e.target.value ? Number(e.target.value) : "" })} className="flex-1 rounded-lg px-3 py-2 text-sm" style={inp}>
            <option value="">Tocar só uma vez no dia</option>
            <option value="15">Repetir a cada 15 min</option><option value="30">Repetir a cada 30 min</option>
            <option value="60">Repetir a cada 1 hora</option><option value="90">Repetir a cada 1h30</option>
            <option value="120">Repetir a cada 2 horas</option><option value="180">Repetir a cada 3 horas</option><option value="240">Repetir a cada 4 horas</option>
          </select>
          {f.repetir_min ? <><span className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>até</span><input type="time" value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} className="rounded-lg px-3 py-2 text-sm" style={inp} /></> : null}
        </div>
        {f.tipo === "semana" && <div className="grid grid-cols-7 gap-1 mb-2">{SEM.map((n, d) => <button key={d} onClick={() => toggle(d)} style={bt(f.dias.includes(d))}>{n}</button>)}</div>}
        {f.tipo === "mes" && <div className="grid grid-cols-7 gap-1 mb-2">{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <button key={d} onClick={() => toggle(d)} style={bt(f.dias.includes(d))}>{d}</button>)}</div>}
        {f.tipo === "uma_vez" && <input type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} className="w-full rounded-lg px-3 py-2 text-sm mb-2" style={inp} />}
        {l._confirmar && <div className="text-[11px] mb-2" style={{ color: "var(--pagina-texto-2)" }}>Confira antes de salvar ({l._via === "ia" ? "lido pela IA" : "lido pelas regras"}). Ajuste o que precisar.</div>}
        {(l._ambiguos || []).map((a) => (
          <div key={a.termo} className="mb-2 text-[12px]" style={{ color: "var(--pagina-texto-1)" }}>
            Qual “{a.termo}”? {a.opcoes.map((o) => (
              <button key={o.id} onClick={() => togglePara(o.id)} className="rounded-full px-2.5 py-0.5 mr-1 mt-1 text-[12px]" style={{ border: "1px solid var(--pagina-borda)", background: para.includes(o.id) ? P : "var(--pagina-cartao)", color: para.includes(o.id) ? "#fff" : "var(--pagina-texto-1)" }}>{o.name}</button>
            ))}
          </div>
        ))}
        {!l.id && pessoas.length > 0 && (
          <div className="mb-2">
            <div className="text-[11.5px] mb-1" style={{ color: "var(--pagina-texto-2)" }}>Para quem? {para.length === 0 ? "(só para mim)" : `(${para.length} pessoa${para.length > 1 ? "s" : ""})`}</div>
            <input placeholder="Buscar pessoa…" value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full rounded-lg px-3 py-1.5 text-[12.5px] mb-1" style={inp} />
            <div className="max-h-32 overflow-y-auto rounded-lg p-1.5" style={inp}>
              {pessoas.filter((p) => p.name.toLowerCase().includes(busca.toLowerCase())).map((p) => (
                <label key={p.id} className="flex items-center gap-2 py-0.5 text-[12.5px] cursor-pointer"><input type="checkbox" checked={para.includes(p.id)} onChange={() => togglePara(p.id)} /> {p.name}</label>
              ))}
            </div>
          </div>
        )}
        {erro && <div className="text-xs mb-2" style={{ color: "#DC2626" }}>{erro}</div>}
        <div className="flex gap-2 justify-end mt-2">
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm" style={inp}>Cancelar</button>
          <button onClick={salvar} className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: P }}>Salvar</button>
        </div>
      </div>
    </div>
  );
}
