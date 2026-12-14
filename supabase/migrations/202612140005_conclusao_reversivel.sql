begin;

alter table public.pedido_itens add column quantidade_produzida numeric(14,3) not null default 0
  check (quantidade_produzida between 0 and quantidade and (concluido or quantidade_produzida=0));

-- Recuperar apenas entradas comprovadas da versão anterior, sem movimentar saldos.
update public.pedido_itens i set quantidade_produzida=m.quantidade
from public.consignacao_movimentos m, public.pedidos p
where i.pedido_id=p.id and p.status<>'entregue' and i.concluido
  and m.tipo='producao_pedido' and m.local_id=i.local_estoque_id and m.material_id=i.material_id
  and m.observacoes=format('Pedido %s · Item %s',i.pedido_id,i.id)
  and m.quantidade between 0 and i.quantidade;

alter table public.consignacao_movimentos drop constraint consignacao_movimentos_tipo_check;
alter table public.consignacao_movimentos add constraint consignacao_movimentos_tipo_check
  check (tipo in ('entrada','venda','retirada','ajuste','saldo_inicial','devolucao','producao_pedido','estorno_producao'));

-- Evitar mudanças diretas que deixem a marcação e a movimentação divergentes.
create function public.proteger_conclusao_item() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.concluido then raise exception 'Conclua o item em Detalhes do pedido'; end if;
  elsif tg_op='DELETE' then
    if old.concluido and old.quantidade_produzida>0 then
      raise exception 'Desmarque os itens produzidos em Detalhes do pedido antes de excluir';
    end if;
    return old;
  elsif (new.concluido,new.quantidade_produzida) is distinct from (old.concluido,old.quantidade_produzida) then
    if current_setting('app.conclusao_item',true) is distinct from old.id::text then
      raise exception 'Altere a conclusão em Detalhes do pedido';
    end if;
  elsif old.concluido and ((new.id,new.pedido_id,new.material_id,new.quantidade) is distinct from
      (old.id,old.pedido_id,old.material_id,old.quantidade)
      or (old.local_estoque_id is not null and new.local_estoque_id is distinct from old.local_estoque_id)) then
    raise exception 'Desmarque o item em Detalhes do pedido antes de alterar o produto, quantidade ou estoque';
  end if;
  return new;
end;
$$;
revoke all on function public.proteger_conclusao_item() from public,anon,authenticated;
create trigger proteger_conclusao_item before insert or update or delete on public.pedido_itens
  for each row execute function public.proteger_conclusao_item();

