import { useActionDialog } from "../../hooks/useActionDialog";
import type { SiteConfiguracao, SitePrincipal } from "../../siteCatalogTypes";
import type { AdminData } from "../../adminTypes";
import { errorMessage } from "../../adminTypes";
import type { Tables } from "../../database.types";
import type { CatalogProduct } from "../../catalogTypes";
import SearchSelect from '../SearchSelect.tsx';
import { useState } from "react";
import { requireSupabase } from "../../supabase.js";
import { catalogCents, catalogCode, catalogSlug, marketplaceUrl } from "../../lib/catalogo.js";
import { catalogImageUrl, imageAction, removeCatalogImage, saveCatalog, unwrap, uploadCatalogImage } from "../../services/catalogo.js";
import CatalogDialog from "./CatalogDialog.tsx";
import ProductDetail from "./ProductDetail.tsx";
import Promotions from "./Promotions";
export default function CatalogEditor({ product, record, images, categories, marcas, marcaAtual, siteConfig, onClassified, onClose, onSaved }: { product: AdminData["materiais"][number]; record?: Tables<"catalogo_produtos">; images: Tables<"catalogo_imagens">[]; categories: Tables<"catalogo_categorias">[]; marcas: Tables<"marcas">[]; marcaAtual: string; siteConfig: SiteConfiguracao | null; onClassified: (entry: SiteConfiguracao["produtos"][number]) => void; onClose: () => void; onSaved: () => Promise<void> }) {
  const { confirmAction, requestValue } = useActionDialog();
  const categoriasExperimentais = import.meta.env.VITE_SITE_CATEGORIAS_EXPERIMENTAL === 'true';
  const suggestLink = (title?: string | null) => `${catalogSlug(title?.trim() || product.nome).slice(0, 160).replace(/-$/, "") || "produto"}-${catalogCode(product.codigo)}`;
  const [saved, setSaved] = useState<Tables<"catalogo_produtos"> | null | undefined>(record);
  const [automaticLink, setAutomaticLink] = useState(() => !record?.slug || record.slug === suggestLink(record?.titulo));
  const [form, setForm] = useState(() => ({
    titulo: record?.titulo || "", descricao: record?.descricao || "", resumo: record?.resumo || "",
    slug: record?.slug || suggestLink(record?.titulo),
    price: ((record?.preco_centavos || 0) / 100).toFixed(2),
    promo: record?.promocional_centavos != null ? (record.promocional_centavos / 100).toFixed(2) : "",
    categoria_id: record?.categoria_id || "", link_marketplace: record?.link_marketplace || "", material: record?.material || "", dimensoes: record?.dimensoes || "",
    peso_gramas: record?.peso_gramas ?? "", cores: record?.cores || "", prazo: record?.prazo || "",
    personalizavel: record?.personalizavel || false, destaque: record?.destaque || false,
    status: record?.status || "rascunho", ordem: record?.ordem || 0,
  }));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<CatalogProduct | null>(null);
  const [formDirty, setDirty] = useState(false);
  const [promotions, setPromotions] = useState(false);
  const atual = siteConfig?.produtos.find(c => c.produto_id === product.id);
  const [selection, setSelection] = useState<{ principal: SitePrincipal; sub: string } | null>(null);
  const principal = selection?.principal ?? atual?.principal_id;
  const sub = selection?.sub ?? atual?.subcategoria_id ?? "";
  const subcategorias = siteConfig?.subcategorias.filter(c => c.principal_id === principal) ?? [];
  const siteClassificado = principal && (!sub || subcategorias.some(c => c.id === sub && c.ativa));
  const categoryChanged = selection !== null && (principal !== atual?.principal_id || sub !== (atual?.subcategoria_id ?? ""));
  const dirty = formDirty || categoryChanged;
  const [novaMarca, setNovaMarca] = useState(marcaAtual);
  const ready = images.filter(i => i.estado === "pronta").sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  const suggestedLink = suggestLink(form.titulo);
  function change(key: keyof typeof form, value: string | boolean | number) {
    setDirty(true);
    if (key === "slug") setAutomaticLink(value === suggestedLink);
    setForm(current => ({
      ...current, [key]: value,
      ...(key === "titulo" && automaticLink ? { slug: suggestLink(String(value)) } : {}),
    }));
  }
  function applySuggestedLink() {
    setAutomaticLink(true);
    setDirty(true);
    setForm(current => ({ ...current, slug: suggestLink(current.titulo) }));
  }
  function data() {
    const price = catalogCents(form.price);
    const promo = form.promo === "" ? null : catalogCents(form.promo);
    if (promo !== null && promo >= price) throw Error("O preço promocional deve ser menor que o preço de venda.");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug)) throw Error("Use letras minúsculas, números e hífens no endereço.");
    if (form.status === "publicado" && !form.descricao.trim()) throw Error("Preencha a descrição para publicar.");
    if (categoriasExperimentais && form.status === "publicado" && !siteClassificado) throw Error("Escolha uma categoria principal e, se houver, uma subcategoria ativa no Catálogo do Site antes de publicar.");
    if (!categoriasExperimentais && form.status === "publicado" && form.categoria_id && !categories.find(c => c.id === form.categoria_id)?.ativa) throw Error("Escolha uma categoria ativa para publicar.");
    if (form.link_marketplace && !marketplaceUrl(form.link_marketplace)) throw Error("Informe um link de compra HTTP ou HTTPS válido.");
    if (form.status === "publicado" && categories.find(c => c.id === form.categoria_id)?.marketplace && !marketplaceUrl(form.link_marketplace)) throw Error("Informe o link de compra para publicar este produto Marketplace.");
    return { ...form, preco_centavos: price, promocional_centavos: promo, peso_gramas: form.peso_gramas === "" ? null : Number(form.peso_gramas), ordem: Number(form.ordem) };
  }
  async function run(action: () => Promise<unknown>, success = "") {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try { await action(); if (success) setMessage(success); }
    catch (err) { setMessage(""); setError(errorMessage(err, "Não foi possível concluir. Tente novamente.")); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!categoriasExperimentais && novaMarca !== marcaAtual) throw Error("Confirme a alteração de marca antes de salvar o catálogo.");
    const payload = data();
    let current = saved;
    if (categoryChanged && principal) {
      // A classificação precisa de um registro de catálogo antes da primeira publicação.
      if (!current) {
        current = await saveCatalog(product.id, { ...payload, status: "rascunho" });
        setSaved(current);
      }
      await unwrap(requireSupabase().rpc("site_classificar_produto", {
        p_produto_id: product.id, p_principal_id: principal, p_subcategoria_id: sub || null,
      }));
      onClassified({ produto_id: product.id, principal_id: principal, subcategoria_id: sub || null });
      setSelection(null);
    }
    if (!categoryChanged || formDirty || current?.status !== payload.status) {
      setSaved(await saveCatalog(product.id, payload, current?.versao));
    }
    setDirty(false);
    await onSaved();
  }
  async function close() {
    if (!dirty || await confirmAction({
      title: "Sair sem salvar?", message: "As alterações deste produto serão descartadas.",
      cancelLabel: "Continuar editando", confirmLabel: "Sair sem salvar", destructive: true,
    })) onClose();
  }
  async function upload(files: File[], replace: Tables<"catalogo_imagens"> | null = null) {
    if (!files.length) return;
    await run(async () => {
      if (!replace && ready.length + files.length > 8) throw Error("Cada produto pode ter até 8 imagens.");
      if (!saved || dirty) await save();
      try {
        for (const file of files) await uploadCatalogImage(product.id, file, setMessage, replace);
      } finally { await onSaved(); }
    }, "Imagens atualizadas.");
  }
  function field(label: string, key: Exclude<keyof typeof form, "personalizavel" | "destaque">, options: React.InputHTMLAttributes<HTMLInputElement> = {}) {
    return <label>{label}<input value={form[key]} onChange={e => change(key, e.target.value)} {...options} /></label>;
  }
  async function reorder(index: number, target: number) {
    const ordered = [...ready]; const [item] = ordered.splice(index, 1); ordered.splice(target, 0, item);
    await run(async () => { await imageAction("ordenar", product.id, null, { ids: ordered.map(i => i.id) }); await onSaved(); });
  }
  function showPreview() {
    try { setPreview({ ...data(), id: product.id, nome: form.titulo.trim() || product.nome, codigo: product.codigo, categoria: categoriasExperimentais ? subcategorias.find(c => c.id === sub)?.nome ?? siteConfig?.principais.find(c => c.id === principal)?.nome ?? null : categories.find(c => c.id === form.categoria_id)?.nome ?? null, marketplace: Boolean(categories.find(c => c.id === form.categoria_id)?.marketplace), imagens: ready }); }
    catch (err) { setError(errorMessage(err, "Não foi possível abrir a prévia.")); }
  }
  return <CatalogDialog title={`Catálogo · ${catalogCode(product.codigo)} — ${product.nome}`} onClose={close} busy={busy}>
    <form className="catalog-admin-form" onSubmit={e => { e.preventDefault(); run(save, "Produto salvo."); }}>
      <fieldset disabled={busy}>
        <p>Nome na Gestão: <strong>{product.nome}</strong> · Código: <strong>{catalogCode(product.codigo)}</strong></p>
        {categoriasExperimentais && <div className="form-grid">
          <label>Categoria principal do site<SearchSelect disabled={!siteConfig} value={principal} onChange={e => {
            const id = siteConfig?.principais.find(c => c.id === e.target.value)?.id;
            if (id && id !== principal) setSelection({ principal: id, sub: "" });
          }}><option value="" disabled>{siteConfig ? "Selecione a categoria" : "Aguardando categorias"}</option>
            {siteConfig?.principais.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </SearchSelect></label>
          <label>Subcategoria do site<SearchSelect disabled={!principal} value={sub} onChange={e => principal && setSelection({ principal, sub: e.target.value })}>
            <option value="">Sem subcategoria</option>
            {subcategorias.filter(c => c.ativa || c.id === sub).map(c => <option key={c.id} value={c.id} disabled={!c.ativa}>{c.nome}{c.ativa ? "" : " (inativa)"}</option>)}
          </SearchSelect></label>
        </div>}
        {!categoriasExperimentais && <div className="form-grid"><label>Marca no site<SearchSelect value={novaMarca} onChange={e => setNovaMarca(e.target.value)}><option value="">Selecione</option>{marcas.filter(m => m.ativa).map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</SearchSelect></label><div><button type="button" disabled={!novaMarca || novaMarca === marcaAtual || dirty} onClick={() => run(async () => { await unwrap(requireSupabase().rpc('alterar_marca_material', { p_material_id: product.id, p_marca_atual: marcaAtual, p_nova_marca: novaMarca })); await onSaved(); }, 'Marca no site atualizada.')}>Alterar marca no site</button><small>Salve as alterações antes de mudar a marca. O cadastro e o estoque do produto permanecem os mesmos.</small></div></div>}
        <div className="form-grid">
          {field("Título no catálogo (opcional)", "titulo", { maxLength: 180, placeholder: product.nome })}
          {!categoriasExperimentais && <label>Categoria do site<SearchSelect value={form.categoria_id} onChange={e => change("categoria_id", e.target.value)}><option value="">Sem categoria</option>{categories.map(c => <option value={c.id} key={c.id}>{c.pai_id ? `${categories.find(p => p.id === c.pai_id)?.nome || "Categoria"} › ` : ""}{c.nome}{!c.ativa ? " (inativa)" : ""}</option>)}</SearchSelect></label>}
          {categories.find(c => c.id === form.categoria_id)?.marketplace && field("Link de compra no Marketplace", "link_marketplace", { type: "url", maxLength: 2048, placeholder: "https://..." })}
          {field("Preço de venda (R$)", "price", { type: "number", min: 0, max: 10000000, step: ".01", required: true })}
          {field("Preço promocional (R$)", "promo", { type: "number", min: 0, max: 10000000, step: ".01" })}
        </div>
        {saved?.status === "publicado" && <div>
          <button type="button" disabled={dirty} onClick={() => setPromotions(true)}>Promoções deste produto</button>
          {dirty && <small> Salve as alterações para revisar as promoções.</small>}
        </div>}
        <label>Descrição completa<textarea rows={5} maxLength={10000} required={form.status === "publicado"} value={form.descricao} onChange={e => change("descricao", e.target.value)} /></label>
        <label>Descrição resumida<textarea rows={2} maxLength={300} value={form.resumo} onChange={e => change("resumo", e.target.value)} /></label>
        <div className="form-grid">
          {field("Material", "material", { maxLength: 200 })}{field("Dimensões", "dimensoes", { maxLength: 200 })}
          {field("Peso (g)", "peso_gramas", { type: "number", min: 0, max: 10000000, step: ".001" })}{field("Cores disponíveis", "cores", { maxLength: 500 })}
          {field("Prazo de produção", "prazo", { maxLength: 200 })}{field("Ordem de exibição", "ordem", { type: "number", step: 1, min: -2147483648, max: 2147483647 })}
          <div>
            {field("Link do produto", "slug", {
              pattern: "[a-z0-9]+(-[a-z0-9]+)*", required: true, maxLength: 200,
              placeholder: "Ex.: vaso-decorativo-001",
              "aria-describedby": `catalog-slug-help-${product.id}`,
              onBlur: () => { if (!form.slug.trim()) applySuggestedLink(); },
            })}
            <small id={`catalog-slug-help-${product.id}`}>Sugerido automaticamente pelo título e código do produto: <strong>{suggestedLink}</strong>. Você também pode personalizar usando letras minúsculas, números e hífens.</small>
            {!automaticLink && <button type="button" onClick={applySuggestedLink}>Usar sugestão automática</button>}
          </div>
          <label>Status<SearchSelect value={form.status} onChange={e => change("status", e.target.value)}><option value="rascunho">Não publicado</option><option value="publicado">Publicado</option><option value="inativo">Arquivado</option></SearchSelect></label>
        </div>
        <div className="catalog-checks"><label><input type="checkbox" checked={form.status === "publicado"} onChange={e => change("status", e.target.checked ? "publicado" : "rascunho")} />Exibir no site</label><label><input type="checkbox" checked={form.personalizavel} onChange={e => change("personalizavel", e.target.checked)} />Personalizável</label><label><input type="checkbox" checked={form.destaque} onChange={e => change("destaque", e.target.checked)} />Destaque</label></div>
        <div className="actions"><button className="primary" type="submit">Salvar produto</button><button type="button" onClick={showPreview}>Visualizar prévia</button><button type="button" onClick={close}>Fechar</button></div>
      </fieldset>
    </form>
    <section className="catalog-admin-images" aria-label="Imagens do produto">
      <h3>Imagens · {ready.length}/8</h3>
      <p>A primeira foto é a principal. JPEG, PNG ou WebP, até 10 MB por arquivo. As imagens serão públicas, inclusive enquanto o produto estiver oculto.</p>
      <div className="catalog-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) upload(Array.from(e.dataTransfer.files)); }}>
        <label>Adicionar imagens ou arrastar arquivos aqui<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || ready.length >= 8} onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>
      </div>
      <div className="catalog-admin-image-grid">{ready.map((image, index) => <article key={image.id}>
        <img src={catalogImageUrl(image.miniatura)} alt={image.alt || product.nome} />
        <strong>{index === 0 ? "Principal" : `Foto ${index + 1}`}</strong>
        <div className="actions"><button disabled={busy || index === 0} onClick={() => reorder(index, index - 1)} aria-label={`Mover foto ${index + 1} para antes`}>←</button><button disabled={busy || index === ready.length - 1} onClick={() => reorder(index, index + 1)} aria-label={`Mover foto ${index + 1} para depois`}>→</button><button disabled={busy || index === 0} onClick={() => reorder(index, 0)}>Principal</button></div>
        <label className="catalog-replace">Substituir foto<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => { upload(Array.from(e.target.files ?? []), image); e.target.value = ""; }} /></label>
        <div className="actions"><button disabled={busy} onClick={async () => {
          const alt = await requestValue({
            title: "Descrição da foto", inputLabel: "Descrição para acessibilidade",
            initialValue: image.alt, confirmLabel: "Salvar descrição",
          });
          if (alt !== null) run(async () => { await imageAction("alt", product.id, image.id, { alt }); await onSaved(); });
        }}>Descrição</button><button disabled={busy} onClick={async () => { if (await confirmAction({
          title: "Excluir esta imagem?", confirmLabel: "Excluir imagem", destructive: true,
        })) run(async () => { try { await removeCatalogImage(image); } finally { await onSaved(); } }); }}>Excluir</button></div>
      </article>)}</div>
      {images.filter(i => i.estado !== "pronta").map(image => <div className="catalog-pending" key={image.id}><span>{image.arquivo} — {image.estado === "enviando" ? "envio pendente" : "limpeza pendente"}</span><button disabled={busy} onClick={async () => { if (await confirmAction({
        title: "Limpar este envio?", message: "Verifique se ninguém está enviando esta foto em outra aba.",
        confirmLabel: "Limpar envio", destructive: true,
      })) run(async () => { try { await removeCatalogImage(image); } finally { await onSaved(); } }); }}>Limpar envio</button></div>)}
    </section>
    <p role="status" aria-live="polite">{busy ? message || "Salvando…" : message}</p>
    {busy && <progress aria-label={message || "Salvando"} />}
    {error && <p role="alert" className="catalog-admin-error">{error}</p>}
    {saved && <button disabled={busy} className="catalog-delete" onClick={async () => {
      if (await confirmAction({
        title: "Remover do catálogo?",
        message: "Os dados do catálogo e todas as imagens serão removidos. O produto da Gestão e seu histórico serão preservados.",
        confirmLabel: "Remover", destructive: true,
      })) run(async () => {
        if (saved.status === "publicado") {
          const hidden = await saveCatalog(product.id, { ...saved, status: "inativo" }, saved.versao);
          setSaved(hidden); setForm(current => ({ ...current, status: "inativo" }));
        }
        try {
          for (const image of images) await removeCatalogImage(image);
          await unwrap(requireSupabase().rpc("excluir_catalogo", { p_produto: product.id }));
          await onSaved(); onClose();
        } finally { await onSaved(); }
      });
    }}>Remover do catálogo e excluir imagens</button>}
    {preview && <ProductDetail product={preview} preview onClose={() => setPreview(null)} />}
    {promotions && <Promotions productId={product.id} onClose={() => setPromotions(false)} />}
  </CatalogDialog>;
}
