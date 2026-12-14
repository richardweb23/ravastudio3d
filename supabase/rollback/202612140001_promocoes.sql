-- Reversão manual somente após preservar o histórico de campanhas.
begin;
drop function public.vitrine_promocoes(text,text,uuid,text,integer,text,boolean,bigint,bigint);
drop function public.salvar_promocao(jsonb,text,boolean);
drop function public.previa_promocao(jsonb);
drop function public.painel_promocoes();
drop trigger promo_publicacao on public.catalogo_produtos;
drop function promocoes.publicar();
drop function promocoes.regra(promocoes.itens,promocoes.campanhas,jsonb);
drop function promocoes.preco(bigint,numeric,numeric,jsonb);
drop function promocoes.revisao();
drop view promocoes.itens;
drop function promocoes.marcas();
drop table promocoes.preferencias, promocoes.publicacoes, promocoes.campanhas;
drop schema promocoes;
notify pgrst, 'reload schema';
commit;
