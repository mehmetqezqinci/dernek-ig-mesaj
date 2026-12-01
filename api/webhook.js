import crypto from 'crypto';
export const config = { api: { bodyParser: false } };

const E = process.env;
const raw = (req) => new Promise((ok, no) => {
  const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no);
});
const sb = (path, opt = {}) => fetch(`${E.SUPABASE_URL}/rest/v1/${path}`, {
  ...opt,
  headers: { apikey: E.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${E.SUPABASE_SERVICE_KEY}`,
    'Content-Type': 'application/json', Prefer: 'return=representation', ...opt.headers }
});

async function profile(id) {
  try {
    const r = await fetch(`https://graph.instagram.com/v21.0/${id}?fields=name,username&access_token=${E.IG_ACCESS_TOKEN}`);
    return r.ok ? await r.json() : {};
  } catch { return {}; }
}

async function classify(text) {
  const fallback = { category: 'soru', priority: 'normal', summary: (text || '').slice(0, 80) };
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-5-5', max_tokens: 200,
        system: 'Bir yardım derneğinin Instagram DM sınıflandırıcısısın. SADECE JSON döndür: {"category":"yardim_talebi|bagis|gonulluluk|soru|isbirligi|spam","priority":"urgent|normal|low","summary":"en fazla 12 kelimelik Türkçe özet"}. urgent: açlık, barınma, sağlık, çocuk güvenliği gibi hemen ilgilenilmesi gereken durumlar.',
        messages: [{ role: 'user', content: text || '(metin yok, medya)' }]
      })
    });
    const d = await r.json();
    const t = d.content.map(c => c.text || '').join('').replace(/```json|```/g, '').trim();
    return { ...fallback, ...JSON.parse(t) };
  } catch { return fallback; }
}

async function whatsapp(m) {
  const clean = s => String(s || '-').replace(/[\n\r\t]+/g, ' ').replace(/ {2,}/g, ' ').slice(0, 200);
  const r = await fetch(`https://graph.facebook.com/v21.0/${E.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${E.WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: E.WA_TO, type: 'template',
      template: { name: E.WA_TEMPLATE, language: { code: 'tr' }, components: [{ type: 'body', parameters: [
        { type: 'text', text: clean(m.sender) },
        { type: 'text', text: clean(`${m.category} / ${m.priority}`) },
        { type: 'text', text: clean(m.text) }
      ] }] }
    })
  });
  return r.ok;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const q = req.query;
    return q['hub.verify_token'] === E.IG_VERIFY_TOKEN ? res.status(200).send(q['hub.challenge']) : res.status(403).end();
  }
  if (req.method !== 'POST') return res.status(405).end();

  const body = await raw(req);
  const sig = 'sha256=' + crypto.createHmac('sha256', E.IG_APP_SECRET).update(body).digest('hex');
  const got = req.headers['x-hub-signature-256'] || '';
  if (got.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(sig))) return res.status(401).end();

  const events = (JSON.parse(body).entry || []).flatMap(e => e.messaging || []);
  const get = async p => (await sb(p)).json();
  for (const ev of events) {
    try {
      if (!ev.message || ev.message.is_echo) continue;
      const mid = ev.message.mid, igsid = ev.sender.id;
      if ((await get(`messages?external_message_id=eq.${encodeURIComponent(mid)}&select=id`)).length) continue;
      const text = ev.message.text || (ev.message.attachments ? '[medya/ek]' : '');
      const sentAt = new Date(ev.timestamp || Date.now()).toISOString();

      let conv = (await get(`conversations?external_thread_id=eq.${igsid}&select=id,status,contacts(full_name,instagram_username)`))[0];
      if (!conv) {
        const p = await profile(igsid);
        const [contact] = await (await sb('contacts', { method: 'POST', body: JSON.stringify({
          full_name: p.name || p.username || 'Instagram kullanıcısı', instagram_username: p.username || null, preferred_contact: 'instagram' }) })).json();
        [conv] = await (await sb('conversations', { method: 'POST', body: JSON.stringify({
          contact_id: contact.id, platform: 'instagram', external_thread_id: igsid, status: 'open', last_message_at: sentAt }) })).json();
        conv.contacts = contact;
      }
      const sender = conv.contacts?.full_name || conv.contacts?.instagram_username || igsid;
      const c = await classify(text);
      const [saved] = await (await sb('messages', { method: 'POST', body: JSON.stringify({
        conversation_id: conv.id, external_message_id: mid, direction: 'inbound', sender_name: sender, body: text,
        sent_at: sentAt, ai_summary: c.summary, ai_category: c.category, priority: c.priority }) })).json();
      await sb(`conversations?id=eq.${conv.id}`, { method: 'PATCH', body: JSON.stringify({
        last_message_at: sentAt, ...(conv.status === 'closed' ? { status: 'open' } : {}) }) });

      if (E.NOTIFY_MODE === 'urgent' && c.priority !== 'urgent') continue;
      if (await whatsapp({ sender, text, ...c })) await sb(`messages?id=eq.${saved.id}`, { method: 'PATCH', body: JSON.stringify({ notified: true }) });
    } catch (e) { console.error('mesaj işlenemedi', e); }
  }
  res.status(200).end();
}
