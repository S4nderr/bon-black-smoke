/* Maak-pagina: regels invoeren (scannen, plakken of typen), controleren en er een link van maken.
   De bon zit in de link zelf; er wordt niets op een server bewaard. */
(function () {
  'use strict';

  var D = window.BonData;
  var config = window.BonConfig || {};
  var LIST_KEY = 'bon-maak-lijst', CODE_KEY = 'bon-scan-code';
  var KINDS = [[0, 'Aan te strepen'], [1, 'Voor de hele groep'], [2, 'Samen te delen']];
  var rows = [];          // { qty, name, price, kind, note }
  var editId = null;      // bon die wordt aangepast; nieuwe bon krijgt een nieuw nummer
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function say(id, text, kind) {
    var n = $(id);
    n.textContent = text || '';
    n.className = 'melding' + (kind ? ' ' + kind : '');
  }

  /* ---------- regels in het formulier ---------- */
  function renderRows() {
    var box = $('rijen');
    box.textContent = '';
    rows.forEach(function (r, i) {
      var card = el('div', 'rij');
      var a = el('div', 'rij-a'), b = el('div', 'rij-b');
      function field(type, value, label, on, extra) {
        var inp = el('input');
        inp.type = type;
        inp.value = value;
        inp.setAttribute('aria-label', label + ' van regel ' + (i + 1));
        inp.autocomplete = 'off';
        if (extra) Object.keys(extra).forEach(function (k) { inp.setAttribute(k, extra[k]); });
        inp.addEventListener('input', function () { on(inp.value); update(); });
        return inp;
      }
      a.appendChild(field('number', r.qty, 'Aantal', function (v) { r.qty = v; }, { min: 1, max: 99, inputmode: 'numeric' }));
      a.appendChild(field('text', r.name, 'Naam', function (v) { r.name = v; }, { maxlength: 60 }));
      a.appendChild(field('text', r.price, 'Prijs per stuk', function (v) { r.price = v; }, { inputmode: 'decimal', placeholder: '0,00' }));
      var sel = el('select');
      sel.setAttribute('aria-label', 'Soort regel ' + (i + 1));
      KINDS.forEach(function (k) { var o = el('option', '', k[1]); o.value = k[0]; sel.appendChild(o); });
      sel.value = String(r.kind);
      sel.addEventListener('change', function () { r.kind = Number(sel.value); update(); });
      b.appendChild(sel);
      b.appendChild(field('text', r.note, 'Opmerking', function (v) { r.note = v; }, { maxlength: 60, placeholder: 'opmerking' }));
      var del = el('button', 'weg', '×');
      del.type = 'button';
      del.setAttribute('aria-label', 'Verwijder regel ' + (i + 1));
      del.addEventListener('click', function () { rows.splice(i, 1); renderRows(); update(); });
      b.appendChild(del);
      card.appendChild(a); card.appendChild(b);
      box.appendChild(card);
      r.card = card;
    });
  }
  function addRow(r) {
    rows.push({ qty: String(r && r.qty || 1), name: r && r.name || '', price: r && r.price || '', kind: r && r.kind || 0, note: r && r.note || '' });
  }

  /* ---------- formulier lezen en controleren ---------- */
  function readForm() {
    var errors = [], out = [];
    rows.forEach(function (r, i) {
      var name = r.name.trim(), price = r.price.trim();
      r.card.classList.remove('fout');
      if (!name && !price) return;                       // lege regel telt niet mee
      var cents = D.parseMoney(price), qty = Number(r.qty);
      var bad = !name || cents === null || cents < 1 || Math.floor(qty) !== qty || qty < 1 || qty > 99;
      if (bad) { r.card.classList.add('fout'); errors.push('Regel ' + (i + 1) + ' klopt niet: vul een naam, een aantal en een prijs boven 0 in.'); return; }
      out.push({ name: name, cents: cents, qty: qty, kind: r.kind, note: r.note.trim() });
    });
    var name = $('f-naam').value.trim();
    if (!name) errors.push('Vul de naam van de zaak in.');
    if (!out.length) errors.push('Zet er minstens één regel in.');
    var payers = Number($('f-betalers').value);
    if (Math.floor(payers) !== payers || payers < 1 || payers > 30) errors.push('Het aantal betalers moet tussen 1 en 30 liggen.');
    var tipText = $('f-fooi').value.trim(), tip = 0;
    if (tipText) { tip = D.parseMoney(tipText); if (tip === null || tip < 0) { errors.push('De fooi is geen geldig bedrag.'); tip = 0; } }
    var hasGroup = out.some(function (r) { return r.kind === 1; });
    if ((tip > 0 || hasGroup) && payers < 2) errors.push('Met een fooi of een regel voor de hele groep zijn minstens 2 betalers nodig.');
    if (out.length && !out.some(function (r) { return r.kind !== 1; }) && !hasGroup) errors.push('Zet er minstens één regel in.');
    var payText = $('f-pay').value.trim(), pay = '';
    if (payText) {
      var info = D.payInfo(payText);
      if (info) pay = info.url; else errors.push('De betaallink is niet van een bekende betaaldienst.');
    }
    return {
      errors: errors,
      bon: { id: editId || newId(), name: name, sub: $('f-sub').value.trim(), date: $('f-datum').value.trim(), payers: payers, tip: tip, pay: pay, rows: out }
    };
  }

  function update() {
    var sum = 0;
    rows.forEach(function (r) {
      var c = D.parseMoney(r.price.trim()), q = Number(r.qty);
      if (c !== null && c > 0 && q >= 1) sum += c * q;
    });
    $('som-regels').textContent = D.eur(sum);
    var totalText = $('f-totaal').value.trim();
    if (!totalText) say('som-check', '');
    else {
      var total = D.parseMoney(totalText);
      if (total === null) say('som-check', 'Het totaal is geen geldig bedrag.', 'fout');
      else if (total === sum) say('som-check', 'Klopt met de kassabon.', 'goed');
      else say('som-check', 'Verschil van ' + D.eur(Math.abs(total - sum)) + ': de regels tellen op tot ' + D.eur(sum) + '.', 'fout');
    }
    var payText = $('f-pay').value.trim();
    if (!payText) say('pay-check', '');
    else {
      var info = D.payInfo(payText);
      if (info) say('pay-check', 'Betaallink van ' + info.naam + '.', 'goed');
      else say('pay-check', 'Deze link wordt niet gebruikt: alleen Tikkie, bunq.me, PayPal.me en betaalverzoeken van banken.', 'fout');
    }
    return sum;
  }

  function newId() {
    var abc = 'abcdefghijklmnopqrstuvwxyz0123456789', bytes = new Uint8Array(6), id = '';
    crypto.getRandomValues(bytes);
    for (var i = 0; i < bytes.length; i++) id += abc[bytes[i] % abc.length];
    return id;
  }

  /* ---------- geplakte tekst naar regels ---------- */
  var SKIP = /^(sub)?totaal\b|^algemeen totaal|^btw\b|^pin\b|^contant\b|^maestro\b|^v-?pay\b|^betaald\b|^wisselgeld\b|^te betalen\b|^totaal\b/i;
  function parseLine(line) {
    var s = line.trim();
    if (!s) return null;
    var money = [], m;
    var re = /(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+[.,]\d{2})\s*$/;
    while (money.length < 2 && (m = re.exec(s))) {
      money.unshift(D.parseMoney(m[1]));
      s = s.slice(0, m.index).replace(/[€\s]+$/, '');
    }
    if (!money.length || money.indexOf(null) > -1) return null;
    if (SKIP.test(s)) return { total: money[money.length - 1], isTotal: /totaal/i.test(s) && !/^sub/i.test(s) };
    var qty = 1, explicit = false;
    if ((m = /^(\d{1,2})\s*[x×]\s*(?=\S)/i.exec(s))) { qty = Number(m[1]); s = s.slice(m[0].length); explicit = true; }
    else if ((m = /\s+[x×]\s*(\d{1,2})$/i.exec(s)) || (m = /\s+(\d{1,2})\s*[x×]$/i.exec(s))) { qty = Number(m[1]); s = s.slice(0, m.index); explicit = true; }
    else if ((m = /^(\d{1,2})\s+(?=\S)/.exec(s))) {
      var lead = Number(m[1]);
      // "1 9 to 1 Brisket 41,50 41,50": het eerste getal is het aantal als het met de prijzen klopt
      if (money.length < 2 || lead * money[0] === money[1]) { qty = lead; s = s.slice(m[0].length); }
    }
    var unit = money[0];
    if (money.length === 2 && !explicit && qty * unit !== money[1] && unit > 0 && money[1] % unit === 0 && money[1] / unit <= 99) qty = money[1] / unit;
    if (money.length === 1 && qty > 1 && !explicit) { /* een prijs en een aantal: we lezen het als prijs per stuk */ }
    s = s.trim();
    if (!s || qty < 1) return null;
    if (unit <= 0) return { skipped: s };
    return { row: { qty: qty, name: s.slice(0, 60), price: D.num(unit), kind: 0, note: '' } };
  }
  function parsePaste(text) {
    var found = [], skipped = [], total = null;
    text.split(/\r?\n/).forEach(function (line) {
      var p = parseLine(line);
      if (!p) return;
      if (p.row) found.push(p.row);
      else if (p.skipped) skipped.push(p.skipped);
      else if (p.isTotal && total === null) total = p.total;
    });
    return { rows: found, skipped: skipped, total: total };
  }

  /* ---------- foto laten lezen door Claude (via het doorgeefluik) ---------- */
  function toJpeg(file) {
    // Verkleinen in de browser: sneller en goedkoper, en ruim scherp genoeg voor een kassabon
    return createImageBitmap(file).then(function (bmp) {
      var max = 2000, scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      var c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    });
  }
  var SCAN_ERRORS = {
    code: 'De code klopt niet.',
    limit: 'Vandaag is er al te vaak gescand. Typ of plak de regels, of probeer het morgen.',
    geen_bon: 'Op deze foto is geen kassabon te lezen. Probeer een scherpere foto.',
    te_groot: 'De foto is te groot.',
    weigering: 'De foto kon niet worden gelezen.',
    fout: 'Het lezen is mislukt. Probeer het opnieuw of typ de regels.'
  };
  function scan(file) {
    var code = $('scan-code').value.trim();
    if (!code) { say('scan-status', 'Vul eerst de code in.', 'fout'); return Promise.resolve(); }
    try { localStorage.setItem(CODE_KEY, code); } catch (e) { /* dan vul je hem volgende keer opnieuw in */ }
    say('scan-status', 'Bezig met lezen. Dit duurt ongeveer een halve minuut.');
    return toJpeg(file).then(function (data) {
      return fetch(config.scanUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code, media_type: 'image/jpeg', data: data })
      });
    }).then(function (res) { return res.json(); }).then(function (out) {
      if (!out || !out.ok) { say('scan-status', SCAN_ERRORS[out && out.error] || SCAN_ERRORS.fout, 'fout'); return; }
      fill(out.bon);
      say('scan-status', 'Gelezen: ' + out.bon.lines.length + ' regels. Controleer ze hieronder.' + (out.bon.remarks ? ' Opmerking: ' + out.bon.remarks : ''), 'goed');
    }).catch(function () { say('scan-status', SCAN_ERRORS.fout, 'fout'); });
  }
  function fill(b) {
    editId = null;
    rows = [];
    (b.lines || []).forEach(function (l) { addRow({ qty: l.quantity, name: l.name, price: D.num(l.unit_price_cents), kind: 0, note: l.note || '' }); });
    if (!rows.length) addRow();
    $('f-naam').value = b.store_name || '';
    $('f-sub').value = b.place || '';
    $('f-datum').value = b.date_time || '';
    $('f-totaal').value = b.total_cents ? D.num(b.total_cents) : '';
    $('f-fooi').value = b.tip_cents ? D.num(b.tip_cents) : '';
    renderRows(); update();
  }

  /* ---------- link maken, kort maken, mijn bonnen ---------- */
  function linkFor(hash) { return new URL('../b/', location.href).href + '#' + hash; }

  function readList() { try { return JSON.parse(localStorage.getItem(LIST_KEY) || '[]'); } catch (e) { return []; } }
  function writeList(list) { try { localStorage.setItem(LIST_KEY, JSON.stringify(list.slice(0, 40))); } catch (e) { /* zonder opslag geen lijstje */ } }
  function renderList() {
    var list = readList(), box = $('lijst');
    box.textContent = '';
    $('lijst-leeg').hidden = list.length > 0;
    list.forEach(function (item) {
      var bon = D.decode(item.hash);
      if (!bon) return;
      var card = el('div', 'mijn');
      card.appendChild(el('strong', '', bon.name));
      card.appendChild(el('span', 'hint', [bon.date, D.eur(D.billCents(bon) + bon.tip), bon.rows.length + (bon.rows.length === 1 ? ' regel' : ' regels')].filter(Boolean).join(', ')));
      var knoppen = el('div', 'mijn-knoppen');
      function knop(text, fn) { var b = el('button', '', text); b.type = 'button'; b.addEventListener('click', fn); knoppen.appendChild(b); return b; }
      knop('Open', function () { window.open(linkFor(item.hash), '_blank', 'noopener'); });
      knop('Pas aan', function () { loadBon(bon); window.scrollTo(0, $('f-naam').getBoundingClientRect().top + window.scrollY - 80); });
      var copyBtn = knop('Kopieer link', function () { copy(item.short || linkFor(item.hash), copyBtn, 'Kopieer link'); });
      knop('Verwijder', function () { writeList(readList().filter(function (x) { return x.id !== item.id; })); renderList(); });
      card.appendChild(knoppen);
      box.appendChild(card);
    });
  }
  function loadBon(bon) {
    editId = bon.id;
    rows = [];
    bon.rows.forEach(function (r) { addRow({ qty: r.qty, name: r.name, price: D.num(r.cents), kind: r.kind, note: r.note }); });
    $('f-naam').value = bon.name; $('f-sub').value = bon.sub; $('f-datum').value = bon.date;
    $('f-betalers').value = bon.payers; $('f-fooi').value = bon.tip ? D.num(bon.tip) : '';
    $('f-pay').value = bon.pay; $('f-totaal').value = '';
    $('uit').hidden = true;
    renderRows(); update();
  }
  function copy(text, button, label) {
    function done(msg) { button.textContent = msg; setTimeout(function () { button.textContent = label; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done('Gekopieerd'); }, function () { done('Lukt niet'); });
    else done('Lukt niet');
  }

  var current = null;   // { id, hash, short }
  function make() {
    var f = readForm();
    if (f.errors.length) { say('fout', f.errors[0], 'fout'); $('uit').hidden = true; return; }
    var hash = D.encode(f.bon);
    if (!hash) { say('fout', 'Deze bon kan niet in een link worden gezet. Controleer de velden.', 'fout'); return; }
    say('fout', '');
    editId = f.bon.id;
    current = { id: f.bon.id, hash: hash, short: '' };
    $('link').value = linkFor(hash);
    $('open').href = linkFor(hash);
    $('uit').hidden = false;
    say('link-status', 'De link is ' + linkFor(hash).length + ' tekens lang.');
    var list = readList().filter(function (x) { return x.id !== current.id; });
    list.unshift({ id: current.id, hash: hash });
    writeList(list); renderList();
  }
  function shorten() {
    if (!current) return;
    var long = linkFor(current.hash);
    say('link-status', 'Bezig met kort maken.');
    fetch('https://is.gd/create.php?format=json&url=' + encodeURIComponent(long)).then(function (r) { return r.json(); }).then(function (out) {
      if (!out || !out.shorturl) { say('link-status', 'Kort maken lukte niet' + (out && out.errormessage ? ': ' + out.errormessage : '.'), 'fout'); return; }
      current.short = out.shorturl;
      $('link').value = out.shorturl;
      say('link-status', 'Korte link gemaakt.', 'goed');
      var list = readList();
      list.forEach(function (x) { if (x.id === current.id) x.short = out.shorturl; });
      writeList(list);
    }).catch(function () { say('link-status', 'Kort maken lukte niet. De lange link werkt gewoon.', 'fout'); });
  }

  /* ---------- start ---------- */
  function showScan() {
    var on = !!config.scanUrl;
    $('scan-aan').hidden = !on;
    $('scan-uit').hidden = on;
    if (on) { try { $('scan-code').value = localStorage.getItem(CODE_KEY) || ''; } catch (e) { /* leeg */ } }
  }
  $('scan-file').addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if (f) scan(f); });
  $('plak-knop').addEventListener('click', function () {
    var p = parsePaste($('plak').value);
    if (!p.rows.length) { say('plak-status', 'Geen regels met een prijs gevonden.', 'fout'); return; }
    rows = rows.filter(function (r) { return r.name.trim() || r.price.trim(); });
    p.rows.forEach(addRow);
    if (p.total !== null && !$('f-totaal').value.trim()) $('f-totaal').value = D.num(p.total);
    renderRows(); update();
    say('plak-status', p.rows.length + (p.rows.length === 1 ? ' regel' : ' regels') + ' toegevoegd.' + (p.skipped.length ? ' Overgeslagen (korting of negatief bedrag, verwerk die zelf in de prijs): ' + p.skipped.join(', ') + '.' : ''), 'goed');
  });
  $('rij-erbij').addEventListener('click', function () { addRow(); renderRows(); update(); });
  ['f-totaal', 'f-pay', 'f-fooi', 'f-betalers'].forEach(function (id) { $(id).addEventListener('input', update); });
  $('maak').addEventListener('click', make);
  $('kort').addEventListener('click', shorten);
  $('kopieer').addEventListener('click', function () { copy($('link').value, $('kopieer'), 'Kopieer'); });

  addRow(); renderRows(); update(); renderList(); showScan();

  // Voor tests en voor het aanzetten van scannen zonder de pagina te herladen
  window.BonMaak = {
    parsePaste: parsePaste,
    setScanUrl: function (url) { config.scanUrl = url; showScan(); },
    scan: scan
  };
})();
