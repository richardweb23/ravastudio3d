import { useContext, useState, type ReactNode } from "react";
import { ProductImagesContext } from "../lib/productThumbnails";
import { catalogImageUrl } from "../services/catalogo";
import "./product-label.css";

export function ProductThumbnail({ productId, fallbackUrl }: { productId?: string | null; fallbackUrl?: string | null }) {
  const { images } = useContext(ProductImagesContext);
  const path = productId ? images[productId] : undefined;
  const url = path ? catalogImageUrl(path) : fallbackUrl && /^https?:\/\//i.test(fallbackUrl) ? fallbackUrl : undefined;
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!url || url === failedUrl) return null;
  return <img className="product-thumbnail" src={url} alt="" width={36} height={36} loading="lazy" decoding="async" onError={() => setFailedUrl(url)} />;
}

export default function ProductLabel({ productId, children, fallbackUrl }: { productId?: string | null; children: ReactNode; fallbackUrl?: string | null }) {
  return <span className="product-label"><ProductThumbnail productId={productId} fallbackUrl={fallbackUrl} /><span className="product-label-text">{children}</span></span>;
}
