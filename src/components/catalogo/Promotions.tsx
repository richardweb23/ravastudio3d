import { useActionDialog } from "../../hooks/useActionDialog";
import { useEffect, useState } from "react";
import { errorMessage } from "../../adminTypes";
import { catalogCode, catalogMoney } from "../../lib/catalogo";
import { marcaNome, percentual, type Campanha, type ItemPrevia, type Marca, type Painel, type Previa, type Regra, type Taxas } from "../../promocoes";
import { requireSupabase } from "../../supabase";
import { unwrap } from "../../services/catalogo";
import CatalogDialog from "./CatalogDialog";
import "./promotions.css";

const brands: Marca[] = ["rava", "rivoxel"];
const timestamp = (iso: string) => new Date(iso).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
});
function localDate(iso: string | null) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return parts.format(new Date(iso)).replace(" ", "T");
}
const instant = (date: string) => date ? new Date(date + ":00-03:00").toISOString() : null;
const valid = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100 && Number(n.toFixed(2)) === n;
const validRates = (r: Taxas) => valid(r.novos) && valid(r.antigos);
const initial = (): Campanha => ({ id: null, nome: "", marcas: ["rava"], novos: 10, antigos: 15, inicio: null, fim: null });

function Rate({ label, value, change }: { label: string; value: number; change: (n: number) => void }) {
  return <label className="promo-rate"><span>{label}</span>
    <input type="number" min="0" max="100" step="0.01" required value={Number.isFinite(value) ? value : ""}
      onChange={e => change(e.target.valueAsNumber)} />
  </label>;
}

function PreviewRow({ item, rule, campaign, change }: {
  item: ItemPrevia; rule: Regra; campaign: Campanha; change: (rule: Regra) => void;
}) {
  const { oferta, normal, base } = item;
  const accumulated = oferta && base < normal;
  const custom = rule.modo === "personalizar";
  return <tr>
    <td><small>{marcaNome(item.marca)} · {catalogCode(item.codigo)}</small><strong>{item.nome}</strong>
      {accumulated && <span className="promo-flag">Descontos acumulados</span>}</td>
    <td>{base < normal && <del>{catalogMoney(normal)}</del>}<strong>{catalogMoney(base)}</strong></td>
    <td>
      <select aria-label={"Participação de " + item.nome} value={rule.modo} onChange={e => {
        if (e.target.value === "personalizar") change({ modo: "personalizar", novos: campaign.novos, antigos: campaign.antigos, permanente: false });
        else change({modo: e.target.value === "geral" ? "geral" : "excluir"});
      }}>
        {rule.modo === "lancamento" && <option value="lancamento" disabled>Fora · lançamento</option>}
        <option value="geral">Seguir campanha</option>
        <option value="personalizar">Personalizar</option>
        <option value="excluir">Excluir até reativar</option>
      </select>
      {custom && <label className="promo-check"><input type="checkbox" checked={rule.permanente}
        onChange={e => change({...rule, permanente: e.target.checked})} />Manter nas próximas campanhas</label>}
      {rule.modo === "lancamento" && <small>Entra na próxima campanha.</small>}
    </td>
    {(["novos","antigos"] as const).map(key => {
      const amount = key === "novos" ? oferta?.valorNovos : oferta?.valorAntigos;
      return <td key={key}>
        {custom && <Rate label={key === "novos" ? "Novos (%)" : "Antigos (%)"} value={rule[key]} change={n => change({...rule,[key]:n})} />}
        {amount != null && oferta ? <>
          <strong>{catalogMoney(amount)}</strong>
          <small>{percentual(oferta[key])} OFF</small>
          {accumulated && <small>Total de {percentual((1 - amount / normal) * 100)}</small>}
        </> : <small>Sem campanha</small>}
      </td>;
    })}
  </tr>;
}

