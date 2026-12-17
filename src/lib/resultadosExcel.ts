import type { Cell, FileContent, Row, Sheet } from "write-excel-file/browser";
import { summarize, type ResultRow } from "./resultados";

type Summary = ReturnType<typeof summarize>;
type RankEntry = { row: ResultRow; total: Summary };

interface ResultsExport {
  salesView: boolean;
  box: string;
  first: string;
  last: string;
  total: Summary;
  months: Array<Summary & { month: string }>;
  topAmount: RankEntry[];
  topProfit: RankEntry[];
  destinations: Array<{ name: string; amount: number }>;
  entries: number;
  undated?: number;
  issues: ResultRow[];
  showIssues: boolean;
  detail?: { month: string; type: string; rows: ResultRow[] };
  movementLabels: Record<string, string>;
}

const currency = (cents: number): Cell => ({ type: Number, value: cents / 100, format: '"R$" #,##0.00' });
const percentage = (summary: Summary): Cell =>
  summary.covered ? { type: Number, value: summary.profit / summary.covered, format: "0.00%" } : null;
const status = (row: { partial: boolean; estimated: boolean }) =>
  [row.partial ? "Parcial" : "", row.estimated ? "Estimado" : ""].filter(Boolean).join(" / ");

function sheet(name: string, headings: string[], data: Row[], widths: number[]): Sheet<FileContent> {
  return {
    sheet: name,
    columns: widths.map(width => ({ width })),
    stickyRowsCount: 1,
    data: [
      headings.map(value => ({ type: String, value, fontWeight: "bold", backgroundColor: "#EDE3D5", color: "#2B241D" })),
      ...data,
    ],
  };
}

function reportSheets(data: ResultsExport): Sheet<FileContent>[] {
  const { salesView, total } = data;
  const title = salesView ? "Faturamento" : "Recebido após ajustes";
  const view = salesView ? "Vendas e lucros" : "Recebimentos";
  const amountRanking = salesView ? "Produtos mais vendidos" : "Maiores recebimentos";
  const profitRanking = salesView ? "Produtos mais lucrativos" : "Maiores lucros proporcionais";
  const gross = total.partial && !total.covered && !total.gross ? null : currency(total.gross);
  const profit = total.partial && !total.covered && !total.profit ? null : currency(total.profit);
  const summary: Row[] = [
    ["Visão", view], ["Caixa", data.box], ["Mês inicial", data.first], ["Mês final", data.last],
    [title, currency(total.amount)], ["Lucro após comissões", profit, status(total)],
    ["Margem após comissões", percentage(total), status(total)], ["Lucro bruto", gross, status(total)],
    ["Custos de produção", currency(total.cost)], ["Comissões", currency(total.commission)],
  ];
  if (salesView) {
    summary.push(["Unidades vendidas", total.quantity], ["Recebido pelas vendas", currency(total.received)], ["A receber", currency(total.pending)]);
  } else {
    summary.push(["Entradas", currency(data.entries)]);
    if (data.undated !== undefined) summary.push(["Recebimentos sem data confirmada", currency(data.undated), "Fora da série mensal"]);
  }
  if (data.detail) {
    summary.push(["Mês aberto", data.detail.month]);
    if (data.detail.type) summary.push(["Tipo do lançamento", data.detail.type]);
  }
  if (data.issues.length) {
    summary.push(["Vendas com custo pendente", data.issues.length], ["Valor das vendas com custo pendente", currency(summarize(data.issues).amount)]);
  }
  const sheets = [
    sheet("Resumo", ["Indicador", "Valor", "Observação"], summary, [42, 26, 24]),
    sheet("Relatório mensal", ["Mês", title, "Custos", "Lucro bruto", "Comissões", "Lucro após comissões", "Margem", "Observação"],
      data.months.map(m => [m.month, currency(m.amount), currency(m.cost), currency(m.gross), currency(m.commission), currency(m.profit), percentage(m), status(m)]),
      [13, 23, 17, 17, 17, 25, 13, 22]),
    sheet(amountRanking, [salesView ? "Produto" : "Origem", salesView ? "Unidades vendidas" : "Valor recebido"],
      data.topAmount.map(entry => [entry.row.name, salesView ? entry.total.quantity : currency(entry.total.amount)]), [47, 23]),
    sheet(profitRanking, [salesView ? "Produto" : "Origem", "Lucro após comissões", "Observação"],
      data.topProfit.map(entry => [entry.row.name, currency(entry.total.profit), status(entry.total)]), [47, 26, 22]),
  ];
  if (data.destinations.length) {
    sheets.push(sheet("Recebimentos por destino", ["Caixa", "Recebido após ajustes"],
      data.destinations.map(d => [d.name, currency(d.amount)]), [26, 24]));
  }
  if (data.detail) {
    const extraColumns = salesView ? ["Unidades", "Desconto"] : ["Tipo de lançamento"];
    sheets.push(sheet("Detalhes do mês", ["Data", salesView ? "Produto" : "Origem", "Caixa", ...extraColumns, "Valor", "Custo", "Comissões", "Lucro após comissões", "Observação"],
      data.detail.rows.map(row => [
        row.date, row.name, row.box,
        ...(salesView ? [row.quantity, currency(row.discount)] : [data.movementLabels[row.kind ?? ""] || ""]),
        currency(row.amount), row.costMissing ? null : currency(row.cost), currency(row.commission),
        row.partial && !row.covered && !row.profit ? null : currency(row.profit), status(row),
      ]),
      [13, 46, 17, ...(salesView ? [13, 17] : [31]), 18, 18, 18, 25, 22]));
  }
  if (data.showIssues && data.issues.length) {
    sheets.push(sheet("Custos pendentes", ["Data", "Produto", "Caixa", "Valor da venda"],
      data.issues.map(r => [r.date, r.name, r.box, currency(r.amount)]), [13, 46, 18, 21]));
  }
  return sheets;
}

export async function downloadResultsExcel(data: ResultsExport) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const box = data.box.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const view = data.salesView ? "vendas" : "recebimentos";
  await writeXlsxFile(reportSheets(data)).toFile(`resultados-${view}-${box}-${data.first}-a-${data.last}.xlsx`);
}
