begin;

alter table public.consignacao_movimentos drop constraint consignacao_movimentos_tipo_check;
alter table public.consignacao_movimentos add constraint consignacao_movimentos_tipo_check
  check (tipo in ('entrada','venda','retirada','ajuste','saldo_inicial','devolucao','producao_pedido'));

create function public.concluir_item_pedido(p_item_id uuid, p_concluido boolean, p_local_id uuid default null)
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
  v_falta numeric;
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
  if not p_concluido then
    -- Desmarcar a tarefa não retira peças físicas do estoque.
    update public.pedido_itens set concluido=false where id=p_item_id;
    return jsonb_build_object('quantidade_adicionada',0);
  end if;

  perform 1 from public.materiais where id=v_item.material_id for update;
  v_local := coalesce(v_item.local_estoque_id,v_pedido.local_estoque_id);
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

  select coalesce(sum(i.quantidade),0) into v_outras_linhas from public.pedido_itens i
    where i.pedido_id=v_pedido.id and i.material_id=v_item.material_id and i.concluido
      and coalesce(i.local_estoque_id,v_pedido.local_estoque_id)=v_local;
  select quantidade into v_saldo from public.estoque_por_local
    where local_id=v_local and material_id=v_item.material_id for update;
  v_falta := greatest(0,v_item.quantidade - greatest(0,coalesce(v_saldo,0)-v_outras_linhas));

  if v_falta>0 then
    perform set_config('app.consignacao_tipo','producao_pedido',true);
    perform set_config('app.consignacao_nota',format('Pedido %s · Item %s',v_pedido.id,p_item_id),true);
    insert into public.estoque_por_local as e (material_id,local_id,quantidade)
      values(v_item.material_id,v_local,v_falta)
      on conflict (material_id,local_id) do update
        set quantidade=e.quantidade+excluded.quantidade, updated_at=now();
    perform set_config('app.consignacao_tipo',v_tipo,true);
    perform set_config('app.consignacao_nota',v_nota,true);
  end if;
  update public.pedido_itens set concluido=true, local_estoque_id=v_local where id=p_item_id;
  return jsonb_build_object('quantidade_adicionada',v_falta,'local_nome',v_nome);
end;
$$;

revoke all on function public.concluir_item_pedido(uuid,boolean,uuid) from public,anon;
grant execute on function public.concluir_item_pedido(uuid,boolean,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
