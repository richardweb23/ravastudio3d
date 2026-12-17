import assert from "node:assert/strict";
import { test } from "node:test";
import { buildResults, distribute, summarize } from "./resultados.js";

const base = () => ({ sales: [], orders: [], items: [], products: [], payments: [], commissions: [], costs: [], movements: [] });
const movement = (id, date, box, amount, type, origin, reversal = null) => ({
  id, data: date, caixa: box, valor_centavos: amount, tipo: type, origem_id: origin,
  estorno_de: reversal, created_at: date,
});
const sale = (id, value, cost, box = "Rava", order = null) => ({
  id, data: "2026-11-05", preco_unitario: value, custo_producao_venda: cost,
  caixa: box, pedido_id: order, material_id: id, quantidade: 1, pago: false,
});

test("desconto e pagamento de pedido misto fecham em centavos", () => {
  const data = base();
  data.sales = [sale("a", 120, 36, "Rava", "p"), sale("b", 80, 30, "Rivoxel", "p")];
  data.orders = [{ id: "p", valor_total: 180 }];
  data.payments = [{ id: "pg", pedido_id: "p", valor: 90, data: "2026-11-06", retido_centavos: 0 }];
  data.movements = [movement("m", "2026-11-06", "Rava", 9000, "pedido", "pg")];
  const result = buildResults(data, "2026-12-17");
  assert.deepEqual(result.sales.map(r => [r.amount,r.received]), [[10800,5400],[7200,3600]]);
  assert.equal(result.receipts[0].box, "Rava");
  assert.equal(result.receipts[0].amount, 9000);
  assert.equal(result.receipts[0].profit, 5700);
  assert.deepEqual(distribute(10,[1,1,1]), [3,4,3]);
});

test("retenção quita o pedido e o estorno afeta só o mês em que ocorreu", () => {
  const data = base();
  data.sales = [sale("a",150,60,"Rava","p")];
  data.orders = [{ id: "p", valor_total: 150 }];
  data.commissions = [{ id: "a", repasse_total_centavos: 3000, acordo_registrado: true }];
  data.payments = [{ id: "pg", pedido_id: "p", valor: 150, data: "2026-11-06", retido_centavos: 3000, estornado_em: "2026-12-01" }];
  data.movements = [
    movement("m","2026-11-06","Rava",10000,"pedido","pg"),
    movement("n","2026-11-06","Materiais",2000,"pedido","pg"),
    movement("x","2026-12-01","Rava",-10000,"estorno","pg","m"),
    movement("y","2026-12-01","Materiais",-2000,"estorno","pg","n"),
    movement("z","2026-11-06","Rava",2000,"transferencia_entrada",null),
  ];
  const { receipts } = buildResults(data, "2026-12-17");
  const november = summarize(receipts.filter(r => r.date.startsWith("2026-11")));
  const december = summarize(receipts.filter(r => r.date.startsWith("2026-12")));
  assert.deepEqual([november.amount,november.gross,november.commission,november.profit],[12000,9000,3000,6000]);
  assert.deepEqual([december.amount,december.profit],[-12000,-6000]);
});

test("mantém o faturamento e preserva o custo histórico até a revisão", () => {
  const data = base();
  data.sales = [sale("a", 39, null),sale("b", 40, 0)];
  data.costs = [{ id: "1", venda_id: "a", custo_unitario: 35.1, origem: "backup", criado_em: "2026-12-17" }];
  let result = summarize(buildResults(data, "2026-12-17").sales);
  assert.deepEqual([result.amount,result.profit,result.covered,result.partial],[7900,390,3900,true]);
  data.costs.push({ id: "2", venda_id: "b", custo_unitario: 18, origem: "revisao", criado_em: "2026-12-17" });
  result = summarize(buildResults(data, "2026-12-17").sales);
  assert.deepEqual([result.amount,result.profit,result.covered,result.partial],[7900,2590,7900,false]);
});

test("corrige lucro do sinal na entrega mantendo o mês da entrada", () => {
  const data = base();
  data.orders = [{ id: "p", valor_total: 200 }];
  data.items = [{ id: "i", pedido_id: "p", material_id: "a", quantidade: 1, preco_unitario: 200 }];
  data.products = [{ id: "a", nome: "Pedido personalizado", custo_medio: 80 }];
  data.payments = [{ id: "pg", pedido_id: "p", valor: 50, data: "2026-11-04", retido_centavos: 0 }];
  data.movements = [movement("m","2026-11-04","Rava",5000,"pedido","pg")];
  assert.equal(buildResults(data,"2026-12-17").receipts[0].profit,3000);
  data.sales = [{ ...sale("a",200,100,"Rava","p"), data: "2026-12-01" }];
  const [receipt] = buildResults(data,"2026-12-17").receipts;
  assert.deepEqual([receipt.date, receipt.amount, receipt.profit], ["2026-11-04",5000,2500]);
});
