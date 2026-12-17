import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../adminTypes";
import { formatBRLCents as money, currentMonthKey } from "../../lib/financeiro";
import { formatNumber } from "../../lib/formatters";
import { buildResults, summarize, type ResultRow } from "../../lib/resultados";
import { downloadResultsExcel } from "../../lib/resultadosExcel";
import { SALES_BOXES } from "../../lib/vendas";
import { catalogImageUrl } from "../../services/catalogo";
import { loadResultProduct, loadResults, saveResultCost, type ResultsData } from "../../services/resultados";
import Header from "../Header";
import FilterButtons from "../ui/FilterButtons";
import "./resultados.css";

const dateLabel = (date: string) => date ? date.split("-").reverse().join("/") : "Sem data confirmada";
const monthLabel = (month: string) => new Date(month + "-01T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
const localToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const types: Record<string, string> = { pedido: "Pedido", venda: "Venda avulsa", estorno: "Estorno", devolucao_cliente: "Devolução", legado: "Recebimento anterior ao extrato" };

function monthKeys(first: string, last: string) {
  if (!first || !last || first > last) return [];
  const months: string[] = [];
  const date = new Date(first + "-01T12:00:00");
  while (date.toLocaleDateString("sv-SE").slice(0,7) <= last) {
    months.push(date.toLocaleDateString("sv-SE").slice(0,7));
    date.setMonth(date.getMonth() + 1);
  }
  return months;
}

function margin(total: ReturnType<typeof summarize>) {
  return total.covered ? (100 * total.profit / total.covered).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : "—";
}

function rank(rows: ResultRow[], key: (r: ResultRow) => string, field: "quantity" | "amount" | "profit") {
  const groups = new Map<string, ResultRow[]>();
  for (const row of rows) {
    const id = key(row);
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return [...groups].map(([id, group]) => ({ id, row: group[0], total: summarize(group) }))
    .filter(x => field !== "profit" || x.total.covered !== 0 || x.total.profit !== 0)
    .sort((a,b) => b.total[field] - a.total[field] || a.row.name.localeCompare(b.row.name)).slice(0,10);
}

export default function Resultados() {
  const [data, setData] = useState<ResultsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [box, setBox] = useState("");
  const [view, setView] = useState<"sales" | "receipts">("sales");
  const [period, setPeriod] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [selected, setSelected] = useState("");
  const [review, setReview] = useState(false);
  const [costValues, setCostValues] = useState<Record<string,string>>({});
  const [saving, setSaving] = useState("");
  const [exporting, setExporting] = useState(false);
  const [details, setDetails] = useState<ResultRow | null>(null);
  const [productDetails, setProductDetails] = useState<string | null>(null);
  const [movementType, setMovementType] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const loadingRequest = useRef(0);
  const mounted = useRef(false);

  async function refresh() {
    const request = ++loadingRequest.current;
    setLoading(true);
    setError("");
    try {
      const result = await loadResults();
      if (mounted.current && request === loadingRequest.current) setData(result);
    } catch (failure) {
      if (mounted.current && request === loadingRequest.current) setError(errorMessage(failure, "Falha ao carregar os resultados."));
    } finally {
      if (mounted.current && request === loadingRequest.current) setLoading(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    const initial = window.setTimeout(() => void refresh(), 0);
    return () => { window.clearTimeout(initial); mounted.current = false; };
  }, []);
  const dialogOpen = !!(details || productDetails);
  useEffect(() => {
    if (dialogOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [dialogOpen]);

  const today = localToday();
  const all = useMemo(() => data ? buildResults(data, today) : null, [data, today]);
  const current = currentMonthKey();
  const previous = new Date(Number(current.slice(0,4)), Number(current.slice(5,7)) - 2, 1);
  const earlier = previous.toLocaleDateString("sv-SE").slice(0,7);
  const allRows = (all?.[view] ?? []).filter(row => !box || row.box === box);
  const orderedDates = allRows.map(row => row.date).filter(Boolean).sort();
  const earliestMonth = orderedDates[0]?.slice(0,7) || current;
  const first = period === "custom" ? start || earliestMonth : period === "month" ? current : period === "previous" ? earlier : period === "year" ? current.slice(0,4) + "-01" : earliestMonth;
  const last = period === "custom" ? end || current : period === "previous" ? earlier : current;
  const months = monthKeys(first, last);
  const rows = allRows.filter(r => r.date && r.date.slice(0,7) >= first && r.date.slice(0,7) <= last);
  const total = summarize(rows);
  const byMonth = months.map(month => ({ month, ...summarize(rows.filter(r => r.date.startsWith(month))) }));
  const fullScale = Math.max(1, ...byMonth.flatMap(m => [Math.abs(m.amount), Math.abs(m.profit)]));
  const selectedRows = rows.filter(row => row.date.startsWith(selected));
  const visibleDetails = selectedRows.filter(row => !movementType || row.kind === movementType);
  const selection = summarize(selectedRows);
  const issues = (all?.sales ?? []).filter(r => r.costMissing && (!box || box === r.box) && r.date.slice(0,7) >= first && r.date.slice(0,7) <= last);
  const salesView = view === "sales";
  const entries = rows.filter(r => r.amount > 0 && !["estorno", "devolucao_cliente"].includes(r.kind ?? ""))
    .reduce((value, row) => value + row.amount, 0);
  const undated = (all?.undated ?? []).filter(r => !r.date && (!box || r.box === box));
  const destinations = salesView ? [] :
    (box ? [box] : [...new Set([...SALES_BOXES, "Materiais", ...rows.map(row => row.box)])])
      .map(name => ({ name, amount: summarize(rows.filter(row => row.box === name)).amount }));
  const mainTitle = salesView ? "Faturamento" : "Recebido após ajustes";
  const valueField = salesView ? "quantity" : "amount";
  const groupKey = (r: ResultRow) => salesView ? r.product ?? r.id : r.operation;
  const topAmount = rank(rows, groupKey, valueField);
  const topProfit = rank(rows, groupKey, "profit");
  const canShowComposition = salesView && !total.partial && total.amount > 0 && total.profit >= 0 && total.cost + total.commission + total.profit === total.amount;
  const costAngle = total.amount > 0 ? 100 * total.cost / total.amount : 0;
  const commissionAngle = total.amount > 0 ? costAngle + 100 * total.commission / total.amount : 0;
  const resetSelection = () => { setSelected(""); setMovementType(""); };
  const closeDetails = () => { setDetails(null); setProductDetails(null); };
  const rankedProduct = data?.products.find(product => product.id === productDetails);
  const rankedProductRows = productDetails ? rows.filter(row => row.product === productDetails) : [];
  const detailRows = details?.orderId ? all?.orderRows.get(details.orderId) ?? [] : details?.saleId && all?.standalone.has(details.saleId) ? [all.standalone.get(details.saleId)!] : [];

  async function exportExcel() {
    setExporting(true);
    setError("");
    try {
      await downloadResultsExcel({
        salesView, box: box || "Consolidado", first, last, total, months: byMonth,
        topAmount, topProfit, destinations, entries, issues, showIssues: review,
        undated: undated.length ? summarize(undated).amount : undefined,
        detail: selected ? { month: selected, type: types[movementType] ?? "", rows: visibleDetails } : undefined,
        movementLabels: types,
      });
    } catch (failure) {
      setError(errorMessage(failure, "Não foi possível baixar o Excel."));
    } finally {
      setExporting(false);
    }
  }

  async function save(row: ResultRow) {
    const raw = costValues[row.id]?.trim();
    const value = raw ? Number(raw.replace(",", ".")) : NaN;
    if (!Number.isFinite(value) || value < 0 || !row.saleId) {
      setError("Informe o custo unitário. Use zero quando esse for o custo confirmado.");
      return;
    }
    setSaving(row.id);
    setError("");
    try {
      await saveResultCost(row.saleId, value);
      await refresh();
    } catch (failure) {
      setError(errorMessage(failure, "Falha ao salvar o custo."));
    } finally {
      setSaving("");
    }
  }

  return <section className="results-page">
    <Header title="Resultados" subtitle="Vendas, recebimentos e lucro após comissões."
      action={<button type="button" className="primary" disabled={loading || exporting || !data || first > last}
        onClick={() => void exportExcel()}>{exporting ? "Preparando Excel…" : "Baixar Excel"}</button>} />
    <div className="panel results-controls">
      <label>Caixa<select value={box} onChange={e => { setBox(e.target.value); resetSelection(); }}>
        <option value="">Consolidado</option>{SALES_BOXES.map(b => <option key={b}>{b}</option>)}
      </select></label>
      <label>Período<select value={period} onChange={e => { setPeriod(e.target.value); resetSelection(); }}>
        <option value="all">Histórico completo</option><option value="year">Ano atual</option>
        <option value="month">Mês atual</option><option value="previous">Mês anterior</option>
        <option value="custom">Personalizado</option>
      </select></label>
      {period === "custom" && <>
        <label>De<input type="month" max={last} value={start} onChange={e => { setStart(e.target.value); resetSelection(); }} /></label>
        <label>Até<input type="month" min={first} max={current} value={end} onChange={e => { setEnd(e.target.value); resetSelection(); }} /></label>
      </>}
      <button onClick={() => void refresh()} disabled={loading}>Atualizar</button>
    </div>
    <FilterButtons
      label="Visão"
      value={view}
      onChange={next => { setView(next); resetSelection(); }}
      options={[
        { value: "sales", label: "Vendas e lucros" },
        { value: "receipts", label: "Recebimentos" },
      ]}
    />
    {error && <p className="negative" role="alert">{error}</p>}
    {loading && <p role="status">Atualizando resultados…</p>}
    {data && first > last && <p role="alert">O mês inicial deve ser anterior ou igual ao mês final.</p>}
    {data && first <= last && <>
      <div className="results-metrics">
        {[
          [mainTitle, money(total.amount)], ["Lucro após comissões", !total.covered && total.partial && !total.profit ? "—" : money(total.profit)],
          ["Margem após comissões", margin(total)], ["Lucro bruto", total.partial && !total.covered && !total.gross ? "—" : money(total.gross)],
          ["Custos de produção", money(total.cost)], ["Comissões", money(total.commission)],
          ...(salesView ? [["Unidades", formatNumber(total.quantity)], ["Recebido pelas vendas", money(total.received)], ["A receber", money(total.pending)]] :
            [["Entradas", money(entries)]]),
        ].map(([label,value], index) => <div className={index === 1 ? "metric results-featured" : "metric"} key={label}>
          <span>{label}</span><strong>{value}</strong>
          {[1,2,3].includes(index) && (total.partial || total.estimated) && <small>{total.partial ? "Parcial" : "Inclui estimativas"}</small>}
        </div>)}
      </div>
      {issues.length > 0 && <div className="panel results-note">
        <div><strong>{issues.length} {issues.length === 1 ? "venda com custo pendente" : "vendas com custo pendente"}</strong>
          <p>{money(summarize(issues).amount)} em vendas com custo de produção a confirmar.</p></div>
        <button aria-expanded={review} onClick={() => setReview(!review)}>{review ? "Fechar revisão" : "Revisar custos"}</button>
      </div>}
      {review && issues.length > 0 && <div className="panel results-review">
        {issues.map(r => <form key={r.id} onSubmit={e => { e.preventDefault(); void save(r); }}>
          <label>{r.name} · {dateLabel(r.date)}
            <input aria-label={"Custo unitário de " + r.name} type="text" inputMode="decimal" required placeholder="Custo unitário" value={costValues[r.id] ?? ""}
              onChange={e => setCostValues(v => ({ ...v, [r.id]: e.target.value }))} />
          </label><button disabled={!!saving}>{saving === r.id ? "Salvando…" : "Salvar custo"}</button>
        </form>)}
      </div>}
      {!salesView && !box && <div className="panel results-note">
        <p><strong>Materiais</strong> · {money(destinations.find(d => d.name === "Materiais")?.amount ?? 0)} incluídos no consolidado</p>
      </div>}
      {!salesView && undated.length > 0 && <div className="panel results-note">
        <p>Recebimentos sem data confirmada · {money(summarize(undated).amount)} fora da série mensal</p>
      </div>}
      <section className="panel results-section">
        <h2>{salesView ? "Vendas e lucro após comissões" : "Recebimentos e lucro proporcional"}</h2>
        <p className="results-legend"><span>{mainTitle}</span><span>Lucro após comissões</span></p>
        {!rows.length && <p>Sem lançamentos para os filtros selecionados.</p>}
        <div className="results-chart" aria-label="Totais mensais">
          {byMonth.map(m => <button className="results-month" key={m.month} aria-pressed={selected === m.month}
            aria-label={monthLabel(m.month) + ", " + mainTitle + " " + money(m.amount) + ", lucro " + money(m.profit)}
            title={money(m.amount) + " / " + money(m.profit)}
            onClick={() => { setMovementType(""); setSelected(selected === m.month ? "" : m.month); }}>
            <span className="results-bars">{[m.amount,m.profit].map((value,i) => <span key={i} className={"results-bar" + (value < 0 ? " is-negative" : "")}
              style={{ height: (46 * Math.abs(value) / fullScale) + "%" }} />)}</span>
            <span>{monthLabel(m.month)}</span>
          </button>)}
        </div>
        {selected && <section className="results-detail">
          <div className="results-section-title"><h3>{monthLabel(selected)}</h3><button onClick={resetSelection}>Ver período completo</button></div>
          <p>{mainTitle} {money(selection.amount)} · Lucro após comissões {money(selection.profit)}{selection.partial ? " (parcial)" : ""}</p>
          {!salesView && <label>Tipo de lançamento <select value={movementType} onChange={e => setMovementType(e.target.value)}>
            <option value="">Todos</option>{Object.entries(types).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
          </select></label>}
          <div className="results-table"><table>
            <thead><tr><th>Data</th><th>{salesView ? "Produto" : "Origem"}</th><th>Caixa</th>
              {salesView && <><th>Unidades</th><th>Desconto</th></>}
              <th>Valor</th><th>Custo</th><th>Comissões</th><th>Lucro após comissões</th></tr></thead>
            <tbody>{visibleDetails.map(r => <tr key={r.id}>
              <td>{dateLabel(r.date)}</td><td><button className="link" onClick={() => setDetails(r)}>{r.name}</button>{r.kind && <small>{types[r.kind]}</small>}</td><td>{r.box}</td>
              {salesView && <><td>{formatNumber(r.quantity)}</td><td>{money(r.discount)}</td></>}
              <td>{money(r.amount)}</td><td>{r.costMissing ? "—" : money(r.cost)}</td><td>{money(r.commission)}</td>
              <td>{r.partial && !r.covered && !r.profit ? "—" : money(r.profit)}{r.partial && <small>Parcial</small>}{r.estimated && <small>Estimado</small>}</td>
            </tr>)}</tbody>
          </table></div>
        </section>}
      </section>
      <div className="results-columns">
        <section className="panel results-section"><h2>Margem mensal após comissões</h2>
          <MarginChart months={byMonth} />
        </section>
        <section className="panel results-section"><h2>{salesView ? "Composição das vendas" : "Recebimentos por destino"}</h2>
          {salesView ? <>
            {canShowComposition && <div className="results-donut" aria-hidden="true" style={{
              background: "conic-gradient(var(--results-volume) " + costAngle + "%, var(--results-commission) 0 " + commissionAngle + "%, var(--results-profit) 0)",
            }} />}
            <dl className="results-breakdown">
              <div><dt>Custo de produção</dt><dd>{money(total.cost)}</dd></div>
              <div><dt>Comissões</dt><dd>{money(total.commission)}</dd></div>
              <div><dt>Lucro após comissões</dt><dd>{money(total.profit)}</dd></div>
            </dl>
            {total.partial && <p>Composição parcial devido a valores pendentes.</p>}
          </> : <dl className="results-breakdown">
            {destinations.map(({ name, amount }) =>
              <div key={name}><dt>{name}</dt><dd>{money(amount)}</dd></div>)}
          </dl>}
        </section>
        {[[salesView ? "Produtos mais vendidos" : "Maiores recebimentos", topAmount, valueField],
          [salesView ? "Produtos mais lucrativos" : "Maiores lucros proporcionais", topProfit, "profit"]].map(([label,list,field]) =>
          <section className="panel results-section" key={String(label)}><h2>{String(label)}</h2>
            <ol className="results-rank">{(list as typeof topAmount).map(({id,row,total}) => <li key={id}>
              <button className="link" onClick={() => {
                if (salesView && row.product) setProductDetails(row.product);
                else setDetails(row);
              }}>{row.name}</button>
              <strong>{field === "quantity" ? formatNumber(total.quantity) : money(total[field === "profit" ? "profit" : "amount"])}</strong>
              {field === "profit" && total.partial && <small>Parcial</small>}
            </li>)}</ol>
            {!(list as typeof topAmount).length && <p>Sem dados disponíveis.</p>}
          </section>)}
      </div>
      <section className="panel results-section">
        <h2>Relatório mensal</h2><div className="results-table"><table>
          <thead><tr><th>Mês</th><th>{mainTitle}</th><th>Custos</th><th>Lucro bruto</th><th>Comissões</th><th>Lucro após comissões</th><th>Margem</th></tr></thead>
          <tbody>{byMonth.map(m => <tr key={m.month}>
            <td><button className="link" onClick={() => { setMovementType(""); setSelected(m.month); document.querySelector(".results-chart")?.scrollIntoView({ block: "start" }); }}>{monthLabel(m.month)}</button>{m.month === current && <small>Mês em andamento</small>}</td>
            <td>{money(m.amount)}</td><td>{money(m.cost)}</td><td>{money(m.gross)}</td><td>{money(m.commission)}</td>
            <td>{money(m.profit)}{m.partial && <small>Parcial</small>}</td><td>{margin(m)}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
    </>}
    <dialog ref={dialog} className={productDetails ? "panel modal-card order-details-dialog sale-details-dialog" : "panel results-dialog"} aria-labelledby="results-detail-title"
      onCancel={e => { e.preventDefault(); closeDetails(); }}>
      {productDetails && <RankedProductDetails
        key={productDetails}
        id={productDetails}
        name={rankedProduct?.nome ?? rankedProductRows[0]?.name ?? "Produto"}
        fallbackImage={rankedProduct?.imagem_url}
        total={summarize(rankedProductRows)}
        scope={[box || "Consolidado", first === last ? monthLabel(first) : monthLabel(first) + " a " + monthLabel(last)].join(" · ")}
        onClose={closeDetails}
      />}
      {details && <>
        <div className="results-section-title"><h2 id="results-detail-title">{details.name}</h2><button onClick={closeDetails}>Fechar</button></div>
        <p>{dateLabel(details.date)} · {details.box} · {money(details.amount)}</p>
        {details.orderId && <p>Pedido {details.orderId.slice(0,8)} · {data?.orders.find(o => o.id === details.orderId)?.cliente}</p>}
        {detailRows.length > 0 && <ul>{detailRows.map(r => <li key={r.id}>{r.name} · {formatNumber(r.quantity)} un. · {money(r.amount)} · Custo {r.costMissing ? "pendente" : money(r.cost)}</li>)}</ul>}
        {details.orderId && !detailRows.length && <ul>{all?.pendingItems.get(details.orderId)?.map(i => <li key={i.id}>
          {data?.products.find(p => p.id === i.material_id)?.nome} · {formatNumber(i.quantidade)} un.
        </li>)}</ul>}
        {!salesView && all?.receipts.filter(r => r.operation === details.operation).map(r =>
          <p key={r.id}>{dateLabel(r.date)} · {r.box} · {types[r.kind ?? ""]} · {money(r.amount)}</p>)}
      </>}
    </dialog>
  </section>;
}

function RankedProductDetails({ id, name, fallbackImage, total, scope, onClose }: {
  id: string;
  name: string;
  fallbackImage?: string | null;
  total: ReturnType<typeof summarize>;
  scope: string;
  onClose: () => void;
}) {
  const [product, setProduct] = useState<Awaited<ReturnType<typeof loadResultProduct>>>();
  const [failedImages, setFailedImages] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    loadResultProduct(id).then(result => {
      if (active) setProduct(result);
    }).catch(() => {
      if (active) setProduct({ summary: "", photo: null, incomplete: true });
    });
    return () => { active = false; };
  }, [id]);
  const catalogImage = catalogImageUrl(product?.photo?.caminho);
  const legacyImage = fallbackImage && /^https?:\/\//i.test(fallbackImage) ? fallbackImage : "";
  const image = [catalogImage, legacyImage].find(url => url && !failedImages.includes(url));
  return <div className="order-dialog-layout">
    <div className="modal-heading">
      <div><h2 id="results-detail-title">{name}</h2><p>{scope}</p></div>
      <button type="button" className="close-modal" aria-label="Fechar detalhes" onClick={onClose}>×</button>
    </div>
    <div className="order-dialog-body">
      <section className="sale-details-section results-product-info" aria-label="Informações do produto">
        {image ? <img src={image} alt={(image === catalogImage && product?.photo?.alt) || name}
          onError={() => setFailedImages(images => [...images, image])} /> :
          <div className="results-product-photo-empty">{product ? "Foto indisponível" : "Carregando foto…"}</div>}
        <div>
          <h3>Resumo do produto</h3>
          <p>{product ? product.summary || (product.incomplete ? "Não foi possível consultar o resumo." : "Sem resumo cadastrado.") : "Carregando resumo…"}</p>
        </div>
      </section>
      <section className="sale-details-section">
        <h3>Resultados do produto</h3>
        <dl className="sale-details-grid">
          <div><dt>Unidades vendidas</dt><dd>{formatNumber(total.quantity)}</dd></div>
          <div><dt>Faturamento após descontos</dt><dd>{money(total.amount)}</dd></div>
          <div><dt>Lucro após comissões{total.partial ? " (parcial)" : ""}</dt>
            <dd>{total.partial && !total.covered && !total.profit ? "—" : money(total.profit)}</dd></div>
          <div><dt>Margem{total.partial ? " parcial" : ""}</dt><dd>{margin(total)}</dd></div>
        </dl>
      </section>
    </div>
    <div className="actions order-dialog-footer">
      <button type="button" onClick={onClose}>Fechar</button>
    </div>
  </div>;
}

function MarginChart({ months }: { months: Array<ReturnType<typeof summarize> & {month:string}> }) {
  const values = months.map(m => m.covered ? 100 * m.profit / m.covered : null);
  const min = Math.min(0, ...values.map(v => v ?? 0));
  const max = Math.max(100, ...values.map(v => v ?? 0));
  const points = values.map((v,i) => v == null ? null : { x: months.length === 1 ? 50 : i * 100 / (months.length - 1), y: 95 - 90 * (v-min)/(max-min) });
  return <div className="results-margin" role="list" aria-label="Margens mensais">
    {points.map((p,i) => {
      const month = months[i];
      return <div key={month.month} role="listitem" className="results-margin-point"
        style={{ left: ((p?.x ?? (i * 100 / Math.max(1,months.length-1))) * .88 + 6) + "%" }}>
        {p && <span className="results-dot" style={{ top: p.y + "%" }} title={monthLabel(month.month) + " " + margin(month)} />}
        <small>{monthLabel(month.month)}<br />{margin(month)}</small>
      </div>;
    })}
    <canvas ref={canvas => {
      if (!canvas) return;
      const width = 1000, height = 200;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue("--results-profit");
      ctx.lineWidth = 3;
      ctx.beginPath();
      let connected = false;
      for (const p of points) {
        if (!p) { connected = false; continue; }
        const x = (.06 + .0088*p.x)*width;
        const y = p.y*height/100;
        if (connected) ctx.lineTo(x,y);
        else ctx.moveTo(x,y);
        connected = true;
      }
      ctx.stroke();
    }} aria-hidden="true" />
  </div>;
}