function CampaignEditor({ source, panel, productId, cancel, saved }: {
  source: Campanha; panel: Painel; productId?: string; cancel: () => void; saved: (message: string) => void;
}) {
  const { confirmAction } = useActionDialog();
  const [form, setForm] = useState(source);
  const [preview, setPreview] = useState<{data: Previa; form: Campanha}>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [scheduled, setScheduled] = useState(!!source.inicio && Date.parse(source.inicio) > Date.parse(panel.agora));
  const active = !!source.id && !!source.inicio && Date.parse(source.inicio) <= Date.parse(panel.agora);
  const ratesOk = validRates(form) && Object.values(form.alteracoes ?? {}).every(r => r.modo !== "personalizar" || validRates(r));
  const canPreview = ratesOk && form.marcas.length > 0;
  useEffect(() => {
    if (!canPreview) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const data = await unwrap(requireSupabase().rpc("previa_promocao", {p_dados: form}).throwOnError());
        if (current) setPreview({data,form});
      } catch (err) {
        if (current) setError(errorMessage(err,"Falha ao calcular os preços."));
      }
    },180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [form, canPreview]);
  const change = (patch: Partial<Campanha>) => { setError(""); setForm({...form,...patch}); };
  const all = preview?.data.itens ?? [];
  const items = all.filter(i => form.marcas.includes(i.marca) && (!productId || i.id === productId));
  const shown = items.filter(i => (i.nome+" "+catalogCode(i.codigo)).toLocaleLowerCase().includes(search.toLocaleLowerCase())
    && (!filter || (filter === "acumulado" ? i.oferta && i.base < i.normal : filter === "fora" ? !i.oferta : i.regra.modo === filter)));
  const stale = preview && preview.data.revisao !== panel.revisao;
  const updated = preview?.form === form;
  const canSave = updated && !stale && form.nome.trim() && (!scheduled || form.inicio) && !saving && items.length > 0;
  async function toggleBrand(brand: Marca) {
    const selected = form.marcas.includes(brand);
    const changed = Object.entries(form.alteracoes ?? {}).filter(([id]) => panel.produtos[id] !== brand);
    if (selected && changed.length !== Object.keys(form.alteracoes ?? {}).length &&
        !await confirmAction({
          title: "Remover esta marca?", message: "Os ajustes ainda não salvos para essa marca serão descartados.",
          confirmLabel: "Remover marca", destructive: true,
        })) return;
    change({marcas: selected ? form.marcas.filter(m => m !== brand) : [...form.marcas,brand],
      alteracoes: selected ? Object.fromEntries(changed) : form.alteracoes});
  }
  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await unwrap(requireSupabase().rpc("salvar_promocao",{p_dados:form,p_revisao:panel.revisao}));
      saved(active ? "Campanha atualizada." : scheduled ? "Campanha agendada." : "Campanha ativada.");
    } catch (err) {
      setError(errorMessage(err,"Não foi possível salvar."));
    } finally { setSaving(false); }
  }
  const back = async () => {
    if (!saving && (form === source || await confirmAction({
      title: "Descartar os ajustes desta campanha?", confirmLabel: "Descartar", destructive: true,
    }))) cancel();
  };
  return <CatalogDialog title={productId ? "Participação do produto" : form.id ? "Editar campanha" : "Nova campanha"} onClose={back} busy={saving}>
    <form className="promo-edit" onSubmit={e => {e.preventDefault(); void save();}}>
      <fieldset disabled={saving}>
        {productId ? <h3>{form.nome} · {percentual(form.novos)} / {percentual(form.antigos)}</h3> : <>
          <div className="promo-fields">
            <label>Nome da campanha<input required maxLength={100} placeholder="Ex. Natal" value={form.nome} onChange={e => change({nome:e.target.value})} /></label>
            <Rate label="Novos clientes (%)" value={form.novos} change={n => change({novos:n})} />
            <Rate label="Clientes antigos (%)" value={form.antigos} change={n => change({antigos:n})} />
          </div>
          <div className="promo-brands"><b>Marcas</b>{brands.map(m => <label key={m} className="promo-check"><input type="checkbox" checked={form.marcas.includes(m)} onChange={() => toggleBrand(m)} />{marcaNome(m)}</label>)}</div>
          <div className="promo-dates">
            {active ? <span>Ativa desde {timestamp(source.inicio!)}</span> : <label>Início<select value={scheduled?"agenda":"agora"} onChange={e => {
              setScheduled(e.target.value === "agenda"); change({inicio:null});
            }}><option value="agora">Ativar agora</option><option value="agenda">Agendar</option></select></label>}
            {scheduled && <label>Começa em<input type="datetime-local" required value={localDate(form.inicio)} onChange={e => change({inicio:instant(e.target.value)})}/></label>}
            <label>Fim (opcional)<input type="datetime-local" value={localDate(form.fim)} onChange={e => change({fim:instant(e.target.value)})}/></label>
            <small>Horário de Brasília</small>
          </div>
        </>}
        {!productId && <div className="promo-toolbar">
          <div><h3>Prévia dos preços</h3><small>{items.filter(i=>i.oferta).length} de {items.length} participantes</small></div>
          <input type="search" aria-label="Buscar na prévia" placeholder="Nome ou código" value={search} onChange={e=>setSearch(e.target.value)}/>
          <select aria-label="Filtrar participação" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">Todos os produtos</option><option value="acumulado">Descontos acumulados</option>
            <option value="personalizar">Personalizados</option><option value="fora">Fora da campanha</option>
          </select>
        </div>}
        <div className="promo-scroll" aria-busy={!updated}>
          <table><thead><tr><th>Produto</th><th>Preço atual</th><th>Participação</th><th>Novos</th><th>Antigos</th></tr></thead>
            <tbody>{shown.map(i=><PreviewRow key={i.id} item={i} campaign={form} rule={form.alteracoes?.[i.id] ?? i.regra}
              change={regra=>change({alteracoes:{...form.alteracoes,[i.id]:regra}})} />)}</tbody>
          </table>
          {!shown.length && updated && <p>Nenhum produto publicado encontrado.</p>}
        </div>
        <small>Exclusões manuais valem até a reativação do produto. Ajustes permanentes também afetam as próximas campanhas.</small>
      </fieldset>
      <footer>
        <div role="status">{error || (stale ? "Os dados mudaram. Volte e reabra a campanha para revisar os preços." :
          !form.marcas.length ? "Selecione uma marca." : !ratesOk ? "Informe percentuais de 0 a 100 com até duas casas decimais." :
          !updated ? "Recalculando…" : "")}</div>
        <button type="button" disabled={saving} onClick={back}>Voltar</button>
        <button className="primary" disabled={!canSave}>{saving ? "Salvando…" : active || productId ? "Salvar alterações" : scheduled ? "Agendar campanha" : "Ativar campanha"}</button>
      </footer>
    </form>
  </CatalogDialog>;
}

