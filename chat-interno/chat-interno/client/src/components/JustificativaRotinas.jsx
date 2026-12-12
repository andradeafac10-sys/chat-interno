import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";

// Primeiro acesso do dia: se ficaram rotinas sem fazer (dia anterior), pede ciência e justificativa.
export default function JustificativaRotinas() {
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (user?.role !== "admin") return;
    api.get("/gestao/recurrences/justificativa/pendente").then(({ data }) => setP(data.pendente)).catch(() => {});
  }, [user?.role]);

  if (!p) return null;
  const enviar = async () => {
    setEnviando(true); setErro("");
    try {
      await api.post("/gestao/recurrences/justificativa", { texto });
      const { data } = await api.get("/gestao/recurrences/justificativa/pendente");
      setP(data.pendente); setTexto("");
    } catch (e) { setErro(e.response?.data?.error || "Não foi possível enviar."); }
    setEnviando(false);
  };
  const dia = new Date(p.data + "T12:00:00").toLocaleDateString("pt-BR");
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3" style={{ background: "rgba(0,0,0,.75)" }}>
      <div className="bg-white rounded-2xl w-[94vw] max-w-lg overflow-hidden shadow-2xl" style={{ border: "4px solid #E5484D" }}>
        <div className="text-white px-5 py-3.5 font-extrabold flex items-center gap-2" style={{ background: "#DC2626" }}><AlertTriangle size={18} /> Atenção! Rotinas pendentes de {dia}</div>
        <div className="px-5 pt-4 pb-5 text-[13px] text-slate-700">
          Das <b>{p.previstas}</b> rotinas previstas, <b>{p.pendentes}</b> ficaram pendentes. Justifique abaixo o motivo do não cumprimento. A justificativa será analisada pela gestão e coordenação e, caso não seja aceita, poderá ser aplicado um impacto de <b>R$ 10,00 por rotina</b> não realizada na premiação, conforme política vigente.
          <div className="mt-3 max-h-28 overflow-y-auto text-[12px] text-slate-500">
            {p.rotinas.map((r, i) => <div key={i}>• {r.title}{r.hora ? ` · ${r.hora}` : ""}</div>)}
          </div>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} placeholder="Escreva a justificativa…" className="w-full mt-3 rounded-lg border border-slate-300 px-3 py-2 text-[13px] outline-none" />
          {erro && <div className="text-xs mt-1" style={{ color: "#DC2626" }}>{erro}</div>}
          <button onClick={enviar} disabled={enviando} className="w-full mt-3 rounded-lg py-3 text-sm font-bold text-white" style={{ background: "#7C3AED", opacity: enviando ? 0.6 : 1 }}>
            ESTOU CIENTE · ENVIAR JUSTIFICATIVA
          </button>
        </div>
      </div>
    </div>
  );
}
