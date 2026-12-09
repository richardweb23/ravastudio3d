import { useState } from 'react';

const PIX_KEY = '21984470594';

export default function PixButton() {
  const [status, setStatus] = useState<'copied' | 'manual' | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(PIX_KEY);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return <span className="catalog-pix">
    <button type="button" className="catalog-pix-button" onClick={copy} aria-label="Copiar chave Pix" title="Copiar chave Pix">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.2a2.7 2.7 0 0 0-1.9.8L8.6 4.5l3 3a.6.6 0 0 0 .8 0l3-3L13.9 3a2.7 2.7 0 0 0-1.9-.8Zm5 3.9-3.8 3.8a1.7 1.7 0 0 1-2.4 0L7 6.1 3 10.1a2.7 2.7 0 0 0 0 3.8l4 4 3.8-3.8a1.7 1.7 0 0 1 2.4 0l3.8 3.8 4-4a2.7 2.7 0 0 0 0-3.8l-4-4Zm-4.6 9.6a.6.6 0 0 0-.8 0l-3 3 1.5 1.5a2.7 2.7 0 0 0 3.8 0l1.5-1.5-3-3Z"/></svg>
    </button>
    {status && <span className="catalog-pix-feedback" role="status" aria-live="polite">
      {status === 'copied' ? 'Chave Pix copiada!' : <>Copie a chave Pix <input aria-label="Chave Pix para copiar" readOnly value={PIX_KEY} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} /></>}
      <button type="button" aria-label="Fechar aviso" onClick={() => setStatus(null)}>×</button>
    </span>}
  </span>;
}
