-- Os preços cadastrados continuam sendo a base. A vigência é avaliada no servidor.
begin;
create schema promocoes;
revoke all on schema promocoes from public, anon, authenticated;

create table promocoes.campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 100),
  marcas text[] not null check (cardinality(marcas) between 1 and 2 and marcas <@ array['rava','rivoxel']),
  inicio timestamptz not null,
  fim timestamptz,
  encerrada boolean not null default false,
  novos numeric not null check (novos between 0 and 100 and novos=round(novos,2)),
  antigos numeric not null check (antigos between 0 and 100 and antigos=round(antigos,2)),
  ajustes jsonb not null default '{}',
  versao integer not null default 1,
  check (fim is null or fim>inicio)
);
create table promocoes.preferencias (
  produto uuid references public.catalogo_produtos(material_id) on delete cascade,
  campanha uuid references promocoes.campanhas(id) on delete cascade deferrable initially deferred,
  regra jsonb not null,
  primary key(produto,campanha)
);
create table promocoes.publicacoes (
  produto uuid primary key references public.catalogo_produtos(material_id) on delete cascade,
  primeira timestamptz not null default statement_timestamp()
);
insert into promocoes.publicacoes(produto)
select material_id from public.catalogo_produtos where status='publicado';

create function promocoes.publicar() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into promocoes.publicacoes(produto) values(new.material_id) on conflict do nothing;
  return new;
end $$;
create trigger promo_publicacao after insert or update of status on public.catalogo_produtos
for each row when (new.status='publicado') execute function promocoes.publicar();

-- A base em uso classifica os produtos pelo site. Instalações anteriores usam marca_materiais.
create function promocoes.marcas() returns table(produto uuid, marca text)
language plpgsql stable set search_path='' as $$
begin
  if to_regclass('public.site_classificacao_produtos') is not null then
    return query execute 'select produto_id, principal_id::text from public.site_classificacao_produtos';
  else
    return query select mm.material_id,m.slug::text from public.marca_materiais mm
      join public.marcas m on m.id=mm.marca_id where m.ativa;
  end if;
end $$;

create view promocoes.itens as
select p.material_id id, coalesce(nullif(p.titulo,''),m.nome) nome,m.codigo,b.marca,
       p.preco_centavos normal,p.promocional_centavos fixa,coalesce(p.promocional_centavos,p.preco_centavos) base,
       p.versao, pub.primeira
from public.catalogo_produtos p
join public.materiais m on m.id=p.material_id
join promocoes.marcas() b on b.produto=p.material_id
join promocoes.publicacoes pub on pub.produto=p.material_id
left join public.catalogo_categorias cat on cat.id=p.categoria_id
where p.status='publicado' and not coalesce(cat.marketplace,false);

-- A preferência começa junto com sua campanha. Um agendamento nunca altera a oferta atual.
create function promocoes.regra(i promocoes.itens, c promocoes.campanhas, alteracoes jsonb)
returns jsonb language sql stable set search_path='' as $$
  select case
    when alteracoes ? i.id::text then alteracoes->i.id::text
    when c.ajustes ? i.id::text then c.ajustes->i.id::text
    when anterior.valor->>'modo'='excluir' then anterior.valor
    when i.primeira>c.inicio and not(c.ajustes ? i.id::text) then '{"modo":"lancamento"}'::jsonb
    else coalesce(anterior.valor,'{"modo":"geral"}'::jsonb)
  end
  from (select (select p.regra from promocoes.preferencias p
    join promocoes.campanhas origem on origem.id=p.campanha
    where p.produto=i.id and origem.inicio<c.inicio and origem.id is distinct from c.id
      and i.marca=any(origem.marcas)
    order by origem.inicio desc limit 1) valor) anterior
$$;

