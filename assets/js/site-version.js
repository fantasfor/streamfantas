// 0.10.3: versão do site (o ?v= do script principal em index.html / overlay.html).
// Os arquivos buscados por fetch (menu, páginas, notas) levam a mesma versão no endereço: assim cada versão nova
// já traz o menu e as páginas novas, mesmo se o navegador ou a CDN do GitHub Pages guardou uma cópia antiga.
function readVersion() {
  if (!globalThis.document) return '';
  const s = document.querySelector('script[type="module"][src*="?v="]');
  if (!s) return '';
  try { return new URL(s.src, location.href).searchParams.get('v') || ''; } catch (e) { return ''; }
}

export const SITE_VERSION = readVersion();

/** Endereço com ?v=<versão do site> (ou &v= se já tiver parâmetros). */
export function withVersion(path) {
  if (!SITE_VERSION) return path;
  return `${path}${path.includes('?') ? '&' : '?'}v=${encodeURIComponent(SITE_VERSION)}`;
}
