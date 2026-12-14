import CatalogPrice from "./components/catalogo/CatalogPrice";
import { useCatalogRefresh } from "./components/catalogo/useCatalogRefresh";
import { useEffect, useState } from 'react';
import logo from './rivoxel/assets/logo-branca.png';
import { rivoxelUrls } from './lib/rivoxel-urls.js';
import { catalogImageUrl, vitrine } from './services/catalogo.js';
import type { CatalogProduct } from './catalogTypes';
import home from './rivoxel/assets/pato-kratos.webp';

const whatsapp = 'https://wa.me/5521984470594';
const urls = rivoxelUrls(window.location.hostname);

function Arrow() { return <span aria-hidden="true">↗</span>; }

function Header() {
  const [open, setOpen] = useState(false);
  return <header className="site-header">
    <a className="brand" href="#inicio" aria-label="Rivoxel — início" onClick={() => setOpen(false)}><img src={logo} alt="Rivoxel" /></a>
    <button className="menu-toggle" type="button" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen(!open)}>{open ? 'Fechar' : 'Menu'} <span aria-hidden="true">{open ? '×' : '☰'}</span></button>
    <nav id="site-nav" className={`nav${open ? ' is-open' : ''}`} aria-label="Navegação principal">
      <a href="#inicio" onClick={() => setOpen(false)}>Início</a><a href={urls.catalog} onClick={() => setOpen(false)}>Catálogo</a><a href={urls.links} onClick={() => setOpen(false)}>Links</a><a href="#colecoes" onClick={() => setOpen(false)}>Produtos</a><a href="#sobre" onClick={() => setOpen(false)}>Sobre</a><a href="#contato" onClick={() => setOpen(false)}>Contato</a>
      <a className="nav-management-link" href="https://ravastudio3d.com.br/gestao/#/" aria-label="Acessar área de gestão da Rava" title="Área de gestão" onClick={() => setOpen(false)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M5.5 20c.6-4 2.8-6 6.5-6s5.9 2 6.5 6" /></svg></a>
    </nav>
  </header>;
}

export default function App() {
  const [next, setNext] = useState<string | null>();
  const revision = useCatalogRefresh(next);
  const [pieces, setPieces] = useState<CatalogProduct[]>([]);
  useEffect(() => {
    let active = true;
    vitrine({ p_marca: 'rivoxel', p_ordem: 'novos' })
      .then(data => { if (active) { setNext(data.proxima); setPieces(data.produtos.filter(piece => piece.imagens[0] || piece.imagem_externa).slice(0, 4)); } })
      .catch(() => { if (active) setPieces([]); });
    return () => { active = false; };
  }, [revision]);
  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const root = document.querySelector('.site-shell');
    if (!root) return;
    const elements = root.querySelectorAll('[data-reveal]');
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); }
    }), { threshold: 0.08 });
    root.classList.add('motion-ready');
    elements.forEach(element => observer.observe(element));
    return () => { observer.disconnect(); root.classList.remove('motion-ready'); };
  }, [pieces]);
  return <div className="site-shell" id="inicio">
    <div className="landing-intro">
    <Header />
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy"><h1 id="hero-title">Transformamos<br />ideias em peças<br />únicas com<br /><em>impressão 3D</em></h1><p className="hero-lead">Peças decorativas, organizadores e presentes criativos feitos em impressão 3D.</p><div className="hero-actions"><a className="button button-dark" href={urls.catalog}><span className="button-layers" aria-hidden="true">◇</span> Ver catálogo <Arrow /></a><a className="text-link" href="#colecoes">Conheça nossos produtos</a></div></div>
        <div className="hero-scene" role="img" aria-label="Colecionáveis geek em impressão 3D em uma composição azul" />
      </section>
    </div>
    <main>
      <section className="collection-section section-pad" id="colecoes" aria-label="Produtos Rivoxel">
        <div className="piece-grid">{pieces.map((piece, index) => <article className="piece" data-reveal key={piece.id}><a className="piece-image" href={urls.product(piece.slug)} aria-label={`${piece.nome}: ver detalhes`}><img src={piece.imagens[0] ? catalogImageUrl(piece.imagens[0].miniatura) : piece.imagem_externa || ''} alt={piece.imagens[0]?.alt || piece.nome} loading="lazy" /><span className="piece-index">0{index + 1}</span><span className="piece-arrow" aria-hidden="true">↗</span></a><div className="piece-heading"><h3>{piece.nome}</h3>{piece.resumo && <p>{piece.resumo}</p>}{piece.oferta && <CatalogPrice product={piece} />}</div></article>)}</div>
      </section>

      <section className="about-rava" id="sobre" data-reveal aria-labelledby="about-title">
        <div className="about-rava-image"><img src={home} alt="Colecionável Pato Kratos em impressão 3D" loading="lazy" /><span>CRIATIVIDADE EM CADA CAMADA</span></div>
        <div className="about-rava-copy"><p className="about-rava-eyebrow">PRAZER, SOMOS A Rivoxel</p><h2 id="about-title">Ideias que ganham<br /><em>lugar na sua vida.</em></h2><p>Somos um estúdio criativo de impressão 3D. Transformamos ideias em peças decorativas, organizadores e presentes para trazer personalidade aos pequenos momentos do dia a dia.</p><div className="about-rava-values"><span>✧ Criatividade</span><span>◇ Impressão 3D</span><span>♡ Para presentear</span></div><a href={urls.catalog} className="under-link">Conheça nossas peças <Arrow /></a></div>
      </section>

      <section className="reviews-invitation" data-reveal aria-labelledby="reviews-title"><div className="reviews-invitation-icon" aria-hidden="true">✳</div><div className="reviews-invitation-copy"><p>FEITO COM CARINHO, COMPARTILHADO POR VOCÊ</p><h2 id="reviews-title">Sua experiência faz parte da nossa história.</h2><span>Conheça as criações da Rivoxel no Instagram.</span></div><a href="https://www.instagram.com/rivoxel.3d/" target="_blank" rel="noopener noreferrer">Ver Instagram <Arrow /></a></section>

      <section className="catalog-invitation" data-reveal><div className="catalog-invitation-copy"><h2>Acesse nosso catálogo completo</h2><a href={urls.catalog}>Ver catálogo da Rivoxel <Arrow /></a></div></section>
    </main>
    <footer className="footer" id="contato"><div className="footer-top"><div className="footer-brand"><img src={logo} alt="Rivoxel" /></div><p className="footer-description">Peças em impressão 3D que<br />decoram, organizam e inspiram.</p><div className="footer-contact"><strong>Acompanhe a Rivoxel</strong><a href="https://www.instagram.com/rivoxel.3d/" target="_blank" rel="noopener noreferrer">Instagram ↗</a><a href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a><a href="tel:+5521984470594">(21) 98447-0594</a></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} Rivoxel</span><div><a href="#inicio">Voltar ao topo ↑</a></div></div></footer>
  </div>;
}
