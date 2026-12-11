// client/src/gestao/pages/Rotinas.jsx
import { useEffect, useState } from 'react';
import PageHeader from '../PageHeader';
import { gestaoApi } from '../gestaoApi';
import { confirmar } from '../confirmar';
import RecurrenceFormModal from '../components/RecurrenceFormModal';

const NAVY = '#7C3AED';
const DIAS_SEMANA_LABEL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const CORES_PRIORIDADE = { high: '#dc2626', medium: '#f59e0b', low: '#16a34a' };
const LABEL_PRIORIDADE = { high: 'Alta', medium: 'Média', low: 'Baixa' };

function descreverRepeticao(r) {
  if (r.recurrence_type === 'daily') return 'Todos os dias';
  if (r.recurrence_type === 'weekdays') return 'Segunda a sexta';
  if (r.recurrence_type === 'second_saturday') return '2º sábado do mês';
  if (r.recurrence_type === 'monthly_days') return `Todo mês, dias ${[...(r.days_of_week || [])].sort((a, b) => a - b).join(', ')}`;
  if (r.recurrence_type === 'monthly') return `Todo dia ${r.day_of_month} do mês`;
  if (r.recurrence_type === 'specific_days') {
    const dias = [...(r.days_of_week || [])].sort().map((d) => DIAS_SEMANA_LABEL[d]);
    return dias.length ? dias.join(', ') : 'Nenhum dia escolhido';
  }
  return '';
}

