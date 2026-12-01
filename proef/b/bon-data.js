/* Gedeeld door de maak-pagina en de bonweergave: een bon in en uit een link halen,
   en controleren dat wat erin zit veilig en redelijk is. De hele bon zit in de link zelf. */
(function (root) {
  'use strict';

  // De betaalknop werkt alleen met links van bekende betaaldiensten.
  var PAY_HOSTS = {
    'tikkie.me': 'Tikkie',
    'bunq.me': 'bunq',
    'paypal.me': 'PayPal',
    'www.paypal.me': 'PayPal',
    'betaalverzoek.rabobank.nl': 'Rabobank',
    'www.ing.nl': 'ING',
    'betaalverzoek.asnbank.nl': 'ASN Bank',
    'betaalverzoek.snsbank.nl': 'SNS',
    'betaalverzoek.regiobank.nl': 'RegioBank'
  };

  function payInfo(url) {
    if (!url) return null;
    try {
      var u = new URL(String(url).trim());
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      var host = u.hostname.toLowerCase();
      var naam = PAY_HOSTS[host];
      if (!naam) return null;
      if (host === 'www.ing.nl' && u.pathname.indexOf('/payreq') !== 0) return null;
      return { url: u.href, host: host, naam: naam };
    } catch (e) {
      return null;
    }
  }

  function text(v, max) {
    return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
  }
  function int(v, min, max) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min && v <= max ? v : null;
  }

  /* Maakt van ruwe gegevens een nette bon, of null als er iets niet klopt. */
  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = text(raw.id, 12);
    if (!/^[a-z0-9]{4,12}$/.test(id)) return null;
    var name = text(raw.name, 60);
    if (!name) return null;
    var payers = int(raw.payers, 1, 30);
    var tip = int(raw.tip === undefined ? 0 : raw.tip, 0, 1000000);
    if (payers === null || tip === null) return null;
    if (!Array.isArray(raw.rows) || raw.rows.length < 1 || raw.rows.length > 60) return null;
    var rows = [];
    for (var i = 0; i < raw.rows.length; i++) {
      var r = raw.rows[i] || {};
      var rowName = text(r.name, 60);
      var cents = int(r.cents, 1, 10000000);
      var qty = int(r.qty, 1, 99);
      var kind = int(r.kind === undefined ? 0 : r.kind, 0, 2);
      if (!rowName || cents === null || qty === null || kind === null) return null;
      rows.push({ name: rowName, cents: cents, qty: qty, kind: kind, note: text(r.note, 60) });
    }
    var hasGroup = rows.some(function (r) { return r.kind === 1; });
    if ((hasGroup || tip > 0) && payers < 2) return null;
    if (!rows.some(function (r) { return r.kind !== 1; }) && !hasGroup) return null;
    var pay = payInfo(raw.pay);
    return {
      id: id, name: name, sub: text(raw.sub, 60), date: text(raw.date, 40),
      payers: payers, tip: tip, pay: pay ? pay.url : '', rows: rows
    };
  }

  function toBase64Url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(s) {
    var b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* Bon -> korte tekst voor achter het # in de link. */
  function encode(bon) {
    var b = normalize(bon);
    if (!b) return null;
    var compact = {
      v: 1, i: b.id, n: b.name, p: b.payers,
      r: b.rows.map(function (r) {
        var row = [r.name, r.cents, r.qty];
        if (r.kind || r.note) row.push(r.kind);
        if (r.note) row.push(r.note);
        return row;
      })
    };
    if (b.sub) compact.s = b.sub;
    if (b.date) compact.d = b.date;
    if (b.tip) compact.t = b.tip;
    if (b.pay) compact.u = b.pay;
    return toBase64Url(JSON.stringify(compact));
  }

  function decode(str) {
    if (!str || typeof str !== 'string' || str.length > 20000) return null;
    try {
      var c = JSON.parse(fromBase64Url(str));
      if (!c || c.v !== 1 || !Array.isArray(c.r)) return null;
      return normalize({
        id: c.i, name: c.n, sub: c.s, date: c.d, payers: c.p, tip: c.t || 0, pay: c.u,
        rows: c.r.map(function (r) {
          return Array.isArray(r) ? { name: r[0], cents: r[1], qty: r[2], kind: r[3] || 0, note: r[4] || '' } : null;
        })
      });
    } catch (e) {
      return null;
    }
  }

  /* Bedragen */
  function num(cents) { return (cents / 100).toFixed(2).replace('.', ','); }
  function eur(cents) { return '€ ' + num(cents); }
  // "14,50", "14.50", "€ 14,50", "1.234,56" -> centen; null als het geen bedrag is
  function parseMoney(s) {
    if (typeof s !== 'string') return null;
    var t = s.replace(/[€\s ]/g, '');
    if (!/^-?\d{1,3}(\.\d{3})*(,\d{1,2})?$|^-?\d+([.,]\d{1,2})?$/.test(t)) return null;
    if (/,/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    var v = Math.round(parseFloat(t) * 100);
    return isFinite(v) ? v : null;
  }

  /* Totaal van de bon zoals hij op papier staat (zonder fooi). */
  function billCents(bon) {
    return bon.rows.reduce(function (s, r) { return s + r.cents * r.qty; }, 0);
  }

  var api = { payInfo: payInfo, normalize: normalize, encode: encode, decode: decode, num: num, eur: eur, parseMoney: parseMoney, billCents: billCents, PAY_HOSTS: PAY_HOSTS };
  root.BonData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
