import ProductLabel from "./ProductLabel";
import type { AdminData, Show, Sale, ChangeEvent } from "../adminTypes";
const paymentLabels: Record<string, string> = { pago: "Pago", parcial: "Parcial", pendente: "Pendente" };
import SearchSelect from './SearchSelect.tsx';
import { bonecosTransferCost } from '../lib/vendas.js';
import StatusBadge from './StatusBadge.tsx';
import { PRODUCT_CATEGORIES, saleProductCategory, matchesProductCategory } from "../lib/produtos.js";
import CaixaSelect from "./CaixaSelect.tsx";
import VendaActionModal from "./VendaActionModal.tsx";
import VendaDetalhesModal from "./VendaDetalhesModal.tsx";
import { saleTotal, salesCostTotal } from "../lib/vendas.js";
import { useRef, useState } from "react";
import { requireSupabase } from "../supabase.js";
import { formatMoney as fmtMoney, formatNumber as fmtNumber, today } from "../lib/formatters.js";
import Header from "./Header.tsx";
import MaterialSelect from "./MaterialSelect.tsx";
import Info from "./Info.tsx";
import DataTable from "./DataTable.tsx";

export default function VendasComLocal({
  materiais,
  locais,
  vendedores,
  estoqueLocal,
  vendas,
  onSaved,
  show,
}: Pick<AdminData, "materiais" | "locais" | "vendedores" | "estoqueLocal" | "vendas"> & { onSaved: () => void; show: Show }) {
  const request=useRef<{ signature: string; id: string } | null>(null);
  const [saving,setSaving]=useState(false);
  const [action, setAction] = useState<{ sale: Sale; mode: string } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const detailSale = vendas.find(sale => sale.id === detailId);
  const [filters, setFilters] = useState({ inicio: "", fim: "", categoria: "", produto: "", local: "", vendedor: "" });
  const updateFilter = (event: ChangeEvent) => setFilters(current => ({ ...current, [event.target.name ?? ""]: event.target.value }));
  const invalidPeriod = filters.inicio && filters.fim && filters.inicio > filters.fim;
  const normalizeProductName = (value: unknown) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const productQuery = normalizeProductName(filters.produto.trim());
  const filteredSales = invalidPeriod ? [] : vendas.filter(sale =>
    matchesProductCategory(sale, filters.categoria) &&
    (!filters.inicio || sale.data >= filters.inicio) &&
    (!filters.fim || sale.data <= filters.fim) &&
    (!productQuery || normalizeProductName(sale.materiais?.nome).includes(productQuery)) &&
    (!filters.local || sale.local_estoque_id === filters.local) &&
    (!filters.vendedor || (filters.vendedor === "sem-vendedor" ? !sale.vendedor_id : sale.vendedor_id === filters.vendedor))
  );
  const selectedSales = filteredSales.filter(sale => selectedIds.has(sale.id));
  const allSelected = filteredSales.length > 0 && selectedSales.length === filteredSales.length;
  function selectSale(id: string, checked: boolean) {
    setSelectedIds(current => {
      const next = new Set(current);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }
  const [form, setForm] = useState({
    data_recebimento: "", pago: "false", caixa: "",
    material_id: "",
    local_estoque_id: "",
    vendedor_id: "",
    quantidade: "",
    preco_unitario: "",
    data: today(),
  });
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(saving)return;
    const signature=JSON.stringify(form);
    if(request.current?.signature!==signature)request.current={signature,id:crypto.randomUUID()};
    setSaving(true);
    const { error } = await requireSupabase().rpc("registrar_venda", {
      p_requisicao: request.current.id,
      p_caixa: form.caixa,
      p_pago: form.pago === "true",
      p_data_recebimento: form.data_recebimento || today(),
      p_material_id: form.material_id,
      p_local_id: form.local_estoque_id,
      p_vendedor_id: form.vendedor_id || null,
      p_quantidade: Number(form.quantidade),
      p_preco_unitario: Number(form.preco_unitario),
      p_data: form.data,
    });
    setSaving(false);
    if (error) return show(error.message, "error");
    request.current=null;
    show("Venda registrada com vendedor e local.");
    setForm({
      data_recebimento: "", pago: "false", caixa: "", material_id: "", local_estoque_id: "", vendedor_id: "",
      quantidade: "", preco_unitario: "", data: today(),
    });
    onSaved();
  }
  return (
    <>
      <Header
        title="Vendas"
        subtitle="Registre quem vendeu, de onde saiu e por qual valor."
      />
      <div className="split sales-entry">
        <form className="panel form sale-entry-form" onSubmit={save}>
          <h2>Nova venda</h2>
          <fieldset className="sale-entry-group"><legend>Pagamento</legend><div className="sale-entry-fields">
          <label>Status do pagamento<SearchSelect value={form.pago} onChange={event => setForm({ ...form, pago: event.target.value })}><option value="false">Pendente</option><option value="true">Pago</option></SearchSelect></label>
          <CaixaSelect value={form.caixa} onChange={event => setForm({ ...form, caixa: event.target.value })} />
          {form.pago === "true" && <label>Data do recebimento<input type="date" value={form.data_recebimento || today()} min={form.data} max={today()} onChange={e=>setForm({...form,data_recebimento:e.target.value})} required /></label>}
          </div><p>Apenas vendas pagas entram no caixa. Para pedidos, registre o recebimento no pedido.</p></fieldset>
          <fieldset className="sale-entry-group"><legend>Produto e venda</legend><div className="sale-entry-fields">
          <MaterialSelect
            materiais={materiais}
            value={form.material_id}
            onChange={(material_id) =>
              setForm({ ...form, material_id, local_estoque_id: "" })
            }
          />
          <label>
            Vendido a partir de
            <SearchSelect
              value={form.local_estoque_id}
              onChange={(e) =>
                setForm({ ...form, local_estoque_id: e.target.value })
              }
              required
            >
              <option value="">Selecione o local</option>
              {estoqueLocal
                .filter(
                  (item) =>
                    item.material_id === form.material_id &&
                    Number(item.quantidade) > 0,
                )
                .map((item) => (
                  <option key={item.local_id} value={item.local_id}>
                    {item.locais_estoque?.nome} — {fmtNumber(item.quantidade)}
                  </option>
                ))}
            </SearchSelect>
          </label>
          <label>
            Quem vendeu
            <SearchSelect
              value={form.vendedor_id}
              onChange={(e) =>
                setForm({ ...form, vendedor_id: e.target.value })
              }
            >
              <option value="">Não informado</option>
              {vendedores.filter(vendedor => vendedor.ativo !== false).map((vendedor) => (
                <option key={vendedor.id} value={vendedor.id}>
                  {vendedor.nome}
                </option>
              ))}
            </SearchSelect>
          </label>
            <label>
              Quantidade de produtos
              <input
                type="number"
                step="1"
                min="1"
                value={form.quantidade}
                onChange={(e) =>
                  setForm({ ...form, quantidade: e.target.value })
                }
                required
              />
            </label>
            <label>
              Preço por produto (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.preco_unitario}
                onChange={(e) =>
                  setForm({ ...form, preco_unitario: e.target.value })
                }
                required
              />
            </label>
          <label>
            Data da venda
            <input
              type="date"
              value={form.data}
              onChange={(e) => setForm({ ...form, data: e.target.value })}
              required
            />
          </label>
          </div></fieldset>
          <button className="primary" disabled={saving}>{saving?"Registrando…":"Registrar venda"}</button>
        </form>
        <Info
          title="Pedidos entregues"
          text="Na tela de pedidos você também pode escolher o local de saída e o vendedor. A venda é gerada automaticamente ao entregar o pedido."
        />
      </div>
      <section className="panel table-panel sales-table">
        <h2>Vendas</h2>
        <div className="sales-filters">
          <label>Produto<input type="search" name="produto" placeholder="Buscar pelo nome do produto" value={filters.produto} onChange={updateFilter} /></label>
          <label>Categoria do produto<SearchSelect name="categoria" value={filters.categoria} onChange={updateFilter}><option value="">Todas as categorias</option>{PRODUCT_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}</SearchSelect></label>
          <label>De<input type="date" name="inicio" value={filters.inicio} onChange={updateFilter} /></label>
          <label>Até<input type="date" name="fim" value={filters.fim} onChange={updateFilter} /></label>
          <label>Local<SearchSelect name="local" value={filters.local} onChange={updateFilter}><option value="">Todos os locais</option>{locais.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}</SearchSelect></label>
          <label>Vendedor<SearchSelect name="vendedor" value={filters.vendedor} onChange={updateFilter}><option value="">Todos os vendedores</option><option value="sem-vendedor">Não informado</option>{vendedores.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}</SearchSelect></label>
          <button type="button" className="link" onClick={() => setFilters({ inicio: "", fim: "", categoria: "", produto: "", local: "", vendedor: "" })}>Limpar filtros</button>
        </div>
        {invalidPeriod && <p className="negative" role="alert">A data inicial deve ser anterior ou igual à data final.</p>}
        <section className="sales-summary" aria-labelledby="sales-summary-title">
          <div className="sales-summary-heading"><h3 id="sales-summary-title">Resumo das vendas</h3><span>{selectedSales.length} vendas selecionadas</span></div>
          <dl className="sales-summary-metrics">
            <div><dt>Total das vendas</dt><dd>{fmtMoney(selectedSales.reduce((total, sale) => total + saleTotal(sale), 0))}</dd><span>Inclui vendas pagas e pendentes</span></div>
            <div><dt>Custo dos produtos</dt><dd>{fmtMoney(salesCostTotal(selectedSales))}</dd><span>Baseado no custo de produção atual</span></div>
          </dl>
          <p className="sales-cost-note">Vendas devolvidas não entram nos totais. Para Bonecos, a referência de transferência na tabela usa o custo registrado na venda.</p>
        </section>
        <DataTable
          heads={[<input type="checkbox" aria-label="Selecionar todas as vendas filtradas" checked={allSelected} disabled={!filteredSales.length} ref={element => { if (element) element.indeterminate = selectedSales.length > 0 && !allSelected; }} onChange={e => {
            const checked = e.target.checked;
            setSelectedIds(current => {
              const next = new Set(current);
              filteredSales.forEach(sale => { if (checked) next.add(sale.id); else next.delete(sale.id); });
              return next;
            });
          }} />, "Data", "Produto", "Qtd.", "Total", "Caixa", "Pagamento", "Status", "Ações"]}
          rows={filteredSales.map((item) => (
            <tr key={item.id}>
              <td><input type="checkbox" aria-label={`Selecionar venda de ${item.materiais?.nome || 'produto'} em ${new Date(item.data + 'T12:00:00').toLocaleDateString('pt-BR')}`} checked={selectedIds.has(item.id)} onChange={e => selectSale(item.id, e.target.checked)} /></td>
              <td>
                {new Date(item.data + "T12:00:00").toLocaleDateString("pt-BR")}
              </td>
              <td className="sale-product"><ProductLabel productId={item.material_id}><strong>{item.materiais?.nome || 'Produto'}</strong></ProductLabel><small>{saleProductCategory(item)}</small>{item.caixa === 'Bonecos' && <small>{bonecosTransferCost(item) ? `Referência materiais: ${fmtMoney(bonecosTransferCost(item)?.total)}${item.devolvida_em ? ' · ajuste manual' : ''}` : 'Custo histórico indisponível'}</small>}</td>
              <td className="sale-number">{fmtNumber(item.quantidade)}</td>
              <td className="sale-number">
                {fmtMoney(
                  saleTotal(item),
                )}
              </td>
              <td>{item.caixa || "Rivoxel"}</td>
              <td>{item.pedido_id ? <StatusBadge value={item.pagamento_pedido || "pendente"}>{paymentLabels[item.pagamento_pedido ?? "pendente"] || "Pendente"}</StatusBadge> : <button type="button" className="link" disabled={Boolean(item.devolvida_em)} onClick={() => setAction({ sale: item, mode: "pagamento" })}><StatusBadge value={item.pago === true ? "pago" : "pendente"}>{item.pago === true ? "Pago" : "Pendente"}</StatusBadge> ✎</button>}</td>
              <td>{item.devolvida_em ? <StatusBadge value="devolvida">Devolvida</StatusBadge> : <StatusBadge value="ativa">Ativa</StatusBadge>}</td>
              <td><div className="product-table-actions">
                <button type="button" className="registration-icon-button" title="Ver detalhes" aria-label={"Ver detalhes da venda de " + (item.materiais?.nome || 'produto')} onClick={() => setDetailId(item.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg></button>
                <button type="button" className="registration-icon-button" title={item.devolvida_em ? "Venda devolvida" : item.consignacao_vendas?.pagamento_id ? "Repasse já pago" : item.pedido_id ? "Venda vinculada a pedido" : "Editar venda"} aria-label={"Editar venda de " + item.materiais?.nome} disabled={Boolean(item.devolvida_em || item.consignacao_vendas?.pagamento_id || item.pedido_id)} onClick={() => setAction({ sale: item, mode: "edicao" })}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg></button>
                <button type="button" className="registration-icon-button" title={item.devolvida_em ? "Venda já devolvida" : item.consignacao_vendas?.pagamento_id && !item.consignacao_vendas.pedido_local_id ? "Repasse já pago" : "Retornar venda ao estoque"} aria-label={"Retornar venda de " + item.materiais?.nome + " ao estoque"} disabled={Boolean(item.devolvida_em || (item.consignacao_vendas?.pagamento_id && !item.consignacao_vendas.pedido_local_id))} onClick={() => setAction({ sale: item, mode: "devolucao" })}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 4 9l5 5M4 9h10a6 6 0 0 1 0 12" /></svg></button>
              </div></td>
            </tr>
          ))}
          empty="Nenhuma venda encontrada para os filtros selecionados."
        />
      </section>
      {detailSale && <VendaDetalhesModal sale={detailSale} locais={locais} onEditBox={() => { setDetailId(null); setAction({ sale: detailSale, mode: "caixa" }); }} onClose={() => setDetailId(null)} />}
      {action && <VendaActionModal {...action} locais={locais} vendedores={vendedores} onClose={() => setAction(null)} onSaved={onSaved} show={show} />}
    </>
  );
}

