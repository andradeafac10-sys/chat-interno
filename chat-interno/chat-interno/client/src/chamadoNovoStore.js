// Guarda quais chamados novos ainda não foram vistos (faz o pisca no menu e na faixa).
const KEY = "chamados_novos_nao_vistos";
const ler = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
export const contarChamadosNovos = () => ler().length;
export function addChamadoNovo(id) {
  const l = ler(); if (!l.includes(id)) l.push(id);
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {}
  window.dispatchEvent(new Event("chamados-novos:mudou"));
}
export function limparChamadosNovos() {
  try { localStorage.removeItem(KEY); } catch {}
  window.dispatchEvent(new Event("chamados-novos:mudou"));
}
export function useChamadosNovos(React) {
  const [n, setN] = React.useState(contarChamadosNovos());
  React.useEffect(() => {
    const f = () => setN(contarChamadosNovos());
    window.addEventListener("chamados-novos:mudou", f);
    return () => window.removeEventListener("chamados-novos:mudou", f);
  }, []);
  return n;
}
