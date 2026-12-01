// Confirmação própria (no lugar do confirm() do navegador). O Chrome passa a
// bloquear confirm() sozinho depois de vários usos, e aí o "Apagar" para de funcionar sem avisar.
export function confirmar(mensagem, { ok = 'Apagar', cancelar = 'Cancelar' } = {}) {
  return new Promise((resolve) => {
    const fundo = document.createElement('div');
    fundo.style.cssText = 'position:fixed;inset:0;background:rgba(15,10,30,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    const caixa = document.createElement('div');
    caixa.style.cssText = 'background:#fff;color:#101828;border-radius:14px;max-width:420px;width:100%;padding:20px;font-family:inherit;box-shadow:0 20px 50px rgba(0,0,0,.35)';
    const txt = document.createElement('div');
    txt.style.cssText = 'font-size:14px;line-height:1.5;white-space:pre-wrap;margin-bottom:16px';
    txt.textContent = mensagem;
    const linha = document.createElement('div');
    linha.style.cssText = 'display:flex;justify-content:flex-end;gap:8px';
    const mk = (t, bg, cor, borda) => {
      const b = document.createElement('button');
      b.textContent = t;
      b.style.cssText = `padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;background:${bg};color:${cor};border:1px solid ${borda}`;
      return b;
    };
    const bCancel = mk(cancelar, '#fff', '#475467', '#D0D5DD');
    const bOk = mk(ok, '#DC2626', '#fff', '#DC2626');
    const fechar = (v) => { document.removeEventListener('keydown', tecla, true); fundo.remove(); resolve(v); };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(false); } };
    bCancel.onclick = () => fechar(false);
    bOk.onclick = () => fechar(true);
    fundo.onclick = (e) => { if (e.target === fundo) fechar(false); };
    document.addEventListener('keydown', tecla, true);
    linha.append(bCancel, bOk);
    caixa.append(txt, linha);
    fundo.append(caixa);
    document.body.append(fundo);
    bOk.focus();
  });
}
