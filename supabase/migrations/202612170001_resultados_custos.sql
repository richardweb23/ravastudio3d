begin;

create table public.resultados_custos (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references public.vendas(id) on delete cascade,
  custo_unitario numeric(14,4) not null check (custo_unitario >= 0 and custo_unitario < 'Infinity'::numeric),
  origem text not null check (origem in ('backup', 'revisao')),
  autor uuid default auth.uid(),
  criado_em timestamptz not null default clock_timestamp()
);

create index resultados_custos_venda on public.resultados_custos(venda_id, criado_em desc, id desc);
alter table public.resultados_custos enable row level security;
revoke all on public.resultados_custos from public, anon, authenticated;
grant select on public.resultados_custos to authenticated;
grant insert (venda_id, custo_unitario, origem) on public.resultados_custos to authenticated;
create policy resultados_custos_leitura on public.resultados_custos
  for select to authenticated using (public.usuario_ativo());
create policy resultados_custos_revisao on public.resultados_custos
  for insert to authenticated with check (
    public.usuario_ativo() and origem = 'revisao' and autor = auth.uid()
    and exists (
      select 1 from public.vendas v
      where v.id = venda_id and v.devolvida_em is null
        and (v.custo_producao_venda is null or v.custo_producao_venda = 0)
    )
  );