export default function Promotions({ onClose, productId }: { onClose: () => void; productId?: string }) {
  const { confirmAction } = useActionDialog();
  const [panel,setPanel] = useState<Painel>();
  const [edit,setEdit] = useState<Campanha>();
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [load,setLoad] = useState(0);
  useEffect(() => {
    let current=true;
    unwrap(requireSupabase().rpc("painel_promocoes",{}).throwOnError())
      .then(p => { if(current) setPanel(p); })
      .catch(err => { if(current) setNotice(errorMessage(err,"Falha ao abrir as campanhas.")); });
    return () => { current=false; };
  },[load]);
  function reload(message = "") {
    setNotice(message); setEdit(undefined); setPanel(undefined); setLoad(v => v+1);
  }
  async function end(c: Campanha, active: boolean) {
    if (!panel || !await confirmAction({
      title: active ? "Encerrar campanha agora?" : "Cancelar agendamento?", message: c.nome,
      confirmLabel: active ? "Encerrar campanha" : "Cancelar agendamento", cancelLabel: "Voltar", destructive: true,
    })) return;
    setBusy(true);
    try {
      await unwrap(requireSupabase().rpc("salvar_promocao",{p_dados:c,p_revisao:panel.revisao,p_encerrar:true}));
      reload(active ? "Campanha encerrada." : "Agendamento cancelado.");
    } catch(err) { reload(errorMessage(err,"Falha ao encerrar.")); }
    finally { setBusy(false); }
  }
  if (edit && panel) return <CampaignEditor source={edit} panel={panel} productId={productId} cancel={()=>reload()} saved={reload}/>;
  const campaigns=panel?.campanhas.filter(c=>!productId || c.marcas.includes(panel.produtos[productId])) ?? [];
  return <CatalogDialog title={productId ? "Promoções deste produto" : "Promoções do site"} onClose={onClose} busy={busy}>
    <div className="promo-list">
      <div className="promo-toolbar">
        <p>{productId ? "Selecione uma campanha para ajustar a participação." : "Gerencie os descontos por marca e confira os preços antes de publicar."}</p>
        {!productId && <button type="button" className="primary" disabled={!panel || busy} onClick={()=>setEdit(initial())}>Nova campanha</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {!panel && (notice ? <button type="button" onClick={()=>reload()}>Atualizar</button> : <p>Carregando…</p>)}
      {panel && !campaigns.length && <div className="promo-empty">{productId && !panel.produtos[productId] ?
        "Publique o produto em uma marca participante para configurar suas promoções." :
        "Nenhuma campanha ativa ou agendada."}{productId && " Crie campanhas em Catálogo do site → Promoções."}</div>}
      {campaigns.map(c=>{
        const active = Date.parse(c.inicio!) <= Date.parse(panel!.agora);
        return <article key={c.id}>
          <div><small>{active ? "Ativa" : "Agendada"} · {c.marcas.map(marcaNome).join(" + ")}</small>
            <h3>{c.nome}</h3><div>Novos {percentual(c.novos)} · Antigos {percentual(c.antigos)}</div>
            <small>{timestamp(c.inicio!)} — {c.fim ? timestamp(c.fim) : "sem data final"} (Brasília)</small>
          </div>
          <div className="promo-brands">
            <button type="button" disabled={busy} onClick={()=>setEdit(c)}>{productId ? "Ajustar produto" : "Editar"}</button>
            {!productId && <button type="button" disabled={busy} onClick={()=>void end(c,active)}>{active ? "Encerrar" : "Cancelar agendamento"}</button>}
          </div>
        </article>;
      })}
    </div>
  </CatalogDialog>;
}
