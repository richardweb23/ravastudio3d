import { forecast } from "../../lib/comissoesPedido";
import { useState } from "react";
import { errorMessage, type Show } from "../../adminTypes";
import type { Consignment } from "../../services/consignacao";
import { moneyInputCents, repasseStatus, type ConsignmentSale } from "../../lib/consignacao";
import { centsToInput, formatBRLCents as money } from "../../lib/financeiro";
import { CASH_BOXES } from "../../lib/vendas";
import { requireSupabase } from "../../supabase";
import DataTable from "../DataTable";
import Status from "../Status";

type CorrectionProps = { sale: ConsignmentSale; show: Show; refresh: () => Promise<void> };
function Correction({sale,show,refresh}: CorrectionProps) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const result = await requireSupabase().rpc("regularizar_comissao", {
        p_venda_id: sale.id, p_valor_centavos: moneyInputCents(data.get("valor")),
        p_motivo: String(data.get("motivo")), p_caixa: String(data.get("caixa")) || null,
      });
      if (result.error) throw result.error;
      show("Correção registrada no histórico da venda.");
      await refresh();
    } catch (err) { setError(errorMessage(err,"Falha ao registrar a correção.")); }
    finally { setBusy(false); }
  }
  return <form className="form local-adjustment" onSubmit={submit}>
    <p>O ajuste não altera os próximos repasses. Se o Local devolveu dinheiro, selecione o caixa que recebeu o valor.</p>
    <div className="form-grid">
      <label>Valor ajustado (R$)
        <input type="number" name="valor" required min="0" step="0.01" max={centsToInput(sale.repasse_total_centavos)} defaultValue={centsToInput(sale.repasse_total_centavos)} />
      </label>
      <label>Movimento de caixa
        <select name="caixa"><option value="">Sem movimento de caixa</option>
          {CASH_BOXES.map(box => <option key={box} value={box}>Confirmar devolução em {box}</option>)}
        </select>
      </label>
    </div>
    <label>Motivo da correção<input name="motivo" required /></label>
    {error && <p role="alert" className="negative">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? "Registrando…" : "Confirmar correção"}</button>
  </form>;
}

export function AcertosPedidos({data,show,refresh}: Omit<CorrectionProps,"sale"> & {data: Consignment}) {
  const adjustments = data.vendas.filter(sale => repasseStatus(sale)==="regularizar" || sale.correcao);
  const date = (input:string) => new Date(input.length===10 ? input+"T12:00:00" : input).toLocaleDateString("pt-BR");
  return <>
    {adjustments.length > 0 && <section className="panel local-adjustments">
      <h2>Correções de comissões</h2>
      {adjustments.map(sale => {
        const record = sale.correcao;
        const product = data.materiais.find(item => item.id === sale.material_id);
        return <div key={sale.id}>
          <strong>Pedido {sale.pedido_local_id?.slice(0,8)} · {product?.nome} · {money(sale.repasse_total_centavos)}</strong>
          {record && typeof record === "object" && !Array.isArray(record)
            ? <p>Correção em {date(String(record.data))} · {money(Number(record.valor_centavos))} · {String(record.caixa || "Sem movimento de caixa")} · {String(record.motivo)}</p>
            : <details><summary className="consignment-due">Venda cancelada · Correção manual pendente</summary>
                <Correction sale={sale} show={show} refresh={refresh} />
              </details>}
        </div>;
      })}
    </section>}
    {data.pedidos.length > 0 && <section className="panel table-panel">
      <h2>Pedidos aguardando entrega</h2>
      <DataTable heads={["Pedido", "Data", "Etapa", "Valor", "Comissão prevista"]} empty="Nenhum pedido em produção."
        rows={data.pedidos.map(order => <tr key={order.id}>
          <td>{order.id.slice(0,8)} {order.cliente}</td><td>{date(order.data_pedido)}</td>
          <td><Status value={order.status}/></td><td>{money(Math.round(order.valor_total*100))}</td>
          <td>{money(forecast(order))}{order.pedido_itens.some(item => item.comissao_centavos==null) && " · Valor pendente"}</td>
        </tr>)} />
    </section>}
  </>;
}
