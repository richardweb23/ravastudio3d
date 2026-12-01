import ProductLabel from "../ProductLabel";
import type { AdminData, Sale } from "../../adminTypes";
import SearchSelect from '../SearchSelect.tsx';
import ProductSearchSelect from "../ProductSearchSelect.tsx";
import DataTable from "../DataTable.tsx";
import { saleTotal, saleQuantity } from "../../lib/vendas.js";
import { useMemo, useState } from "react";
import Header from "../Header.tsx";
import { formatMoney, formatNumber } from "../../lib/formatters.js";

const all = "todos";

function saleMonth(sale: Sale) {
  return sale.data?.slice(0, 7) || "";
}

export default function HistoricoPage({
  vendas,
  materiais,
  locais,
  vendedores,
}: Pick<AdminData, "vendas" | "materiais" | "locais" | "vendedores">) {
  const months = useMemo(
    () => [...new Set(vendas.map(saleMonth).filter(Boolean))].sort().reverse(),
    [vendas],
  );
  const [filters, setFilters] = useState({
    mes: new Date().toISOString().slice(0, 7),
    material: all,
    vendedor: all,
    local: all,
  });
  const updateFilter = (name: keyof typeof filters, value: string) =>
    setFilters((current) => ({ ...current, [name]: value }));

  const filteredSales = useMemo(
    () =>
      vendas.filter(
        (sale) =>
          (!filters.mes || saleMonth(sale) === filters.mes) &&
          (filters.material === all || sale.material_id === filters.material) &&
          (filters.vendedor === all || sale.vendedor_id === filters.vendedor) &&
          (filters.local === all || sale.local_estoque_id === filters.local),
      ),
    [vendas, filters],
  );
  const total = filteredSales.reduce(
    (sum, sale) =>
      sum + saleTotal(sale),
    0,
  );
  const units = filteredSales.reduce(
    (sum, sale) => sum + saleQuantity(sale),
    0,
  );

  return (
    <>
      <Header
        title="Histórico de vendas"
        subtitle="Entregas concluídas e vendas registradas, com filtros por período e origem."
      />
      <section className="panel history-filters">
        <div className="history-filter-grid">
          <label>
            Mês
            <SearchSelect
              value={filters.mes}
              onChange={(event) => updateFilter("mes", event.target.value)}
            >
              <option value="">Todos os meses</option>
              {months.map((month) => (
                <option key={month} value={month}>
                  {new Date(`${month}-01T12:00:00`).toLocaleDateString(
                    "pt-BR",
                    { month: "long", year: "numeric" },
                  )}
                </option>
              ))}
            </SearchSelect>
          </label>
          <ProductSearchSelect items={materiais} value={filters.material} emptyValue={all} onChange={value => updateFilter("material", value)} />
          <label>
            Vendedor
            <SearchSelect
              value={filters.vendedor}
              onChange={(event) => updateFilter("vendedor", event.target.value)}
            >
              <option value={all}>Todos os vendedores</option>
              {vendedores.map((vendedor) => (
                <option key={vendedor.id} value={vendedor.id}>
                  {vendedor.nome}
                </option>
              ))}
            </SearchSelect>
          </label>
          <label>
            Local de venda
            <SearchSelect
              value={filters.local}
              onChange={(event) => updateFilter("local", event.target.value)}
            >
              <option value={all}>Todos os locais</option>
              {locais.map((local) => (
                <option key={local.id} value={local.id}>
                  {local.nome}
                </option>
              ))}
            </SearchSelect>
          </label>
        </div>
        <div className="history-summary">
          <span>{filteredSales.length} venda(s)</span>
          <span>{formatNumber(units)} item(ns)</span>
          <strong>{formatMoney(total)}</strong>
        </div>
      </section>
      <section className="panel table-panel history-table">
        <h2>Itens entregues e vendidos</h2>
        <DataTable heads={["Data","Produto","Vendedor","Local","Qtd.","Valor unit.","Total"]} rows={filteredSales.map((sale) => (
                <tr key={sale.id}>
                  <td>
                    {sale.data
                      ? new Date(`${sale.data}T12:00:00`).toLocaleDateString(
                          "pt-BR",
                        )
                      : "—"}
                  </td>
                  <td>
                    <ProductLabel productId={sale.material_id}><strong>
                      {sale.materiais?.nome ||
                        materiais.find(
                          (material) => material.id === sale.material_id,
                        )?.nome ||
                        "Produto removido"}
                    </strong></ProductLabel>
                  </td>
                  <td>
                    {sale.vendedores?.nome ||
                      vendedores.find(
                        (vendedor) => vendedor.id === sale.vendedor_id,
                      )?.nome ||
                      "Não informado"}
                  </td>
                  <td>
                    {sale.locais_estoque?.nome ||
                      locais.find((local) => local.id === sale.local_estoque_id)
                        ?.nome ||
                      "Estoque principal"}
                  </td>
                  <td>{formatNumber(sale.quantidade)}{sale.devolvida_em && <small>Devolvida</small>}</td>
                  <td>{formatMoney(sale.preco_unitario)}</td>
                  <td>
                    <strong>
                      {formatMoney(
                        saleTotal(sale),
                      )}
                    </strong>
                  </td>
                </tr>
              ))} empty="Nenhum registro encontrado." />
      </section>
    </>
  );
}

