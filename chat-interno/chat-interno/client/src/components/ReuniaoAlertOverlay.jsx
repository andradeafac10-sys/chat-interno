import React from "react";
import { Video } from "lucide-react";
import { startReuniaoAlertLoop } from "../sound";
import AlertaPadrao from "./AlertaPadrao";

// Reunião 1h/5min antes (só participante). Padrão azul, só sai com CIENTE.
export default function ReuniaoAlertOverlay({ alerta, onClose }) {
  if (!alerta) return null;
  return (
    <AlertaPadrao tipo="reuniao" icone={Video} rotulo={`Reunião em ${alerta.faltam}`} classe="reuniao-alert"
      som={startReuniaoAlertLoop} chave={`${alerta.reuniaoId}-${alerta.faltam}`} onCiente={onClose}>
      <div className="text-[22px] font-extrabold mb-2 break-words">{alerta.titulo}</div>
      <div className="text-[14px] mb-3" style={{ color: "#CFC7E6" }}>
        {new Date(alerta.inicio).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
        {alerta.local ? ` · ${alerta.local}` : ""}
      </div>
    </AlertaPadrao>
  );
}
