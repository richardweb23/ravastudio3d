import type { DraftItem } from "../adminTypes";
import type { Consignment } from "../services/consignacao";
import { reaisToCents } from "./financeiro";

export type CommissionValues = Record<string, string>;
export function commissionSummary(items: DraftItem[], values: CommissionValues) {
  let total = 0;
  let missing = 0;
  const cents: Record<string, number | null> = {};
  for (const item of items) {
    const key = item.key!;
    const value = values[key];
    if (value == null || value === "") {
      cents[key] = null;
      missing++;
    } else {
      const unit = reaisToCents(Number(value));
      cents[key] = unit;
      total += Math.round(unit * Number(item.quantidade));
    }
  }
  return { total, missing, cents };
}

export function forecast(order: Consignment["pedidos"][number]) {
  return order.pedido_itens.reduce((total,item) => total + Math.round(Number(item.quantidade)*(item.comissao_centavos ?? 0)),0);
}
