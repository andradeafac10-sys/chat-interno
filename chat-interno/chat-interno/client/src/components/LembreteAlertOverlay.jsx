import React, { useEffect, useRef, useState } from "react";
import { AlarmClock, Check } from "lucide-react";
import { api } from "../api";
import { startLembreteAlertLoop } from "../sound";

// Despertador: a cada 20s pergunta ao servidor se algum lembrete meu já deve tocar.
export default function LembreteAlertOverlay() {
  const [atual, setAtual] = useState(null);
  const stopRef = useRef(null);

  useEffect(() => {
    let vivo = true;
    const checar = () => api.get("/lembretes/devidos").then(({ data }) => { if (vivo) setAtual((p) => p || data.devidos[0] || null); }).catch(() => {});
    checar();
    const t = setInterval(checar, 20000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    if (!atual) return;
    stopRef.current = startLembreteAlertLoop();
    const retry = () => { if (!stopRef.current) return; stopRef.current(); stopRef.current = startLembreteAlertLoop(); };
    window.addEventListener("pointerdown", retry, { once: true });
    return () => { stopRef.current?.(); stopRef.current = null; window.removeEventListener("pointerdown", retry); };
  }, [atual?.id]);

  if (!atual) return null;
  const agir = async (acao, body) => {
    stopRef.current?.(); stopRef.current = null;
    try { await api.post(`/lembretes/${atual.id}/${acao}`, body); } catch {}
    setAtual(null);
    setTimeout(() => api.get("/lembretes/devidos").then(({ data }) => setAtual(data.devidos[0] || null)).catch(() => {}), 300);
  };
  const minAtraso = (() => { const [h, m] = atual.hora.split(":").map(Number); const n = new Date(); return n.getHours() * 60 + n.getMinutes() - (h * 60 + m); })();
  return (
    <div className="fixed inset-0 flex items-center justify-center z-[105] p-3 lembrete-alert">
      <div className="bg-white rounded-2xl w-[94vw] max-w-sm overflow-hidden shadow-2xl" style={{ border: "4px solid #F59E0B" }}>
        <div className="text-white text-center px-6 py-6" style={{ background: "linear-gradient(135deg,#F59E0B,#D97706)" }}>
          <AlarmClock size={38} className="mx-auto" />
          <div className="text-[19px] font-extrabold mt-1">LEMBRETE · {atual.hora}</div>
          {minAtraso > 5 && <div className="text-[11px] opacity-90">atrasado há {minAtraso} min</div>}
        </div>
        <div className="px-6 pt-5 pb-5 text-center">
          <div className="text-[18px] font-bold text-slate-800 break-words">{atual.titulo}</div>
          {atual.de && <div className="text-[12px] text-slate-400 mt-1">Lembrete de {atual.de}</div>}
          <button onClick={() => agir("ciente")} className="w-full mt-4 rounded-lg py-3 text-sm font-bold text-white flex items-center justify-center gap-2" style={{ background: "#7C3AED" }}><Check size={16} /> CIENTE</button>
          <div className="flex gap-2 mt-2">
            {[5, 10, 15].map((m) => (
              <button key={m} onClick={() => agir("soneca", { min: m })} className="flex-1 rounded-lg py-2 text-[12px] text-slate-600 border border-slate-300">{m === 5 ? "Soneca 5 min" : `${m} min`}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
