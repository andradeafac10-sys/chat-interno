import React, { useEffect, useRef } from "react";
import { LifeBuoy, Check } from "lucide-react";
import { startChamadoAlertLoop } from "../sound";

// Alerta de tela cheia: novo chamado aberto (para todos os administradores).
export default function ChamadoAlertOverlay({ alerta, onVer, onClose }) {
  const stopRef = useRef(null);
  useEffect(() => {
    if (!alerta) return;
    stopRef.current = startChamadoAlertLoop();
    const retry = () => { if (!stopRef.current) return; stopRef.current(); stopRef.current = startChamadoAlertLoop(); };
    window.addEventListener("pointerdown", retry, { once: true });
    return () => { stopRef.current?.(); stopRef.current = null; window.removeEventListener("pointerdown", retry); };
  }, [alerta?.id]);
  if (!alerta) return null;
  const parar = () => { stopRef.current?.(); stopRef.current = null; };
  return (
    <div className="fixed inset-0 flex items-center justify-center z-[100] p-3 chamado-alert">
      <div className="bg-white rounded-2xl w-[94vw] max-w-sm shadow-2xl overflow-hidden" style={{ border: "4px solid #E5484D" }}>
        <div className="text-white text-center px-6 py-6" style={{ background: "linear-gradient(135deg,#5B21B6,#7C3AED)" }}>
          <LifeBuoy size={38} className="mx-auto" />
          <div className="text-[20px] font-extrabold tracking-wide mt-2">NOVO CHAMADO ABERTO</div>
        </div>
        <div className="px-6 pt-5 pb-2">
          <div className="text-[15px] text-slate-800"><b>Para:</b> {alerta.para}</div>
          <div className="text-[16px] text-slate-800 mt-2 break-words">{alerta.titulo}</div>
          <div className="text-[12px] text-slate-400 mt-2">
            {alerta.criador}{alerta.prazo ? ` · Prazo: ${new Date(alerta.prazo).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
          </div>
        </div>
        <div className="px-6 pb-5 pt-3">
          <button onClick={() => { parar(); onVer(); }} className="w-full rounded-lg py-3 text-sm font-bold text-white flex items-center justify-center gap-2" style={{ background: "#7C3AED" }}>
            <Check size={16} /> VER CHAMADO
          </button>
          <button onClick={() => { parar(); onClose(); }} className="w-full text-[12px] text-slate-500 mt-2 py-1">Fechar</button>
        </div>
      </div>
    </div>
  );
}
