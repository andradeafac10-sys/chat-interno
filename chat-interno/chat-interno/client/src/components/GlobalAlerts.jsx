import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { getSocket } from "../socket";
import AnnouncementOverlay from "./AnnouncementOverlay";
import ReuniaoAlertOverlay from "./ReuniaoAlertOverlay";
import ChamadoAlertOverlay from "./ChamadoAlertOverlay";
import { addChamadoNovo } from "../chamadoNovoStore";
import AvisosPendentesBanner from "./AvisosPendentesBanner";
import PerfilObrigatorio from "./PerfilObrigatorio";
import AlinhamentoBloqueio from "./AlinhamentoBloqueio";
import JustificativaRotinas from "./JustificativaRotinas";
import LembreteAlertOverlay from "./LembreteAlertOverlay";

const DISMISSED_KEY = "chatinterno_dismissed_announcement";

// Alertas de reunião/chamado ficam guardados até o aceite: sobrevivem ao F5.
const lerPend = (k, maxMs) => { try { const o = JSON.parse(localStorage.getItem(k) || "null"); if (o && Date.now() - o.ts < maxMs) return o.v; } catch {} return null; };
const gravarPend = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify({ v, ts: Date.now() })); else localStorage.removeItem(k); } catch {} };
const K_REUNIAO = "alerta_reuniao_pendente", K_CHAMADO = "alerta_chamado_pendente";

// Barra de avisos (reunião hoje, treinamento, alinhamento, rotina, tarefa).
// Fica no topo de TODAS as telas do painel (Chat e Gestão).
export function AvisosBarra() {
  // Barra roxa removida a pedido: ficam só as contagens no menu.
  return null;
}

// Alertas de tela cheia: comunicado (vermelho) e reunião 1h/5min antes (roxo).
// Montado em todas as telas do painel — não depende de estar no Chat.
export function AlertasTelaCheia() {
  const [announcement, setAnnouncement] = useState(null);
  const [reuniaoAlerta, setReuniaoAlerta] = useState(() => lerPend(K_REUNIAO, 2 * 3600e3));
  const [chamadoAlerta, setChamadoAlerta] = useState(() => lerPend(K_CHAMADO, 24 * 3600e3));
  const navigate = useNavigate();

  useEffect(() => {
    let cancelado = false;
    const checar = () => {
      api.get("/announcements/latest").then(({ data }) => {
        if (cancelado) return;
        const a = data.announcement;
        if (!a) return;
        if (String(a.id) === localStorage.getItem(DISMISSED_KEY)) return;
        setAnnouncement((prev) => (prev?.id === a.id ? prev : a));
      }).catch(() => {});
    };
    checar();
    const intervalo = setInterval(checar, 20000);
    return () => { cancelado = true; clearInterval(intervalo); };
  }, []);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onNew = (a) => setAnnouncement(a);
    const onDeleted = ({ id }) => setAnnouncement((prev) => (prev && prev.id === id ? null : prev));
    const onCleared = () => setAnnouncement(null);
    const onReuniao = (alerta) => { gravarPend(K_REUNIAO, alerta); setReuniaoAlerta(alerta); };
    const onChamado = (c) => { addChamadoNovo(c.id); gravarPend(K_CHAMADO, c); setChamadoAlerta(c); };
    socket.on("chamado:novo-admin", onChamado);
    socket.on("announcement:new", onNew);
    socket.on("announcement:deleted", onDeleted);
    socket.on("maintenance:announcements-cleared", onCleared);
    socket.on("reuniao:alerta-tela", onReuniao);
    return () => {
      socket.off("chamado:novo-admin", onChamado);
      socket.off("announcement:new", onNew);
      socket.off("announcement:deleted", onDeleted);
      socket.off("maintenance:announcements-cleared", onCleared);
      socket.off("reuniao:alerta-tela", onReuniao);
    };
  }, []);

  return (
    <>
      <AlinhamentoBloqueio />
      <JustificativaRotinas />
      <LembreteAlertOverlay />
      <PerfilObrigatorio />
      <AnnouncementOverlay
        key={announcement?.id || "nenhum"}
        announcement={announcement}
        onClose={() => {
          if (announcement) localStorage.setItem(DISMISSED_KEY, String(announcement.id));
          setAnnouncement(null);
        }}
      />
      {!announcement && (
        <ChamadoAlertOverlay alerta={chamadoAlerta} onClose={() => { gravarPend(K_CHAMADO, null); setChamadoAlerta(null); }} />
      )}
      {!announcement && !chamadoAlerta && (
        <ReuniaoAlertOverlay
          key={reuniaoAlerta ? `${reuniaoAlerta.reuniaoId}-${reuniaoAlerta.faltam}` : "nenhum"}
          alerta={reuniaoAlerta}
          onClose={() => { gravarPend(K_REUNIAO, null); setReuniaoAlerta(null); }}
        />
      )}
    </>
  );
}
