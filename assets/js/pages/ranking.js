// 0.11.1: página Ranking. Os espectadores mais ativos por pontos ganhos, mensagens no chat, tempo assistido,
// subs/membros, bits e Super Chats, por período (hoje, semana, mês, sempre) e plataforma.
// Os números vêm do servidor (GET /api/points/ranking); quem está em "Quem não ganha pontos" não aparece.
import { t, getLang } from '../i18n.js';
import { api } from '../session.js';
import { esc, errorText } from '../util.js';
import { LOGO } from '../icons.js';
import { requireLogin, headHtml, noticer, dashRealtime } from './live-common.js';
import { onLeavePage } from '../page-life.js';

const METRICS = ['points', 'messages', 'watch', 'subs', 'bits', 'superchat'];
const PERIODS = ['day', 'week', 'month', 'all'];
const PLATFORMS = ['all', 'twitch', 'youtube'];
const KEY = 'sf.ranking';
const REFRESH_MS = 30_000;

/** Minutos -> "2 h 05 min" / "45 min". */
export function fmtWatch(min) {
  const m = Math.floor(Number(min) || 0);
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

export async function initRankingPage(root) {
  const box = root.querySelector('#lv-root');
  const me = await requireLogin(box, 'rk.title', 'rk.needLogin', () => initRankingPage(root));
  if (!me) return;
  box.innerHTML = headHtml('rk.title', 'rk.lead');
  const show = noticer(box);
  let st = { metric: 'points', period: 'week', platform: 'all' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* sem armazenamento */ }
  if (!METRICS.includes(st.metric)) st.metric = 'points';
  if (!PERIODS.includes(st.period)) st.period = 'week';
  if (!PLATFORMS.includes(st.platform)) st.platform = 'all';

  const sel = (name, list) => `<label class="ed-field"><span>${esc(t(`rk.${name}`))}</span><select data-f="${name}">
    ${list.map((v) => `<option value="${v}" ${st[name] === v ? 'selected' : ''}>${esc(t(`rk.${name}.${v}`))}</option>`).join('')}</select></label>`;
  box.insertAdjacentHTML('beforeend', `
    <div class="panel rk-panel">
      <div class="lv-row rk-filters">
        ${sel('metric', METRICS)}
        <div class="rk-periods" role="group" aria-label="${esc(t('rk.period'))}">
          ${PERIODS.map((p) => `<button type="button" class="gb-btn small" data-period="${p}" aria-pressed="${st.period === p}">${esc(t(`rk.period.${p}`))}</button>`).join('')}
        </div>
        ${sel('platform', PLATFORMS)}
        <button type="button" class="gb-btn small" data-refresh>${esc(t('rk.refresh'))}</button>
      </div>
      <p class="auth-small" data-hint></p>
      <div class="lv-table-wrap"><table class="lv-table rk-table">
        <thead><tr><th>#</th><th>${esc(t('rk.col.name'))}</th><th data-col-value></th><th>${esc(t('rk.col.pts'))}</th></tr></thead>
        <tbody data-rows></tbody>
      </table></div>
      <p class="auth-small">${esc(t('rk.note'))} <a href="#pontos">${esc(t('rk.exclLink'))}</a></p>
    </div>`);
  const $ = (s) => box.querySelector(s);

  const nf = (n, d = 0) => Number(n || 0).toLocaleString(getLang() === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });
  const value = (v) => (st.metric === 'watch' ? fmtWatch(v) : st.metric === 'superchat' ? nf(v, 2) : nf(v));

  let seq = 0;
  async function load() {
    const my = (seq += 1);
    $('[data-col-value]').textContent = t(`rk.metric.${st.metric}`);
    $('[data-hint]').textContent = t(`rk.hint.${st.metric}`);
    box.querySelectorAll('[data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === st.period)));
    const q = new URLSearchParams({ metric: st.metric, period: st.period, platform: st.platform, limit: '100' });
    const r = await api(`/api/points/ranking?${q}`);
    if (my !== seq) return;
    if (!r.ok) {
      show(errorText((r.data && r.data.error) || 'offline'));
      return;
    }
    const rows = r.data.rows || [];
    $('[data-rows]').innerHTML = rows.length
      ? rows.map((x) => `<tr>
          <td>${x.rank}</td>
          <td><span class="lv-plat ${x.p === 'both' ? 'twitch' : esc(x.p)}">${LOGO[x.p === 'both' ? 'twitch' : x.p] || ''}</span>${x.p === 'both' ? `<span class="lv-plat youtube">${LOGO.youtube}</span>` : ''} ${esc(x.n)}</td>
          <td><strong>${esc(value(x.v))}</strong></td>
          <td>${esc(nf(x.pts))}</td></tr>`).join('')
      : `<tr><td colspan="4">${esc(t('rk.empty'))}</td></tr>`;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* sem armazenamento */ }
    load();
  }
  box.addEventListener('change', (ev) => {
    const f = ev.target.dataset && ev.target.dataset.f;
    if (!f) return;
    st[f] = ev.target.value;
    save();
  });
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-period]');
    if (b) { st.period = b.dataset.period; save(); return; }
    if (ev.target.closest('[data-refresh]')) load();
  });
  const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
  onLeavePage(() => clearInterval(timer));
  // ao vivo: quando os pontos mudam (mensagem "top"), atualiza no máximo a cada 5 s
  let soon = null;
  dashRealtime(box, (m) => {
    if (m.t !== 'top' || soon) return;
    soon = setTimeout(() => { soon = null; load(); }, 5000);
  });
  load();
}