create function promocoes.preco(base bigint, novos numeric, antigos numeric, regra jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select case when regra->>'modo' in ('geral','personalizar') then
    jsonb_build_object('base',base,'novos',n,'antigos',a,
      'valorNovos',round(base*(100-n)/100),'valorAntigos',round(base*(100-a)/100))
  end from (select
    case when regra->>'modo'='personalizar' then (regra->>'novos')::numeric else novos end n,
    case when regra->>'modo'='personalizar' then (regra->>'antigos')::numeric else antigos end a
  ) taxas
$$;

create function promocoes.revisao() returns text language sql stable set search_path='' as $$
 select md5(coalesce((select string_agg(to_jsonb(i)::text,'' order by id) from promocoes.itens i),'') ||
            coalesce((select string_agg(id::text||':'||versao::text,',' order by id) from promocoes.campanhas),''))
$$;

create function public.painel_promocoes() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(public.usuario_ativo(),false) then raise exception 'Acesso não autorizado'; end if;
  return jsonb_build_object('agora',statement_timestamp(),'revisao',promocoes.revisao(),
    'campanhas',coalesce((select jsonb_agg(to_jsonb(c)-'ajustes' order by inicio desc)
       from promocoes.campanhas c where not encerrada and (fim is null or fim>statement_timestamp())),'[]'),
    'produtos',coalesce((select jsonb_object_agg(id,marca) from promocoes.itens),'{}'));
end $$;

create function public.previa_promocao(p_dados jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c promocoes.campanhas;
begin
  if not coalesce(public.usuario_ativo(),false) then raise exception 'Acesso não autorizado'; end if;
  select * into c from promocoes.campanhas where id=(p_dados->>'id')::uuid;
  c.inicio:=coalesce((p_dados->>'inicio')::timestamptz,statement_timestamp());
  c.ajustes:=coalesce(c.ajustes,'{}');
  return jsonb_build_object('revisao',promocoes.revisao(),'itens',coalesce((
    select jsonb_agg(jsonb_build_object('id',i.id,'nome',i.nome,'codigo',i.codigo,'marca',i.marca,
      'normal',i.normal,'base',i.base,'regra',r.valor,
      'oferta',promocoes.preco(i.base,(p_dados->>'novos')::numeric,(p_dados->>'antigos')::numeric,r.valor))
      order by i.nome,i.id)
    from promocoes.itens i
    cross join lateral (select promocoes.regra(i,c,coalesce(p_dados->'alteracoes','{}')) valor) r
    where (p_dados->'marcas') ? i.marca
  ),'[]'));
end $$;

create function public.salvar_promocao(p_dados jsonb,p_revisao text,p_encerrar boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  c promocoes.campanhas;
  v_id uuid := (p_dados->>'id')::uuid;
  atual timestamptz;
  item record;
  regra jsonb;
  conflito text;
  taxa numeric;
begin
  if not coalesce(public.usuario_ativo(),false) then raise exception 'Acesso não autorizado'; end if;
  -- Serializa inclusive novas campanhas de duas marcas, sem depender de extensões.
  lock table promocoes.campanhas in share row exclusive mode;
  lock table public.catalogo_produtos in share mode;
  atual:=clock_timestamp();
  if p_revisao is distinct from promocoes.revisao() then
    raise exception 'O catálogo ou uma campanha mudou. Reabra a prévia e confira os preços.';
  end if;
  if v_id is not null then
    select * into c from promocoes.campanhas where id=v_id and not encerrada and (fim is null or fim>atual);
    if not found then raise exception 'Campanha encerrada ou indisponível.'; end if;
    if p_encerrar then
      if c.inicio>atual then
        delete from promocoes.preferencias where campanha=v_id;
      end if;
      update promocoes.campanhas set encerrada=true, fim=case when inicio<atual then atual else fim end,
        versao=versao+1 where id=v_id;
      return v_id;
    end if;
  end if;
  c.id:=coalesce(v_id,gen_random_uuid());
  c.nome:=btrim(p_dados->>'nome');
  c.marcas:=array(select distinct jsonb_array_elements_text(p_dados->'marcas'));
  c.novos:=(p_dados->>'novos')::numeric;
  c.antigos:=(p_dados->>'antigos')::numeric;
  if c.inicio is null or c.inicio>atual then
    c.inicio:=coalesce((p_dados->>'inicio')::timestamptz,atual);
    if c.inicio<atual then raise exception 'Escolha um início futuro ou ative agora.'; end if;
  end if;
  c.fim:=(p_dados->>'fim')::timestamptz;
  if c.fim is not null and c.fim<=greatest(atual,c.inicio) then
    raise exception 'O fim deve ser posterior ao início e ao horário atual.';
  end if;
  if not isfinite(c.inicio) or (c.fim is not null and not isfinite(c.fim)) then raise exception 'Horário inválido.'; end if;
  select nome into conflito from promocoes.campanhas
    where id<>c.id and not encerrada and marcas && c.marcas
    and tstzrange(inicio,fim,'[)') && tstzrange(c.inicio,c.fim,'[)') limit 1;
  if found then raise exception 'Conflito de marca e período com a campanha “%”. Ajuste as datas ou marcas.',conflito; end if;
  c.ajustes:=coalesce(c.ajustes,'{}');
  for item in select * from jsonb_each(coalesce(p_dados->'alteracoes','{}')) loop
    regra:=item.value;
    if not exists(select from promocoes.itens where id::text=item.key and marca=any(c.marcas)) then
      raise exception 'Produto fora da campanha. Revise as marcas.';
    end if;
    if regra->>'modo'='personalizar' then
      foreach taxa in array array[(regra->>'novos')::numeric,(regra->>'antigos')::numeric] loop
        if taxa is null or taxa not between 0 and 100 or taxa<>round(taxa,2) then raise exception 'Percentual inválido.'; end if;
      end loop;
      regra:=jsonb_build_object('modo','personalizar','novos',(regra->>'novos')::numeric,
        'antigos',(regra->>'antigos')::numeric,'permanente',coalesce((regra->>'permanente')::boolean,false));
    elsif regra->>'modo' in ('geral','excluir') then
      regra:=jsonb_build_object('modo',regra->>'modo');
    else raise exception 'Regra inválida.'; end if;

    c.ajustes:=c.ajustes||jsonb_build_object(item.key,regra);
    insert into promocoes.preferencias(produto,campanha,regra)
      values(item.key::uuid,c.id,case when regra->>'modo'='personalizar' and regra->>'permanente'='false'
        then '{"modo":"geral"}'::jsonb else regra end)
      on conflict(produto,campanha) do update set regra=excluded.regra;
  end loop;
  insert into promocoes.campanhas(id,nome,marcas,inicio,fim,novos,antigos,ajustes)
  values(c.id,c.nome,c.marcas,c.inicio,c.fim,c.novos,c.antigos,c.ajustes)
  on conflict(id) do update set nome=excluded.nome,marcas=excluded.marcas,inicio=excluded.inicio,
    fim=excluded.fim,novos=excluded.novos,antigos=excluded.antigos,ajustes=excluded.ajustes,
    versao=promocoes.campanhas.versao+1;
  return c.id;
end $$;

-- Reutiliza as consultas de visibilidade do catálogo instalado, inclusive os slugs antigos.
-- Quando há filtro ou ordenação por preço, resolve o conjunto antes de paginar.
create function public.vitrine_promocoes(
  p_marca text default null,p_busca text default '',p_categoria uuid default null,
  p_ordem text default 'novos',p_offset integer default 0,p_slug text default null,
  p_antigos boolean default false,p_min bigint default null,p_max bigint default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  por_preco boolean:=p_ordem in ('preco_asc','preco_desc') or p_min is not null or p_max is not null;
  posicao integer:=case when por_preco then 0 else greatest(0,p_offset) end;
  pagina jsonb;
  itens jsonb:='[]';
  total integer;
  proxima timestamptz;
begin
  loop
    if p_marca is null then
      pagina:=public.catalogo_publico(p_busca,p_categoria,p_ordem,posicao,p_slug);
    elsif to_regprocedure('public.site_catalogo_publico(text,text,uuid,text,integer,text)') is not null then
      pagina:=public.site_catalogo_publico(p_marca,p_busca,p_categoria,p_ordem,posicao,p_slug);
    else
      pagina:=public.catalogo_publico_marca(p_marca,p_busca,p_categoria,p_ordem,posicao,p_slug);
    end if;
    total:=(pagina->>'total')::int;
    itens:=itens||(pagina->'produtos');
    posicao:=posicao+jsonb_array_length(pagina->'produtos');
    exit when not por_preco or posicao>=total or jsonb_array_length(pagina->'produtos')=0;
  end loop;
  select min(case when inicio>statement_timestamp() then inicio else fim end) into proxima
    from promocoes.campanhas where not encerrada and (fim is null or fim>statement_timestamp());
  return (
    with ofertas as materialized (
      select i.id,promocoes.preco(i.base,c.novos,c.antigos,promocoes.regra(i,c,'{}')) oferta
      from promocoes.itens i join promocoes.campanhas c on i.marca=any(c.marcas)
      where not c.encerrada and c.inicio<=statement_timestamp() and (c.fim is null or statement_timestamp()<c.fim)
    ), precos as (
      select produto||jsonb_build_object('oferta',o.oferta) dado,ord,
        coalesce((o.oferta->>(case when p_antigos then 'valorAntigos' else 'valorNovos' end))::bigint,
          (produto->>'promocional_centavos')::bigint,(produto->>'preco_centavos')::bigint) valor
      from jsonb_array_elements(itens) with ordinality as e(produto,ord)
      left join ofertas o on o.id=(produto->>'id')::uuid and not (produto->>'marketplace')::boolean
    ), filtrados as (
      select * from precos where (p_min is null and p_max is null) or (
        not (dado->>'marketplace')::boolean and valor is not null
        and (p_min is null or valor>=p_min) and (p_max is null or valor<=p_max))
    ), lista as (
      select * from filtrados
      order by case when p_ordem='preco_asc' then valor end asc nulls last,
        case when p_ordem='preco_desc' then valor end desc nulls last,ord
      limit 24 offset case when por_preco then greatest(0,p_offset) else 0 end
    )
    select jsonb_build_object('total',case when por_preco then (select count(*) from filtrados) else total end,
       'categorias',pagina->'categorias','proxima',proxima,
       'produtos',coalesce((select jsonb_agg(dado) from lista),'[]'))
  );
end $$;

revoke all on function public.painel_promocoes(), public.previa_promocao(jsonb),
  public.salvar_promocao(jsonb,text,boolean) from public,anon;
grant execute on function public.painel_promocoes(), public.previa_promocao(jsonb),
  public.salvar_promocao(jsonb,text,boolean) to authenticated;
revoke all on function public.vitrine_promocoes(text,text,uuid,text,integer,text,boolean,bigint,bigint) from public;
grant execute on function public.vitrine_promocoes(text,text,uuid,text,integer,text,boolean,bigint,bigint) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
