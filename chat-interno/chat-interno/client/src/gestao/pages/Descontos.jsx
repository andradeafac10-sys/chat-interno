import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api } from "../../api";

const brl = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const mesDe = (d) => `${d.slice(5, 7)}/${d.slice(0, 4)}`;

export default function Descontos() {
  const [dados, setDados] = useState(null);
  const [aberto, setAberto] = useState(null);
  useEffect(() => { api.get("/gestao/recurrences/descontos").then(({ data }) => setDados(data)).catch(() => setDados({ pessoas: [], total: 0 })); }, []);
  if (!dados) return <div className="p-6 text-sm" style={{ color: "var(--pagina-texto-2)" }}>Carregando…</div>;
  return (
    <div className="p-6" style={{ background: "var(--pagina-fundo)", minHeight: "100%" }}>
      <div className="mb-4">
        <div style={{ fontSize: 22, fontWeight: 700, color: "var(--pagina-texto-1)" }}>Descontos na premiação</div>
        <div style={{ fontSize: 13, color: "var(--pagina-texto-2)" }}>Acumulado por pessoa · só justificativas recusadas · {brl(dados.valor_por_rotina || 10)} por rotina não realizada · clique no nome para ver o detalhe</div>
      </div>
      <div className="rounded-xl p-4 mb-4" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
        <div className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>Total acumulado</div>
        <div className="text-[26px] font-extrabold" style={{ color: "#DC2626" }}>{brl(dados.total)}</div>
      </div>
      {dados.pessoas.length === 0 && <div className="text-sm" style={{ color: "var(--pagina-texto-2)" }}>Nenhum desconto aplicado até agora.</div>}
      {dados.pessoas.map((p) => {
        const on = aberto === p.user_id;
        return (
          <div key={p.user_id} className="rounded-xl mb-2.5" style={{ background: "var(--pagina-cartao)", border: "1px solid var(--pagina-borda)" }}>
            <button onClick={() => setAberto(on ? null : p.user_id)} className="w-full flex items-center gap-3 p-3.5 text-left">
              {on ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              <span className="flex-1 font-semibold text-[14px]" style={{ color: "var(--pagina-texto-1)" }}>{p.nome}</span>
              <span className="text-[12px]" style={{ color: "var(--pagina-texto-2)" }}>{p.rotinas} rotina{p.rotinas > 1 ? "s" : ""} · {p.itens.length} dia{p.itens.length > 1 ? "s" : ""}</span>
              <span className="font-extrabold text-[15px]" style={{ color: "#DC2626" }}>{brl(p.total)}</span>
            </button>
            {on && (
              <div className="px-4 pb-3" style={{ borderTop: "1px solid var(--pagina-borda)" }}>
                {p.itens.map((i) => (
                  <div key={i.id} className="py-2.5" style={{ borderBottom: "1px solid var(--pagina-borda-suave)" }}>
                    <div className="flex gap-3 text-[13px]" style={{ color: "var(--pagina-texto-1)" }}>
                      <b>{new Date(i.data + "T12:00:00").toLocaleDateString("pt-BR")}</b>
                      <span style={{ color: "var(--pagina-texto-2)" }}>{i.pendentes} de {i.previstas} pendentes · mês {mesDe(i.data)}</span>
                      <b className="ml-auto" style={{ color: "#DC2626" }}>{brl(i.pendentes * 10)}</b>
                    </div>
                    <div className="text-[12px] mt-1" style={{ color: "var(--pagina-texto-2)" }}>{(i.rotinas || []).map((r) => r.title).join(" · ")}</div>
                    <div className="text-[12px] mt-1" style={{ color: "var(--pagina-texto-1)" }}>Justificativa: “{i.texto}”</div>
                    {i.avaliado_nome && <div className="text-[11px] mt-0.5" style={{ color: "var(--pagina-texto-2)" }}>Recusada por {i.avaliado_nome}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
