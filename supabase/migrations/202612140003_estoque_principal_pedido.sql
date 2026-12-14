begin;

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
commit;
