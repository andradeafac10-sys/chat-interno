import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { api } from "../api";
import { getSocket } from "../socket";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import LeftNav from "../components/LeftNav";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import ChatWindow from "../components/ChatWindow";
import NewGroupModal from "../components/NewGroupModal";
import AccountModal from "../components/AccountModal";
import FeedbacksPage from "./FeedbacksPage";
import TrilhaConhecimento from "./TrilhaConhecimento";
import AdminPanel from "./AdminPanel";
import UsersPage from "./Users";
import Chamados from "../gestao/pages/Chamados";
import Admissao from "../gestao/pages/Admissao";
import Lembretes from "../gestao/pages/Lembretes";
import EstrategiaSemana from "./EstrategiaSemana";
import AnnouncementsPage from "./Announcements";
import MonitoringPage from "./Monitoring";
import { AvisosBarra, AlertasTelaCheia } from "../components/GlobalAlerts";
import HiddenGroupsModal from "../components/HiddenGroupsModal";
import UpdateBanner from "../components/UpdateBanner";
import { playNotificationSound, playFeedbackSound, playTrilhaSound } from "../sound";
import { pedirPermissaoNotificacao, mostrarNotificacaoDesktop } from "../notifications";

const ORIGINAL_TITLE = "Painel Nacional";

// Resumo curto do conteúdo, pra mostrar na notificação do sistema
function previaDaMensagem(m) {
  if (m.type === "text") return m.content;
  if (m.type === "image") return m.content ? `📷 ${m.content}` : "📷 Foto";
  if (m.type === "audio") return "🎤 Áudio";
  return "📎 Arquivo";
}

