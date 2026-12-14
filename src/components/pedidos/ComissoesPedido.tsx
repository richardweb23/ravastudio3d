import type { DraftItem } from "../../adminTypes";
import { formatBRLCents as money } from "../../lib/financeiro";
import { formatNumber } from "../../lib/formatters";

import { commissionSummary, type CommissionValues } from "../../lib/comissoesPedido";

export function ComissoesPedido({items, values, onChange, required = false}: {
  items: DraftItem[];
  values: CommissionValues;
  onChange: (values: CommissionValues) => void;
  required?: boolean;
}) {
  const {total, missing, cents} = commissionSummary(items, values);
  return <section className="local-commissions">
    <h3>Comissão do Local</h3>
    <p>Os ajustes valem apenas para este pedido. Informe zero se não houver comissão.</p>
    {items.map(item => {
      const key = item.key!;
      const unit = cents[key];
      return <label key={key} className="local-commission-row">
        <span>{item.materiais?.nome || "Produto"}{item.subtitulo && " · " + item.subtitulo}
          <small>{formatNumber(Number(item.quantidade))} un. · {unit == null ? "Comissão pendente" : money(Math.round(unit * Number(item.quantidade)))}</small>
        </span>
        <span>R$ por unidade
          <input type="number" min="0" max="10000000" step="0.01" required={required} placeholder="Pendente"
            value={values[key] ?? ""} onChange={e => onChange({...values, [key]:e.target.value})} />
        </span>
      </label>;
    })}
    <strong>{missing ? "Subtotal informado" : "Comissão total"} · {money(total)}</strong>
    {missing > 0 && <small role="status">Defina os valores pendentes até a quitação.</small>}
  </section>;
}
