import { useActionDialog } from "../../hooks/useActionDialog";
import CorrecaoValorPedido from "./CorrecaoValorPedido";
import type { AdminData, Show, Order, OrderItem, OrderActions, Subtask } from "../../adminTypes";
import SearchSelect from '../SearchSelect.tsx';
import { orderName, orderFinancial, orderAdvanceWarning } from "../../lib/orderBoard.js";
import StatusBadge from '../StatusBadge.tsx';
import RecebimentoModal from "./RecebimentoModal.tsx";
import useCaixaPedido from "../../hooks/useCaixaPedido.js";
import CaixaPedidoModal from "../CaixaPedidoModal.tsx";
import { useEffect, useState } from "react";
import { requireSupabase } from "../../supabase.js";
import { formatMoney as fmtMoney } from "../../lib/formatters.js";
import Header from "../Header.tsx";
import DataTable from "../DataTable.tsx";
import Status from "../Status.tsx";
import PedidoEditor from "./PedidoEditor.tsx";
import PedidoDetalhes from "./PedidoDetalhes.tsx";

const statusPriority: Record<string, number> = { recebido: 0, em_preparacao: 1, em_producao: 2, embalagem: 3, pronto: 4, entregue: 5 };

export default function PedidosComLocal({
  onItemStatusChange,
  subtarefas = [],
  materiais,
  locais,
  vendedores,
  pedidos,
  itens,
  pagamentos,
  onSaved,
  show,
}: Pick<AdminData, "materiais" | "locais" | "vendedores" | "pedidos" | "pagamentos"> & Pick<OrderActions, "onItemStatusChange"> & { subtarefas?: Subtask[]; itens: OrderItem[]; show: Show; onSaved: () => void }) {
  const { confirmAction } = useActionDialog();
  const { open: caixaOpen, requestCaixa, finishCaixa } = useCaixaPedido();
  const [editor, setEditor] = useState<Order | "new" | null>(null);
  const [correction, setCorrection] = useState<Order | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [statusFilter, setStatusFilter] = useState("todos");
  const [paymentFilter, setPaymentFilter] = useState("todos");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailOrder = pedidos.find(order => order.id === detailId);


  useEffect(() => {
    const handler = (event: Event) => { if (event instanceof CustomEvent && typeof event.detail === "string") setStatusFilter(event.detail); };
    window.addEventListener("rava:pedido-status-filter", handler);
    return () =>
      window.removeEventListener("rava:pedido-status-filter", handler);
  }, []);

  const financial = (order: Order) => orderFinancial(order, pagamentos);
  const invalidPeriod = Boolean(startDate && endDate && startDate > endDate);
  const visible = pedidos
    .filter(
      (order) => (statusFilter === "todos" || order.status === statusFilter) &&
        (paymentFilter === "todos" || financial(order).status === paymentFilter) &&
        !invalidPeriod && (!startDate || order.data_pedido >= startDate) &&
        (!endDate || order.data_pedido <= endDate) &&
        orderName(order).toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")),
    )
    .sort((a, b) =>
      ((statusPriority[a.status] ?? 3) - (statusPriority[b.status] ?? 3)) ||
      (a.previsao_entrega || "9999-12-31").localeCompare(
        b.previsao_entrega || "9999-12-31",
      ),
    );

  const totals = visible.reduce((result, order) => {
    const info = financial(order);
    result.total += Number(order.valor_total || 0);
    result.paid += info.paid;
    result.balance += info.balance;
    return result;
  }, { total: 0, paid: 0, balance: 0 });

  async function changeStatus(order: Order, status: Order["status"]) {
    if (order.status === "entregue") {
      show("Pedidos entregues não podem voltar de status.", "error");
      return false;
    }
    const orderItems = itens.filter(item => item.pedido_id === order.id);
    if (status === "entregue" && orderItems.some(item => !item.concluido))
      throw new Error("Marque todos os itens como Concluído antes de entregar.");
    const warning = orderAdvanceWarning(order, subtarefas, status);
    if (status === 'pronto' && warning && !await confirmAction({
      title: "Mover para Prontos para entrega?", message: warning, confirmLabel: "Mover mesmo assim",
    })) return false;
    if (status === "entregue") {
      const info = financial(order);
      if (info.balance > 0 && !await confirmAction({
        title: "Entregar com saldo pendente?",
        message: `Ainda faltam ${fmtMoney(info.balance)} para quitar o pedido.`,
        confirmLabel: "Continuar",
      })) return false;
      if (!await confirmAction({
        title: "Confirmar entrega?",
        message: [warning, "Os itens serão baixados do estoque."].filter(Boolean).join("\n\n"),
        confirmLabel: "Entregar pedido",
      })) return false;
    }
    const caixa = status === "entregue" ? (orderItems.length && orderItems.every(item => item.caixa) ? orderItems[0].caixa : await requestCaixa()) : null;
    if (status === "entregue" && !caixa) return false;
    const { error } = await requireSupabase().rpc("alterar_status_pedido", {
      p_pedido_id: order.id,
      p_status: status,
      ...(caixa ? { p_caixa: caixa } : {}),
    });
    if (error) { show(error.message, "error"); return false; }
    else {
      show("Status atualizado.");
      onSaved();
      return true;
    }
  }
  async function removeOrder(order: Order) {
    if (order.status === "entregue")
      return show("Pedidos entregues não podem ser excluídos.", "error");
    if (!await confirmAction({
      title: "Excluir pedido?",
      message: `O pedido de ${orderName(order)} será excluído junto com seus itens e pagamentos.`,
      confirmLabel: "Excluir pedido", destructive: true,
    })) return;
    const { error } = await requireSupabase().from("pedidos")
      .delete()
      .eq("id", order.id);
    if (error) show(error.message, "error");
    else {
      show("Pedido excluído.");
      onSaved();
    }
  }

  return (
    <>
      {caixaOpen && <CaixaPedidoModal onDone={finishCaixa} />}
      <Header
        title="Pedidos"
        subtitle="Encomendas, descontos, personalizações e pagamentos."
      />
      <section className="panel order-editor-launch">
        <div>
          <h2>Novo pedido</h2>
          <p>Monte os itens em um rascunho e salve tudo de uma vez.</p>
        </div>
        <button className="primary" onClick={() => setEditor("new")}>
          Criar pedido
        </button>
      </section>
      {editor && (
        <PedidoEditor
          order={editor !== "new" ? editor : null}
          initialItems={
            editor !== "new"
              ? itens.filter((item) => item.pedido_id === editor.id)
              : []
          }
          materiais={materiais}
          locais={locais}
          vendedores={vendedores}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            onSaved();
          }}
          show={show}
        />
      )}
      {detailOrder && <PedidoDetalhes key={detailOrder.id} locais={locais} onItemStatusChange={onItemStatusChange} subtasks={subtarefas.filter(task => task.pedido_id === detailId)} onStatusChange={changeStatus} order={detailOrder} items={itens.filter(item => item.pedido_id === detailId)} financial={financial(detailOrder)} onClose={() => setDetailId(null)} />}
      {correction && <CorrecaoValorPedido order={correction} items={itens.filter(item => item.pedido_id === correction.id)}
        paid={financial(correction).paid} show={show} onClose={() => setCorrection(null)}
        onSaved={() => { setCorrection(null); onSaved(); }} />}
      {paymentOrder && <RecebimentoModal key={paymentOrder.id} order={paymentOrder} items={itens.filter(item => item.pedido_id === paymentOrder.id)} materiais={materiais} balance={financial(paymentOrder).balance} onClose={() => setPaymentOrder(null)} onSaved={() => { setPaymentOrder(null); show('Pagamento registrado.'); onSaved(); }} />}
      <section className="panel table-panel orders-table">
        <div className="panel-title">
          <h2>Pedidos cadastrados <small className="order-result-count">{visible.length} de {pedidos.length}</small></h2>
        </div>
        <div className="order-filters">
          <div className="order-filters-heading"><h3>Filtros</h3><button type="button" className="link" disabled={statusFilter === "todos" && paymentFilter === "todos" && !search && !startDate && !endDate} onClick={() => { setStatusFilter("todos"); setPaymentFilter("todos"); setSearch(""); setStartDate(""); setEndDate(""); }}>Limpar filtros</button></div>
          <div className="order-filter-fields">
          <label className="order-search">Buscar cliente ou Local<input type="search" placeholder="Nome do cliente ou Local" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label>
            Status do pedido
            <SearchSelect value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="todos">Todos</option>
              <option value="recebido">Recebidos</option>
              <option value="em_preparacao">Em preparação</option><option value="em_producao">Em produção</option>
              <option value="embalagem">Embalagem</option>
              <option value="pronto">Prontos para entrega</option>
              <option value="entregue">Entregues</option>
            </SearchSelect>
          </label>
          <label>Status pagamento
            <SearchSelect value={paymentFilter} onChange={event => setPaymentFilter(event.target.value)}>
              <option value="todos">Todos</option><option value="pendente">Pendente</option><option value="parcial">Parcial</option><option value="pago">Quitado</option>
            </SearchSelect>
          </label>
          <label>De<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
          <label>Até<input type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></label>
          </div>
        </div>
        {invalidPeriod && <p className="negative order-period-error" role="alert">A data inicial deve ser anterior ou igual à data final.</p>}
        <section className="sales-summary orders-summary" aria-labelledby="orders-summary-title">
          <div className="sales-summary-heading"><h3 id="orders-summary-title">Resumo dos pedidos</h3><span>Conforme os filtros selecionados</span></div>
          <dl className="sales-summary-metrics orders-summary-metrics">
            <div><dt>Total dos pedidos</dt><dd>{fmtMoney(totals.total)}</dd><span>Valor dos pedidos selecionados</span></div>
            <div><dt>Pago</dt><dd>{fmtMoney(totals.paid)}</dd><span>Inclui comissões descontadas</span></div>
            <div><dt>Pendente</dt><dd>{fmtMoney(totals.balance)}</dd><span>Saldo a receber</span></div>
          </dl>
        </section>
        <DataTable pageSize={20} heads={["Cliente", "Entrega", "Etapa", "Pagamento", "Total", "Pago", "Restante", "Ações"]} empty="Nenhum pedido neste filtro." rows={visible.map((order) => {
          const info = financial(order);
          return (
            <tr key={order.id}>
              <td className="order-description">
                <strong>{orderName(order)}</strong>
                {order.origem_venda === "local" && <small className="local-order-tag">Venda por Local</small>}
              </td>
              <td className="order-date">
                {order.previsao_entrega ? new Date(order.previsao_entrega + "T12:00:00").toLocaleDateString("pt-BR") : "Não informada"}
              </td>
              <td><Status value={order.status} /></td>
              <td>
                <StatusBadge value={info.status}>{info.status === "pago" ? "Quitado" : info.status === "parcial" ? "Parcial" : "Pendente"}</StatusBadge>
              </td>
              <td className="order-money"><strong>{fmtMoney(order.valor_total)}</strong></td>
              <td className="order-money">{fmtMoney(info.paid)}{info.retained > 0 && <small className="local-order-tag">Descontado pelo Local · {fmtMoney(info.retained)}</small>}</td>
              <td className="order-money"><strong className={info.balance ? "negative" : ""}>{fmtMoney(info.balance)}</strong></td>
              <td>
                <div className="row-actions order-table-actions">
                  <button type="button" className="registration-icon-button" title="Ver detalhes" aria-label={`Ver detalhes do pedido de ${orderName(order)}`} onClick={() => setDetailId(order.id)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
                  </button>
                  {order.status !== "entregue" && <>
                    <button type="button" className="registration-icon-button" title="Editar pedido" aria-label={`Editar pedido de ${orderName(order)}`} onClick={() => setEditor(order)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg>
                    </button>
                    <button type="button" className="registration-icon-button registration-icon-danger" title="Excluir pedido" aria-label={`Excluir pedido de ${orderName(order)}`} onClick={() => removeOrder(order)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg>
                    </button>
                  </>}
                  {order.status === "entregue" && order.origem_venda === "local" && <button type="button"
                    title="Corrigir preço ou comissão" className="registration-icon-button"
                    aria-label={`Corrigir preço ou comissão de ${orderName(order)}`} onClick={() => setCorrection(order)}>R$</button>}
                  {info.balance > 0 && <button type="button" className="registration-icon-button" title="Registrar pagamento" aria-label={`Registrar pagamento do pedido de ${orderName(order)}`} onClick={() => {  setPaymentOrder(order); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3" /><path d="M2 9h20M6 15h4M17 12v6M14 15h6" /></svg>
                  </button>}
                </div>
              </td>
            </tr>
          );
        })} />
      </section>
    </>
  );
}