-- Estimativas recuperadas dos backups de produção, por item vendido.
-- O custo zero do cadastro antigo continua pendente até confirmação manual.
insert into public.resultados_custos (venda_id, custo_unitario, origem)
select v.id, b.custo, 'backup'
from (values
  ('7c45d248-93c0-492f-a2b8-f0da0c1025f8'::uuid, 35.1000::numeric),
  ('0b715c84-4bec-455e-bce5-4cdaf9bd07e2'::uuid, 80.0000::numeric),
  ('bcb73701-a94f-4b66-9b5c-33bbac044e99'::uuid, 3.0000::numeric),
  ('bf3d77ed-32cc-4cb7-815d-8e99e52f624f'::uuid, 80.0000::numeric),
  ('347d2807-b1be-4508-ae86-fbb5e90a8328'::uuid, 3.0000::numeric),
  ('f6059aaa-03bc-4c17-b7dd-dd089591fd5e'::uuid, 15.0000::numeric),
  ('50ddf53f-ae22-452c-9029-b9b5ab542b4d'::uuid, 3.0000::numeric),
  ('a4b894bf-5fc9-4797-bd5d-fd4934626879'::uuid, 3.0000::numeric),
  ('c6c33e70-d4d5-430e-8f7e-8995ee290cbf'::uuid, 3.0000::numeric),
  ('ed39a6f7-5c2b-415f-a953-b6d4b3fb688d'::uuid, 3.0000::numeric),
  ('fceffbc4-64e9-4819-96e5-e76482a2cb9f'::uuid, 3.0000::numeric),
  ('8408f3bd-a51c-4b16-8328-7bda83150812'::uuid, 3.0000::numeric),
  ('a624bb7b-a58d-42f6-bfbb-af7f096b7508'::uuid, 15.0000::numeric),
  ('2a615aa6-c48a-4a59-8553-b259c217fee3'::uuid, 3.0000::numeric),
  ('6515446a-180e-4a9a-a038-1c50e39cc618'::uuid, 3.0000::numeric),
  ('e6f6f14d-cbf6-422d-9ebe-113d700bc14c'::uuid, 3.0000::numeric),
  ('e7f94404-4709-499b-8963-4f4a6f1d8500'::uuid, 80.0000::numeric),
  ('f6425b7b-e019-4fdf-a4e5-4a0f6c087813'::uuid, 3.0000::numeric),
  ('104331a8-27d9-4c02-ae1a-08f3a436d3d5'::uuid, 3.0000::numeric),
  ('30ae6685-dd06-4eb5-a6f7-144239978715'::uuid, 3.0000::numeric),
  ('ebd2ab97-8b42-4871-b44a-b108b7477942'::uuid, 15.0000::numeric),
  ('00dc560f-8886-4f36-ae14-6287004b17da'::uuid, 80.0000::numeric),
  ('489879f8-3ea8-442d-ad11-e38d2c311f6f'::uuid, 5.0000::numeric),
  ('0dffe07b-b783-4a53-a6c0-ab1a1302c4cb'::uuid, 3.0000::numeric),
  ('0ebabb4f-c779-4559-aa59-1ebd764a518b'::uuid, 3.0000::numeric),
  ('de372a71-4396-43c0-b72b-8f33a73b011a'::uuid, 3.0000::numeric),
  ('4cfb464c-2781-4747-9dd3-be9e5b1a657e'::uuid, 3.0000::numeric),
  ('eff10afa-6445-42e9-86a1-409eddef6eaa'::uuid, 3.0000::numeric),
  ('34813902-234f-4717-a282-ef2d89d65f2a'::uuid, 5.0000::numeric),
  ('49d5b32f-83cd-4ba7-8297-06784bddac72'::uuid, 5.0000::numeric),
  ('f487eeb8-9b29-413a-bab5-d962fa5714ca'::uuid, 3.0000::numeric),
  ('8466ad7c-5a61-4563-bdd9-ea279e31c02d'::uuid, 3.0000::numeric),
  ('a8ffcc1c-aa79-4dc6-8af4-f43fc3d52f60'::uuid, 3.0000::numeric),
  ('f2f5751c-46e2-434b-a3cf-108b2b4361a2'::uuid, 3.0000::numeric),
  ('c4d8fb6b-c484-40ee-ac22-93c363bb7f7e'::uuid, 3.0000::numeric),
  ('801b553e-6e21-4659-8e0d-6224c710320c'::uuid, 3.0000::numeric),
  ('fe61df24-3af5-40b3-b5a0-7d523186ebb6'::uuid, 3.0000::numeric),
  ('5ce4be4f-df76-4291-a1e6-51f8995c68ac'::uuid, 5.0000::numeric),
  ('1769850f-88e8-4f3d-9d72-0a8bd9a8f26d'::uuid, 5.0000::numeric),
  ('a73fe3cb-a048-48bc-9855-0ba8da0b86fd'::uuid, 80.0000::numeric),
  ('64e37d72-d840-41df-903b-61ed82214b8d'::uuid, 80.0000::numeric),
  ('b87442be-c70e-4b63-9d91-1fa81e02d296'::uuid, 3.0000::numeric),
  ('05723c09-e3a4-4dbe-b7c0-f16cdf7abc6c'::uuid, 80.0000::numeric),
  ('ee92d4bc-7cac-4ace-909c-e4871f52bb05'::uuid, 3.0000::numeric),
  ('dd9af157-df9e-4466-8bdb-926a3b74219e'::uuid, 3.0000::numeric),
  ('5877a57d-0e6a-4516-825b-4c12fef99b0d'::uuid, 3.0000::numeric),
  ('3cada41a-f17d-44f6-9bd6-87c084c6b3d7'::uuid, 3.0000::numeric),
  ('416d1f42-be6b-49be-8ab6-13112a93ffe5'::uuid, 3.0000::numeric),
  ('2700e02e-adbc-4113-bb77-5e1dea5b75c5'::uuid, 3.0000::numeric),
  ('3e9f4c30-260e-4baf-bc12-1592de6d3de1'::uuid, 3.0000::numeric),
  ('1c3f3859-bc9c-48ce-8c6a-c6c90a9dd679'::uuid, 3.0000::numeric),
  ('01d754f8-0da7-4b67-b644-75f308588f5a'::uuid, 3.0000::numeric),
  ('f9434d2a-28fc-48b6-b1f0-90ffd4f44164'::uuid, 3.0000::numeric),
  ('5c2b8e3a-a8a4-4b33-944b-c62219c47411'::uuid, 3.0000::numeric),
  ('47e9f128-6fb7-4cac-a407-a89f7b1fc560'::uuid, 3.0000::numeric),
  ('0a2d5dcf-107c-4340-a366-ece5b98a2be1'::uuid, 3.0000::numeric),
  ('6e85f961-a1ce-4b35-bda0-6f8562f30d9e'::uuid, 3.0000::numeric),
  ('17174a88-1cfe-404e-8402-80efa512f6f2'::uuid, 3.0000::numeric),
  ('9f6d9267-411a-4510-bc3e-bf5dca423f21'::uuid, 3.0000::numeric),
  ('d26da4c2-58de-4656-9ad9-ead2758c56d9'::uuid, 3.0000::numeric),
  ('0e1410ff-0231-4e70-ab63-005f75fc6c70'::uuid, 3.0000::numeric),
  ('dec4f1e3-ecad-49d9-9cb2-da262c6bbf74'::uuid, 3.0000::numeric),
  ('c90e2c16-14bc-4de4-84eb-8797b87e8be4'::uuid, 3.0000::numeric),
  ('0d2c5868-254a-4285-af77-77889d99c7b1'::uuid, 3.0000::numeric),
  ('930e16af-2867-48f8-89e6-a7f296182582'::uuid, 58.2000::numeric),
  ('ca524673-6e60-4456-a0ad-21d5825bb194'::uuid, 32.6000::numeric),
  ('10983cc4-9536-4f6f-afa7-49ef611010a5'::uuid, 15.0000::numeric),
  ('881ed6d9-6ac6-4c98-8250-1fd28bd2db0b'::uuid, 17.6900::numeric),
  ('23bed907-ca82-4fd2-8c15-c8265934eeb9'::uuid, 3.0000::numeric),
  ('2c153a60-3ec1-45b0-8552-e26a35557c0f'::uuid, 16.0000::numeric),
  ('8cbba376-3cb9-4358-a54b-a0f66eb9362a'::uuid, 3.0000::numeric),
  ('f80ddacd-5459-4815-bbab-5a402e8aea5c'::uuid, 5.0000::numeric),
  ('683a2ece-3305-44a5-a68c-970fa056842e'::uuid, 5.0000::numeric),
  ('3c3a599f-d633-451d-9905-c9cbec477285'::uuid, 5.0000::numeric),
  ('e583f5a4-7a88-4bfe-be71-8752b6e20abd'::uuid, 80.0000::numeric),
  ('7bd1b1ec-2d3e-4c7b-91c2-7bb39c003a42'::uuid, 5.0000::numeric),
  ('4793100b-7900-4084-a3fe-50e30dfafd23'::uuid, 3.0000::numeric),
  ('e2eb4a73-4a53-461b-912a-02ea3f327edb'::uuid, 14.4400::numeric),
  ('aba78639-1f00-4173-ad78-8d11192fbe15'::uuid, 3.0000::numeric),
  ('6aa986df-cf47-4c9e-b331-38efdeeab078'::uuid, 3.0000::numeric),
  ('faca019f-9324-4d22-b9a9-53f7b9316eaf'::uuid, 80.0000::numeric),
  ('171555be-d41f-4193-8cb1-51d3f3ef6943'::uuid, 34.7700::numeric),
  ('9aa9dbc5-29f6-4604-8c43-29eccb15de09'::uuid, 12.0000::numeric),
  ('93c44576-7527-48d6-af06-aae8f3f6380d'::uuid, 58.0000::numeric),
  ('15d9cdda-d0f9-4230-a0c0-3acaa3ab6095'::uuid, 24.7100::numeric),
  ('425dabfc-7792-4085-ae8d-136f530ea31a'::uuid, 3.0000::numeric),
  ('568999ff-d3a2-4a96-9002-46b1e766589b'::uuid, 5.0000::numeric),
  ('55d55d56-b90b-4337-892f-43c073569333'::uuid, 5.0000::numeric),
  ('245958cf-9e97-4608-9903-4d086940120f'::uuid, 5.0000::numeric),
  ('c6ec3505-3f59-4029-8b1a-e5ea60176956'::uuid, 0.9962::numeric),
  ('f0de0407-f534-4a25-bea9-834ed81734a0'::uuid, 4.6667::numeric),
  ('4d58b5ae-ff9a-48d7-9c84-334c6fd18993'::uuid, 2.0625::numeric),
  ('ce96eba3-a7c6-45ce-b8fa-9b6d1bb8cb10'::uuid, 0.9962::numeric),
  ('95f2e318-7893-43f5-b915-9178346874c7'::uuid, 3.0000::numeric),
  ('3b824dd0-462e-451d-8a48-1db36e7a3323'::uuid, 111.0300::numeric),
  ('1577582b-fc2e-47cf-9bde-8ca11a2c4b4c'::uuid, 48.4400::numeric),
  ('739067c3-58ea-4d4e-b34c-93bd1099583e'::uuid, 32.6200::numeric),
  ('98677964-e8f4-46be-9752-fd79463dc6c6'::uuid, 6.7000::numeric),
  ('0101a361-e2ae-49b1-a473-7fca098da19e'::uuid, 3.0000::numeric),
  ('9fd8a12b-7377-40c5-805a-6814dbc26954'::uuid, 3.0000::numeric),
  ('9c91db44-7dca-47f9-ad4f-4ebd98571428'::uuid, 50.0000::numeric),
  ('c638a592-6167-4965-815a-ba91314da672'::uuid, 34.7700::numeric),
  ('3db7d802-a911-4a48-9f06-882f3a04d78a'::uuid, 30.0000::numeric),
  ('5e21df5b-8f34-4c4f-b5de-133a62a27143'::uuid, 3.0000::numeric),
  ('670e7a1c-76b1-4993-820e-a4c48352747c'::uuid, 3.0000::numeric),
  ('195a0e18-4c89-4b8a-8fab-b0b83aa2eb62'::uuid, 3.0000::numeric),
  ('9b273183-38a3-415b-9e38-586d555f4a17'::uuid, 3.0000::numeric),
  ('8d7bcafa-280d-4b10-8bac-45fb9ce2e9d6'::uuid, 3.0000::numeric),
  ('b777fbb7-b4ea-4396-9a20-98505c462b7e'::uuid, 80.0000::numeric),
  ('431aabcb-46a9-4d91-a8e6-7977a762f69f'::uuid, 5.0000::numeric),
  ('31b49289-3781-434b-a37c-0ed0a8ad6810'::uuid, 30.0000::numeric),
  ('2b9b2323-0c4a-4cd5-8663-a337350f06b2'::uuid, 3.0000::numeric),
  ('9abd0d78-198d-4097-acfe-6d69aea1b74f'::uuid, 3.0000::numeric),
  ('2f321e7d-4cbc-40a7-a6f3-d95eb337679e'::uuid, 32.6200::numeric),
  ('78f970a5-fac8-4bfa-a539-f3578680db69'::uuid, 13.0000::numeric),
  ('c26b723e-8355-47cf-814c-d7f58ccba573'::uuid, 32.6200::numeric),
  ('f2fdbc05-7d68-40d6-b2fe-2ad58a5477fb'::uuid, 0.9962::numeric)
) as b(id, custo)
join public.vendas v on v.id = b.id
where v.custo_producao_venda is null or v.custo_producao_venda = 0;

notify pgrst, 'reload schema';
commit;
