import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import AlertaPadrao from "./AlertaPadrao";
import { startJustificativaAlertLoop } from "../sound";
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
    <AlertaPadrao tipo="justificativa" icone={AlertTriangle} rotulo="Rotinas pendentes" z={110} larg="max-w-lg"
      som={startJustificativaAlertLoop} chave={p.data} onCiente={enviar} desabilitado={enviando}
      botao="ESTOU CIENTE · ENVIAR JUSTIFICATIVA" erro={erro}>
      <div className="text-[20px] font-extrabold mb-2">{p.pendentes} rotina{p.pendentes > 1 ? "s" : ""} ficaram pendentes em {dia}</div>
      <div className="text-[13px] leading-relaxed" style={{ color: "#CFC7E6" }}>
        Das <b>{p.previstas}</b> rotinas previstas, <b>{p.pendentes}</b> ficaram pendentes. Justifique abaixo o motivo do não cumprimento. A justificativa será analisada pela gestão e coordenação e, caso não seja aceita, poderá ser aplicado um impacto de <b>R$ 10,00 por rotina</b> não realizada na premiação, conforme política vigente.
      </div>
      <div className="mt-3 max-h-28 overflow-y-auto text-[12px]" style={{ color: "#A99FCB" }}>
        {p.rotinas.map((r, i) => <div key={i}>• {r.title}{r.hora ? ` · ${r.hora}` : ""}</div>)}
      </div>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} placeholder="Escreva a justificativa…"
        className="w-full mt-3 mb-2 rounded-lg px-3 py-2 text-[13px] outline-none" style={{ background: "#241A40", border: "1px solid #4B3F72", color: "#fff" }} />
    </AlertaPadrao>
  );
}
