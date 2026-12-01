import ProductLabel from "./ProductLabel";
import type { AdminData } from "../adminTypes";
import SearchSelect from './SearchSelect.tsx';
import ProductSearchSelect from "./ProductSearchSelect.tsx";
import { useMemo, useState } from "react";
import { formatMoney, formatNumber } from "../lib/formatters.js";
import DataTable from "./DataTable.tsx";
import Header from "./Header.tsx";
import Metric from "./Metric.tsx";

const ALL_LOCATIONS = "__all__";

export default function EstoquePorLocal({ materiais, locais, estoqueLocal }: Pick<AdminData, "materiais" | "locais" | "estoqueLocal">) {
  const [localId, setLocalId] = useState(ALL_LOCATIONS);
  const [materialId, setMaterialId] = useState("");
  const activeLocalId = localId;

  const localRows = useMemo(
    () =>
      estoqueLocal
        .filter(
          (item) =>
            activeLocalId === ALL_LOCATIONS || item.local_id === activeLocalId,
        )
        .map((item) => ({
          ...item,
          material: materiais.find((material) => material.id === item.material_id),
          local: locais.find((local) => local.id === item.local_id),
        }))
        .filter((item): item is typeof item & { material: AdminData["materiais"][number] } => !!item.material)
        .sort((a, b) =>
          Number(b.quantidade || 0) - Number(a.quantidade || 0) ||
          a.material.nome.localeCompare(b.material.nome) ||
          (a.local?.nome || "").localeCompare(b.local?.nome || ""),
        ),
    [estoqueLocal, activeLocalId, materiais, locais],
  );

  const rows = materialId
    ? localRows.filter((item) => item.material_id === materialId)
    : localRows;

  const totalItems = rows.reduce(
    (sum, item) => sum + Number(item.quantidade || 0),
    0,
  );
  const totalValue = rows.reduce(
    (sum, item) =>
      sum + Number(item.quantidade || 0) * Number(item.material.custo_medio || 0),
    0,
  );
  const selectedLocal = locais.find((local) => local.id === activeLocalId);

  return (
    <>
      <Header
        title="Saldo por local"
        subtitle="Consulte os produtos disponíveis em cada local de armazenamento."
      />
      <section className="location-stock-metrics">
        <Metric
          label="Local selecionado"
          value={selectedLocal?.nome || "Todos os locais"}
        />
        <Metric label="Produtos diferentes" value={formatNumber(new Set(rows.map(item => item.material_id)).size)} />
        <Metric label="Unidades no local" value={formatNumber(totalItems)} />
        <Metric label="Valor em estoque" value={formatMoney(totalValue)} />
      </section>
      <section className="panel local-stock-controls">
        <label>
          Local atual
          <SearchSelect
            value={activeLocalId}
            onChange={(event) => {
              setLocalId(event.target.value);

            }}
          >

            <option value={ALL_LOCATIONS}>Todos os locais</option>
            {locais.map((local) => (
              <option key={local.id} value={local.id}>{local.nome}</option>
            ))}
          </SearchSelect>
        </label>
        <ProductSearchSelect items={materiais} value={materialId} onChange={setMaterialId} />
      </section>
      <section className="panel table-panel">
        <h2>Saldo por local</h2>
        <p>Quantidade: do maior para o menor.</p>
        <DataTable
          heads={["Produto", "Local atual", "Tipo", "Quantidade"]}
          rows={rows.map((item) => (
            <tr key={`${item.material_id}-${item.local_id}`}>
              <td><ProductLabel productId={item.material.id}><strong>{item.material.nome}</strong></ProductLabel></td>
              <td>{item.local?.nome || item.locais_estoque?.nome || "—"}</td>
              <td>{item.local?.tipo || item.locais_estoque?.tipo || "—"}</td>
              <td>{formatNumber(item.quantidade)}</td>

            </tr>
          ))}
          empty="Nenhum saldo encontrado para os filtros selecionados."
        />
      </section>
    </>
  );
}

