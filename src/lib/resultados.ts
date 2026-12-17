import type { ResultsData } from "../services/resultados";
import type { Movement } from "../cashTypes";
import { SALES_BOXES } from "./vendas";

export interface ResultRow {
  id: string;
  date: string;
  box: string;
  name: string;
  product?: string;
  kind?: string;
  operation: string;
  saleId?: string;
  orderId?: string;
  quantity: number;
  discount: number;
  amount: number;
  basis: number;
  cost: number;
  commission: number;
  gross: number;
  profit: number;
  covered: number;
  costMissing?: boolean;
  partial: boolean;
  estimated: boolean;
  settled: number;
  received: number;
  pending: number;
}

type Sale = ResultsData["sales"][number];
const cents = (value: number) => Math.round(value * 100);
const sum = <T,>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);

export function distribute(total: number, weights: number[]) {
  const weight = sum(weights, value => value);
  let cumulative = 0;
  let assigned = 0;
  return weights.map(value => {
    cumulative += value;
    const next = weight ? Math.round(total * cumulative / weight) : 0;
    const share = next - assigned;
    assigned = next;
    return share;
  });
}

export function summarize(rows: ResultRow[]) {
  return {
    amount: sum(rows, r => r.amount), cost: sum(rows, r => r.cost),
    commission: sum(rows, r => r.commission), gross: sum(rows, r => r.gross),
    profit: sum(rows, r => r.profit), quantity: sum(rows, r => r.quantity),
    covered: sum(rows, r => r.covered), basis: sum(rows, r => r.basis),
    received: sum(rows, r => r.received), pending: sum(rows, r => r.pending),
    partial: rows.some(r => r.partial), estimated: rows.some(r => r.estimated),
  };
}

