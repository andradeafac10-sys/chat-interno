import React, { useState } from "react";
import { Megaphone } from "lucide-react";
import AlertaPadrao from "./AlertaPadrao";
import { fileUrl, api } from "../api";
import { startAlertLoop } from "../sound";
import ImageViewer from "./ImageViewer";

// Destaca @menções, aplica formatação estilo WhatsApp (*negrito*, _itálico_,
// ~riscado~) e transforma links em clicáveis.
function formatarTexto(texto) {
  if (!texto) return texto;
  const regex = /(@[\wÀ-ÿ]+(?:\s[\wÀ-ÿ]+)?)|\*([^*\n]+)\*|_([^_\n]+)_|~([^~\n]+)~|(https?:\/\/[^\s]+|www\.[^\s]+)/g;
  const partes = [];
  let ultimo = 0;
  let key = 0;
  let m;
  while ((m = regex.exec(texto)) !== null) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    if (m[1]) {
      partes.push(<span key={key++} className="font-semibold text-[#C4B5FD]">{m[1]}</span>);
    } else if (m[2] !== undefined) {
      partes.push(<strong key={key++}>{m[2]}</strong>);
    } else if (m[3] !== undefined) {
      partes.push(<em key={key++}>{m[3]}</em>);
    } else if (m[4] !== undefined) {
      partes.push(<s key={key++}>{m[4]}</s>);
    } else if (m[5] !== undefined) {
      let url = m[5];
      let sufixo = "";
      const pontuacaoFinal = url.match(/^(.*?)([.,;:!?)\]]+)$/);
      if (pontuacaoFinal) { url = pontuacaoFinal[1]; sufixo = pontuacaoFinal[2]; }
      const href = url.startsWith("http") ? url : `https://${url}`;
      partes.push(
        <a
          key={key++}
          href={href}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="underline text-[#C4B5FD] break-all"
        >
          {url}
        </a>
      );
      if (sufixo) partes.push(sufixo);
    }
    ultimo = regex.lastIndex;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return partes;
}

export default function AnnouncementOverlay({ announcement, onClose }) {
  const [acking, setAcking] = useState(false);
  const [acked, setAcked] = useState(false);
  const [erro, setErro] = useState("");
  const [viewingImage, setViewingImage] = useState(null);
  if (!announcement) return null;

  const handleAck = async () => {
    setAcking(true);
    setErro("");
    try {
      await api.post(`/announcements/${announcement.id}/ack`);
      setAcked(true);
      setTimeout(onClose, 500);
      setAcking(false);
    } catch {
      // Se der erro (ou o timeout de 15s do api.js estourar), avisa a pessoa
      // e libera o botão de novo — antes ficava preso em "Enviando..." sem
      // nenhuma explicação.
      setErro("Não deu pra confirmar agora. Tente de novo.");
      setAcking(false);
    }
  };

  return (
    <>
      <AlertaPadrao tipo="comunicado" icone={Megaphone} rotulo="Comunicado" classe={acked ? "" : "announcement-alert"}
        som={acked || viewingImage ? null : startAlertLoop} chave={announcement.id} onCiente={handleAck} desabilitado={acking || acked}
        botao={acked ? "Confirmado!" : acking ? "Enviando..." : "CIENTE"} cor={acked ? "#1B7A4A" : undefined} erro={erro}>
        {announcement.image_url && (
          <button onClick={() => setViewingImage({ url: announcement.image_url, name: "Comunicado" })} className="block w-full mb-3" title="Clique para ver em tamanho maior">
            <img src={fileUrl(announcement.image_url)} alt="Comunicado" className="w-full max-h-[38vh] object-contain bg-black rounded-lg cursor-zoom-in" onError={(e) => { e.target.style.display = "none"; }} />
          </button>
        )}
        <p className="text-[15px] whitespace-pre-wrap leading-relaxed select-text">{formatarTexto(announcement.message)}</p>
        <div className="text-[12px] mt-4 mb-2" style={{ color: "#A99FCB" }}>
          {announcement.created_by_name} · {new Date(announcement.created_at).toLocaleString("pt-BR")}
        </div>
      </AlertaPadrao>
      <ImageViewer image={viewingImage} onClose={() => setViewingImage(null)} />
    </>
  );
}
