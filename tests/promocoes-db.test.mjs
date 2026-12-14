import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storageTestSchema } from './storage-test-schema.mjs';

test('campanhas por marca, prévia, vigência, exceções, filtros e recálculo', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to authenticated,anon;`);
  for (const file of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) {
    if (file === '202610200001_catalogo.sql') await db.exec(storageTestSchema);
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8').replace('create extension if not exists pgcrypto;', ''));
  }
  const user = '12345678-0000-4000-8000-123456789abc';
  await db.query('insert into auth.users(id,email) values($1,$2)',[user,'promo@example.invalid']);
  await db.query("update public.profiles set ativo=true,perfil='administrador' where id=$1",[user]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  const publish = async (slug,price=10000,promo=null) => {
    const {id} = await one('insert into public.materiais(nome,custo_medio,quantidade_atual) values($1,0,0) returning id',[slug]);
    await one("select public.salvar_catalogo($1,$2,null)",[id,{titulo:slug,slug,descricao:'Produto',status:'publicado',preco_centavos:price,promocional_centavos:promo}]);
    return id;
  };
  const a=await publish('primeiro',10000,8000);
  const b=await publish('segundo');
  const d=await publish('terceiro');
  const e=await publish('quarto');
  for(let i=0;i<25;i++) await publish('extra-'+i,15001+i);
  const view=async slug=>(await one("select public.vitrine_promocoes(p_slug=>$1) result",[slug])).result.produtos[0];
  const panel=async ()=>(await one("select public.painel_promocoes() p")).p;
  const preview=async data=>(await one("select public.previa_promocao($1) p",[data])).p;
  const save=async (data,end=false,rev)=> (await one("select public.salvar_promocao($1,$2,$3) id",[data,rev ?? (await panel()).revisao,end])).id;
  const end=id=>save({id},true);
  await db.exec('set role anon');
  await assert.rejects(panel(),/permission denied/i);
  await assert.rejects(save({},false,'x'),/permission denied/i);
  assert.equal((await view('primeiro')).oferta,null);
  await db.exec('set role authenticated');
  const general={nome:'Natal',marcas:['rava'],novos:10,antigos:15};
  const form={...general,alteracoes:{
    [b]:{modo:'personalizar',novos:5,antigos:8,permanente:true},
    [d]:{modo:'excluir'},
    [e]:{modo:'personalizar',novos:12,antigos:22,permanente:false},
  }};
  const check=await preview(form);
  const forecast=check.itens.find(i=>i.id===a).oferta;
  assert.deepEqual(forecast,{base:8000,novos:10,antigos:15,valorNovos:7200,valorAntigos:6800});
  assert.equal((await view('primeiro')).oferta,null);
  const id=await save(form,false,check.revisao);
  await assert.rejects(save(general,false,check.revisao),/mudou/);
  assert.deepEqual((await view('primeiro')).oferta,forecast);
  assert.equal((await view('terceiro')).oferta,null);
  assert.equal((await view('quarto')).oferta.valorAntigos,7800);
  assert.equal((await view('segundo')).oferta.valorAntigos,9200);
  const search=async (old,limit,offset=0)=>(await one("select public.vitrine_promocoes(p_ordem=>'preco_asc',p_antigos=>$1,p_max=>$2,p_offset=>$3) v",[old,limit,offset])).v;
  assert.equal((await search(false,7000)).total,0);
  assert.equal((await search(true,7000)).total,1);
  const first=await search(true,null);
  const last=await search(true,null,24);
  assert.equal(first.total,29);
  assert.equal(first.produtos.length,24);
  assert.equal(last.produtos.length,5);
  assert.equal(first.produtos[1].id,e);
  assert.equal((await view('extra-0')).oferta.valorNovos,13501);
  await assert.rejects(save({...general,marcas:['rava','rivoxel']}),/Conflito/);
  const other=await save({...general,marcas:['rivoxel']});
  await end(other);
  await db.exec('reset role');
  await db.query("update public.catalogo_produtos set promocional_centavos=9000 where material_id=$1",[a]);
  const launch=await publish('lancamento');
  await db.exec('set role authenticated');
  assert.equal((await view('primeiro')).oferta.valorAntigos,7650);
  assert.equal((await view('lancamento')).oferta,null);
  await save({...general,id,novos:20});
  assert.equal((await view('lancamento')).oferta,null);
  assert.equal((await view('primeiro')).oferta.valorNovos,7200);
  await end(id);
  assert.equal((await view('primeiro')).oferta,null);
  assert.equal((await view('primeiro')).promocional_centavos,9000);
  const next=await save({...general,novos:12});
  assert.equal((await view('lancamento')).oferta.novos,12);
  assert.equal((await view('segundo')).oferta.novos,5);
  assert.equal((await view('terceiro')).oferta,null);
  assert.equal((await view('quarto')).oferta.novos,12);
  await save({...general,id:next,alteracoes:{[d]:{modo:'geral'},[launch]:{modo:'excluir'}}});
  assert.equal((await view('terceiro')).oferta.novos,10);
  assert.equal((await view('lancamento')).oferta,null);
  await end(next);
  const at=h=>new Date(Date.now()+h*3600000).toISOString();
  const boundary=at(2);
  const scheduled=await save({...general,inicio:at(1),fim:boundary,alteracoes:{[a]:{modo:'excluir'}}});
  const future={...general,inicio:boundary,fim:at(3)};
  assert.equal((await preview(future)).itens.find(i=>i.id===a).oferta,null);
  assert.equal((await preview(general)).itens.find(i=>i.id===a).oferta.valorNovos,8100);
  await save(future);
  await assert.rejects(save({...general,inicio:at(1.5),fim:at(2.5)}),/Conflito/);
  assert.equal((await view('segundo')).oferta,null);
  await end(scheduled);
  assert.equal((await preview(future)).itens.find(i=>i.id===a).oferta.valorNovos,8100);
  const current=await save({...general,fim:at(0.5)});
  const later=await save({...general,inicio:at(1),fim:boundary,alteracoes:{
    [a]:{modo:'excluir'},[b]:{modo:'personalizar',permanente:true,novos:1,antigos:2},
  }});
  assert.equal((await view('primeiro')).oferta.valorNovos,8100);
  assert.equal((await view('segundo')).oferta.novos,5);
  await end(later);
  await end(current);
});
