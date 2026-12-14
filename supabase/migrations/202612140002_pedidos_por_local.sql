begin;

-- NULL preserva a regra usada pelos pedidos anteriores à implantação.
alter table public.pedidos
  add column origem_venda text check (origem_venda in ('direta','local')),
  add column local_venda_id uuid references public.locais_estoque(id),
  add constraint pedido_origem_valida check (
    (origem_venda is not distinct from 'local') = (local_venda_id is not null)
    and (origem_venda is distinct from 'direta' or btrim(cliente) <> '')
  );
alter table public.pedido_itens add column comissao_centavos bigint
  check (comissao_centavos between 0 and 1000000000);

-- valor continua sendo a parcela quitada. Só o líquido entra no extrato.
alter table public.pedido_pagamentos
  add column modalidade text check (modalidade in ('cliente','integral','retencao')),
  add column retido_centavos bigint not null default 0 check (retido_centavos between 0 and valor*100);
alter table public.consignacao_vendas
  add column pedido_local_id uuid references public.pedidos(id),
  add column retencao_id uuid references public.pedido_pagamentos(id),
  add column venda_direta boolean not null default false,
  add column correcao jsonb;
create index consignacao_por_pedido on public.consignacao_vendas(pedido_local_id) where pedido_local_id is not null;
create index pedidos_por_local_venda on public.pedidos(local_venda_id) where local_venda_id is not null;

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
    delete from public.pedido_itens where pedido_id=p_pedido_id;
    v_id := p_pedido_id;
  end if;
  insert into public.pedido_itens (pedido_id,comissao_centavos,material_id,subtitulo,quantidade,preco_unitario,local_estoque_id,caixa)
  select v_id,case when v_origem='local' then
    case when item ? 'comissao_centavos' then (item->>'comissao_centavos')::bigint
         else (select repasse_centavos from public.consignacao_produtos where local_id=v_local and material_id=i.material_id) end
    end,i.material_id,nullif(trim(i.subtitulo),''),i.quantidade,i.preco_unitario,i.local_estoque_id,nullif(i.caixa,'')
  from jsonb_array_elements(p_itens) as itens(item)
  cross join lateral jsonb_to_record(item) as i(material_id uuid,subtitulo text,quantidade numeric,preco_unitario numeric,local_estoque_id uuid,caixa text);
  if v_origem='local' and v_subtotal-v_desconto <= coalesce((select sum(valor) from public.pedido_pagamentos where pedido_id=v_id and estornado_em is null),0)
     and exists(select 1 from public.pedido_itens where pedido_id=v_id and comissao_centavos is null) then
    raise exception 'Defina a comissão de cada item antes de quitar';
  end if;
  return v_id;
end;
$$;


-- A venda continua a apontar para o estoque físico. O extrato usa o Local comercial.
create or replace function public.capturar_repasse_venda() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  v_repasse bigint;
  v_origem text;
  v_local uuid;
begin
  select origem_venda,local_venda_id into v_origem,v_local from public.pedidos where id=new.pedido_id;
  if v_origem='local' then
    select comissao_centavos into v_repasse from public.pedido_itens where id=new.pedido_item_id;
  elsif v_origem='direta' then
    v_repasse := 0;
  else
    select repasse_centavos into v_repasse from public.consignacao_produtos
      where local_id=new.local_estoque_id and material_id=new.material_id;
  end if;
  insert into public.consignacao_vendas(id,local_id,material_id,quantidade,preco_unitario_centavos,
    total_centavos,repasse_unitario_centavos,repasse_total_centavos,data,acordo_registrado,created_at,
    pedido_local_id,venda_direta)
  values(new.id,coalesce(v_local,new.local_estoque_id),new.material_id,new.quantidade,round(new.preco_unitario*100),
    round(new.preco_unitario*new.quantidade*100),coalesce(v_repasse,0),round(coalesce(v_repasse,0)*new.quantidade),
    new.data,v_repasse is not null,new.created_at,case when v_origem='local' then new.pedido_id end,
    v_origem is not distinct from 'direta');
  return null;
end; $$;

