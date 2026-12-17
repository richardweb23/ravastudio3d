import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = fileURLToPath(new URL(".", import.meta.url));

// Match the directory redirect used by the existing static hosting.
function linksDirectoryRoute() {
  const configure = server => { server.middlewares.use((req, res, next) => {
    const url = new URL(req.url, "http://localhost");
    if (!["/links", "/catalogo"].includes(url.pathname)) return next();
    res.writeHead(302, { Location: `${url.pathname}/${url.search}` });
    res.end();
  });
  };
  return { name: "links-directory-route", configureServer: configure, configurePreviewServer: configure };
}

export default defineConfig(({ mode }) => {
  const local = mode === "localtest";
  const envDir = local ? resolve(projectDir, "development") : resolve(projectDir);
  if (local) {
    const env = loadEnv(mode, envDir, "VITE_");
    let url;
    try { url = new URL(env.VITE_SUPABASE_URL); } catch { /* Validated below. */ }
    if (!url || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)) {
      throw new Error("Ambiente de testes exige Supabase local. Configure development/.env com URL localhost; produção foi bloqueada.");
    }
    if (!(env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY)) {
      throw new Error("Copie a chave pública do Supabase local para development/.env. Consulte LOCAL_DEVELOPMENT.md.");
    }
  }
  return {
  envDir,
  plugins: [react(), linksDirectoryRoute()],
  base: "./",
  build: {
    rollupOptions: {
      input: {
        site: resolve(projectDir, "index.html"),
        gestao: resolve(projectDir, "gestao/index.html"),
        ...(process.env.RAVA_PREVIEW_MODE !== "public" || process.env.RAVA_RELEASE_CONFIRMED === "production" ? {
          resultados: resolve(projectDir, "gestao/financeiro/resultados/index.html"),
        } : {}),
        links: resolve(projectDir, "links/index.html"),
        catalogo: resolve(projectDir, "catalogo/index.html"),
        ...(process.env.RAVA_PREVIEW_MODE === "staging" ? {
          rivoxelPreview: resolve(projectDir, "rivoxel-preview/index.html"),
          rivoxelCatalog: resolve(projectDir, "rivoxel-preview/catalogo/index.html"),
          rivoxelLinks: resolve(projectDir, "rivoxel-preview/links/index.html"),
        } : {}),
        ...(process.env.RAVA_MULTISITE_BUILD === "true" ? {
          rivoxelSite: resolve(projectDir, "rivoxel-site/index.html"),
          rivoxelSiteCatalog: resolve(projectDir, "rivoxel-site/catalogo/index.html"),
          rivoxelSiteLinks: resolve(projectDir, "rivoxel-site/links/index.html"),
        } : {}),
      },
    },
  },
  server: {
    host: local ? "127.0.0.1" : true,
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/backups/**", "**/.local-tools/**", "**/supabase/.temp/**", "**/tmp/**"] },
  },
  };
});
