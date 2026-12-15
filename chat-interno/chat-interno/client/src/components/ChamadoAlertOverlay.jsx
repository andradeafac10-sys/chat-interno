import React from "react";
import { LifeBuoy } from "lucide-react";
import { startChamadoAlertLoop } from "../sound";
import AlertaPadrao from "./AlertaPadrao";

// Novo chamado aberto (todos os administradores). Padrão roxo, só sai com CIENTE.
export default function ChamadoAlertOverlay({ alerta, onClose }) {
  if (!alerta) return null;
  const nomes = String(alerta.para || "").split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <AlertaPadrao tipo="chamado" icone={LifeBuoy} rotulo="Novo chamado aberto" classe="chamado-alert"
      som={startChamadoAlertLoop} chave={alerta.id} onCiente={onClose}>
      <div className="text-[10px] font-extrabold tracking-widest mb-0.5" style={{ color: "#A99FCB" }}>SOLICITAÇÃO</div>
      <div className="text-[14px] font-semibold leading-snug mb-3 break-words">{alerta.titulo}</div>
      <div className="text-[12px] leading-relaxed mb-2" style={{ color: "#CFC7E6" }}>
        <b>Para:</b> {nomes.length > 3 ? `${nomes.slice(0, 3).join(", ")} e +${nomes.length - 3}` : nomes.join(", ")}<br />
        <b>Aberto por:</b> {alerta.criador}
        {alerta.prazo ? <><br /><b>Prazo:</b> {new Date(alerta.prazo).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</> : null}
      </div>
    </AlertaPadrao>
  );
}
