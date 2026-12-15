import React, { useEffect } from "react";
import { Check } from "lucide-react";

// Tela padrão de TODOS os alertas bloqueantes: muda só a cor, o título e o som.
export const CORES_ALERTA = {
  comunicado: "#DC2626",
  reuniao: "#2563EB",
  chamado: "#7C3AED",
  lembrete: "#D97706",
  justificativa: "#DB2777",
};

export default function AlertaPadrao({
  tipo, icone: Icone, rotulo, classe = "", z = 100, larg = "max-w-[340px]",
  som, chave, children, botao = "CIENTE", onCiente, desabilitado, cor: corBotao, erro, rodape,
}) {
  const cor = CORES_ALERTA[tipo];
  const temSom = !!som;

  // Som em loop até o aceite; se o navegador bloquear, tenta de novo no 1º clique/tecla.
  useEffect(() => {
    if (!som) return;
    let stop = som();
    const retry = () => { try { stop?.(); } catch {} stop = som(); };
    window.addEventListener("pointerdown", retry, { once: true });
    window.addEventListener("keydown", retry, { once: true });
    return () => {
      try { stop?.(); } catch {}
      window.removeEventListener("pointerdown", retry);
      window.removeEventListener("keydown", retry);
    };
    // eslint-disable-next-line
  }, [chave, temSom]);

  return (
    <div className={`fixed inset-0 flex items-center justify-center p-3 ${classe}`} style={{ zIndex: z }}>
      {/* Sem botão de fechar (X) de propósito: só sai com o aceite. */}
      <div className={`rounded-[14px] w-[94vw] ${larg} flex flex-col max-h-[92vh] overflow-hidden`}
        style={{ background: "#1A1230", border: `2px solid ${cor}`, boxShadow: `0 0 24px ${cor}66`, color: "#fff" }}>
        <div className="px-3.5 py-2.5 font-extrabold tracking-wide text-[11.5px] uppercase flex items-center gap-2 shrink-0" style={{ background: cor }}>
          {Icone && <Icone size={15} />} {rotulo}
        </div>
        <div className="overflow-y-auto flex-1 min-h-0 px-3.5 pt-3.5 pb-1">{children}</div>
        <div className="px-3.5 pb-3.5 pt-2 shrink-0">
          <button onClick={onCiente} disabled={desabilitado}
            className="w-full rounded-[10px] py-2.5 text-[13px] font-extrabold text-white flex items-center justify-center gap-2 disabled:opacity-70"
            style={{ background: corBotao || cor }}>
            <Check size={14} /> {botao}
          </button>
          {erro && <p className="text-[11px] text-center mt-2 font-medium" style={{ color: "#FCA5A5" }}>{erro}</p>}
          {rodape}
        </div>
      </div>
    </div>
  );
}