export default function Chat() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [pendingConversation, setPendingConversation] = useState(null); // conversa aberta pelo painel de online, ainda sem mensagem
  const [messagesByConv, setMessagesByConv] = useState({});
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showFeedbacks, setShowFeedbacks] = useState(false);
  const [showTrilha, setShowTrilha] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showUsers, setShowUsers] = useState(false);
  const [pendingFeedbackCount, setPendingFeedbackCount] = useState(0);
  const [pendingRoutinesCount, setPendingRoutinesCount] = useState(0);
  const [showAnnouncements, setShowAnnouncements] = useState(false);
  const [showMonitoring, setShowMonitoring] = useState(false);
  const [showChamados, setShowChamados] = useState(false);
  const [showAdmissao, setShowAdmissao] = useState(false);
  const [showLembretes, setShowLembretes] = useState(false);
  const [showEstrategia, setShowEstrategia] = useState(false);
  const [showHiddenGroups, setShowHiddenGroups] = useState(false);
  const [hiddenGroupsCount, setHiddenGroupsCount] = useState(0);
  const [onlineUsers, setOnlineUsers] = useState(() => new Set());
  const [unreadCounts, setUnreadCounts] = useState(() => ({})); // { conversationId: quantidade }
  const [pendingJumpMessageId, setPendingJumpMessageId] = useState(null);

  // Grupos em que sou membro DE VERDADE (o servidor manda ao conectar). null =
  // ainda não chegou. Só serve pra decidir som/notificação — o ADM continua
  // enxergando e podendo abrir todo grupo pra monitorar, como antes.
  const gruposQueParticipoRef = useRef(null);

  const activeConvIdRef = useRef(activeConvId);
  useEffect(() => { activeConvIdRef.current = activeConvId; }, [activeConvId]);

  // Esc fecha a conversa aberta (só fora de campos de texto e janelas)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || !activeConvIdRef.current) return;
      const t = e.target;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
      if (document.querySelector('[role="dialog"], .fixed.inset-0')) return;
      setActiveConvId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const conversationsRef = useRef(conversations);
  useEffect(() => { conversationsRef.current = conversations; }, [conversations]);

  // Título da aba mostra a quantidade de mensagens não lidas, igual o WhatsApp —
  // não pisca mais, só atualiza o número.
  useEffect(() => {
    const total = Object.values(unreadCounts).reduce((soma, n) => soma + n, 0);
    document.title = total > 0 ? `(${total}) ${ORIGINAL_TITLE}` : ORIGINAL_TITLE;

    // Mesmo número na bolinha do ícone do app instalado (igual WhatsApp Desktop)
    if ("setAppBadge" in navigator) {
      if (total > 0) navigator.setAppBadge(total).catch(() => {});
      else navigator.clearAppBadge().catch(() => {});
    }
  }, [unreadCounts]);

  // Abrir uma tela a partir do menu lateral (?view=trilha, ?view=feedbacks...)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const view = params.get("view");
    setShowFeedbacks(view === "feedbacks");
    setShowTrilha(view === "trilha");
    setShowUsers(view === "users");
    setShowMonitoring(view === "monitoring");
    setShowChamados(view === "chamados");
    setShowAdmissao(view === "admissao");
    setShowLembretes(view === "lembretes");
    setShowEstrategia(view === "estrategia");
    setShowAnnouncements(view === "notificacoes");
  }, [location.search]);

  // Pede permissão de notificação do sistema uma vez, assim que o chat abre
  useEffect(() => {
    pedirPermissaoNotificacao();
  }, []);

  // Carrega quantos feedbacks eu ainda não confirmei, pra já mostrar a tarja
  // vermelha desde o primeiro carregamento (sem precisar receber um novo primeiro)
  useEffect(() => {
    const carregar = () => api.get("/feedbacks/mine/pending-count").then(({ data }) => setPendingFeedbackCount(data.count)).catch(() => {});
    carregar();
    window.addEventListener("feedback:atualizado", carregar);
    return () => window.removeEventListener("feedback:atualizado", carregar);
  }, []);

  // Rotinas atrasadas — só ADM tem "Minha Rotina". Confere de novo a cada 60s
  // (o atraso muda sozinho com o relógio, não só quando alguém faz algo) e
  // também na hora, assim que a pessoa marca uma rotina como feita.
  useEffect(() => {
    if (user.role !== "admin") return;
    const carregar = () => {
      api.get("/gestao/recurrences/minhas/pendentes-count").then(({ data }) => setPendingRoutinesCount(data.count)).catch(() => {});
    };
    carregar();
    const intervalo = setInterval(carregar, 60000);
    window.addEventListener("rotina:atualizada", carregar);
    return () => {
      clearInterval(intervalo);
      window.removeEventListener("rotina:atualizada", carregar);
    };
  }, [user.role]);

  // Quando a pessoa clica na notificação do Windows, o service worker avisa
  // a página aqui pra abrir a conversa certa
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const handler = (event) => {
      if (event.data?.type === "open-conversation" && event.data.conversationId) {
        setActiveConvIdAndStopBlink(event.data.conversationId);
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => navigator.serviceWorker.removeEventListener("message", handler);
  }, []);

  const loadConversations = useCallback(async () => {
    const { data } = await api.get("/conversations");
    setConversations(data.conversations);
    // No celular começa na lista de conversas (não abre a primeira sozinha)
    setActiveConvId((prev) => prev || (window.innerWidth >= 768 ? data.conversations[0]?.id : null) || null);
    // A contagem de não lidas vem do servidor (sobrevive a F5) — mas só conta
    // conversas que são realmente "minhas" (DM ou grupo que participo de verdade),
    // não grupos que o ADM só enxerga pra poder monitorar.
    setUnreadCounts(
      data.conversations.reduce((acc, c) => {
        const éMinha = c.type !== "group" || c.isMember !== false;
        if (éMinha && c.unreadCount > 0) acc[c.id] = c.unreadCount;
        return acc;
      }, {})
    );
  }, []);

  // Quando a aba volta a ficar visível (a pessoa estava numa aba diferente,
  // ou o computador "dormiu"), busca tudo de novo — reforço extra pro mesmo
  // problema do "preciso dar F5 depois de ficar um tempo parado". Precisa vir
  // DEPOIS de "loadConversations" ser declarada aqui em cima, senão dá erro.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      loadConversations();
      if (activeConvIdRef.current) {
        api.get(`/conversations/${activeConvIdRef.current}/messages`)
          .then(({ data }) => setMessagesForConv(activeConvIdRef.current, data.messages))
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadConversations]);


  const hiddenGroupIdsRef = useRef(new Set()); // grupos silenciados por mim — nunca deve notificar/tocar som

  const loadHiddenGroupsCount = useCallback(async () => {
    try {
      const { data } = await api.get("/conversations/hidden-groups");
      setHiddenGroupsCount(data.groups.length);
      hiddenGroupIdsRef.current = new Set(data.groups.map((g) => g.id));
    } catch { /* silencioso: não é crítico se falhar */ }
  }, []);

  const hideGroup = useCallback(async (groupId, groupName) => {
    if (!window.confirm(`Esconder "${groupName}" da sua lista? Você pode trazer de volta quando quiser.`)) return;
    await api.post(`/conversations/groups/${groupId}/hide`);
    loadConversations();
    loadHiddenGroupsCount();
  }, [loadConversations, loadHiddenGroupsCount]);

  const togglePinConversation = useCallback(async (conversationId, pinned) => {
    await api[pinned ? "post" : "delete"](`/conversations/${conversationId}/pin`);
    loadConversations();
  }, [loadConversations]);

  const closeConversation = useCallback(async (conversationId) => {
    await api.post(`/conversations/${conversationId}/close`);
    if (activeConvIdRef.current === conversationId) setActiveConvId(null);
    loadConversations();
  }, [loadConversations]);

  // "Marcar como não lido" — só um jeito de deixar visualmente marcada de
  // novo (negrito + bolinha), não recupera contagem antiga do servidor.
  const marcarComoNaoLida = useCallback((conversationId) => {
    setUnreadCounts((prev) => ({ ...prev, [conversationId]: Math.max(1, prev[conversationId] || 1) }));
  }, []);

  useEffect(() => {
    loadConversations();
    loadHiddenGroupsCount();
  }, [loadConversations, loadHiddenGroupsCount]);

  // Rede de segurança: mesmo com o tempo real funcionando, atualiza a lista de
  // conversas sozinha de tempos em tempos — assim, mesmo que algum evento se perca
  // por qualquer motivo, o app se corrige sozinho em poucos segundos, sem precisar
  // que a pessoa dê F5 manualmente.
  useEffect(() => {
    const intervalo = setInterval(() => {
      loadConversations();
    }, 15000);
    return () => clearInterval(intervalo);
  }, [loadConversations]);


  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    // Sempre que a conexão volta (voltou de "dormindo", trocou de rede, ficou
    // muito tempo em segundo plano etc.), busca tudo de novo sozinho — assim
    // nunca depende da pessoa lembrar de dar F5 depois de ficar um tempo fora.
    const onConnect = () => {
      loadConversations();
      if (activeConvIdRef.current) {
        api.get(`/conversations/${activeConvIdRef.current}/messages`)
          .then(({ data }) => setMessagesForConv(activeConvIdRef.current, data.messages))
          .catch(() => {});
      }
    };
    socket.on("connect", onConnect);

    const onNewMessage = (message) => {
      setMessagesByConv((prev) => {
        if (!prev[message.conversation_id]) return prev; // conversa ainda não foi aberta/carregada
        return { ...prev, [message.conversation_id]: [...prev[message.conversation_id], message] };
      });
      setConversations((prev) => {
        const jaExiste = prev.some((c) => c.id === message.conversation_id);
        if (!jaExiste) {
          // Conversa nova pra mim (ex: acabou de reabrir sozinha por ter sido fechada) —
          // busca a lista completa de novo pra ela aparecer certinho, com nome/foto etc.
          loadConversations();
          return prev;
        }
        return prev.map((c) => (c.id === message.conversation_id ? { ...c, lastMessage: message } : c));
      });

      const isMine = message.sender_id === user.id;
      const isViewingIt = message.conversation_id === activeConvIdRef.current && document.visibilityState === "visible";
      const conv = conversationsRef.current.find((c) => c.id === message.conversation_id);
      // Só avisa (som + notificação) se for uma conversa que a pessoa participa de
      // verdade — ADM entra em todo grupo pra poder monitorar, mas isso não deveria
      // gerar barulho de grupo que ele nunca participou de fato.
      // Se for um grupo que a pessoa silenciou, nunca notifica — mesmo que a conversa
      // nem apareça na lista dela (grupo oculto some da lista, mas o servidor ainda
      // manda o evento; quem filtra o aviso é aqui).
      const grupoId = message.conversation_id.startsWith("group-") ? Number(message.conversation_id.split("-")[1]) : null;
      const grupoSilenciado = grupoId !== null && hiddenGroupIdsRef.current.has(grupoId);
      // "@todos" e "@MeuNome" furam o silenciar do grupo — a pessoa quis chamar
      // atenção de propósito, então tem que notificar mesmo com o grupo mudo,
      // igual o WhatsApp faz com menção direta.
      const souMencionado =
        message.type === "text" &&
        !!message.content &&
        new RegExp(`@(todos|${user.name.split(" ")[0]})\\b`, "i").test(message.content);
      // Fonte confiável de "sou membro de verdade desse grupo": a lista que o
      // servidor manda no socket (grupos:participo). Sem isso, o ADM — que
      // entra em todo grupo pra monitorar — tocava som de grupo que não é dele.
      const ehGrupo = grupoId !== null;
      const souMembroDeVerdade = !ehGrupo || gruposQueParticipoRef.current === null
        ? true
        : gruposQueParticipoRef.current.has(grupoId);

      const souParticipante = (souMencionado || !grupoSilenciado) && souMembroDeVerdade;
      if (!isMine && !isViewingIt && souParticipante) {
        setUnreadCounts((prev) => ({ ...prev, [message.conversation_id]: (prev[message.conversation_id] || 0) + 1 }));
        playNotificationSound();
        mostrarNotificacaoDesktop({
          titulo: message.sender_name || "Nova mensagem",
          corpo: previaDaMensagem(message),
          conversationId: message.conversation_id,
        });
      }
    };

    const onEdited = (message) => {
      setMessagesByConv((prev) => {
        if (!prev[message.conversation_id]) return prev;
        return {
          ...prev,
          [message.conversation_id]: prev[message.conversation_id].map((m) => (m.id === message.id ? { ...m, ...message } : m)),
        };
      });
    };

    const onDeleted = ({ id, conversation_id }) => {
      setMessagesByConv((prev) => {
        if (!prev[conversation_id]) return prev;
        return {
          ...prev,
          [conversation_id]: prev[conversation_id].map((m) =>
            m.id === id ? { ...m, deleted: true, content: null, file_url: null, file_name: null } : m
          ),
        };
      });
    };

    const onReaction = ({ messageId, conversationId, reactions }) => {
      setMessagesByConv((prev) => {
        if (!prev[conversationId]) return prev;
        return {
          ...prev,
          [conversationId]: prev[conversationId].map((m) => (m.id === messageId ? { ...m, reactions } : m)),
        };
      });
    };

    const onMessagesCleared = () => {
      setMessagesByConv({});
      loadConversations();
    };

    const onPinned = (message) => {
      setMessagesByConv((prev) => {
        if (!prev[message.conversation_id]) return prev;
        return {
          ...prev,
          [message.conversation_id]: prev[message.conversation_id].map((m) =>
            m.id === message.id ? message : { ...m, pinned: message.pinned ? false : m.pinned }
          ),
        };
      });
    };

    const onGroupCreated = (payload) => {
      // entra na sala do grupo em tempo real (o servidor confere a permissão de novo)
      if (payload?.groupId) socket.emit("group:join", payload.groupId);
      loadConversations();
    };
    const onGroupRemoved = () => loadConversations();

    const onGroupUpdatedEvent = () => loadConversations();

    const onPresenceList = ({ userIds }) => setOnlineUsers(new Set(userIds));
    const onPresenceOnline = ({ userId }) => {
      setOnlineUsers((prev) => new Set(prev).add(userId));
    };
    const onPresenceOffline = ({ userId }) => {
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    };

    // Nova tarefa/rotina atribuída — usa o mesmo som e notificação do sistema que
    // já existe pra mensagem de chat, pra ninguém precisar de um aviso separado.
    const onGestaoNotify = ({ titulo, corpo }) => {
      playNotificationSound();
      mostrarNotificacaoDesktop({ titulo, corpo });
    };

    // Um ADM registrou um alinhamento novo pra mim — som próprio, diferente do
    // "pop" comum de mensagem, pra dar pra reconhecer de ouvido.
    const onFeedbackNovo = ({ titulo, corpo }) => {
      playFeedbackSound();
      mostrarNotificacaoDesktop({ titulo, corpo });
      setPendingFeedbackCount((n) => n + 1);
    };

    // Treinamento novo atribuído — som próprio também.
    const onTrilhaNovo = ({ titulo, corpo }) => {
      playTrilhaSound();
      mostrarNotificacaoDesktop({ titulo, corpo });
    };

    // Lembrete de reunião (no dia / 30 / 15 / 5 minutos antes) — toast comum
    const onReuniaoLembrete = ({ titulo, corpo }) => {
      playNotificationSound();
      mostrarNotificacaoDesktop({ titulo, corpo });
    };

    // Lista de grupos em que sou membro de verdade (decide som/notificação)
    const onGruposQueParticipo = (ids) => {
      gruposQueParticipoRef.current = new Set(ids);
    };

    // Alguém leu a conversa: marca como "Lido" (na hora, sem F5) toda mensagem
    // MINHA que foi mandada até esse momento — igual o tique azul do WhatsApp.
    const onConversationRead = ({ conversationId, readAt }) => {
      setMessagesByConv((prev) => {
        if (!prev[conversationId]) return prev;
        const dataLeitura = new Date(readAt);
        return {
          ...prev,
          [conversationId]: prev[conversationId].map((m) =>
            m.sender_id === user.id && new Date(m.created_at) <= dataLeitura ? { ...m, read: true } : m
          ),
        };
      });
    };

    socket.on("message:new", onNewMessage);
    socket.on("conversation:read", onConversationRead);
    socket.on("gestao:notify", onGestaoNotify);
    socket.on("feedback:novo", onFeedbackNovo);
    socket.on("trilha:novo", onTrilhaNovo);
    socket.on("reuniao:lembrete", onReuniaoLembrete);
    socket.on("grupos:participo", onGruposQueParticipo);
    socket.on("message:pinned", onPinned);
    socket.on("message:edited", onEdited);
    socket.on("message:deleted", onDeleted);
    socket.on("message:reaction", onReaction);
    socket.on("maintenance:messages-cleared", onMessagesCleared);
    socket.on("group:created", onGroupCreated);
    socket.on("group:removed", onGroupRemoved);
    socket.on("group:updated", onGroupUpdatedEvent);
    socket.on("presence:list", onPresenceList);
    socket.on("presence:online", onPresenceOnline);
    socket.on("presence:offline", onPresenceOffline);

    return () => {
      socket.off("message:new", onNewMessage);
      socket.off("conversation:read", onConversationRead);
      socket.off("gestao:notify", onGestaoNotify);
      socket.off("feedback:novo", onFeedbackNovo);
      socket.off("trilha:novo", onTrilhaNovo);
      socket.off("reuniao:lembrete", onReuniaoLembrete);
      socket.off("grupos:participo", onGruposQueParticipo);
      socket.off("connect", onConnect);
      socket.off("message:pinned", onPinned);
      socket.off("message:edited", onEdited);
      socket.off("message:deleted", onDeleted);
      socket.off("message:reaction", onReaction);
      socket.off("maintenance:messages-cleared", onMessagesCleared);
      socket.off("group:created", onGroupCreated);
      socket.off("group:removed", onGroupRemoved);
      socket.off("group:updated", onGroupUpdatedEvent);
      socket.off("presence:list", onPresenceList);
      socket.off("presence:online", onPresenceOnline);
      socket.off("presence:offline", onPresenceOffline);
    };
  }, [loadConversations, user.id]);

  const setMessagesForConv = (convId, msgs) => {
    setMessagesByConv((prev) => ({ ...prev, [convId]: msgs }));
  };

  const togglePin = async (message, pinned) => {
    try {
      await api.patch(`/conversations/${message.conversation_id}/messages/${message.id}/pin`, { pinned });
    } catch (err) {
      alert(err.response?.data?.error || "Não foi possível fixar essa mensagem.");
    }
  };

  const setActiveConvIdAndStopBlink = (id) => {
    setActiveConvId(id);
    setUnreadCounts((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (id) api.post(`/conversations/${id}/read`).catch(() => {}); // avisa o servidor, pra sobreviver a um F5
  };

  // Abre (ou começa) uma conversa a partir do painel de "online", mesmo que
  // ainda não exista histórico de mensagem com essa pessoa.
  const openFromOnlinePanel = (conv) => {
    setPendingConversation(conv);
    setActiveConvIdAndStopBlink(conv.id);
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || (pendingConversation?.id === activeConvId ? pendingConversation : null);

  return (
    <div className={`app-shell w-screen h-screen flex overflow-hidden p-2 gap-2 ${activeConv && !showUsers && !showTrilha && !showAnnouncements && !showMonitoring && !showChamados && !showAdmissao && !showLembretes && !showEstrategia && !showAdminPanel && !showFeedbacks ? "app-shell-sem-nav" : ""}`} style={{ background: colors.canvas }}>
      <LeftNav
        escondeNavMobile={!!activeConv && !showUsers && !showTrilha && !showAnnouncements && !showMonitoring && !showChamados && !showAdmissao && !showLembretes && !showEstrategia && !showAdminPanel && !showFeedbacks}
        unreadTotal={Object.values(unreadCounts).reduce((soma, n) => soma + n, 0)}
        onOpenAccount={() => setShowAccount(true)}
      />
      <div className="flex-1 flex flex-col overflow-hidden gap-2">
      {/* A busca é só do Chat — nas outras telas ela não faz sentido e some. */}
      {!showUsers && !showTrilha && !showAnnouncements && !showMonitoring && !showChamados && !showAdmissao && !showLembretes && !showEstrategia && !showAdminPanel && !showFeedbacks && (
      <Topbar
        onOpenAccount={() => setShowAccount(true)}
        onOpenAnnouncement={() => setShowAnnouncements(true)}
        onOpenMonitoring={() => setShowMonitoring(true)}
        onOpenUsers={() => setShowUsers(true)}
        conversations={conversations}
        onOpenConversation={openFromOnlinePanel}
        onSelectConversationId={setActiveConvIdAndStopBlink}
        onJumpToMessage={(conversationId, messageId) => {
          setActiveConvIdAndStopBlink(conversationId);
          setPendingJumpMessageId(messageId);
        }}
        isOnline
        pendingFeedbackCount={pendingFeedbackCount}
        onOpenPendingFeedback={() => setShowFeedbacks(true)}
        onOpenTrilha={() => setShowTrilha(true)}
        pendingRoutinesCount={pendingRoutinesCount}
      />
      )}
      <AvisosBarra />
      <div className="flex-1 flex overflow-hidden gap-2 min-h-0">
      {!showUsers && !showTrilha && !showAnnouncements && !showMonitoring && !showChamados && !showAdmissao && !showLembretes && !showEstrategia && !showAdminPanel && !showFeedbacks && (
      <Sidebar
        conversations={conversations}
        activeConvId={activeConvId}
        setActiveConvId={setActiveConvIdAndStopBlink}
        onNewGroup={() => setShowNewGroup(true)}
        onOpenAccount={() => setShowAccount(true)}
        onOpenUsers={() => setShowUsers(true)}
        onOpenAnnouncement={() => setShowAnnouncements(true)}
        onOpenMonitoring={() => setShowMonitoring(true)}
        onlineUsers={onlineUsers}
        unreadCounts={unreadCounts}
        onHideGroup={hideGroup}
        onTogglePinConversation={togglePinConversation}
        onCloseConversation={closeConversation}
        onMarkUnread={marcarComoNaoLida}
        hiddenGroupsCount={hiddenGroupsCount}
        onOpenHiddenGroups={() => setShowHiddenGroups(true)}
        escondidoNoMobile={!!activeConv}
      />
      )}
      {showFeedbacks ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><FeedbacksPage /></div>
      ) : showUsers ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><UsersPage onBack={() => setShowUsers(false)} /></div>
      ) : showTrilha ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><TrilhaConhecimento onBack={() => setShowTrilha(false)} /></div>
      ) : showAnnouncements ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><AnnouncementsPage onBack={() => setShowAnnouncements(false)} /></div>
      ) : showEstrategia ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl" style={{ background: "var(--pagina-fundo)" }}><EstrategiaSemana /></div>
      ) : showLembretes ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl" style={{ background: "var(--pagina-fundo)" }}><Lembretes /></div>
      ) : showAdmissao ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl" style={{ background: "var(--pagina-fundo)" }}><Admissao /></div>
      ) : showChamados ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl" style={{ background: "var(--pagina-fundo)" }}><Chamados /></div>
      ) : showMonitoring ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><MonitoringPage onBack={() => setShowMonitoring(false)} /></div>
      ) : showAdminPanel ? (
        <div className="flex-1 flex overflow-hidden rounded-2xl"><AdminPanel onBack={() => setShowAdminPanel(false)} /></div>
      ) : (
        <>
          {activeConv ? (
            <ChatWindow
              key={activeConv.id}
              conversation={activeConv}
              messages={messagesByConv[activeConv.id]}
              setMessagesForConv={setMessagesForConv}
              onTogglePin={togglePin}
              onGroupUpdated={loadConversations}
              isOnline={activeConv.otherUserId ? onlineUsers.has(activeConv.otherUserId) : false}
              onVoltarMobile={() => setActiveConvId(null)}
              jumpToMessageId={pendingJumpMessageId}
              onJumpHandled={() => setPendingJumpMessageId(null)}
            />
          ) : (
            <div className="hidden md:flex flex-1 flex-col items-center justify-center text-slate-500 text-sm gap-1.5">
              <div className="w-[72px] h-[72px] rounded-full flex items-center justify-center text-3xl mb-2" style={{ background: "#F3EEFD" }}>💬</div>
              <div className="text-[17px] font-semibold" style={{ color: "#5B21B6" }}>
                {conversations.length === 0 ? "Nenhuma conversa em andamento" : "Nenhuma conversa aberta"}
              </div>
              <div className="text-[13px]">
                {conversations.length === 0 ? "Escolha alguém online ao lado pra começar." : "Clique em uma conversa para iniciar"}
              </div>
            </div>
          )}
        </>
      )}
      </div>
      </div>

      {showNewGroup && (
        <NewGroupModal
          onClose={() => setShowNewGroup(false)}
          onCreated={() => {
            setShowNewGroup(false);
            loadConversations();
          }}
        />
      )}
      {showAccount && (
        <AccountModal
          onClose={() => setShowAccount(false)}
          onOpenUsers={() => setShowUsers(true)}
          onOpenMonitoring={() => setShowMonitoring(true)}
        />
      )}

      {showHiddenGroups && (
        <HiddenGroupsModal
          onClose={() => setShowHiddenGroups(false)}
          onChanged={() => { loadConversations(); loadHiddenGroupsCount(); }}
        />
      )}

      <AlertasTelaCheia />

      <UpdateBanner />
    </div>
  );
}