-- Calcular a disponibilidade a partir dos pagamentos ativos, inclusive após estornos.
create view public.repasses_locais with (security_invoker=true) as
select c.id,c.local_id,c.material_id,c.quantidade,c.preco_unitario_centavos,
  -- Distribuir o desconto proporcionalmente, com arredondamento acumulado
  -- para que a soma em centavos coincida com o total do pedido.
  case when p.desconto>0 and parcelas.bruto>0 then
    (round(100*p.valor_total*parcelas.acumulado/parcelas.bruto)
      -round(100*p.valor_total*(parcelas.acumulado-c.total_centavos)/parcelas.bruto))::bigint
    else c.total_centavos end as total_centavos,
  c.repasse_unitario_centavos,c.repasse_total_centavos,c.data,c.acordo_registrado,c.pagamento_id,
  c.created_at,c.devolvida_em,c.pedido_local_id,c.retencao_id,c.venda_direta,c.correcao,p.cliente,
  coalesce(p.status='entregue' and coalesce(r.quitado,0)>=p.valor_total,false) as quitado,
  (c.retencao_id is not null and ret.estornado_em is null) as retido
from public.consignacao_vendas c
left join public.pedidos p on p.id=c.pedido_local_id
left join lateral (
  select sum(s.total_centavos) as bruto,sum(s.total_centavos) filter(where s.id<=c.id) as acumulado
  from public.consignacao_vendas s where s.pedido_local_id=p.id and p.desconto>0
) parcelas on true
left join public.pedido_pagamentos ret on ret.id=c.retencao_id
left join lateral (
  select sum(valor) quitado
  from public.pedido_pagamentos where pedido_id=p.id and estornado_em is null
) r on true
where not c.venda_direta;
revoke all on public.repasses_locais from public, anon, authenticated;
grant select on public.repasses_locais to authenticated;

-- A correção de preço de uma venda entregue não pode liquidar um pedido
-- com comissão indefinida, nem desfazer um acerto que já foi descontado.
create function public.validar_valor_pedido_local() returns trigger
language plpgsql set search_path='' as $$
declare recebido numeric; retido boolean;
begin
  if old.status='entregue' and old.origem_venda='local' and new.valor_total<>old.valor_total then
    select coalesce(sum(valor),0),bool_or(retido_centavos>0) into recebido,retido
      from public.pedido_pagamentos where pedido_id=old.id and estornado_em is null;
    if retido then raise exception 'Estorne o recebimento com comissão descontada antes de corrigir'; end if;
    if new.valor_total=recebido and exists(select 1 from public.pedido_itens
      where pedido_id=old.id and comissao_centavos is null) then
      raise exception 'Defina as comissões antes de quitar por correção do valor';
    end if;
  end if;
  return new;
end; $$;
create trigger validar_valor_pedido_local before update of valor_total on public.pedidos
  for each row execute function public.validar_valor_pedido_local();

-- Um lote obsoleto também precisa passar pela validação no servidor.
create or replace function public.bloquear_repasse_devolvido() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.pagamento_id is not null and new.pagamento_id is distinct from old.pagamento_id then
    if new.devolvida_em is not null then raise exception 'Venda devolvida não pode receber pagamento de repasse.'; end if;
    if new.pedido_local_id is not null and not exists(
      select 1 from public.repasses_locais where id=new.id and quitado and not retido and acordo_registrado
    ) then raise exception 'Repasse indisponível. Confira entrega, quitação e comissão descontada.'; end if;
  end if;
  return new;
end; $$;

