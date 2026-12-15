import React, { useEffect, useState } from "react";
import { AlarmClock } from "lucide-react";
import AlertaPadrao from "./AlertaPadrao";
import { api } from "../api";
import { startLembreteAlertLoop } from "../sound";

// Despertador: a cada 20s pergunta ao servidor se algum lembrete meu já deve tocar.
export default function LembreteAlertOverlay() {
  const [atual, setAtual] = useState(null);

  useEffect(() => {
    let vivo = true;
    const checar = () => api.get("/lembretes/devidos").then(({ data }) => { if (vivo) setAtual((p) => p || data.devidos[0] || null); }).catch(() => {});
    checar();
    const t = setInterval(checar, 20000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  if (!atual) return null;
  const agir = async (acao, body) => {
    try { await api.post(`/lembretes/${atual.id}/${acao}`, body); } catch {}
    setAtual(null);
    setTimeout(() => api.get("/lembretes/devidos").then(({ data }) => setAtual(data.devidos[0] || null)).catch(() => {}), 300);
  };
  const minAtraso = (() => { const [h, m] = atual.hora.split(":").map(Number); const n = new Date(); return n.getHours() * 60 + n.getMinutes() - (h * 60 + m); })();
  return (
    <AlertaPadrao tipo="lembrete" icone={AlarmClock} rotulo={`Lembrete · ${atual.hora}`} classe="lembrete-alert" z={105}
      som={startLembreteAlertLoop} chave={atual.id} onCiente={() => agir("ciente")}
      rodape={
        <div className="flex gap-2 mt-2">
          {[5, 10, 15].map((m) => (
            <button key={m} onClick={() => agir("soneca", { min: m })} className="flex-1 rounded-lg py-2 text-[12px] border" style={{ color: "#CFC7E6", borderColor: "#4B3F72" }}>{m === 5 ? "Soneca 5 min" : `${m} min`}</button>
          ))}
        </div>
      }>
      <div className="text-[15.5px] font-extrabold mb-1.5 leading-snug break-words">{atual.titulo}</div>
      <div className="text-[12px] mb-2" style={{ color: "#CFC7E6" }}>
        {atual.de ? `Lembrete de ${atual.de}` : "Seu lembrete"}{minAtraso > 5 ? ` · atrasado há ${minAtraso} min` : ""}
      </div>
    </AlertaPadrao>
  );
}