export default function Rotinas() {
  const [recurrences, setRecurrences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [abertaId, setAbertaId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [filtroResp, setFiltroResp] = useState(''); // id do responsável ('' = todos)

  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await gestaoApi.listRecurrences();
      setRecurrences(data.recurrences || []);
    } catch (err) {
      setError(err.message || 'Não consegui carregar as rotinas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function toggleAtiva(rec) {
    try {
      await gestaoApi.updateRecurrence(rec.id, { active: !rec.active });
      load();
    } catch (err) {
      alert(err.message || 'Não consegui atualizar a rotina.');
    }
  }

  async function apagar(rec) {
    if (!(await confirmar(`Apagar a rotina "${rec.title}"? O histórico de dias já marcados como feito/não feito some junto.`))) return;
    try {
      await gestaoApi.deleteRecurrence(rec.id);
      load();
    } catch (err) {
      alert(err.message || 'Não consegui apagar a rotina.');
    }
  }

  async function importarLideranca() {
    if (!(await confirmar('Isso APAGA todas as rotinas atuais (de todo mundo, com o histórico) e cria as rotinas da liderança do documento: Cássia, Jéssica, Milena, André, Fernando, Dubiel e Martins. Não tem volta. Continuar?', { ok: 'Apagar e importar' }))) return;
    setLoading(true);
    try {
      const r = await gestaoApi.importarRotinasLideranca();
      alert(`Pronto: ${r.apagadas} rotina(s) antiga(s) apagada(s) e ${r.criadas} nova(s) criada(s).`);
    } catch (err) {
      alert(err.message || 'Não consegui importar as rotinas.');
    }
    load();
  }

  async function apagarTodas() {
    if (recurrences.length === 0) return;
    if (!(await confirmar(`Isso vai apagar TODAS as ${recurrences.length} rotina(s) cadastradas — de todo mundo, não só as suas. O histórico de dias já marcados feito/não feito também some. Essa ação não tem volta. Quer continuar?`))) return;
    if (!(await confirmar('Confirmando de novo: TEM CERTEZA que quer apagar todas as rotinas cadastradas?'))) return;
    setLoading(true);
    try {
      for (const rec of recurrences) {
        await gestaoApi.deleteRecurrence(rec.id);
      }
      load();
    } catch (err) {
      setError(err.message || 'Não consegui apagar todas as rotinas.');
      setLoading(false);
    }
  }

  // Ordena por horário (quem não tem horário cadastrado vai pro final, por
  // ordem de título) e filtra por nome de responsável, se a pessoa buscou algo.
  // Lista de responsáveis (quem tem ao menos uma rotina) com a quantidade de rotinas de cada um
  const responsaveis = (() => {
    const mapa = new Map();
    recurrences.forEach((r) => (r.assignees || []).forEach((a) => {
      const atual = mapa.get(a.id) || { id: a.id, name: a.name, total: 0 };
      atual.total += 1;
      mapa.set(a.id, atual);
    }));
    return [...mapa.values()].sort((a, b) => a.name.localeCompare(b.name));
  })();

  const recurrencesOrdenadasEFiltradas = [...recurrences]
    .sort((a, b) => {
      if (!a.start_time && !b.start_time) return a.title.localeCompare(b.title);
      if (!a.start_time) return 1;
      if (!b.start_time) return -1;
      return a.start_time.localeCompare(b.start_time);
    })
    .filter((r) => {
      if (!filtroResp) return true;
      return (r.assignees || []).some((a) => String(a.id) === filtroResp);
    });

  return (
    <div>
      <PageHeader title="Rotinas" subtitle="Cadastro geral — o que se repete, pra quem e quando" />

      <div style={{ padding: '0 24px 32px' }}>
        <div style={styles.topRow}>
          <select
            value={filtroResp}
            onChange={(e) => setFiltroResp(e.target.value)}
            style={styles.filtroInput}
          >
            <option value="">Todos os responsáveis</option>
            {responsaveis.map((p) => (
              <option key={p.id} value={String(p.id)}>{p.name} ({p.total})</option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: 10 }}>
            <button style={styles.newBtn} onClick={importarLideranca}>
              Importar rotinas da liderança
            </button>
            <button style={styles.deleteAllBtn} onClick={apagarTodas} disabled={recurrences.length === 0}>
              Apagar todas
            </button>
            <button style={styles.newBtn} onClick={() => { setEditing(null); setShowForm(true); }}>
              + Nova rotina
            </button>
          </div>
        </div>

        <p style={styles.explicacao}>
          Aqui é o cadastro geral. Cada responsável marcado vê essa rotina na própria
          "Minha Rotina", como um item de lista pra marcar feito no dia — nunca a lista
          de outra pessoa.
        </p>

        {loading && <p style={styles.hint}>Carregando rotinas...</p>}
        {error && <p style={styles.error}>{error}</p>}
        {!loading && !error && recurrences.length === 0 && (
          <p style={styles.hint}>Nenhuma rotina cadastrada ainda.</p>
        )}
        {!loading && !error && recurrences.length > 0 && recurrencesOrdenadasEFiltradas.length === 0 && (
          <p style={styles.hint}>Nenhuma rotina encontrada com esse nome.</p>
        )}

        <div style={styles.list}>
          {recurrencesOrdenadasEFiltradas.map((r) => {
            const aberta = abertaId === r.id;
            return (
              <div key={r.id} style={{ ...styles.card, padding: 0, marginBottom: 6, borderColor: aberta ? NAVY : undefined }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 14px', cursor: 'pointer' }}
                  onClick={() => setAbertaId(aberta ? null : r.id)}
                >
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: CORES_PRIORIDADE[r.priority] || CORES_PRIORIDADE.medium, flexShrink: 0 }} title={`Prioridade ${LABEL_PRIORIDADE[r.priority] || 'Média'}`} />
                  <h3 style={{ ...styles.cardTitle, flex: 1, minWidth: 0, fontSize: 13.5, margin: 0 }}>{r.title}</h3>
                  <span style={{ fontSize: 11.5, color: NAVY, minWidth: 42 }}>{r.start_time ? r.start_time.slice(0, 5) : ''}</span>
                  {(r.assignees || []).length > 0 && (
                    <span style={{ display: 'flex', gap: 4 }}>
                      {r.assignees.map((a) => <span key={a.id} style={styles.assigneeChip}>{a.name}</span>)}
                    </span>
                  )}
                  <span style={r.active ? styles.badgeAtiva : styles.badgeInativa}>{r.active ? 'Ativa' : 'Pausada'}</span>
                  <div style={{ display: 'flex', gap: 12 }} onClick={(e) => e.stopPropagation()}>
                    <button style={styles.linkBtn} onClick={() => { setEditing(r); setShowForm(true); }}>Editar</button>
                    <button style={styles.linkBtn} onClick={() => toggleAtiva(r)}>{r.active ? 'Pausar' : 'Reativar'}</button>
                    <button style={styles.linkBtnPerigo} onClick={() => apagar(r)}>Apagar</button>
                  </div>
                </div>
                {aberta && (
                  <div style={{ padding: '0 14px 12px 35px', fontSize: 12, lineHeight: 1.6, color: 'var(--pagina-texto-2)' }}>
                    <div>🔁 {descreverRepeticao(r)}{r.start_time ? ` · às ${r.start_time.slice(0, 5)}` : ''}</div>
                    {r.description && <div>{r.description}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {showForm && (
        <RecurrenceFormModal
          recurrence={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
    </div>
  );
}

const styles = {
  topRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    marginTop: 20, marginBottom: 8, flexWrap: 'wrap', gap: 12,
  },
  filtroInput: {
    border: '1px solid var(--pagina-borda)', borderRadius: 8, padding: '9px 12px',
    fontSize: 13, minWidth: 260, flex: '1 1 260px', maxWidth: 360,
  },
  newBtn: {
    background: NAVY, color: 'var(--pagina-cartao)', border: 'none', borderRadius: 8,
    padding: '9px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },
  deleteAllBtn: {
    background: 'var(--pagina-cartao)', color: '#dc2626', border: '1px solid #dc2626', borderRadius: 8,
    padding: '9px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },
  explicacao: { fontSize: 12, color: 'var(--pagina-texto-2)', marginTop: 8, marginBottom: 16, maxWidth: 620 },
  hint: { color: 'var(--pagina-texto-2)', fontSize: 14 },
  error: { color: '#ef4444', fontSize: 14 },
  list: { display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 24 },
  card: { background: 'var(--pagina-cartao)', border: '1px solid #E4E8EE', borderRadius: 10, padding: 14 },
  cardTop: { display: 'flex', alignItems: 'center', gap: 8 },
  cardTitle: { margin: 0, fontSize: 15, color: 'var(--pagina-texto-1)', flex: 1 },
  badgeAtiva: {
    background: '#dcfce7', color: '#16a34a', fontSize: 10, fontWeight: 700,
    padding: '2px 8px', borderRadius: 999,
  },
  badgeInativa: {
    background: 'var(--pagina-borda-suave)', color: 'var(--pagina-texto-2)', fontSize: 10, fontWeight: 700,
    padding: '2px 8px', borderRadius: 999,
  },
  cardDescricao: { fontSize: 13, color: 'var(--pagina-texto-2)', margin: '6px 0 0' },
  cardMeta: { fontSize: 12, color: 'var(--pagina-texto-2)', marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' },
  assigneesRow: { display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  assigneeChip: { background: 'var(--pagina-borda-suave)', color: '#4C1D95', fontSize: 11, padding: '3px 9px', borderRadius: 999 },
  cardFooter: { display: 'flex', gap: 14, marginTop: 12 },
  linkBtn: { background: 'none', border: 'none', color: NAVY, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0 },
  linkBtnPerigo: { background: 'none', border: 'none', color: '#dc2626', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0 },
};
