import { useActionDialog } from "../hooks/useActionDialog";
import ProductLabel from "./ProductLabel";
import type { AdminData, Show } from "../adminTypes";
import SearchSelect from './SearchSelect.tsx';
import { useRef, useState } from "react";
import { requireSupabase } from "../supabase.js";
import DataTable from "./DataTable.tsx";
import { formatMoney as fmtMoney, formatNumber as fmtNumber } from "../lib/formatters.js";
import Header from "./Header.tsx";
import ProdutoForm from "./ProdutoForm.tsx";
import { PRODUCT_CATEGORIES } from "../lib/produtos.js";

export default function EstoqueComLocais({ materiais, locais, estoqueLocal, onSaved, show }: Pick<AdminData, "materiais" | "locais" | "estoqueLocal"> & { onSaved: () => void; show: Show }) {
  const { confirmAction } = useActionDialog();
  const backdropStart = useRef(false);
  const [editing, setEditing] = useState<AdminData["materiais"][number] | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const normalize = (value: unknown) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const query = normalize(productSearch.trim());
  const visibleProducts = materiais.filter(item =>
    normalize(item.nome).includes(query) &&
    (!categoryFilter || (item.categoria || "Rivoxel") === categoryFilter)
  );
  async function remover(produto: AdminData["materiais"][number]) {
    if (!await confirmAction({
      title: "Excluir produto?", message: `O produto “${produto.nome}” será excluído. Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir produto", destructive: true,
    })) return;
    const { error } = await requireSupabase().from("materiais")
      .delete()
      .eq("id", produto.id);
    if (error)
      return show(
        "Não foi possível excluir. Este produto pode estar vinculado a entradas, vendas ou pedidos.",
        "error",
      );
    show("Produto excluído.");
    onSaved();
  }
  function editar(produto: AdminData["materiais"][number]) {
    setEditing(produto);
  }
  return (
    <>
      <Header title="Criar novo produto" subtitle="Cadastre um novo produto e informe seu estoque inicial." />
      <ProdutoForm locais={locais} onSaved={onSaved} show={show} />
      <section className="panel table-panel stock-products-table">
        <h2>Produtos cadastrados</h2>
        <div className="sales-filters product-list-filters">
          <label>Nome do produto
            <input type="search" placeholder="Buscar produto pelo nome" value={productSearch} onChange={event => setProductSearch(event.target.value)} />
          </label>
          <label>Filtrar por categoria
            <SearchSelect value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}>
              <option value="">Todas as categorias</option>
              {PRODUCT_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
            </SearchSelect>
          </label>
          <button type="button" disabled={!productSearch && !categoryFilter} onClick={() => { setProductSearch(""); setCategoryFilter(""); }}>Limpar filtros</button>
        </div>
        <DataTable
          heads={["Produto", "Categoria", "Custo", "Saldo total", "Ações"]}
          rows={visibleProducts.map((item) => (
            <tr key={item.id}>
              <td>
                <ProductLabel productId={item.id}><strong>{item.nome}</strong></ProductLabel>
                {item.codigo != null && <small style={{ display: "block", marginTop: 6 }}>Código {String(item.codigo).padStart(3, "0")} · <a href={`?produto=${encodeURIComponent(item.id)}#/catalogo`}>Editar catálogo</a></small>}
              </td>
              <td>{item.categoria || "Rivoxel"}</td>
              <td>{fmtMoney(item.custo_medio)}</td>
              <td>{fmtNumber(item.quantidade_atual)}</td>
              <td>
                <div className="row-actions product-table-actions">
                  <button type="button" className="registration-icon-button" title="Editar produto" aria-label={"Editar " + item.nome} onClick={() => editar(item)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg>
                  </button>
                  <button type="button" className="registration-icon-button registration-icon-danger" title="Excluir produto" aria-label={"Excluir " + item.nome} onClick={() => remover(item)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg>
                  </button>
                </div>
              </td>
            </tr>
          ))}
          empty={materiais.length ? "Nenhum produto encontrado para os filtros selecionados." : "Nenhum produto cadastrado."}
        />
      </section>
      {editing && (
        <div className="modal-backdrop" role="presentation" onPointerDown={event => { backdropStart.current = event.target === event.currentTarget; }} onClick={event => { if (backdropStart.current && event.target === event.currentTarget) setEditing(null); backdropStart.current = false; }}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="Editar produto" onKeyDown={event => { if (event.key === "Escape") setEditing(null); }}>
            <ProdutoForm key={editing.id} produto={editing} materiais={materiais} locais={locais} estoqueLocal={estoqueLocal} show={show} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />
          </div>
        </div>
      )}
    </>
  );
}