drop function public.concluir_item_pedido(uuid,boolean,uuid);
create function public.concluir_item_pedido(p_item_id uuid, p_concluido boolean, p_local_id uuid default null,
  p_previa boolean default false, p_quantidade_prevista numeric default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_pedido public.pedidos%rowtype;
  v_item public.pedido_itens%rowtype;
  v_local uuid;
  v_nome text;
  v_principais uuid[];
  v_positivos uuid[];
  v_suficientes uuid[];
  v_outras_linhas numeric;
  v_saldo numeric;
  v_movimento numeric;
  v_resultado jsonb;
  v_tipo text := coalesce(current_setting('app.consignacao_tipo',true),'');
  v_nota text := coalesce(current_setting('app.consignacao_nota',true),'');
begin
  if not public.usuario_ativo() then raise exception 'Acesso não autorizado'; end if;
  if p_concluido is null then raise exception 'Informe a situação do item'; end if;

  -- A entrega e a edição também bloqueiam o pedido antes de alterar seus itens.
  select p.* into v_pedido from public.pedidos p
    join public.pedido_itens i on i.pedido_id=p.id where i.id=p_item_id for update of p;
  if not found then raise exception 'Item do pedido não encontrado'; end if;
  if v_pedido.status='entregue' then raise exception 'O pedido já foi entregue'; end if;
  select * into v_item from public.pedido_itens
    where id=p_item_id and pedido_id=v_pedido.id for update;
  if not found then raise exception 'Item alterado. Atualize o pedido.'; end if;
  if v_item.concluido=p_concluido then
    return jsonb_build_object('sem_alteracao',true,'quantidade_adicionada',0);
  end if;
  perform 1 from public.materiais where id=v_item.material_id for update;
  v_local := coalesce(v_item.local_estoque_id,v_pedido.local_estoque_id);
  if not p_concluido and v_item.quantidade_produzida=0 then
    -- Marcações antigas ou atendidas pelo saldo existente não geram uma saída.
    select nome into v_nome from public.locais_estoque where id=v_local;
    v_movimento := 0;
  else
    if v_local is null then
      if p_local_id is not null then
        v_local := p_local_id;
      else
        -- Cada unidade cobre uma única linha concluída do produto neste pedido.
        with saldos as (
          select l.id, coalesce(e.quantidade,0) - coalesce((
            select sum(i.quantidade) from public.pedido_itens i
            where i.pedido_id=v_pedido.id and i.concluido and i.material_id=v_item.material_id
              and i.local_estoque_id=l.id
          ),0) as livre
          from public.locais_estoque l
          left join public.estoque_por_local e on e.local_id=l.id and e.material_id=v_item.material_id
          where l.ativo and l.tipo='principal'
        )
        select array_agg(id), array_agg(id) filter (where livre>0),
          array_agg(id) filter (where livre>=v_item.quantidade)
        into v_principais,v_positivos,v_suficientes from saldos;
        if v_principais is null then raise exception 'Defina um estoque de saída ativo para o pedido'; end if;
        v_local := case
          when cardinality(v_principais)=1 then v_principais[1]
          when cardinality(v_suficientes)=1 then v_suficientes[1]
          when cardinality(v_positivos)=1 then v_positivos[1]
        end;
        if v_local is null then return jsonb_build_object('escolher_local',true); end if;
      end if;
    elsif p_local_id is not null and p_local_id<>v_local then
      raise exception 'O estoque de saída mudou. Atualize o pedido.';
    end if;

    select nome into v_nome from public.locais_estoque where id=v_local and ativo
      and (tipo='principal' or id=coalesce(v_item.local_estoque_id,v_pedido.local_estoque_id))
      for share;
    if not found then raise exception 'Estoque de saída inválido ou inativo'; end if;

    select quantidade into v_saldo from public.estoque_por_local
      where local_id=v_local and material_id=v_item.material_id for update;
    if p_concluido then
      select coalesce(sum(i.quantidade),0) into v_outras_linhas from public.pedido_itens i
        where i.pedido_id=v_pedido.id and i.material_id=v_item.material_id and i.concluido
          and coalesce(i.local_estoque_id,v_pedido.local_estoque_id)=v_local;
      v_movimento := greatest(0,v_item.quantidade - greatest(0,coalesce(v_saldo,0)-v_outras_linhas));
    else
      v_movimento := -v_item.quantidade_produzida;
      if coalesce(v_saldo,0) < -v_movimento then
        raise exception 'Saldo insuficiente em % para retirar % un. O item continua concluído.',v_nome,trim_scale(-v_movimento);
      end if;
    end if;
  end if;

  v_resultado := jsonb_build_object('local_id',v_local,'local_nome',v_nome,
    'quantidade_adicionada',greatest(0,v_movimento),'quantidade_retirada',greatest(0,-v_movimento));
  if p_previa then return v_resultado; end if;
  if p_quantidade_prevista is not null and (abs(v_movimento)<>p_quantidade_prevista or p_local_id is distinct from v_local) then
    raise exception 'O saldo ou o estoque mudou. Confira e confirme o item novamente.';
  end if;

  if v_movimento<>0 then
    perform set_config('app.consignacao_tipo',case when p_concluido then 'producao_pedido' else 'estorno_producao' end,true);
    perform set_config('app.consignacao_nota',format('Pedido %s · Item %s',v_pedido.id,p_item_id),true);
    if p_concluido then
      insert into public.estoque_por_local as e (material_id,local_id,quantidade)
        values(v_item.material_id,v_local,v_movimento)
        on conflict (material_id,local_id) do update
          set quantidade=e.quantidade+excluded.quantidade, updated_at=now();
    else
      update public.estoque_por_local set quantidade=quantidade+v_movimento, updated_at=now()
        where material_id=v_item.material_id and local_id=v_local and quantidade >= -v_movimento;
      if not found then raise exception 'Saldo insuficiente para desfazer a produção'; end if;
    end if;
    perform set_config('app.consignacao_tipo',v_tipo,true);
    perform set_config('app.consignacao_nota',v_nota,true);
  end if;
  perform set_config('app.conclusao_item',p_item_id::text,true);
  update public.pedido_itens set concluido=p_concluido, quantidade_produzida=greatest(0,v_movimento),
    local_estoque_id=case when p_concluido then v_local else local_estoque_id end where id=p_item_id;
  perform set_config('app.conclusao_item','',true);
  return v_resultado;
end;
$$;

revoke all on function public.concluir_item_pedido(uuid,boolean,uuid,boolean,numeric) from public,anon;
grant execute on function public.concluir_item_pedido(uuid,boolean,uuid,boolean,numeric) to authenticated;

create or replace function public.salvar_pedido(p_pedido_id uuid, p_pedido jsonb, p_itens jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_origem text := p_pedido->>'origem_venda';
  v_local uuid := nullif(p_pedido->>'local_venda_id','')::uuid;
  v_status public.status_pedido;
  v_subtotal numeric;
  v_desconto numeric := coalesce((p_pedido ->> 'desconto')::numeric, 0);
begin
  if not public.usuario_ativo() then raise exception 'Acesso não autorizado'; end if;
  if p_pedido_id is not null then
    perform 1 from public.pedidos where id=p_pedido_id for update;
    if not (p_pedido ? 'origem_venda') then
      select origem_venda,local_venda_id into v_origem,v_local from public.pedidos where id=p_pedido_id;
      if v_origem='local' then raise exception 'Atualize a tela para editar este pedido por Local'; end if;
    end if;
  end if;
  if v_origem='local' then
    if not exists(select 1 from public.locais_estoque where id=v_local and ativo) then
      raise exception 'Selecione um Local de venda ativo';
    end if;
  elsif nullif(trim(p_pedido ->> 'cliente'), '') is null then raise exception 'Informe o cliente'; end if;
  if coalesce(jsonb_typeof(p_itens), '') <> 'array' or coalesce(jsonb_array_length(p_itens), 0) = 0 then raise exception 'Adicione pelo menos um produto'; end if;
  if exists (select 1 from jsonb_to_recordset(p_itens) as i(material_id uuid, quantidade numeric, preco_unitario numeric, local_estoque_id uuid, caixa text)
    where i.material_id is null or i.quantidade is null or i.quantidade <= 0 or i.preco_unitario is null or i.preco_unitario < 0
       or (i.caixa is not null and i.caixa not in ('Rava','Rivoxel','Bonecos'))
       or (i.local_estoque_id is not null and not exists(select 1 from public.locais_estoque l where l.id=i.local_estoque_id and l.ativo))) then
    raise exception 'Há itens inválidos ou com estoque inativo no pedido';
  end if;
  select sum(i.quantidade * i.preco_unitario) into v_subtotal from jsonb_to_recordset(p_itens) as i(quantidade numeric, preco_unitario numeric);
  if v_desconto < 0 or v_desconto > v_subtotal then raise exception 'O desconto deve ficar entre zero e o subtotal'; end if;
  if p_pedido ? 'links' and jsonb_typeof(p_pedido->'links') <> 'array' then
    raise exception 'Links inválidos';
  end if;
  if p_pedido ? 'links_cores' and jsonb_typeof(p_pedido->'links_cores') <> 'array' then
    raise exception 'Cores inválidas';
  end if;
  perform set_config('app.pedido_cores_explicitas', case when p_pedido ? 'links_cores' then 'true' else 'false' end, true);
  if p_pedido_id is null then
    insert into public.pedidos (origem_venda,local_venda_id,cliente,local_estoque_id,vendedor_id,previsao_entrega,desconto,observacao,valor_total,links,links_cores)
    values (v_origem,v_local,coalesce(trim(p_pedido->>'cliente'),''),nullif(p_pedido->>'local_estoque_id','')::uuid,nullif(p_pedido->>'vendedor_id','')::uuid,
      nullif(p_pedido->>'previsao_entrega','')::date,v_desconto,nullif(trim(p_pedido->>'observacao'),''),v_subtotal-v_desconto,
      array(select jsonb_array_elements_text(coalesce(p_pedido->'links','[]'::jsonb))),
      array(select jsonb_array_elements_text(coalesce(p_pedido->'links_cores','[]'::jsonb))))
    returning id into v_id;
  else
    select status into v_status from public.pedidos where id=p_pedido_id for update;
    if not found then raise exception 'Pedido não encontrado'; end if;
    if v_status='entregue' then raise exception 'Pedidos entregues não podem ser editados'; end if;
    update public.pedidos set origem_venda=v_origem,local_venda_id=v_local,cliente=coalesce(trim(p_pedido->>'cliente'),''),local_estoque_id=nullif(p_pedido->>'local_estoque_id','')::uuid,
      vendedor_id=nullif(p_pedido->>'vendedor_id','')::uuid,previsao_entrega=nullif(p_pedido->>'previsao_entrega','')::date,
      desconto=v_desconto,observacao=nullif(trim(p_pedido->>'observacao'),''),valor_total=v_subtotal-v_desconto,
      links=case when p_pedido ? 'links' then array(select jsonb_array_elements_text(p_pedido->'links')) else links end,
      links_cores=case when p_pedido ? 'links_cores' then array(select jsonb_array_elements_text(p_pedido->'links_cores')) else links_cores end where id=p_pedido_id;
    -- Uma edição de preço, comissão ou dados gerais mantém a entrada vinculada ao item.
    if exists (
      select 1 from public.pedido_itens i where i.pedido_id=p_pedido_id and i.concluido and
        (select count(*) from jsonb_array_elements(p_itens) x where x->>'id'=i.id::text)<>1
    ) then raise exception 'Desmarque o item em Detalhes do pedido antes de removê-lo'; end if;
    delete from public.pedido_itens where pedido_id=p_pedido_id and not concluido;
    update public.pedido_itens i set
      material_id=x.material_id, quantidade=x.quantidade, local_estoque_id=x.local_estoque_id,
      subtitulo=nullif(trim(x.subtitulo),''), preco_unitario=x.preco_unitario, caixa=nullif(x.caixa,''),
      comissao_centavos=case when v_origem='local' then x.comissao_centavos end
    from jsonb_to_recordset(p_itens) as x(id uuid,material_id uuid,quantidade numeric,local_estoque_id uuid,
      subtitulo text,preco_unitario numeric,caixa text,comissao_centavos bigint)
    where i.pedido_id=p_pedido_id and i.concluido and i.id=x.id;
    v_id := p_pedido_id;
  end if;
  insert into public.pedido_itens (pedido_id,comissao_centavos,material_id,subtitulo,quantidade,preco_unitario,local_estoque_id,caixa)
  select v_id,case when v_origem='local' then
    case when item ? 'comissao_centavos' then (item->>'comissao_centavos')::bigint
         else (select repasse_centavos from public.consignacao_produtos where local_id=v_local and material_id=i.material_id) end
    end,i.material_id,nullif(trim(i.subtitulo),''),i.quantidade,i.preco_unitario,i.local_estoque_id,nullif(i.caixa,'')
  from jsonb_array_elements(p_itens) as itens(item)
  cross join lateral jsonb_to_record(item) as i(material_id uuid,subtitulo text,quantidade numeric,preco_unitario numeric,local_estoque_id uuid,caixa text)
  where not exists (select 1 from public.pedido_itens existing
    where existing.pedido_id=v_id and existing.concluido and existing.id::text=item->>'id');
  if v_origem='local' and v_subtotal-v_desconto <= coalesce((select sum(valor) from public.pedido_pagamentos where pedido_id=v_id and estornado_em is null),0)
     and exists(select 1 from public.pedido_itens where pedido_id=v_id and comissao_centavos is null) then
    raise exception 'Defina a comissão de cada item antes de quitar';
  end if;
  return v_id;
end;
$$;

create or replace function public.alterar_status_pedido(p_pedido_id uuid, p_status public.status_pedido)
returns void language plpgsql set search_path = '' as $$
declare
  v_pedido public.pedidos%rowtype;
  v_candidatos uuid[];
  v_disponivel numeric;
  v_item record;
  v_caixa_padrao text := nullif(current_setting('app.caixa_venda',true),'');
  v_nome text;
  v_local_nome text;
begin
  perform set_config('app.consignacao_tipo','venda',true);
  if not public.usuario_ativo() then raise exception 'Acesso não autorizado'; end if;
  if p_status is null then raise exception 'Informe um status válido'; end if;
  select * into v_pedido from public.pedidos where id=p_pedido_id for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if v_pedido.status='entregue' then raise exception 'O pedido já foi entregue e não pode mudar de status'; end if;
  if p_status<>'entregue' then update public.pedidos set status=p_status where id=p_pedido_id; return; end if;
  if not exists(select 1 from public.pedido_itens where pedido_id=p_pedido_id) then raise exception 'O pedido não possui itens'; end if;
  if exists (select 1 from public.pedido_itens where pedido_id=p_pedido_id and not concluido) then
    raise exception 'Marque todos os itens como Concluído em Detalhes do pedido antes de entregar.';
  end if;
  -- Trava em ordem estável antes de consultar saldos e resolver as origens.
  perform 1 from public.materiais m
    where m.id in (select material_id from public.pedido_itens where pedido_id=p_pedido_id)
    order by m.id for update;

  -- A origem explícita do item ou do pedido sempre tem prioridade. A escolha
  -- automática nunca usa consignação nem divide um item entre estoques.
  if v_pedido.local_estoque_id is null then
    for v_item in
      select material_id, sum(quantidade) as quantidade
      from public.pedido_itens
      where pedido_id=p_pedido_id and local_estoque_id is null
      group by material_id order by material_id
    loop
      select array_agg(l.id) into v_candidatos
      from public.locais_estoque l
      join public.estoque_por_local e on e.local_id=l.id and e.material_id=v_item.material_id
      where l.ativo and l.tipo='principal'
        and e.quantidade >= v_item.quantidade + coalesce((
          select sum(i.quantidade) from public.pedido_itens i
          where i.pedido_id=p_pedido_id and i.material_id=v_item.material_id and i.local_estoque_id=l.id
        ),0);
      if coalesce(cardinality(v_candidatos),0) <> 1 then
        select nome into v_nome from public.materiais where id=v_item.material_id;
        if v_candidatos is null then
          raise exception 'Estoque insuficiente para % nos estoques principais. Confira a quantidade e o local de saída do item.',v_nome;
        end if;
        raise exception 'Há saldo para % em mais de um estoque principal. Edite o pedido e escolha o estoque de saída do item.',v_nome;
      end if;
      -- Guardar a origem efetiva no item. Se a entrega falhar, a transação
      -- também desfaz esta escolha.
      update public.pedido_itens set local_estoque_id=v_candidatos[1]
        where pedido_id=p_pedido_id and material_id=v_item.material_id and local_estoque_id is null;
    end loop;
  end if;
  if exists(select 1 from public.pedido_itens i where i.pedido_id=p_pedido_id and coalesce(i.caixa,v_caixa_padrao) not in ('Rava','Rivoxel','Bonecos')) then raise exception 'Selecione o caixa da venda'; end if;
  for v_item in select i.material_id,coalesce(i.local_estoque_id,v_pedido.local_estoque_id) local_id,sum(i.quantidade) quantidade
    from public.pedido_itens i where i.pedido_id=p_pedido_id group by i.material_id,coalesce(i.local_estoque_id,v_pedido.local_estoque_id)
    order by i.material_id,local_id
  loop
    update public.estoque_por_local set quantidade=quantidade-v_item.quantidade,updated_at=now()
      where material_id=v_item.material_id and local_id=v_item.local_id and quantidade>=v_item.quantidade;
    if not found then
      select nome into v_nome from public.materiais where id=v_item.material_id;
      select nome into v_local_nome from public.locais_estoque where id=v_item.local_id;
      select quantidade into v_disponivel from public.estoque_por_local
        where material_id=v_item.material_id and local_id=v_item.local_id;
      raise exception 'Estoque insuficiente para % no local %. Necessário %, disponível %.',v_nome,v_local_nome,trim_scale(v_item.quantidade),trim_scale(coalesce(v_disponivel,0));
    end if;
  end loop;
  for v_item in select * from public.pedido_itens where pedido_id=p_pedido_id order by id loop
    perform set_config('app.caixa_venda',coalesce(v_item.caixa,v_caixa_padrao,''),true);
    insert into public.vendas(material_id,pedido_id,pedido_item_id,vendedor_id,local_estoque_id,quantidade,preco_unitario,data)
    values(v_item.material_id,p_pedido_id,v_item.id,v_pedido.vendedor_id,coalesce(v_item.local_estoque_id,v_pedido.local_estoque_id),v_item.quantidade,v_item.preco_unitario,current_date);
  end loop;
  perform set_config('app.caixa_venda',coalesce(v_caixa_padrao,''),true);
  perform set_config('app.finalizando_pedido','true',true);
  update public.pedidos set status='entregue' where id=p_pedido_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
