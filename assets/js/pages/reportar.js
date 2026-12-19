// Reportar / Sugestão: formulário próprio, o mesmo das wikis (assets/js/report-form.js)
import { mountReportForm } from '../report-form.js';

export function initReportPage(root, params) {
  const box = root.querySelector('#report-form');
  if (!box) return;
  mountReportForm(box, {
    site: 'streamfantas',
    kind: params.get('tipo') === 'sugestao' ? 'idea' : 'bug',
    page: params.get('pagina') || ''
  });
}