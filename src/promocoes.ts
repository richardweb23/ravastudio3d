export type Marca = "rava" | "rivoxel";
export interface Taxas { novos: number; antigos: number }
export interface Oferta extends Taxas { base: number; valorNovos: number; valorAntigos: number }
export type Regra = { modo: "lancamento" | "excluir" | "geral" }
  | ({ modo: "personalizar"; permanente: boolean } & Taxas);
export interface Campanha extends Taxas {
  id: string | null;
  nome: string;
  marcas: Marca[];
  inicio: string | null;
  fim: string | null;
  alteracoes?: Record<string, Regra>;
}
export interface Painel {
  agora: string;
  revisao: string;
  campanhas: Campanha[];
  produtos: Record<string, Marca>;
}
export interface ItemPrevia {
  id: string; nome: string; codigo: number; marca: Marca;
  normal: number; base: number; regra: Regra; oferta: Oferta | null;
}
export interface Previa { revisao: string; itens: ItemPrevia[] }
export type BuscaVitrine = {
  p_marca?: Marca; p_busca?: string; p_categoria?: string | null; p_ordem?: string;
  p_offset?: number; p_slug?: string | null; p_min?: number; p_max?: number; p_antigos?: boolean;
}
export const percentual = (valor: number) => valor.toLocaleString("pt-BR", {maximumFractionDigits: 2}) + "%";
export const marcaNome = (marca: Marca) => marca === "rava" ? "RAVA" : "Rivoxel";
