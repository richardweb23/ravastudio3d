begin;

alter table public.pedidos add column links_observacoes text[] not null default '{}';

update public.pedidos
set links_observacoes = array_fill(''::text, array[cardinality(links)])
where cardinality(links) > 0;

create function public.pedido_links_observacoes_ajustar()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.links is distinct from old.links
     and new.links_observacoes is not distinct from old.links_observacoes then
    select coalesce(array_agg(coalesce(old.links_observacoes[matched.position], '') order by fresh.position), '{}')
    into new.links_observacoes
    from (
      select value, position, row_number() over (partition by value order by position) occurrence
      from unnest(new.links) with ordinality as n(value, position)
    ) fresh
    left join (
      select value, position, row_number() over (partition by value order by position) occurrence
      from unnest(old.links) with ordinality as o(value, position)
    ) matched on matched.value = fresh.value and matched.occurrence = fresh.occurrence;
  end if;
  if cardinality(new.links_observacoes) = 0 and cardinality(new.links) > 0 then
    new.links_observacoes := array_fill(''::text, array[cardinality(new.links)]);
  end if;
  if cardinality(new.links_observacoes) <> cardinality(new.links)
     or exists (select 1 from unnest(new.links_observacoes) note where note is null or length(note) > 500) then
    raise exception 'Informe uma observação válida para cada link';
  end if;
  return new;
end;
$$;

create trigger pedido_links_observacoes_ajustar
before insert or update of links, links_observacoes on public.pedidos
for each row execute function public.pedido_links_observacoes_ajustar();

commit;
