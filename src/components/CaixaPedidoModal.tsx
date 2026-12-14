import { useEffect, useRef, useState } from 'react';
import CaixaSelect from './CaixaSelect.tsx';
export default function CaixaPedidoModal({ onDone }: { onDone: (value: string | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [caixa,setCaixa] = useState('');
  useEffect(() => { const node=dialog.current; if (!node) return; node.showModal(); return () => node.close(); },[]);
  return <dialog ref={dialog} className="modal-card registration-dialog caixa-pedido-dialog" aria-labelledby="caixa-pedido-title" onCancel={event => { event.preventDefault(); onDone(null); }}><form className="panel form" onSubmit={event => { event.preventDefault(); onDone(caixa); }}><h2 id="caixa-pedido-title">Caixa da venda</h2><p>Escolha o caixa para os itens que ainda não possuem um caixa definido. Os demais itens mantêm a escolha cadastrada.</p><CaixaSelect value={caixa} onChange={event => setCaixa(event.target.value)} /><div className="actions"><button className="primary">Confirmar entrega</button><button type="button" onClick={() => onDone(null)}>Cancelar</button></div></form></dialog>;
}
