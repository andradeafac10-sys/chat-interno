// Selo vermelho "NOVO" nos itens do menu, por 7 dias a partir da data de lançamento.
// Toda novidade nova: adicione aqui a chave do item + a data (AAAA-MM-DD) e use novo={ehNovo("chave")} no menu.
export const NOVIDADES = {
  lembretes: "2026-12-11",
  admissao: "2026-12-11",
  justificativas: "2026-12-11",
  descontos: "2026-12-11",
};
export function ehNovo(chave) {
  const d = NOVIDADES[chave];
  if (!d) return false;
  const fim = new Date(d + "T00:00:00"); fim.setDate(fim.getDate() + 7);
  return new Date() < fim;
}
