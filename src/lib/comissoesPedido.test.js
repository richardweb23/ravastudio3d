import { test } from "node:test";
import assert from "node:assert/strict";
import { commissionSummary, forecast } from "./comissoesPedido.ts";
import { orderName, orderFinancial } from "./orderBoard.ts";
import { repasseStatus, summarizeConsignment } from "./consignacao.ts";

test("pedido por Local não exige o nome de um cliente para exibição e pesquisa", () => {
  const order = { origem_venda:"local", local_venda:{nome:"Regina"}, cliente:"" };
  assert.equal(orderName(order),"Regina");
  assert.equal(orderName({...order,cliente:"Maria"}),"Regina · Maria");
  assert.equal(orderName({...order,origem_venda:"direta",cliente:"Maria"}),"Maria");
});

test("comissões por linha preservam zero explícito e distinguem pendências", () => {
  const items = [{key:"a", quantidade:3},{key:"b", quantidade:1},{key:"c",quantidade:1}];
  const summary = commissionSummary(items,{a:"10.19",b:"0",c:""});
  assert.deepEqual(summary,{total:3057,missing:1,cents:{a:1019,b:0,c:null}});
  assert.equal(forecast({pedido_itens:items.map(i=>({...i,comissao_centavos:summary.cents[i.key]}))}),3057);
});

test("somente a comissão entregue, quitada e sem retenção fica disponível", () => {
  const order = {pedido_local_id:"a",material_id:"p",quantidade:1,total_centavos:5000,acordo_registrado:true,repasse_total_centavos:500};
  const paid = {...order,quitado:true};
  const cancelled = {...paid,retido:true,devolvida_em:"2026-12-10"};
  assert.equal(repasseStatus(cancelled),"regularizar");
  assert.equal(repasseStatus({...cancelled,correcao:{valor_centavos:0}}),"devolvida");
  const report = summarizeConsignment({vendas:[order,paid,{...paid,retido:true},{...paid,pagamento_id:"p"},cancelled]});
  assert.deepEqual([report.prevista,report.pendente,report.descontada,report.pago],[500,500,500,500]);
  assert.equal(report.vendido,20000);
});

test("quitação em centavos separa retenção do caixa e ignora estornos", () => {
  const order = {id: "p",valor_total:150.30};
  const payments = [0.1,0.2,150].map((valor,i)=>({pedido_id:"p",valor,retido_centavos:i===2?3000:0}));
  payments.push({pedido_id:"p",valor:50,estornado_em:"2026-12-12"});
  assert.deepEqual(orderFinancial(order,payments),{paid:150.3,received:120.3,retained:30,balance:0,status:"pago"});
});
