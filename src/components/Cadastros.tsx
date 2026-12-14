import { useActionDialog } from "../hooks/useActionDialog";
import type { AdminData, Show } from "../adminTypes";
import SearchSelect from './SearchSelect.tsx';
import { useEffect, useRef, useState } from "react";
import { requireSupabase } from "../supabase.js";


import Header from "./Header.tsx";
import RegistrationTables from "./consignacao/RegistrationTables.tsx";


export default function Cadastros({ locais, vendedores, onSaved, show, onNavigate }: Pick<AdminData, "locais" | "vendedores"> & { onSaved: () => void; show: Show; onNavigate: (page: string) => void }) {
  const { confirmAction } = useActionDialog();
  const emptyLocal = {
    nome: "",
    tipo: "vendedor" as AdminData["locais"][number]["tipo"],
    responsavel: "",
    telefone: "",
    email: "",
    url: "",
    endereco: "",
    observacoes: "",
    ativo: true,
  };
  const [local, setLocal] = useState(emptyLocal);
  const [localOpen, setLocalOpen] = useState(false);
  const localDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (localOpen) localDialog.current?.showModal();
    else localDialog.current?.close();
  }, [localOpen]);
  const [editingLocalId, setEditingLocalId] = useState<string | null>(null);
  const emptySeller = { nome: "", telefone: "", endereco: "", observacoes: "", ativo: true };
  const [sellerOpen, setSellerOpen] = useState(false);
  const sellerDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (sellerOpen) sellerDialog.current?.showModal();
    else sellerDialog.current?.close();
  }, [sellerOpen]);
  const [editingSeller, setEditingSeller] = useState<string | null>(null);
  const [vendedor, setVendedor] = useState(emptySeller);
  async function addLocal(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editingLocalId && !local.ativo && locais.find(item => item.id === editingLocalId)?.ativo && !await confirmAction({
      title: "Desativar local?", message: `O histórico de “${local.nome}” será mantido.`, confirmLabel: "Desativar",
    })) return;
    const request = editingLocalId
      ? requireSupabase().from("locais_estoque").update(local).eq("id", editingLocalId)
      : requireSupabase().from("locais_estoque").insert(local);
    const { error } = await request;
    if (error) return show(error.message, "error");
    show(editingLocalId ? "Local atualizado." : "Local cadastrado.");
    setLocal(emptyLocal);
    setEditingLocalId(null);
    setLocalOpen(false);
    onSaved();
  }
  function editLocal(item: AdminData["locais"][number]) {
    setEditingLocalId(item.id);
    setLocal({
      nome: item.nome || "",
      tipo: item.tipo || "outro",
      responsavel: item.responsavel || "",
      telefone: item.telefone || "",
      email: item.email || "",
      url: item.url || "",
      endereco: item.endereco || "",
      observacoes: item.observacoes || "",
      ativo: item.ativo,
    });
    setLocalOpen(true);
  }
  async function removeLocal(item: AdminData["locais"][number]) {
    if (!await confirmAction({
      title: "Excluir local?", message: `O local “${item.nome}” será excluído. Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir local", destructive: true,
    })) return;
    const { error } = await requireSupabase().from("locais_estoque")
      .delete()
      .eq("id", item.id);
    if (error)
      return show(
        "Não foi possível excluir este local. Ele pode estar vinculado a estoque, compras, vendas ou pedidos.",
        "error",
      );
    if (editingLocalId === item.id) {
      setEditingLocalId(null);
      setLocal(emptyLocal);
    }
    show("Local excluído.");
    onSaved();
  }
  function editSeller(item: AdminData["vendedores"][number]) {
    setEditingSeller(item.id);
    setVendedor({ nome: item.nome, telefone: item.telefone || "", endereco: item.endereco || "", observacoes: item.observacoes || "", ativo: item.ativo });
    setSellerOpen(true);
  }
  async function addVendedor(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editingSeller && !vendedor.ativo && vendedores.find(item => item.id === editingSeller)?.ativo && !await confirmAction({
      title: "Desativar vendedor?", message: `O histórico de “${vendedor.nome}” será mantido.`, confirmLabel: "Desativar",
    })) return;
    const { error } = await (editingSeller ? requireSupabase().from("vendedores").update(vendedor).eq("id", editingSeller) : requireSupabase().from("vendedores").insert(vendedor));
    if (error) return show(error.message, "error");
    show(editingSeller ? "Vendedor atualizado." : "Vendedor cadastrado.");
    setVendedor(emptySeller);
    setEditingSeller(null);
    setSellerOpen(false);
    onSaved();
  }
  return (
    <>
      <Header
        title="Locais e vendedores"
        subtitle="Cadastre onde os produtos ficam e quem realiza as vendas."
      />
      <div className="registration-toolbar">
        <button type="button" className="primary" onClick={() => { setEditingLocalId(null); setLocal(emptyLocal); setLocalOpen(true); }}>Novo local</button>
        <button type="button" className="primary" onClick={() => { setEditingSeller(null); setVendedor(emptySeller); setSellerOpen(true); }}>Novo vendedor</button>
      </div>
      <dialog ref={localDialog} className="modal-card registration-dialog" aria-labelledby="local-dialog-title" onClose={() => setLocalOpen(false)}>
        <form className="panel form" onSubmit={addLocal}>
          <div className="modal-heading">
            <h2 id="local-dialog-title">{editingLocalId ? "Editar local" : "Novo local"}</h2>
            <button type="button" className="close-modal" aria-label="Fechar" onClick={() => setLocalOpen(false)}>×</button>
          </div>
          <label>
            Nome
            <input
              autoFocus
              placeholder="Ex.: Loja Parceira Centro"
              value={local.nome}
              onChange={(e) => setLocal({ ...local, nome: e.target.value })}
              required
            />
          </label>
          <label>
            Tipo
            <SearchSelect
              value={local.tipo}
              onChange={(e) => setLocal({ ...local, tipo: e.target.value as AdminData["locais"][number]["tipo"] })}
            >
              <option value="principal">Estoque principal</option>
              <option value="vendedor">Com vendedor</option>
              <option value="estabelecimento">Estabelecimento</option>
              <option value="rua">Venda na rua</option>
              <option value="outro">Outro</option>
            </SearchSelect>
          </label>
          <label>
            Responsável
            <input
              value={local.responsavel}
              onChange={(e) =>
                setLocal({ ...local, responsavel: e.target.value })
              }
            />
          </label>
          <label>
            Telefone de contato
            <input
              type="tel"
              placeholder="Ex.: (11) 99999-9999"
              value={local.telefone}
              onChange={(e) => setLocal({ ...local, telefone: e.target.value })}
            />
          </label>
          <label>
            E-mail de contato
            <input
              type="email"
              placeholder="Ex.: contato@loja.com"
              value={local.email}
              onChange={(e) => setLocal({ ...local, email: e.target.value })}
            />
          </label>
          <label>
            Site ou rede social
            <input
              type="url"
              placeholder="Ex.: https://instagram.com/sua-loja"
              value={local.url}
              onChange={(e) => setLocal({ ...local, url: e.target.value })}
            />
          </label>
          <label>
            Endereço / referência
            <input
              value={local.endereco}
              onChange={(e) => setLocal({ ...local, endereco: e.target.value })}
            />
          </label>
          <label>Observações<textarea value={local.observacoes} onChange={event => setLocal({ ...local, observacoes: event.target.value })} /></label>
          <label className="checkbox-line"><input type="checkbox" checked={local.ativo} onChange={event => setLocal({ ...local, ativo: event.target.checked })} />Local ativo</label>
          <div className="actions">
            <button className="primary">
              {editingLocalId ? "Salvar alterações" : "Cadastrar local"}
            </button>
            <button type="button" onClick={() => setLocalOpen(false)}>Cancelar</button>
          </div>
        </form>
      </dialog>
      <dialog ref={sellerDialog} className="modal-card registration-dialog" aria-labelledby="seller-dialog-title" onClose={() => setSellerOpen(false)}>
        <form className="panel form" onSubmit={addVendedor}>
          <div className="modal-heading"><h2 id="seller-dialog-title">{editingSeller ? "Editar vendedor" : "Novo vendedor"}</h2><button type="button" className="close-modal" aria-label="Fechar" onClick={() => setSellerOpen(false)}>×</button></div>
          <label>
            Nome
            <input
              autoFocus
              value={vendedor.nome}
              onChange={(e) =>
                setVendedor({ ...vendedor, nome: e.target.value })
              }
              required
            />
          </label>
          <label>
            Telefone
            <input
              value={vendedor.telefone}
              onChange={(e) =>
                setVendedor({ ...vendedor, telefone: e.target.value })
              }
            />
          </label>
          <label>Endereço<input value={vendedor.endereco} onChange={event => setVendedor({ ...vendedor, endereco: event.target.value })} /></label>
          <label>Observações<textarea value={vendedor.observacoes} onChange={event => setVendedor({ ...vendedor, observacoes: event.target.value })} /></label>
          <label className="checkbox-line"><input type="checkbox" checked={vendedor.ativo} onChange={event => setVendedor({ ...vendedor, ativo: event.target.checked })} />Vendedor ativo</label>
          <div className="actions"><button className="primary">{editingSeller ? "Salvar alterações" : "Cadastrar vendedor"}</button><button type="button" onClick={() => setSellerOpen(false)}>Cancelar</button></div>
        </form>
      </dialog>
      <RegistrationTables locais={locais} vendedores={vendedores} onNavigate={onNavigate} onEditLocal={editLocal} onEditSeller={editSeller} onRemoveLocal={removeLocal} />
    </>
  );
}

