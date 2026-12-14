import { useEffect, useState } from "react";

// Revalida a vitrine ao voltar à aba e na próxima mudança de vigência.
// A verificação periódica também alcança campanhas ativadas manualmente.
export function useCatalogRefresh(nextChange?: string | null) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRevision(value => value + 1); };
    const next = nextChange ? Date.parse(nextChange) - Date.now() : Infinity;
    const timer = window.setTimeout(refresh, Math.min(120000, Math.max(1000, next + 250)));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [nextChange, revision]);
  return revision;
}