export function buildResults(data: ResultsData, today: string) {
  const orders = new Map(data.orders.map(o => [o.id, o]));
  const products = new Map(data.products.map(p => [p.id, p]));
  const commissions = new Map(data.commissions.map(c => [c.id, c]));
  const payments = new Map(data.payments.map(p => [p.id, p]));
  const movements = new Map(data.movements.map(m => [m.id, m]));
  const costs = new Map<string, ResultsData["costs"][number]>();
  for (const cost of [...data.costs].sort((a, b) =>
    Number(a.origem === "revisao") - Number(b.origem === "revisao") ||
    a.criado_em.localeCompare(b.criado_em) || a.id.localeCompare(b.id))) {
    costs.set(cost.venda_id, cost);
  }
  const salesByOrder = new Map<string, Sale[]>();
  for (const sale of data.sales) {
    if (sale.pedido_id) {
      const group = salesByOrder.get(sale.pedido_id) ?? [];
      group.push(sale);
      salesByOrder.set(sale.pedido_id, group);
    }
  }

  function saleRow(sale: Sale, discount = 0): ResultRow {
    const saved = costs.get(sale.id);
    const unitCost = saved?.origem === "revisao" ? saved.custo_unitario :
      (sale.custo_producao_venda || saved?.custo_unitario);
    const known = unitCost != null;
    const cost = known ? cents(unitCost * sale.quantidade) : 0;
    const amount = cents(sale.preco_unitario * sale.quantidade) - discount;
    const repasse = commissions.get(sale.id);
    const commission = repasse?.repasse_total_centavos ?? 0;
    const commissionPending = !!repasse?.pedido_local_id && !repasse.acordo_registrado;
    const gross = known ? amount - cost : 0;
    return {
      id: sale.id, saleId: sale.id, orderId: sale.pedido_id ?? undefined,
      date: sale.data, box: sale.caixa || "Rivoxel", quantity: sale.quantidade,
      name: products.get(sale.material_id)?.nome ?? "Produto",
      product: sale.material_id, operation: sale.pedido_id ?? sale.id,
      discount, amount, basis: amount, cost, commission, gross,
      profit: known && !commissionPending ? gross - commission : 0,
      covered: known && !commissionPending ? amount : 0,
      costMissing: !known,
      partial: !known || commissionPending, estimated: saved?.origem === "backup" && !sale.custo_producao_venda,
      settled: 0, received: sale.pago ? amount : 0, pending: sale.pago ? 0 : amount,
    };
  }
  const orderRows = new Map<string, ResultRow[]>();
  for (const [id, sales] of salesByOrder) {
    sales.sort((a, b) => a.id.localeCompare(b.id));
    const prices = sales.map(s => cents(s.preco_unitario * s.quantidade));
    const order = orders.get(id);
    const discounts = distribute(order ? sum(prices, p => p) - cents(order.valor_total) : 0, prices);
    orderRows.set(id, sales.map((s, i) => saleRow(s, discounts[i])));
  }
  const standalone = new Map(data.sales.filter(s => !s.pedido_id).map(s => [s.id, saleRow(s)]));
  const activePaid = new Map<string, { settled: number; received: number }>();
  for (const p of data.payments) {
    if (p.estornado_em || p.data > today) continue;
    const total = activePaid.get(p.pedido_id) ?? { settled: 0, received: 0 };
    total.settled += cents(p.valor);
    total.received += cents(p.valor) - p.retido_centavos;
    activePaid.set(p.pedido_id, total);
  }

  const sales = [...standalone.values()];
  for (const [id, rows] of orderRows) {
    const paid = activePaid.get(id);
    const weights = rows.map(r => r.amount);
    const received = distribute(paid?.received ?? 0, weights);
    const settled = distribute(paid?.settled ?? 0, weights);
    rows.forEach((r, i) => sales.push({
      ...r, received: received[i], settled: settled[i], pending: Math.max(0, r.amount - settled[i]),
    }));
  }
  const returned = new Set(data.sales.filter(s => s.devolvida_em).map(s => s.id));

  const pendingItems = new Map<string, ResultsData["items"]>();
  for (const item of data.items) {
    const group = pendingItems.get(item.pedido_id) ?? [];
    group.push(item);
    pendingItems.set(item.pedido_id, group);
  }
  function profitForOrder(id: string) {
    const delivered = orderRows.get(id);
    if (delivered?.length) return summarize(delivered);
    const items = pendingItems.get(id) ?? [];
    const order = orders.get(id);
    const prices = items.map(i => cents(i.preco_unitario * i.quantidade));
    const amounts = distribute(cents(order?.valor_total ?? 0), prices);
    return summarize(items.map((item, i): ResultRow => {
      const unit = products.get(item.material_id)?.custo_medio;
      const cost = unit ? cents(unit * item.quantidade) : 0;
      const gross = unit ? amounts[i] - cost : 0;
      const commission = Math.round((item.comissao_centavos ?? 0) * item.quantidade);
      const commissionUnknown = order?.origem_venda === "local" && item.comissao_centavos == null;
      return {
        id: item.id, operation: id, name: "", box: "", date: "", quantity: item.quantidade,
        amount: amounts[i], basis: amounts[i], discount: prices[i] - amounts[i], cost, commission,
        gross, profit: unit && !commissionUnknown ? gross - commission : 0,
        covered: unit && !commissionUnknown ? amounts[i] : 0,
        partial: !unit || commissionUnknown, estimated: true, settled: 0, received: 0, pending: 0,
      };
    }));
  }

  function rootMovement(movement: Movement): Movement | undefined {
    const visited = new Set<string>();
    let current: Movement | undefined = movement;
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      if (current.tipo === "pedido" || current.tipo === "venda") return current;
      const source: string | null = current.tipo === "estorno" ? current.estorno_de :
        current.tipo === "devolucao_cliente" ? current.origem_id : null;
      current = source ? movements.get(source) : undefined;
    }
  }

  const receiptParts = new Map<string, Movement[]>();
  const linkedSales = new Set<string>();
  for (const movement of data.movements) {
    if (!movement.origem_id) continue;
    if (movement.tipo === "venda") linkedSales.add(movement.origem_id);
    if (movement.tipo === "pedido") {
      const parts = receiptParts.get(movement.origem_id) ?? [];
      parts.push(movement);
      receiptParts.set(movement.origem_id, parts);
    }
  }
  const receipts: ResultRow[] = [];
  const orderResults = new Map<string, ReturnType<typeof summarize>>();
  const allocated = new Map<string, number>();
  for (const m of [...data.movements].sort((a,b) => a.data.localeCompare(b.data) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    if (m.data > today) continue;
    const root = rootMovement(m);
    if (!root) continue;
    const payment = root.tipo === "pedido" && root.origem_id ? payments.get(root.origem_id) : undefined;
    const sale = root.tipo === "venda" && root.origem_id ? standalone.get(root.origem_id) : undefined;
    const id = payment?.pedido_id ?? sale?.id ?? root.origem_id ?? root.id;
    const order = payment && orders.get(payment.pedido_id);
    if (payment && !orderResults.has(id)) orderResults.set(id, profitForOrder(id));
    const values = payment ? orderResults.get(id) : sale;
    const total = payment && order ? cents(order.valor_total) : sale?.amount ?? 0;
    const parts = payment ? [...(receiptParts.get(payment.id) ?? [])].sort((a,b) => a.id.localeCompare(b.id)) : [];
    const withheld = payment ? distribute(payment.retido_centavos, parts.map(p => p.valor_centavos))[parts.findIndex(p => p.id === root.id)] ?? 0 : 0;
    const cancelsPayment = m.tipo === "estorno" && m.estorno_de === root.id;
    const basis = m.valor_centavos + (m.id === root.id ? withheld : cancelsPayment ? -withheld : 0);
    const prior = allocated.get(id) ?? 0;
    allocated.set(id, prior + basis);
    const share = (value = 0) => total ? Math.round((prior + basis) * value / total) - Math.round(prior * value / total) : 0;
    receipts.push({
      id: m.id, operation: id, orderId: payment?.pedido_id, saleId: sale?.id,
      name: order ? order.cliente || "Pedido" : sale?.name ?? "Origem indisponível",
      kind: m.tipo, date: m.data, box: m.caixa, quantity: 0, discount: 0, basis,
      amount: m.valor_centavos, cost: share(values?.cost), commission: share(values?.commission),
      gross: share(values?.gross), profit: share(values?.profit), covered: share(values?.covered),
      partial: !values || values.partial || !total,
      estimated: values?.estimated ?? false, settled: basis, received: m.valor_centavos, pending: 0,
    });
  }

  // The opening balance does not identify legacy receipts by month.
  const legacy = data.sales.filter(s => !s.pedido_id && s.pago && !linkedSales.has(s.id) && !s.devolvida_em).map(s => ({
    ...standalone.get(s.id)!, date: s.data_recebimento || "", kind: "legado",
  }));
  return {
    sales: sales.filter(s => SALES_BOXES.includes(s.box) && !returned.has(s.id) && s.date <= today),
    receipts: [...receipts, ...legacy.filter(r => r.date && r.date <= today)],
    undated: legacy.filter(r => !r.date), orderRows, standalone, pendingItems,
  };
}
