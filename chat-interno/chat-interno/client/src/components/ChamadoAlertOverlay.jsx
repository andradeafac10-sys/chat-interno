import React from "react";
import { LifeBuoy } from "lucide-react";
import { startChamadoAlertLoop } from "../sound";
import AlertaPadrao from "./AlertaPadrao";

// Novo chamado aberto (todos os administradores). Padrão roxo, só sai com CIENTE.
export default function ChamadoAlertOverlay({ alerta, onClose }) {
  if (!alerta) return null;
  return (
    <AlertaPadrao tipo="chamado" icone={LifeBuoy} rotulo="Novo chamado aberto" classe="chamado-alert"
      som={startChamadoAlertLoop} chave={alerta.id} onCiente={onClose}>
      <div className="text-[22px] font-extrabold mb-2 break-words">{alerta.titulo}</div>
      <div className="text-[14px] leading-relaxed mb-3" style={{ color: "#CFC7E6" }}>
        <b>Para:</b> {alerta.para}<br />
        {alerta.criador}{alerta.prazo ? ` · Prazo: ${new Date(alerta.prazo).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
      </div>
    </AlertaPadrao>
  );
}
