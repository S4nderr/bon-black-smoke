/* Doorgeefluik voor de maak-pagina (Cloudflare Worker).
   Krijgt een foto van een kassabon, laat Claude de regels lezen en geeft die terug.
   De API-sleutel staat als geheim in Cloudflare en komt nooit in de pagina.

   Geheimen en koppelingen (in te stellen in Cloudflare, zie STAPPEN.md):
     ANTHROPIC_API_KEY  geheim   je Anthropic API-sleutel
     SCAN_CODE          geheim   de code die je deelt met wie mag scannen
     SCAN_KV            KV       teller voor het aantal scans per dag
     DAY_LIMIT          tekst    optioneel, standaard 30 scans per dag
     ALLOWED_ORIGIN     tekst    optioneel, extra adres dat mag aanroepen

   Deze functie roept de API rechtstreeks met fetch aan en niet via de Anthropic-SDK:
   in de Cloudflare-website plak je een enkel bestand en is er geen stap die pakketten meebundelt. */

const ALLOWED_ORIGINS = ['https://s4nderr.github.io'];
const MODEL = 'claude-opus-5-5';
const API_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const DEFAULT_DAY_LIMIT = 30;
const MAX_IMAGE_BASE64 = 6000000;   // ongeveer 4,5 MB aan foto

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_receipt', 'store_name', 'place', 'date_time', 'lines', 'total_cents', 'tip_cents', 'remarks'],
  properties: {
    is_receipt: { type: 'boolean' },
    store_name: { type: 'string' },
    place: { type: 'string' },
    date_time: { type: 'string' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'quantity', 'unit_price_cents', 'note'],
        properties: {
          name: { type: 'string' },
          quantity: { type: 'integer' },
          unit_price_cents: { type: 'integer' },
          note: { type: 'string' }
        }
      }
    },
    total_cents: { type: 'integer' },
    tip_cents: { type: 'integer' },
    remarks: { type: 'string' }
  }
};

const SYSTEM = `You read a photo of a paper receipt (usually Dutch: a restaurant, bar or supermarket) so a group of friends can split the bill. A person reviews your result in a form before it is used, and the page adds up your lines and compares the sum with total_cents, so the lines should add up to the receipt total exactly.

Return:
- store_name: the name of the business as printed (for example "Black Smoke" or "Jumbo"). place: the town if it is printed, otherwise "".
- date_time: the date and time as printed, written as "dd.mm.yyyy hh:mm", otherwise "".
- lines: one entry per product. quantity is the number of units; unit_price_cents is the price for one unit in euro cents (when only a line total is printed, divide it by the quantity). Write names in normal capitalisation ("Aged Negroni", not "AGED NEGRONI") and drop internal product codes.
- Fold a line that belongs to another product into that product, so friends see one line per thing they had. A deposit (statiegeld) goes into the product it belongs to. A discount or modifier line with a negative amount (for example "Plain -1,50") is subtracted from the product it follows. Say what you did in that line's note, for example "incl. 0,15 statiegeld" or "korting 1,50 verwerkt"; leave note "" otherwise. When you cannot tell which product a discount belongs to, keep the products as printed and describe the leftover amount in remarks.
- total_cents: the amount to pay as printed on the receipt, in cents. tip_cents: a tip only when the receipt states one explicitly, otherwise 0.
- remarks: one short Dutch sentence for the reviewer when something is unreadable, uncertain or does not add up, otherwise "".
- is_receipt: false when the photo is not a receipt or nothing on it can be read; return an empty lines list in that case.

Leave out everything that is not a product or the total: VAT tables, payment and card details, terminal and transaction numbers, table numbers, and the names of staff or customers.`;

function corsHeaders(origin, env) {
  const allowed = ALLOWED_ORIGINS.concat(env.ALLOWED_ORIGIN ? [env.ALLOWED_ORIGIN] : []);
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'Origin' };
  if (allowed.includes(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'POST, OPTIONS';
    headers['access-control-allow-headers'] = 'content-type';
    headers['access-control-max-age'] = '86400';
  }
  return { headers, originOk: allowed.includes(origin) };
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

// Vergelijken zonder dat de duur verraadt hoeveel tekens kloppen
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

function text(v, max) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}
function whole(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}

