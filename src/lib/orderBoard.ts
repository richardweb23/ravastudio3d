import type { Tables } from "../database.types";
import { formatMoney } from "./formatters.js";

export function defaultOrderStock(locais: Tables<"locais_estoque">[]) {
  const main = locais.filter(local => local.ativo && local.tipo === "principal");
  const rava = main.find(local => local.nome.trim().toLowerCase() === "estoque principal rava studio");
  if (rava) return rava.id;
  // O cadastro inicial identifica a Rava pelo responsável do estoque principal.
  const matches = main.filter(local =>
    /^(estoque principal )?rava( studio)?( 3d)?$/i.test(local.nome.trim()) ||
    (/^estoque principal$/i.test(local.nome.trim()) && /^rava\b/i.test(local.responsavel?.trim() || ""))
  );
  return matches.length === 1 ? matches[0].id : "";
}

type Order = Tables<"pedidos"> & { local_venda?: { nome: string } | null };
export function orderName(order: Order) {
  if (order.origem_venda !== "local") return order.cliente;
  return [order.local_venda?.nome || "Venda por Local", order.cliente].filter(Boolean).join(" · ");
}
export const orderStages = [
  ['recebido', 'Recebidos', 'Pedido cadastrado, aguardando preparação.'],
  ['em_preparacao', 'Em preparação', 'Conferir peças do kit, cores, arquivos e materiais antes de produzir.'],
  ['em_producao', 'Em produção', 'Impressão, acabamento e montagem em andamento.'],
  ['embalagem', 'Embalagem', 'Produtos prontos, aguardando embalagem antes da entrega.'],
  ['pronto', 'Prontos para entrega', 'Pedido conferido, embalado e disponível para entregar.'],
] as const;
export function isOrderStatus(value: string): value is Tables<"pedidos">["status"] {
  return value === "entregue" || orderStages.some(([status]) => status === value);
}
export const orderSituations: Record<string, string> = { normal: 'Normal', aguardando: 'Aguardando', bloqueado: 'Bloqueado' };
export function orderAdvanceWarning(order: Order, subtasks: Tables<"pedido_subtarefas">[], status: string) {
  if (!['pronto', 'entregue'].includes(status)) return '';
  const pending = subtasks.filter(task => task.pedido_id === order.id && !task.concluido).length;
  return [pending ? `${pending} subtarefa(s) pendente(s).` : '',
    order.situacao === 'bloqueado' ? `Pedido bloqueado: ${order.situacao_descricao}` : ''].filter(Boolean).join('\n');
}

export function orderFinancial(order: Order, payments: Tables<"pedido_pagamentos">[]) {
  const total = Math.round(Number(order.valor_total) * 100);
  let settled = 0;
  let retained = 0;
  for (const payment of payments) {
    if (payment.pedido_id !== order.id || payment.estornado_em) continue;
    settled += Math.round(Number(payment.valor) * 100);
    retained += Number(payment.retido_centavos || 0);
  }
  return {
    paid: settled / 100,
    retained: retained / 100,
    received: (settled - retained) / 100,
    balance: Math.max(0, total - settled) / 100,
    status: settled >= total ? "pago" : settled > 0 ? "parcial" : "pendente"
  };
}

export function orderTooltip(order: Order, data: { pagamentos: Tables<"pedido_pagamentos">[]; pedidoItens: (Tables<"pedido_itens"> & { materiais: {nome: string} | null })[] }) {
  const { paid, balance } = orderFinancial(order, data.pagamentos);
  const total = Number(order.valor_total || 0);
  const items = data.pedidoItens.filter(item => item.pedido_id === order.id).map(item =>
    `${item.materiais?.nome || 'Produto'}${item.subtitulo ? ' — ' + item.subtitulo : ''}: ${item.quantidade} × ${formatMoney(item.preco_unitario)}`).join('\n');
  return `${order.origem_venda === "local" ? "Local" : "Cliente"}: ${orderName(order)}\nTotal: ${formatMoney(total)}\nPagamento: ${paid >= total ? 'Quitado' : paid > 0 ? 'Pagamento parcial' : 'Sem pagamentos'}\nValor pago: ${formatMoney(paid)}\nSaldo pendente: ${formatMoney(balance)}\n\nItens:\n${items || 'Nenhum item'}`;
}
