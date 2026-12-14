import { useActionDialog } from "../../hooks/useActionDialog";
import { orderName, type orderFinancial } from "../../lib/orderBoard.js";
import ProductLabel from "../ProductLabel";
import type { AdminData, Order, OrderItem, Subtask } from "../../adminTypes";
import { errorMessage } from "../../adminTypes";
import type { OrderActions } from "../../adminTypes";
import OrderSubtasks from "./OrderSubtasks.tsx";
import OrderWorkflow from "./OrderWorkflow.tsx";
﻿import { useEffect, useRef, useState } from "react";
import Status from "../Status.tsx";
import StatusBadge from "../StatusBadge.tsx";
import { formatMoney, formatNumber } from "../../lib/formatters.js";

const dateLabel = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR") : "Não informada";

export default function PedidoDetalhes({ order, items, locais = [], financial, onClose, onItemStatusChange, onDeliveryDateSave, onDescriptionSave, onLinksSave, subtasks = [], onSubtaskChange, onSituationSave, onStatusChange }: OrderActions & { order: Order; items: OrderItem[]; locais?: AdminData["locais"]; financial: ReturnType<typeof orderFinancial>; onClose: () => void; subtasks?: Subtask[] }) {
  const { confirmAction } = useActionDialog();
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(order.previsao_entrega || "");
  const [dateMessage, setDateMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function saveDeliveryDate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onDeliveryDateSave || saving.current) return;
    saving.current = true;
    setBusy(true);
    setDateMessage(null);
    try {
      await onDeliveryDateSave(order, deliveryDate || null);
      setDateMessage({ text: "Previsão salva.", error: false });
    } catch (error) {
      setDateMessage({ text: errorMessage(error, "Não foi possível salvar a previsão."), error: true });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const [description, setDescription] = useState(order.observacao || "");
  const [descriptionMessage, setDescriptionMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [newLink, setNewLink] = useState("");
  const [newColor, setNewColor] = useState("");
  const [newNote, setNewNote] = useState("");
  const [editingColor, setEditingColor] = useState<number | null>(null);
  const [colorValue, setColorValue] = useState("");
  const [noteValue, setNoteValue] = useState("");
  const [linkMessage, setLinkMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function saveLinks(links: string[], colors: string[], notes: string[]) {
    if (!onLinksSave || saving.current) return false;
    saving.current = true;
    setBusy(true);
    setLinkMessage(null);
    try {
      await onLinksSave(order, links, colors, notes);
      setLinkMessage({ text: "Links atualizados.", error: false });
      return true;
    } catch (error) {
      setLinkMessage({ text: errorMessage(error, "Não foi possível atualizar os links. Tente novamente."), error: true });
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function addLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const link = newLink.trim();
    try {
      const url = new URL(link);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      setLinkMessage({ text: "Informe um link válido que comece com http:// ou https://.", error: true });
      return;
    }
    const colors = (order.links || []).map((_, index) => order.links_cores?.[index] || "");
    const notes = (order.links || []).map((_, index) => order.links_observacoes?.[index] || "");
    if (await saveLinks([...(order.links || []), link], [...colors, newColor.trim()], [...notes, newNote.trim()])) { setNewLink(""); setNewColor(""); setNewNote(""); }
  }
  async function saveDescription(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setDescriptionMessage(null);
    try {
      await onDescriptionSave?.(order, description);
      setDescriptionMessage({ text: "Descrição salva.", error: false });
    } catch (error) {
      setDescriptionMessage({ text: errorMessage(error, "Não foi possível salvar a descrição. Tente novamente."), error: true });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const pendingItem = items.find(item => item.id === pendingItemId && !item.concluido);
  const [completionMessage, setCompletionMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function changeCompletion(item: OrderItem, checked: boolean, localId?: string) {
    if (!onItemStatusChange || saving.current) return;
    saving.current = true;
    setBusy(true);
    setCompletionMessage(null);
    try {
      const preview = await onItemStatusChange(item, checked, localId);
      if (preview.escolher_local) {
        setPendingItemId(item.id);
        return;
      }
      setPendingItemId(null);
      if (preview.sem_alteracao) {
        setCompletionMessage({ text: "O item já foi atualizado. Confira a situação atual.", error: false });
        return;
      }
      const quantity = (checked ? preview.quantidade_adicionada : preview.quantidade_retirada) ?? 0;
      const product = [item.materiais?.nome || "Produto", item.subtitulo].filter(Boolean).join(" · ");
      const location = preview.local_nome || "estoque de saída";
      const movement = checked
        ? `O produto vai entrar no estoque “${location}” (${formatNumber(quantity)} un.).`
        : `O produto vai sair do estoque “${location}” (${formatNumber(quantity)} un.).`;
      const noMovement = checked
        ? `Já há saldo suficiente em “${location}”. Nenhuma unidade será adicionada.`
        : "Este item não gerou entrada na conclusão. Nenhuma unidade será retirada.";
      setBusy(false);
      if (!await confirmAction({
        title: checked ? "Marcar como concluído?" : "Desmarcar item concluído?",
        message: [product, quantity ? movement : noMovement].join("\n\n"),
        confirmLabel: checked ? "Concluir item" : "Desmarcar item",
        destructive: !checked && quantity > 0,
      })) return;
      setBusy(true);

      const result = await onItemStatusChange(item, checked, preview.local_id ?? undefined, quantity);
      const text = result.sem_alteracao ? "O item já foi atualizado. Estoque mantido."
        : quantity ? `${checked ? "Entrada" : "Saída"} de ${formatNumber(quantity)} un. em ${location}.`
        : `${checked ? "Item concluído" : "Item desmarcado"}. Estoque mantido.`;
      setCompletionMessage({ text, error: false });
    } catch (error) {
      setCompletionMessage({ text: errorMessage(error, "Não foi possível atualizar o item."), error: true });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} className="panel modal-card order-details-dialog" aria-labelledby="order-details-title" onCancel={event => { event.preventDefault(); if (!saving.current) onClose(); }}>
    <div className="order-dialog-layout" inert={busy} aria-busy={busy}>
    <div className="modal-heading">
      <div><h2 id="order-details-title">Detalhes do pedido</h2><p>{orderName(order)}</p></div>
      <button autoFocus type="button" className="close-modal" aria-label="Fechar detalhes" onClick={onClose}>×</button>
    </div>
    <div className="order-dialog-body">
    <div className="order-details-meta">
      <div><span>Status do pedido</span><Status value={order.status} /></div>
      <div><span>Data do pedido</span><strong>{dateLabel(order.data_pedido)}</strong></div>
      <div>{onDeliveryDateSave && order.status !== "entregue" ? <form className="order-date-form" onSubmit={saveDeliveryDate}>
        <label htmlFor="board-delivery-date">Previsão de entrega</label>
        <div className="order-date-controls">
          <input id="board-delivery-date" type="date" value={deliveryDate} onChange={event => { setDeliveryDate(event.target.value); setDateMessage(null); }} />
          <button type="submit" aria-label="Salvar previsão de entrega" title="Salvar previsão de entrega" disabled={busy || deliveryDate === (order.previsao_entrega || "")}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4 10-10" /></svg>
          </button>
        </div>
        {dateMessage && <small role={dateMessage.error ? "alert" : "status"}>{dateMessage.text}</small>}
      </form> : <><span>Previsão de entrega</span><strong>{dateLabel(order.previsao_entrega)}</strong></>}</div>
    </div>
    <OrderWorkflow order={order} onStatusChange={onStatusChange} onSituationSave={onSituationSave} />
    <section className="order-details-section order-details-products" aria-labelledby="order-items-title">
    <h3 id="order-items-title">Itens do pedido</h3>
    <div className="table-wrap"><table className="order-details-items">
      <thead><tr><th scope="col">Item</th><th scope="col">Quantidade</th><th scope="col">Valor unitário</th><th scope="col">Subtotal</th>{onItemStatusChange && <th scope="col">Concluído</th>}</tr></thead>
      <tbody>{items.length ? items.map(item => <tr key={item.id}>
        <td><ProductLabel productId={item.material_id}><strong>{item.materiais?.nome || "Produto"}</strong></ProductLabel>{item.subtitulo && <small>{item.subtitulo}</small>}<small>Estoque: {item.locais_estoque?.nome || order.locais_estoque?.nome || (order.status === "entregue" ? "Estoque principal" : "Automático entre os principais")} · Caixa: {item.caixa || (order.status === 'entregue' ? 'Conforme venda' : 'Definir na entrega')}</small>
          {order.origem_venda === "local" && <small>{item.comissao_centavos == null ? "Comissão pendente" : "Comissão por unidade · " + formatMoney(item.comissao_centavos/100)}</small>}
        </td>
        <td>{formatNumber(item.quantidade)}</td><td>{formatMoney(item.preco_unitario)}</td><td>{formatMoney(Number(item.quantidade) * Number(item.preco_unitario))}</td>
        {onItemStatusChange && <td><input className="order-item-completed" type="checkbox" checked={Boolean(item.concluido)} disabled={busy || !!pendingItem || order.status === "entregue"} aria-label={`Concluído: ${item.materiais?.nome || "Produto"} ${item.subtitulo || ""}`} onChange={event => changeCompletion(item, event.target.checked)} /></td>}
      </tr>) : <tr><td colSpan={onItemStatusChange ? 5 : 4}>Nenhum item neste pedido.</td></tr>}</tbody>
    </table></div>
    {onItemStatusChange && order.status !== "entregue" && <div className="order-production">
      {items.some(item => !item.concluido) && <strong>Para entregar, marque todos os itens como Concluído.</strong>}
      <small>Marcar adiciona apenas o que falta. Desmarcar retira só a quantidade adicionada pelo item.</small>
      {pendingItem && <div role="group" aria-labelledby="production-location">
        <strong id="production-location">Escolha o estoque de saída para concluir {pendingItem.materiais?.nome || "o item"} {pendingItem.subtitulo}</strong>
        <div className="actions">
          {locais.filter(local => local.ativo && local.tipo === "principal").map(local =>
            <button type="button" className="primary" key={local.id} disabled={busy} onClick={() => changeCompletion(pendingItem, true, local.id)}>{local.nome}</button>)}
          <button type="button" disabled={busy} onClick={() => { setPendingItemId(null); setCompletionMessage(null); }}>Cancelar</button>
        </div>
      </div>}
      {completionMessage && <strong role={completionMessage.error ? "alert" : "status"}>{completionMessage.text}</strong>}
    </div>}
    </section>
    <section className="order-details-section order-details-financial" aria-labelledby="order-financial-title">
    <h3 id="order-financial-title">Resumo financeiro</h3>
    <dl className="order-details-totals">
      <div><dt>Desconto</dt><dd>{formatMoney(order.desconto || 0)}</dd></div>
      <div><dt>Total do pedido</dt><dd>{formatMoney(order.valor_total)}</dd></div>
      <div><dt>Status pagamento</dt><dd><StatusBadge value={financial.status}>{financial.status === "pago" ? "Quitado" : financial.status === "parcial" ? "Parcial" : "Pendente"}</StatusBadge></dd></div>
      <div><dt>Pago</dt><dd>{formatMoney(financial.paid)}</dd></div>
      {financial.retained > 0 && <>
        <div><dt>Recebido no caixa</dt><dd>{formatMoney(financial.received)}</dd></div>
        <div><dt>Comissão descontada</dt><dd>{formatMoney(financial.retained)}</dd></div>
      </>}
      <div><dt>Restante</dt><dd className={financial.balance ? "negative" : ""}>{formatMoney(financial.balance)}</dd></div>
    </dl>
    </section>
    {(onLinksSave || !!order.links?.length) && <section className="order-details-section order-links" aria-labelledby="order-links-details-title">
      <h3 id="order-links-details-title">Links do pedido</h3>
      {!!order.links?.length && <ul>{order.links.map((link, index) => {
        try {
          const url = new URL(link);
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
          return <li key={`${index}-${link}`}><div className="order-link-content">{order.links_cores?.[index] && <span>Cor: <strong>{order.links_cores[index]}</strong></span>}{order.links_observacoes?.[index] && <span>Observação: {order.links_observacoes[index]}</span>}<a href={url.href} target="_blank" rel="noopener noreferrer">{link}</a>
            {onLinksSave && editingColor === index && <form className="order-edit-color" onSubmit={async event => { event.preventDefault(); const colors = order.links.map((_, position) => position === index ? colorValue.trim() : order.links_cores?.[position] || ""); const notes = order.links.map((_, position) => position === index ? noteValue.trim() : order.links_observacoes?.[position] || ""); if (await saveLinks(order.links, colors, notes)) setEditingColor(null); }}>
              <label>Cor do link {index + 1}<input value={colorValue} onChange={event => setColorValue(event.target.value)} maxLength={100} placeholder="Ex.: Branco" /></label>
              <label>Observação<input value={noteValue} onChange={event => setNoteValue(event.target.value)} maxLength={500} /></label>
              <div><button type="submit" disabled={busy}>Salvar</button><button type="button" onClick={() => setEditingColor(null)} disabled={busy}>Cancelar</button></div>
            </form>}
          </div>{onLinksSave && <div className="order-link-actions"><button type="button" className="link" aria-label={`Editar dados do link ${index + 1}`} disabled={busy} onClick={() => { setEditingColor(index); setColorValue(order.links_cores?.[index] || ""); setNoteValue(order.links_observacoes?.[index] || ""); }}>Editar</button><button type="button" className="danger-text" aria-label={`Remover link ${index + 1}`} disabled={busy} onClick={async () => { if (await saveLinks(order.links.filter((_, position) => position !== index), order.links.map((_, position) => order.links_cores?.[position] || "").filter((_, position) => position !== index), order.links.map((_, position) => order.links_observacoes?.[position] || "").filter((_, position) => position !== index))) setEditingColor(null); }}>Remover</button></div>}</li>;
        } catch { return null; }
      })}</ul>}
      {onLinksSave && <form className="order-details-link-form" onSubmit={addLink}>
        <label htmlFor="order-new-link-color">Cor</label>
        <input id="order-new-link-color" type="text" value={newColor} onChange={event => setNewColor(event.target.value)} placeholder="Ex.: Branco" maxLength={100} disabled={busy || (order.links || []).length >= 20} />
        <label htmlFor="order-new-link-note">Observação</label>
        <input id="order-new-link-note" type="text" value={newNote} onChange={event => setNewNote(event.target.value)} maxLength={500} disabled={busy || (order.links || []).length >= 20} />
        <label htmlFor="order-new-link">Adicionar link</label>
        <div><input id="order-new-link" type="url" value={newLink} onChange={event => { setNewLink(event.target.value); setLinkMessage(null); }} placeholder="https://exemplo.com" maxLength={2048} required disabled={busy || (order.links || []).length >= 20} />
          <button type="submit" disabled={busy || (order.links || []).length >= 20}>Adicionar link</button></div>
      </form>}
      {linkMessage && <p role={linkMessage.error ? "alert" : "status"}>{linkMessage.text}</p>}
    </section>}
    {onDescriptionSave ? <form className="order-details-note order-details-section" onSubmit={saveDescription}>
      <h3><label htmlFor="order-description">Descrição do pedido / observações</label></h3>
      <textarea id="order-description" rows={4} value={description} onChange={event => { setDescription(event.target.value); setDescriptionMessage(null); }} placeholder="Descreva os detalhes e a personalização do pedido" />
      <div className="actions"><button className="primary" type="submit" disabled={busy || description === (order.observacao || "")}>Salvar descrição</button></div>
      {descriptionMessage && <p role={descriptionMessage.error ? "alert" : "status"}>{descriptionMessage.text}</p>}
    </form> : order.observacao && <section className="order-details-note order-details-section"><h3>Observação / personalização</h3><p>{order.observacao}</p></section>}
    <OrderSubtasks order={order} tasks={subtasks} onChange={onSubtaskChange} editable />
    </div>
    <div className="actions order-dialog-footer"><button type="button" onClick={onClose}>Fechar</button></div>
    </div>
    {busy && <div className="board-update-overlay" role="status"><div className="board-update-indicator"><span className="board-update-spinner" aria-hidden="true" /><span>Salvando alterações…</span></div></div>}
  </dialog>;
}
