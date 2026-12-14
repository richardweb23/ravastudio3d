import { useState } from 'react';

export type PriceRange = { min: number | null; max: number | null; antigos?: boolean };

export default function PriceFilter({ value, onApply, onClose }: { value: PriceRange; onApply: (value: PriceRange) => void; onClose: () => void }) {
  const [min, setMin] = useState(value.min == null ? '' : String(value.min / 100).replace('.', ','));
  const [max, setMax] = useState(value.max == null ? '' : String(value.max / 100).replace('.', ','));
  const [error, setError] = useState('');
  const [antigos, setAntigos] = useState(Boolean(value.antigos));
  function parse(value: string) {
    if (!value.trim()) return null;
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) return NaN;
    return Math.round(Number(value.replace(',', '.')) * 100);
  }
  return <form className="catalog-menu-panel catalog-price-filter" id="catalog-price-menu" onSubmit={event => {
    event.preventDefault();
    const minimum = parse(min), maximum = parse(max);
    if ((minimum !== null && (!Number.isSafeInteger(minimum) || minimum < 0)) || (maximum !== null && (!Number.isSafeInteger(maximum) || maximum < 0))) { setError('Informe valores válidos, como 49,90.'); return; }
    if (minimum !== null && maximum !== null && minimum > maximum) { setError('O valor mínimo deve ser menor ou igual ao máximo.'); return; }
    onApply({ min: minimum, max: maximum, antigos }); onClose();
  }}>
    <label className="catalog-price-profile">Filtrar e ordenar por
      <select value={antigos ? "antigos" : "novos"} onChange={e => setAntigos(e.target.value === "antigos")}>
        <option value="novos">Novos clientes</option>
        <option value="antigos">Clientes antigos</option>
      </select>
    </label>
    <p>Faixa de preço</p>
    <div className="catalog-price-inputs"><label>De (R$)<input inputMode="decimal" placeholder="Mínimo" value={min} onChange={event => { setMin(event.target.value); setError(''); }} /></label><label>Até (R$)<input inputMode="decimal" placeholder="Máximo" value={max} onChange={event => { setMax(event.target.value); setError(''); }} /></label></div>
    {error && <span className="catalog-price-error" role="alert">{error}</span>}
    <div className="catalog-price-actions"><button type="button" onClick={() => { onApply({ min: null, max: null }); onClose(); }}>Limpar</button><button type="submit">Aplicar</button></div>
  </form>;
}
