// Páginas com conexão aberta (WebSocket, timers) registram aqui como fechar; o roteador chama ao trocar de página.
let cleanup = null;

export function onLeavePage(fn) {
  cleanup = fn;
}

export function runPageCleanup() {
  const fn = cleanup;
  cleanup = null;
  if (fn) {
    try { fn(); } catch (e) { console.warn('cleanup', e); }
  }
}
