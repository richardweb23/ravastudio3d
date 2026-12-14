import type { CatalogProduct } from "../../catalogTypes";
import { catalogMoney } from "../../lib/catalogo";
import { percentual } from "../../promocoes";
import "./catalog-price.css";

export default function CatalogPrice({ product, detail = false }: { product: CatalogProduct; detail?: boolean }) {
  if (product.marketplace || product.preco_centavos == null) return null;
  const offer = product.oferta;
  if (!offer) return <div className="catalog-price">
    {product.promocional_centavos != null && <del>{catalogMoney(product.preco_centavos)}</del>}
    <strong>{catalogMoney(product.promocional_centavos ?? product.preco_centavos)}</strong>
  </div>;
  return <div className="offer-price">
    <del>{catalogMoney(offer.base)}</del>
    <div><small>Novos clientes</small><strong>{catalogMoney(offer.valorNovos)}</strong><span>{percentual(offer.novos)} OFF</span></div>
    <div><small>Clientes antigos</small><strong>{catalogMoney(offer.valorAntigos)}</strong><span>{percentual(offer.antigos)} OFF</span></div>
    {detail && <p>Já comprou conosco? Confirmamos sua compra anterior pelo WhatsApp.</p>}
  </div>;
}
