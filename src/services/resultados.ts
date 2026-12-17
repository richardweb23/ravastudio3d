import type { Movement } from "../cashTypes";
import { requireSupabase } from "../supabase";
import { loadAllTableRows } from "./tableRows";

async function rows<T>(query: Parameters<typeof loadAllTableRows<T>>[0]) {
  const { data, error } = await loadAllTableRows(query);
  if (error) throw error;
  return data;
}

async function loadMovements() {
  const client = requireSupabase();
  const movements = new Map<string, Movement>();
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await client.rpc("financeiro_extrato", { p_offset: offset });
    if (error) throw error;
    const batch = data ?? [];
    for (const row of batch) movements.set(row.id, row);
    if (batch.length < 100) return [...movements.values()];
  }
}

export async function loadResults() {
  const client = requireSupabase();
  const [sales, orders, items, products, payments, commissions, costs, movements] = await Promise.all([
    rows(client.from("vendas").select("*")),
    rows(client.from("pedidos").select("id,cliente,valor_total,origem_venda")),
    rows(client.from("pedido_itens").select("*")),
    rows(client.from("materiais").select("id,nome,custo_medio")),
    rows(client.from("pedido_pagamentos").select("*")),
    rows(client.from("repasses_locais").select("*")),
    rows(client.from("resultados_custos").select("*")),
    loadMovements(),
  ]);
  return { sales, orders, items, products, payments, commissions, costs, movements };
}

export type ResultsData = Awaited<ReturnType<typeof loadResults>>;

export async function saveResultCost(saleId: string, unitCost: number) {
  const { error } = await requireSupabase().from("resultados_custos").insert({
    venda_id: saleId, custo_unitario: unitCost, origem: "revisao",
  });
  if (error) throw error;
}