/* Alleen doorlaten wat de maak-pagina verwacht, ook als het antwoord anders uitvalt. */
function cleanBon(raw) {
  const lines = [];
  for (const l of Array.isArray(raw && raw.lines) ? raw.lines.slice(0, 60) : []) {
    const name = text(l && l.name, 60);
    const quantity = whole(l && l.quantity, 1, 99);
    const unit = whole(l && l.unit_price_cents, 1, 10000000);
    if (name && quantity !== null && unit !== null) lines.push({ name, quantity, unit_price_cents: unit, note: text(l.note, 60) });
  }
  return {
    is_receipt: !!(raw && raw.is_receipt) && lines.length > 0,
    store_name: text(raw && raw.store_name, 60),
    place: text(raw && raw.place, 60),
    date_time: text(raw && raw.date_time, 40),
    lines,
    total_cents: whole(raw && raw.total_cents, 0, 100000000) || 0,
    tip_cents: whole(raw && raw.tip_cents, 0, 1000000) || 0,
    remarks: text(raw && raw.remarks, 200)
  };
}

function claudeRequest(env, mediaType, data, withFallback) {
  const headers = { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': API_VERSION };
  const body = {
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
        { type: 'text', text: 'Lees deze kassabon uit.' }
      ]
    }]
  };
  if (withFallback) {
    // Als de veiligheidscontrole van het model een foto weigert, neemt een ander model het over
    headers['anthropic-beta'] = FALLBACK_BETA;
    body.fallbacks = 'default';
  }
  return fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body) });
}

export default {
  cleanBon,
  async fetch(request, env) {
    const { headers, originOk } = corsHeaders(request.headers.get('Origin') || '', env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply({ ok: false, error: 'fout' }, 405, headers);
    if (!originOk) return reply({ ok: false, error: 'fout' }, 403, headers);
    if (!env.ANTHROPIC_API_KEY || !env.SCAN_CODE || !env.SCAN_KV) {
      console.log('bon-scan: een geheim of de KV-koppeling ontbreekt');
      return reply({ ok: false, error: 'fout' }, 500, headers);
    }

    let body;
    try { body = await request.json(); } catch (e) { return reply({ ok: false, error: 'fout' }, 400, headers); }
    if (!sameText(String((body && body.code) || ''), env.SCAN_CODE)) return reply({ ok: false, error: 'code' }, 401, headers);
    if (!body || typeof body.data !== 'string' || !/^image\/(jpeg|png|webp)$/.test(body.media_type) || !/^[A-Za-z0-9+/]+=*$/.test(body.data.slice(0, 200))) {
      return reply({ ok: false, error: 'fout' }, 400, headers);
    }
    if (body.data.length > MAX_IMAGE_BASE64) return reply({ ok: false, error: 'te_groot' }, 413, headers);

    // Dagteller: stopt als de code uitlekt of iemand blijft scannen
    const key = 'scans:' + new Date().toISOString().slice(0, 10);
    const used = Number(await env.SCAN_KV.get(key)) || 0;
    const limit = Number(env.DAY_LIMIT) || DEFAULT_DAY_LIMIT;
    if (used >= limit) return reply({ ok: false, error: 'limit' }, 429, headers);
    await env.SCAN_KV.put(key, String(used + 1), { expirationTtl: 172800 });

    let res;
    try {
      res = await claudeRequest(env, body.media_type, body.data, true);
      // Mocht de API de fallback-instelling niet accepteren, dan nog een keer zonder
      if (res.status === 400) res = await claudeRequest(env, body.media_type, body.data, false);
    } catch (e) {
      console.log('bon-scan: Anthropic niet bereikbaar');
      return reply({ ok: false, error: 'fout' }, 502, headers);
    }
    if (!res.ok) {
      let kind = '';
      try { kind = ((await res.json()).error || {}).type || ''; } catch (e) { /* geen JSON */ }
      console.log('bon-scan: Anthropic antwoordde', res.status, kind);
      return reply({ ok: false, error: 'fout' }, 502, headers);
    }

    const message = await res.json();
    if (message.stop_reason === 'refusal') return reply({ ok: false, error: 'weigering' }, 200, headers);
    if (message.stop_reason === 'max_tokens') return reply({ ok: false, error: 'fout' }, 200, headers);
    const answer = (message.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    let parsed;
    try { parsed = JSON.parse(answer); } catch (e) { return reply({ ok: false, error: 'fout' }, 200, headers); }
    const bon = cleanBon(parsed);
    if (!bon.is_receipt) return reply({ ok: false, error: 'geen_bon' }, 200, headers);
    return reply({ ok: true, bon }, 200, headers);
  }
};
