import { useActionDialog } from "../../hooks/useActionDialog";
import ProductLabel from "../ProductLabel";
import type { Order, OrderItem, Subtask } from "../../adminTypes";
import { errorMessage } from "../../adminTypes";
import { formatNumber } from "../../lib/formatters.js";
import type { ChangeSubtask } from "../../adminTypes";
import { useRef, useState } from 'react';

function SubtaskRow({ task, editable, disabled, run, onChange }: { task: Subtask; editable: boolean; disabled: boolean; run: (action: () => Promise<unknown> | undefined) => Promise<void>; onChange?: ChangeSubtask }) {
  const { confirmAction } = useActionDialog();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.titulo);
  return <li className="order-subtask-row">
    <label><input type="checkbox" checked={task.concluido} disabled={disabled} onChange={event => run(() => onChange?.('update', task, { concluido: event.target.checked }))} /><span className={task.concluido ? 'subtask-done' : ''}>{task.titulo}</span></label>
    {editable && !disabled && !editing && <div className="subtask-buttons"><button type="button" onClick={() => { setTitle(task.titulo); setEditing(true); }}>Renomear</button><button type="button" onClick={async () => { if (await confirmAction({
      title: "Excluir subtarefa?", message: task.titulo, confirmLabel: "Excluir", destructive: true,
    })) run(() => onChange?.('delete', task)); }}>Excluir</button></div>}
    {editing && <form onSubmit={event => { event.preventDefault(); run(async () => { await onChange?.('update', task, { titulo: title.trim() }); setEditing(false); }); }}><input aria-label="Título da subtarefa" required maxLength={150} value={title} onChange={event => setTitle(event.target.value)} disabled={disabled} /><button className="primary" disabled={disabled || !title.trim()}>Salvar</button><button type="button" disabled={disabled} onClick={() => setEditing(false)}>Cancelar</button></form>}
  </li>;
}
export default function OrderSubtasks({ order, tasks = [], items, onChange, editable = false }: { order: Order; tasks?: Subtask[]; items?: OrderItem[]; onChange?: ChangeSubtask; editable?: boolean }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const disabled = busy || order.status === 'entregue' || !onChange;
  async function run(action: () => Promise<unknown> | undefined) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (err) { setError(errorMessage(err, 'Não foi possível salvar a subtarefa.')); }
    finally { lock.current = false; setBusy(false); }
  }
  const content = <>
    {items && <div className="board-order-items">
      <div className="board-expanded-heading"><h4>Itens do pedido</h4><span>{items.length}</span></div>
      {items.length ? <ul>{items.map(item => <li key={item.id}>
        <span className="board-item-quantity">{formatNumber(item.quantidade)}×</span>
        <span className="board-item-info"><ProductLabel productId={item.material_id}><strong>{item.materiais?.nome || 'Produto'}</strong></ProductLabel>{item.subtitulo && <small>{item.subtitulo}</small>}<small className={item.concluido ? 'board-item-done' : 'board-item-pending'}>{item.concluido ? 'Concluído' : 'Pendente'}</small></span>
      </li>)}</ul> : <p>Nenhum item neste pedido.</p>}
      <div className="board-expanded-heading"><h4>Subtarefas</h4><span>{tasks.filter(task => task.concluido).length}/{tasks.length}</span></div>
    </div>}
    <ul>{tasks.map(task => <SubtaskRow key={task.id} task={task} editable={editable} disabled={disabled} run={run} onChange={onChange} />)}</ul>
    {!tasks.length && <p>Nenhuma subtarefa cadastrada.</p>}
    {editable && order.status !== 'entregue' && onChange && <form className="subtask-add" onSubmit={event => { event.preventDefault(); run(async () => { await onChange('create', { pedido_id: order.id }, { titulo: title.trim() }); setTitle(''); }); }}><input aria-label="Nova subtarefa" placeholder="Ex.: Imprimir tampa do kit" required maxLength={150} value={title} disabled={busy} onChange={event => setTitle(event.target.value)} /><button className="primary" disabled={busy || !title.trim()}>Adicionar</button></form>}
    {busy && <p role="status">Salvando subtarefa…</p>}
    {error && <p role="alert">{error}</p>}
  </>;
  const count = `${tasks.filter(task => task.concluido).length} de ${tasks.length} subtarefas concluídas`;
  return <section className="order-subtasks" aria-busy={busy} draggable={false} onDragStart={event => { event.preventDefault(); event.stopPropagation(); }}>
    {editable ? <><h3>Subtarefas do pedido</h3><p>{count}</p>{content}</> : <details open={Boolean(items)}><summary>{items ? <><span>Itens e subtarefas</span><small>{tasks.filter(task => task.concluido).length}/{tasks.length} concluídas</small></> : count}</summary>{content}</details>}
  </section>;
}