create or replace function public.financeiro_operar(p_acao text,p_dados jsonb,p_requisicao uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_id uuid:=gen_random_uuid(); v_mov uuid; v_data date:=(p_dados->>'data')::date; v_valor bigint:=(p_dados->>'valor_centavos')::bigint;
 v_caixa text:=p_dados->>'caixa'; v_socio uuid:=(p_dados->>'socio_id')::uuid; v_desc text:=nullif(btrim(p_dados->>'descricao'),'');
 v_pedido public.pedidos; v_retido bigint:=0; v_saldo bigint; v_comissao bigint;
 v_modalidade text:=p_dados->>'modalidade';
 v_rateio jsonb; v_caixa_primario text; v_restante bigint; v_parte bigint; v_total numeric; v_inicio date; r record; m public.financeiro_movimentos; req public.financeiro_requisicoes; v_result jsonb;
begin
 perform public.financeiro_travar();
 if p_requisicao is null then raise exception 'Identificador da operação obrigatório'; end if;
 select * into req from public.financeiro_requisicoes where id=p_requisicao;
 if found then
  if req.autor<>auth.uid() or req.acao<>p_acao or req.dados<>p_dados then raise exception 'Identificador reutilizado com dados diferentes'; end if;
  return req.resultado;
 end if;
 if v_data is null or v_data>current_date then raise exception 'Informe uma data até hoje'; end if;
 if p_acao='abertura' then
  if exists(select 1 from public.financeiro_abertura) then raise exception 'Abertura já registrada'; end if;
  -- The opening balance represents all prior history and activation never
  -- modifies existing receipts, expenses, or transfers.
  insert into public.financeiro_abertura(data,criado_por) values(v_data,auth.uid());
  for r in select nome from public.financeiro_caixas loop
   v_parte:=coalesce((p_dados->'saldos'->>r.nome)::bigint, case when r.nome='Materiais' then coalesce((p_dados->'saldos'->>'Materiais Bonecos')::bigint,0) else null end);
   if v_parte is null or v_parte<0 then raise exception 'Informe os três saldos iniciais, sem valores negativos'; end if;
   if v_parte>0 then perform public.financeiro_lancar(r.nome,v_data,v_parte,'abertura',null,'Saldo no início do dia'); end if;
  end loop;
  perform public.financeiro_validar_saldos();
 elsif p_acao='entrada' then
  if v_valor is null or v_valor<=0 then raise exception 'Valor deve ser positivo'; end if;
  v_mov:=public.financeiro_lancar(v_caixa,v_data,v_valor,'entrada',v_id,v_desc);
 elsif p_acao='saida' then
  if v_valor is null or v_valor<=0 then raise exception 'Valor deve ser positivo'; end if;
  v_mov:=public.financeiro_lancar(v_caixa,v_data,-v_valor,'saida',v_id,v_desc);
 elsif p_acao='transferencia' then
  if v_valor is null or v_valor<=0 then raise exception 'Valor deve ser positivo'; end if;
  if v_caixa is null or nullif(p_dados->>'caixa_destino','') is null or v_caixa=p_dados->>'caixa_destino' then raise exception 'Selecione caixas de origem e destino diferentes'; end if;
  v_mov:=public.financeiro_lancar(v_caixa,v_data,-v_valor,'transferencia_saida',v_id,'Transferência para '||(p_dados->>'caixa_destino')||': '||v_desc);
  perform public.financeiro_lancar(p_dados->>'caixa_destino',v_data,v_valor,'transferencia_entrada',v_id,'Transferência de '||v_caixa||': '||v_desc);
 elsif p_acao='reembolso' then
  if v_valor is null or v_valor<=0 then raise exception 'Valor deve ser positivo'; end if;
  if not exists(select 1 from public.financeiro_socios where id=v_socio and ativo) then raise exception 'Selecione um sócio ativo'; end if;
  select saldo_centavos into v_total from public.financeiro_saldos_socios() where id=v_socio;
  if v_valor>v_total then raise exception 'Valor acima do crédito do sócio'; end if;
  v_mov:=public.financeiro_lancar(v_caixa,v_data,-v_valor,'reembolso',v_id,coalesce(v_desc,'Reembolso ao sócio'));
  insert into public.financeiro_reembolsos(id,socio_id,movimento_id,valor_centavos,data,observacao) values(v_id,v_socio,v_mov,v_valor,v_data,v_desc);
  v_restante:=v_valor;
  for r in select p.id,p.valor_centavos-coalesce((select sum(i.valor_centavos) from public.financeiro_reembolso_itens i join public.financeiro_reembolsos re on re.id=i.reembolso_id where i.pagamento_id=p.id and not exists(select 1 from public.financeiro_movimentos e where e.estorno_de=re.movimento_id)),0) disponivel
   from public.financeiro_pagamentos_parcela p where p.socio_id=v_socio and p.pago_por_tipo='socio' and p.estornado_em is null and p.data_pagamento<=v_data order by p.data_pagamento,p.created_at,p.id loop
   v_parte:=least(v_restante,r.disponivel);
   if v_parte>0 then insert into public.financeiro_reembolso_itens values(v_id,r.id,v_parte); v_restante:=v_restante-v_parte; end if;
   exit when v_restante=0;
  end loop;
  if v_restante>0 then raise exception 'Crédito insuficiente na data do reembolso'; end if;
 elsif p_acao='receber_pedido' then
  if v_valor is null or v_valor<=0 then raise exception 'Valor deve ser positivo'; end if;
  select * into v_pedido from public.pedidos where id=(p_dados->>'pedido_id')::uuid for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  select round(v_pedido.valor_total*100)-coalesce(sum(round(valor*100)),0) into v_saldo
    from public.pedido_pagamentos where pedido_id=v_pedido.id and estornado_em is null;
  if v_valor>v_saldo then raise exception 'Recebimento acima do saldo do pedido'; end if;
  if v_pedido.origem_venda='local' then
    if v_modalidade is null or v_modalidade not in ('cliente','integral','retencao') then
      raise exception 'Informe quem recebeu o pagamento';
    end if;
    if v_modalidade='retencao' and v_pedido.status<>'entregue' then
      raise exception 'O Local só pode descontar a comissão após a entrega';
    end if;
    if v_modalidade='retencao' or v_valor=v_saldo then
      perform 1 from public.consignacao_vendas where pedido_local_id=v_pedido.id order by id for update;
      if v_modalidade='retencao' and exists(select 1 from public.pedido_pagamentos
        where pedido_id=v_pedido.id and estornado_em is null and retido_centavos>0) then
        raise exception 'Comissão já descontada neste pedido';
      end if;
      -- Grava a comissão final e a quitação na mesma transação.
      for r in select * from public.pedido_itens where pedido_id=v_pedido.id order by id for update loop
        v_comissao:=r.comissao_centavos;
        if p_dados->'comissoes' ? r.id::text then
          v_comissao:=(p_dados->'comissoes'->>r.id::text)::bigint;
        elsif p_dados ? 'comissoes' then
          raise exception 'Itens alterados. Reabra o recebimento.';
        end if;
        if v_comissao is null then raise exception 'Defina a comissão de cada item antes de quitar'; end if;
        if v_comissao is distinct from r.comissao_centavos then
          if exists(select 1 from public.repasses_locais c join public.vendas v on v.id=c.id
            where v.pedido_item_id=r.id and (c.retido or c.pagamento_id is not null or c.devolvida_em is not null)) then
            raise exception 'Não é possível editar uma comissão já acertada ou cancelada';
          end if;
          update public.pedido_itens set comissao_centavos=v_comissao where id=r.id;
          update public.consignacao_vendas c set acordo_registrado=true,repasse_unitario_centavos=v_comissao,
            repasse_total_centavos=round(v_comissao*r.quantidade)
            from public.vendas v where c.id=v.id and v.pedido_item_id=r.id and c.pagamento_id is null and c.devolvida_em is null;
        end if;
      end loop;
      if v_modalidade='retencao' then
        select coalesce(sum(repasse_total_centavos),0) into v_retido from public.consignacao_vendas
          where pedido_local_id=v_pedido.id and devolvida_em is null and pagamento_id is null;
        if v_retido<=0 or v_valor+v_retido<>v_saldo then
          raise exception 'O valor recebido mais a comissão descontada deve quitar o saldo';
        end if;
      end if;
    end if;
  elsif v_modalidade is not null then raise exception 'Pedido sem Local de venda';
  end if;
  v_rateio := coalesce(p_dados->'rateio',jsonb_build_array(jsonb_build_object('caixa',v_caixa,'valor_centavos',v_valor)));
  if jsonb_typeof(v_rateio) <> 'array' or jsonb_array_length(v_rateio) not between 1 and 2 then raise exception 'Informe um ou dois destinos'; end if;
  if exists(select 1 from jsonb_array_elements(v_rateio) x where nullif(x->>'caixa','') is null or not exists(select 1 from public.financeiro_caixas c where c.nome=x->>'caixa') or (x->>'valor_centavos')::bigint is null or (x->>'valor_centavos')::bigint <= 0) then raise exception 'Informe caixas válidos e valores positivos'; end if;
  if (select sum((x->>'valor_centavos')::bigint) from jsonb_array_elements(v_rateio) x) <> v_valor then raise exception 'A soma dos destinos deve ser igual ao valor recebido'; end if;
  select x->>'caixa' into v_caixa_primario from jsonb_array_elements(v_rateio) x limit 1;
  insert into public.pedido_pagamentos(id,pedido_id,valor,data,metodo,observacao,caixa,modalidade,retido_centavos)
    values(v_id,v_pedido.id,(v_valor+v_retido)::numeric/100,v_data,(p_dados->>'metodo')::public.metodo_pagamento,
           v_desc,v_caixa_primario,v_modalidade,v_retido);
  if v_retido>0 then
    update public.consignacao_vendas set retencao_id=v_id
      where pedido_local_id=v_pedido.id and devolvida_em is null and pagamento_id is null and repasse_total_centavos>0;
  end if;
  for r in select x->>'caixa' caixa, sum((x->>'valor_centavos')::bigint)::bigint valor from jsonb_array_elements(v_rateio) x group by x->>'caixa' loop
   v_mov:=public.financeiro_lancar(r.caixa,v_data,r.valor,'pedido',v_id,coalesce(v_desc,'Recebimento de pedido'));
  end loop;
 elsif p_acao='devolucao_cliente' then
  select * into m from public.financeiro_movimentos where id=(p_dados->>'movimento_id')::uuid;
  if not found or m.tipo not in ('venda','pedido') or exists(select 1 from public.financeiro_movimentos where estorno_de=m.id) then raise exception 'Selecione um recebimento ativo'; end if;
  if v_data<m.data then raise exception 'Devolução anterior ao recebimento'; end if;
  select coalesce(-sum(d.valor_centavos),0) into v_total from public.financeiro_movimentos d where d.tipo='devolucao_cliente' and d.origem_id=m.id and not exists(select 1 from public.financeiro_movimentos e where e.estorno_de=d.id);
  if v_valor is null or v_valor<=0 or v_valor+v_total>m.valor_centavos then raise exception 'Devolução acima do recebido'; end if;
  v_mov:=public.financeiro_lancar(m.caixa,v_data,-v_valor,'devolucao_cliente',m.id,v_desc);
 elsif p_acao='estorno' then
  select * into m from public.financeiro_movimentos where id=(p_dados->>'movimento_id')::uuid;
  if not found then raise exception 'Movimento não encontrado'; end if;
  if m.tipo='pedido' then
   if exists(select 1 from public.financeiro_movimentos x join public.financeiro_movimentos e on e.estorno_de=x.id where x.tipo='pedido' and x.origem_id=m.origem_id) then raise exception 'Recebimento já estornado'; end if;
   for r in select id from public.financeiro_movimentos where tipo='pedido' and origem_id=m.origem_id order by id loop
    v_mov:=public.financeiro_estornar_interno(r.id,v_data,v_desc);
   end loop;
   update public.pedido_pagamentos set estornado_em=now() where id=m.origem_id;
  elsif m.tipo in ('transferencia_saida','transferencia_entrada') then
   if (select count(*) from public.financeiro_movimentos where origem_id=m.origem_id and tipo in ('transferencia_saida','transferencia_entrada')) <> 2 then raise exception 'Transferência incompleta'; end if;
   if exists(select 1 from public.financeiro_movimentos x join public.financeiro_movimentos e on e.estorno_de=x.id where x.origem_id=m.origem_id and x.tipo in ('transferencia_saida','transferencia_entrada')) then raise exception 'Transferência já estornada'; end if;
   for r in select id from public.financeiro_movimentos where origem_id=m.origem_id and tipo in ('transferencia_saida','transferencia_entrada') order by valor_centavos loop
    v_mov:=public.financeiro_estornar_interno(r.id,v_data,v_desc);
   end loop;
  else
  if m.tipo='despesa' then raise exception 'Desfaça a baixa em Contas a pagar para estornar todos os pagadores'; end if;
  v_mov:=public.financeiro_estornar_interno(m.id,v_data,v_desc);
  if m.tipo='venda' then
   update public.vendas set pago=false,data_recebimento=null,versao=versao+1,motivo_alteracao=v_desc where id=m.origem_id;
  elsif m.tipo='pedido' then update public.pedido_pagamentos set estornado_em=now() where id=m.origem_id;
  elsif m.tipo='repasse' then
   update public.consignacao_pagamentos set estornado_em=now() where id=m.origem_id;
   update public.consignacao_vendas set pagamento_id=null where pagamento_id=m.origem_id;
  end if;
  end if;
 else raise exception 'Operação financeira inválida';
 end if;
 v_result:=jsonb_build_object('id',v_id,'movimento_id',v_mov);
 insert into public.financeiro_requisicoes values(p_requisicao,auth.uid(),p_acao,p_dados,v_result);
 return v_result;
end; $$;


create or replace function public.financeiro_origem(p_tipo text,p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
select case p_tipo
 when 'venda' then (select jsonb_build_object('titulo',material.nome,'data',v.data,'quantidade',v.quantidade,'valor_centavos',round(v.quantidade*v.preco_unitario*100),'devolvida',v.devolvida_em is not null) from public.vendas v join public.materiais material on material.id=v.material_id where v.id=p_id)
 when 'pedido' then (select jsonb_build_object('titulo',concat_ws(' · ',(select nome from public.locais_estoque where id=pedido.local_venda_id),nullif(pedido.cliente,'')),'pedido_id',pedido.id,'data',pp.data,'valor_centavos',round(pp.valor*100)-pp.retido_centavos,'retido_centavos',pp.retido_centavos,'modalidade',pp.modalidade,'total_pedido_centavos',round(pedido.valor_total*100),'metodo',pp.metodo,'rateio',(select jsonb_agg(jsonb_build_object('caixa',m.caixa,'valor_centavos',m.valor_centavos) order by m.caixa) from public.financeiro_movimentos m where m.tipo='pedido' and m.origem_id=pp.id)) from public.pedido_pagamentos pp join public.pedidos pedido on pedido.id=pp.pedido_id where pp.id=p_id)
 when 'despesa' then (select jsonb_build_object('titulo',despesa.nome,'parcela',parcela.numero,'data',pp.data_pagamento,'valor_centavos',pp.valor_centavos,'fornecedor',despesa.fornecedor) from public.financeiro_pagamentos_parcela pp join public.financeiro_parcelas parcela on parcela.id=pp.parcela_id join public.financeiro_despesas despesa on despesa.id=parcela.despesa_id where pp.id=p_id)
 when 'repasse' then (select jsonb_build_object('titulo',local.nome,'data',pagamento.data_pagamento,'valor_centavos',pagamento.valor_centavos) from public.consignacao_pagamentos pagamento join public.locais_estoque local on local.id=pagamento.local_id where pagamento.id=p_id)
 else null end where public.usuario_ativo();
$$;

create or replace function public.devolver_venda(p_venda_id uuid, p_local_id uuid, p_motivo text, p_versao integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.vendas%rowtype; c public.consignacao_vendas%rowtype;
begin
  if not public.usuario_ativo() then raise exception 'Acesso não autorizado'; end if;
  if coalesce(length(btrim(p_motivo)),0) = 0 then raise exception 'Informe o motivo'; end if;
  -- Same lock as payments: a paid sale cannot be returned concurrently.
  select * into c from public.consignacao_vendas where id=p_venda_id for update;
  if not found then raise exception 'Venda não encontrada'; end if;
  select * into v from public.vendas where id=p_venda_id for update;
  if v.devolvida_em is not null then raise exception 'Venda já devolvida'; end if;
  if p_versao is distinct from v.versao then raise exception 'Venda alterada. Atualize a página e tente novamente.'; end if;
  if c.pagamento_id is not null and c.pedido_local_id is null then raise exception 'Repasse já pago. Regularize antes de devolver a venda.'; end if;
  perform 1 from public.locais_estoque where id=p_local_id and ativo for share;
  if not found then raise exception 'Selecione um local ativo'; end if;
  perform 1 from public.materiais where id=v.material_id for update;
  perform set_config('app.consignacao_tipo','devolucao',true);
  perform set_config('app.consignacao_nota','Devolução da venda ' || v.id || ': ' || btrim(p_motivo),true);
  insert into public.estoque_por_local(material_id,local_id,quantidade)
    values(v.material_id,p_local_id,v.quantidade)
    on conflict(material_id,local_id) do update
      set quantidade=public.estoque_por_local.quantidade+excluded.quantidade,updated_at=now();
  update public.vendas set devolvida_em=now(),retorno_local_id=p_local_id,
    motivo_alteracao=btrim(p_motivo),versao=versao+1 where id=v.id;
end; $$;


-- O editor geral fica fechado após a entrega. Alterar preço e comissão
-- do item juntos evita quitar por engano sem valor de repasse definido.
create function public.corrigir_item_pedido_local(p_item_id uuid, p_preco_unitario numeric,
  p_preco_anterior numeric, p_motivo text, p_comissao bigint, p_comissao_anterior bigint)
returns void language plpgsql security definer set search_path='' as $$
declare i public.pedido_itens; v public.repasses_locais;
begin
  perform public.financeiro_travar();
  perform 1 from public.pedidos where id=(select pedido_id from public.pedido_itens where id=p_item_id)
    and origem_venda='local' and status='entregue' for update;
  if not found then raise exception 'Selecione um pedido de Local entregue'; end if;
  select * into i from public.pedido_itens where id=p_item_id for update;
  if i.comissao_centavos is distinct from p_comissao_anterior then
    raise exception 'A comissão mudou. Atualize o pedido';
  end if;
  select c.* into v from public.repasses_locais c join public.vendas a on a.id=c.id where a.pedido_item_id=i.id;
  if not found or v.retido or v.pagamento_id is not null or v.devolvida_em is not null then
    raise exception 'Venda cancelada ou comissão já acertada';
  end if;
  if p_comissao is distinct from i.comissao_centavos then
    if p_comissao is null then raise exception 'Informe o valor da comissão'; end if;
    update public.pedido_itens set comissao_centavos=p_comissao where id=i.id;
    update public.consignacao_vendas set acordo_registrado=true,repasse_unitario_centavos=p_comissao,
      repasse_total_centavos=round(p_comissao*i.quantidade) where id=v.id;
  end if;
  perform public.corrigir_valor_item_pedido(p_item_id,p_preco_unitario,p_preco_anterior,p_motivo);
end; $$;
revoke all on function public.corrigir_item_pedido_local(uuid,numeric,numeric,text,bigint,bigint) from public,anon;
grant execute on function public.corrigir_item_pedido_local(uuid,numeric,numeric,text,bigint,bigint) to authenticated;

-- Conserva o lote original. O ajuste manual é individual e só lança dinheiro
-- quando houver devolução confirmada em um caixa.
create function public.regularizar_comissao(p_venda_id uuid, p_valor_centavos bigint, p_motivo text, p_caixa text default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  v public.repasses_locais;
  resultado jsonb;
begin
  perform public.financeiro_travar();
  perform 1 from public.consignacao_vendas where id=p_venda_id for update;
  select * into v from public.repasses_locais where id=p_venda_id;
  if not found or v.pedido_local_id is null or v.devolvida_em is null or v.correcao is not null
     or v.repasse_total_centavos=0 or (v.pagamento_id is null and not v.retido) then
    raise exception 'Esta venda não tem correção pendente';
  end if;
  if p_valor_centavos is null or p_valor_centavos not between 0 and v.repasse_total_centavos
     or nullif(btrim(p_motivo),'') is null then raise exception 'Confira o valor do ajuste e o motivo'; end if;
  if p_caixa is not null then
    resultado:=public.financeiro_operar('entrada',jsonb_build_object('valor_centavos',p_valor_centavos,
      'data',current_date,'caixa',p_caixa,'descricao','Devolução de comissão da venda '||p_venda_id||' · '||btrim(p_motivo)),gen_random_uuid());
  end if;
  update public.consignacao_vendas set correcao=jsonb_build_object('valor_centavos',p_valor_centavos,
    'motivo',btrim(p_motivo),'responsavel',auth.uid(),'data',now(),'caixa',p_caixa,'movimento_id',resultado->>'movimento_id')
    where id=p_venda_id;
end; $$;
revoke all on function public.regularizar_comissao(uuid,bigint,text,text) from public,anon;
grant execute on function public.regularizar_comissao(uuid,bigint,text,text) to authenticated;

commit;
