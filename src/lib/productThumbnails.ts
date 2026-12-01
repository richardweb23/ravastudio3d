import { createContext } from "react";
import type { Tables } from "../database.types";

export type ProductImage = Pick<Tables<"catalogo_imagens">, "id" | "material_id" | "estado" | "ordem" | "miniatura">;
export function productThumbnails(images: ProductImage[]) {
  const thumbnails: Record<string, string> = {};
  for (const image of [...images].filter(image => image.estado === "pronta" && image.miniatura)
    .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id))) {
    thumbnails[image.material_id] ??= image.miniatura;
  }
  return thumbnails;
}

export const ProductImagesContext = createContext<{
  images: Record<string, string>;
  update: (images: Record<string, string>) => void;
}>({ images: {}, update: () => {} });
