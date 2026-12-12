import { useEffect, useState, useCallback } from "react";
import { api } from "../../api";

const COR = { pendente: ["#D97706", "rgba(245,158,11,.18)", "Aguardando análise"], aceita: ["#16A34A", "rgba(22,163,74,.15)", "Aceita"], recusada: ["#DC2626", "rgba(220,38,38,.15)", "Recusada"] };
const brl = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function Justificativas() {
  const [mes, setMes] = useState(new Date().toISOString().slice(0, 7));
  const [dados, setDados] = useState({ justificativas: [], valor_por_rotina: 10 });
  const carregar = useCallback(async () => {
    try { const { data } = await api.get("/gestao/recurrences/justificativas", { params: { mes } }); setDados(data); } catch {}
  }, [mes]);
  useEffect(() => { carregar(); }, [carregar]);
  const [rel, setRel] = useState(null);
  const [dataRel, setDataRel] = useState(() => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  useEffect(() => { api.get("/gestao/recurrences/relatorio-nao-feitas", { params: { data: dataRel } }).then(({ data }) => setRel(data)).catch(() => setRel(null)); }, [dataRel]);
  const avaliar = async (id, status) => { await api.patch(`/gestao/recurrences/justificativas/${id}`, { status }); carregar(); };

  // Impacto por pessoa: só as RECUSADAS contam (R$ por rotina não realizada)
  const impacto = {};
  dados.justificativas.filter((j) => j.status === "recusada").forEach((j) => { impacto[j.user_name] = (impacto[j.user_name] || 0) + j.pendentes * dados.valor_por_rotina; });
  const totalImpacto = Object.values(impacto).reduce((a, b) => a + b, 0);

  return (
    <div className="p-6" style={{ background: "var(--pagina-fundo)", minHeight: "100%" }}>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "var(--pagina-texto-1)" }}>Justificativas de rotinas</div>
          <div style={{ fontSize: 13, color: "var(--pagina-texto-2)" }}>Recusada = impacto de {brl(dados.valor_por_rotina)} por rotina não realizada na premiação</div>
        </div>
        <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="rounded-lg px-3 py-2 text-sm" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)", color: "var(--pagina-texto-1)" }} />
      </div>
      <div className="rounded-xl p-4 mb-4" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
        <div className="flex items-center gap-3 flex-wrap mb-2">
          <b style={{ color: "var(--pagina-texto-1)" }}>Relatório do dia (é o que vai no e-mail da gerência)</b>
          <input type="date" value={dataRel} onChange={(e) => setDataRel(e.target.value)} className="rounded-lg px-2 py-1 text-sm ml-auto" style={{ background: "var(--pagina-fundo)", border: "1px solid var(--pagina-borda)", color: "var(--pagina-texto-1)" }} />
        </div>
        {rel && (
          <>
            <div className="text-[13px] mb-3" style={{ color: "var(--pagina-texto-2)" }}>{rel.previstas} previstas · {rel.feitas} feitas · <b style={{ color: "#DC2626" }}>{rel.pendentes} pendentes</b></div>
            {rel.pessoas.length === 0 && <div className="text-sm" style={{ color: "#16A34A" }}>Nenhuma rotina pendente. 🎉</div>}
            {rel.pessoas.map((p) => (
              <div key={p.user_id} className="mb-3">
                <div className="text-[13px] font-semibold" style={{ color: "var(--pagina-texto-1)" }}>{p.nome} — {p.pendentes.length} pendente{p.pendentes.length > 1 ? "s" : ""}
                  <span className="text-[11px] font-normal ml-2" style={{ color: p.justificativa ? "#16A34A" : "#DC2626" }}>{p.justificativa ? "justificativa enviada" : "sem justificativa"}</span></div>
                {p.pendentes.map((r, i) => <div key={i} className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>• {r.title}{r.hora ? ` (${r.hora})` : ""}</div>)}
              </div>
            ))}
          </>
        )}
      </div>
      {Object.keys(impacto).length > 0 && (
        <div className="rounded-xl p-4 mb-4" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
          <div className="text-[13px] font-bold mb-2" style={{ color: "var(--pagina-texto-1)" }}>Impacto no mês: {brl(totalImpacto)}</div>
          {Object.entries(impacto).map(([n, v]) => <div key={n} className="text-[12.5px]" style={{ color: "var(--pagina-texto-2)" }}>{n}: {brl(v)}</div>)}
        </div>
      )}
      {dados.justificativas.length === 0 && <div className="text-sm" style={{ color: "var(--pagina-texto-2)" }}>Nenhuma justificativa neste mês.</div>}
      {dados.justificativas.map((j) => {
        const [cor, bg, label] = COR[j.status];
        return (
          <div key={j.id} className="rounded-xl p-4 mb-3" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
            <div className="flex items-center gap-3 flex-wrap">
              <b style={{ color: "var(--pagina-texto-1)" }}>{j.user_name}</b>
              <span className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>{new Date(j.data + "T12:00:00").toLocaleDateString("pt-BR")} · {j.pendentes} de {j.previstas} rotinas pendentes</span>
              <span className="text-[11px] font-bold rounded-full px-2.5 py-0.5 ml-auto" style={{ color: cor, background: bg }}>{label}</span>
            </div>
            <div className="text-[13px] mt-2" style={{ color: "var(--pagina-texto-1)" }}>“{j.texto}”</div>
            <div className="text-[11.5px] mt-2" style={{ color: "var(--pagina-texto-2)" }}>{(j.rotinas || []).map((r) => `${r.title}${r.hora ? ` (${r.hora})` : ""}`).join(" · ")}</div>
            <div className="flex gap-2 mt-3 items-center">
              <button onClick={() => avaliar(j.id, "aceita")} className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white" style={{ background: "#16A34A" }}>Aceitar</button>
              <button onClick={() => avaliar(j.id, "recusada")} className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white" style={{ background: "#DC2626" }}>Recusar ({brl(j.pendentes * dados.valor_por_rotina)})</button>
              {j.avaliado_nome && <span className="text-[11px]" style={{ color: "var(--pagina-texto-2)" }}>por {j.avaliado_nome}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
