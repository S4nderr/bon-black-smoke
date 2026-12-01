/* Bonweergave voor elke bon: leest de bon uit de link (achter het #), bouwt de regels
   en vult de bedragen in. De pagina zelf regelt de opmaak, het printen en de stempel. */
(function () {
  'use strict';

  var D = window.BonData;
  var bon = D.decode(location.hash.replace(/^#/, ''));
  var num = D.num, eur = D.eur;

  window.BonKey = bon ? 'bon-' + bon.id : 'bon-geen';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  if (!bon) {
    document.documentElement.classList.add('geen-bon');
    onReady(function () {
      document.getElementById('kop-naam').textContent = 'Geen bon';
      var list = document.querySelector('[data-bon="list"]');
      list.appendChild(el('p', 'leeg', 'Deze link bevat geen geldige bon. Vraag de maker om de link opnieuw te sturen.'));
      var a = el('a', 'btn', 'Maak zelf een bon');
      a.href = '../maak/';
      list.appendChild(a);
    });
    return;
  }

  var KEY = window.BonKey;
  var pay = D.payInfo(bon.pay);
  var FRACTIONS = [[1, 4], [1, 3], [1, 2]];
  var FRACTIONS_SAMEN = [[1, 6], [1, 5], [1, 4], [1, 3], [1, 2]];

  // soort: 0 = gewoon, 1 = voor de hele groep (telt altijd mee), 2 = samen (alleen te delen)
  var ITEMS = [], GROUP = [];
  bon.rows.forEach(function (r, i) {
    var item = { id: 'r' + i, name: r.name, cents: r.cents, qty: r.qty, kind: r.kind, note: r.note };
    item.base = r.kind === 2 ? r.cents * r.qty : r.cents;      // waar een deel van genomen wordt
    if (r.kind === 1) { item.share = Math.round(r.cents * r.qty / bon.payers); GROUP.push(item); }
    else ITEMS.push(item);
  });
  var tipShare = bon.tip ? Math.round(bon.tip / bon.payers) : 0;
  var fixed = tipShare + GROUP.reduce(function (s, g) { return s + g.share; }, 0);

  function optionsFor(item) {
    var opts = [];
    (item.kind === 2 ? FRACTIONS_SAMEN : FRACTIONS).forEach(function (f) {
      opts.push({ key: f[0] + '/' + f[1], label: f[0] + '/' + f[1], n: f[0], d: f[1] });
    });
    if (item.kind !== 2) {
      for (var k = 1; k <= Math.min(item.qty, 10); k++) opts.push({ key: k + '/1', label: k + 'x', n: k, d: 1 });
    }
    return opts;
  }
  function lineCents(item, opt) { return opt ? Math.round(item.base * opt.n / opt.d) : 0; }

  function load() {
    var out = {};
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      ITEMS.forEach(function (it) {
        if (optionsFor(it).some(function (o) { return o.key === raw[it.id]; })) out[it.id] = raw[it.id];
      });
    } catch (e) { /* geen opslag: de pagina begint leeg */ }
    return out;
  }
  var state = load(), waiting = {}, nodes = {};
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* idem */ } }

  function buildHeader() {
    var naam = document.getElementById('kop-naam');
    naam.textContent = bon.name;
    naam.className = 'jm ' + (bon.name.length <= 8 ? 'g1' : bon.name.length <= 14 ? 'g2' : bon.name.length <= 24 ? 'g3' : 'g4');
    document.getElementById('kop').setAttribute('aria-label', bon.name);
    var sub = document.getElementById('kop-sub');
    sub.textContent = bon.sub;
    sub.hidden = !bon.sub;
    document.getElementById('meta-l').textContent = bon.date;
    document.getElementById('meta-r').textContent = bon.payers > 1 ? bon.payers + ' betalers' : '';
    document.title = 'Bon ' + bon.name + ': wat had jij?';
  }

  function buildList(list) {
    var sec = el('section', 'grp');
    ITEMS.forEach(function (item) {
      var it = el('div', 'it');
      var row = el('button', 'row');
      row.type = 'button';
      var q = el('span', 'q'), tx = el('span', 'tx'), sub = el('span', 'sub'), amt = el('span', 'amt');
      tx.appendChild(el('span', 'nm', item.name));
      tx.appendChild(sub);
      row.appendChild(q); row.appendChild(tx); row.appendChild(amt);
      row.addEventListener('click', function () {
        if (state[item.id] || waiting[item.id]) { delete state[item.id]; delete waiting[item.id]; }
        else if (item.kind !== 2) state[item.id] = '1/1';
        else waiting[item.id] = true;
        save(); render();
      });
      it.appendChild(row);

      var seg = el('div', 'seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Jouw deel van ' + item.name);
      var opts = optionsFor(item).map(function (opt) {
        var b = el('button', 'sg');
        b.type = 'button';
        var bx = el('span', 'bx');
        bx.setAttribute('aria-hidden', 'true');
        b.appendChild(bx);
        b.appendChild(el('span', 'lb', opt.label));
        b.addEventListener('click', function () {
          state[item.id] = opt.key; delete waiting[item.id];
          save(); render();
        });
        seg.appendChild(b);
        opt.node = b;
        return opt;
      });
      it.appendChild(seg);
      sec.appendChild(it);
      nodes[item.id] = { it: it, row: row, q: q, sub: sub, amt: amt, seg: seg, opts: opts };
    });
    list.appendChild(sec);
  }

  function srow(label, small, value, cls, dataBon) {
    var row = el('div', 'srow' + (cls ? ' ' + cls : ''));
    var left = el('span', '', label);
    if (small) left.appendChild(el('small', '', small));
    var right = el('span', '', value || '');
    if (dataBon) right.setAttribute('data-bon', dataBon);
    row.appendChild(left); row.appendChild(right);
    return row;
  }

  function buildSummary() {
    var som = document.getElementById('som');
    if (fixed > 0) som.appendChild(srow('Subtotaal', '', '', '', 'sub'));
    GROUP.forEach(function (g) {
      som.appendChild(srow(g.name, 'Voor de groep: ' + eur(g.cents * g.qty) + ' : ' + bon.payers, eur(g.share), 'vast'));
    });
    if (tipShare) som.appendChild(srow('Fooi', eur(bon.tip) + ' : ' + bon.payers, eur(tipShare), 'vast'));
    som.appendChild(srow('TOTAAL', '', '', 'tot', 'total'));
  }

  function buildPay() {
    var note = document.getElementById('pay-note');
    if (!pay) {
      document.body.classList.add('nopay');
      note.textContent = bon.pay ? 'De betaallink van deze bon is niet van een bekende betaaldienst.' : 'Geen betaallink bij deze bon. Kopieer het bedrag hieronder.';
      return;
    }
    note.textContent = 'Je betaalt via ' + pay.naam + ' (' + pay.host + ').';
    var links = document.querySelectorAll('[data-bon="pay"]');
    for (var i = 0; i < links.length; i++) {
      links[i].href = pay.url;
      links[i].target = '_blank';
      links[i].rel = 'noopener';
      // Het bedrag gaat op het klembord zodra iemand naar de betaalpagina gaat.
      links[i].addEventListener('click', function () {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(num(render())).catch(function () {});
        } catch (e) { /* dan typt de betaler het zelf */ }
      });
    }
  }

  function setText(name, text) {
    var found = document.querySelectorAll('[data-bon="' + name + '"]');
    for (var i = 0; i < found.length; i++) found[i].textContent = text;
  }

  function render() {
    var picks = 0, picked = 0;
    ITEMS.forEach(function (item) {
      var n = nodes[item.id], chosen = null;
      n.opts.forEach(function (o) {
        var hit = o.key === state[item.id];
        o.node.setAttribute('aria-pressed', hit ? 'true' : 'false');
        if (hit) chosen = o;
      });
      var wait = !chosen && !!waiting[item.id];
      var cents = lineCents(item, chosen);
      picks += cents;
      if (chosen) picked++;
      n.it.classList.toggle('on', !!chosen);
      n.it.classList.toggle('wait', wait);
      n.row.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      n.row.setAttribute('aria-expanded', chosen || wait ? 'true' : 'false');
      n.seg.hidden = !(chosen || wait);
      n.q.textContent = chosen ? chosen.label : (wait ? '?' : String(item.qty));
      n.amt.textContent = chosen ? num(cents) : num(item.base);
      if (wait) n.sub.textContent = 'Kruis je deel aan';
      else if (chosen && chosen.d > 1) n.sub.textContent = 'van ' + num(item.base);
      else if (chosen && chosen.n > 1) n.sub.textContent = chosen.n + ' x ' + num(item.cents);
      else n.sub.textContent = item.kind === 2 ? 'samen' : item.note;
    });
    var total = picks + fixed;
    document.documentElement.classList.toggle('has-pick', picked > 0);
    setText('total', eur(total));
    setText('sub', eur(picks));
    setText('count', picked === 0
      ? (fixed ? 'Alleen het vaste deel' : 'Nog niets')
      : picked + (picked === 1 ? ' regel' : ' regels') + (fixed ? ' + vast deel' : ''));
    return total;
  }

  onReady(function () {
    buildHeader();
    buildList(document.querySelector('[data-bon="list"]'));
    buildSummary();
    buildPay();

    var copy = document.querySelector('[data-bon="copy"]');
    if (copy) {
      var label = copy.textContent;
      copy.addEventListener('click', function () {
        var text = num(render());
        function done(msg) { copy.textContent = msg; setTimeout(function () { copy.textContent = label; }, 1800); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { done(text + ' gekopieerd'); }, function () { done('Kopiëren lukt niet'); });
        } else done('Kopiëren lukt niet');
      });
    }
    var reset = document.querySelector('[data-bon="reset"]');
    if (reset) reset.addEventListener('click', function () { state = {}; waiting = {}; save(); render(); });

    render();
    window.BonBedrag = function () { return num(render()); };
  });
})();
