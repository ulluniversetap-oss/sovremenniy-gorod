/**
 * Cloudflare Worker: принимает заявки с сайта sovgor.ru и отправляет в Telegram-группу.
 *
 * Переменные (Workers → Settings → Variables and Secrets):
 *   TG_BOT_TOKEN     — токен бота от @BotFather               (Secret)
 *   TG_CHAT_ID       — ID группы, например -1001234567890     (Secret)
 *   ALLOWED_ORIGINS  — https://sovgor.ru,https://www.sovgor.ru (Text)
 *
 * Мессенджер MAX (необязательно, без этих переменных заявки идут только в Telegram):
 *   MAX_BOT_TOKEN    — токен бота из MAX для партнёров (Secret)
 *   MAX_CHAT_ID      — ID группы MAX, например -73512345678901 (Secret)
 *   MAX_API_HOST     — необязательно, по умолчанию https://platform-api.max.ru
 */
const MAX_BODY = 4096;

function cors(origin, allowed) {
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (data, status, h) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...h } });
const esc = (v, max = 300) =>
  String(v == null ? '' : v).slice(0, max).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default {
  async fetch(request, env) {
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const h = cors(origin, allowed);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, h);
    if (!allowed.includes(origin)) return json({ ok: false, error: 'origin' }, 403, h);

    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: 'too_large' }, 413, h);
    let d;
    try { d = JSON.parse(raw); } catch (e) { return json({ ok: false, error: 'json' }, 400, h); }
    if (d.website) return json({ ok: true }, 200, h);

    const digits = String(d.phone || '').replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return json({ ok: false, error: 'phone' }, 400, h);

    const lines = ['🏠 <b>Новая заявка — «Современный город»</b>', '',
      '👤 Имя: ' + esc(d.name || '—', 80),
      '📞 Телефон: ' + esc(d.phone, 30)];
    if (d.zhk) lines.push('🏢 ЖК: ' + esc(d.zhk, 80));
    if (d.msg) lines.push('💬 Комментарий: ' + esc(d.msg, 600));
    if (d.page) lines.push('🔗 Страница: ' + esc(d.page, 200));

    const sendTg = () => {
      if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return Promise.resolve(null);
      return fetch('https://api.telegram.org/bot' + env.TG_BOT_TOKEN + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true }),
      }).then((r) => r.ok);
    };
    // MAX: POST /messages?chat_id=…, токен в заголовке Authorization, текст без HTML.
    const sendMax = () => {
      if (!env.MAX_BOT_TOKEN || !env.MAX_CHAT_ID) return Promise.resolve(null);
      const host = String(env.MAX_API_HOST || 'https://platform-api.max.ru').replace(/\/+$/, '');
      const plain = lines.join('\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      return fetch(host + '/messages?chat_id=' + encodeURIComponent(env.MAX_CHAT_ID), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: env.MAX_BOT_TOKEN },
        body: JSON.stringify({ text: plain.slice(0, 3900) }),
      }).then(async (r) => { if (!r.ok) console.log('max', r.status, (await r.text()).slice(0, 300)); return r.ok; });
    };

    const res = await Promise.allSettled([sendTg(), sendMax()]);
    const ok = res.map((x) => (x.status === 'fulfilled' ? x.value : false));
    // успех, если ушло хотя бы в один настроенный канал
    if (!ok.some((v) => v === true)) return json({ ok: false, error: 'send' }, 502, h);
    return json({ ok: true }, 200, h);
  },
};
