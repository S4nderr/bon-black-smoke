/* Gedeelde rekenkern voor de mockups. Elke mockup levert alleen opmaak;
   deze kern bouwt de regels in [data-bon="list"] en vult de bedragen in. */
(function () {
  'use strict';

  var TIKKIE = 'https://tikkie.me/pay/jba8bmmop7rt5h8gdrna';
  var TIP_CENTS = 2000;
  var PAYERS = 6;
  var BILL_CENTS = 47300;   // 460,00 - 7,00 water + 20,00 fooi
  var KEY = 'bon-black-smoke-2026-11-28';
  var FRACTIONS = [[1, 4], [1, 3], [1, 2]];
  var GLYPH = { '1/2': '½', '1/3': '⅓', '1/4': '¼', '1/5': '⅕', '1/6': '⅙' };
  var NBSP = ' ';
  // data-labels="plain" op de lijst: breuken als 1/2 in plaats van het breukteken
  var listEl = document.querySelector('[data-bon="list"]');
  var plain = !!listEl && listEl.getAttribute('data-labels') === 'plain';

  var GROUPS = [
    { title: 'Drinken', items: [
      { id: 'swinckels', name: 'Swinckels 0%', cents: 550, qty: 1, em: '🍺' },
      { id: 'labamba', name: 'La Bamba', cents: 550, qty: 2, max: 2, em: '🍺' },
      { id: 'negroni', name: 'Aged Negroni', cents: 1450, qty: 4, max: 4, em: '🥃' },
      { id: 'colazero', name: 'Coca-Cola Zero', cents: 300, qty: 1, em: '🥤' },
      { id: 'sprite', name: 'Sprite', cents: 300, qty: 1, em: '🥤' }
    ] },
    { title: 'Eten', items: [
      { id: 'burger', name: 'Birria Burger', cents: 2850, qty: 1, em: '🍔' },
      { id: 'brisket', name: '9 to 1 Brisket', cents: 4150, qty: 1, em: '🥩' },
      { id: 'platter', name: 'Beef Platters', cents: 24000, qty: 2, max: 0, together: true, em: '🍖',
        fractions: [[1, 6], [1, 5], [1, 4], [1, 3], [1, 2]] },
      { id: 'voodoo', name: 'Voodoo Fries', cents: 400, qty: 1, em: '🍟' },
      { id: 'plain', name: 'Plain Fries', cents: 250, qty: 1, em: '🍟' },
      { id: 'skewer', name: 'Bourdain Skewer', cents: 950, qty: 1, em: '🍢' },
      { id: 'taco', name: 'Birria Taco', cents: 1550, qty: 3, max: 3, em: '🌮' }
    ] }
  ];

  var ITEMS = [];
  GROUPS.forEach(function (g) { g.items.forEach(function (it) { ITEMS.push(it); }); });

  function maxOf(item) { return item.max === undefined ? 1 : item.max; }

  function optionsFor(item) {
    var opts = [];
    (item.fractions || FRACTIONS).forEach(function (f) {
      var key = f[0] + '/' + f[1];
      opts.push({ key: key, label: plain ? key : (GLYPH[key] || key), n: f[0], d: f[1] });
    });
    for (var k = 1; k <= maxOf(item); k++) {
      opts.push({ key: k + '/1', label: k + '×', n: k, d: 1 });
    }
    return opts;
  }

  function num(cents) { return (cents / 100).toFixed(2).replace('.', ','); }
  function eur(cents) { return '€' + NBSP + num(cents); }

  function lineCents(item, opt) {
    return opt ? Math.round(item.cents * opt.n / opt.d) : 0;
  }

  function restSub(item) {
    if (item.together) return item.qty + ' platters, samen';
    return item.qty > 1 ? item.qty + ' op de bon' : '';
  }

  function load() {
    var out = {};
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      ITEMS.forEach(function (it) {
        var ok = optionsFor(it).some(function (o) { return o.key === raw[it.id]; });
        if (ok) out[it.id] = raw[it.id];
      });
    } catch (e) { /* geen opslag: de pagina begint leeg */ }
    return out;
  }

  var state = load();
  var waiting = {};
  var nodes = {};
  var tipShare = Math.round(TIP_CENTS / PAYERS);

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* idem */ }
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function build(list) {
    GROUPS.forEach(function (group) {
      var sec = el('section', 'grp');
      sec.appendChild(el('h2', 'grp-t', group.title));
      var body = el('div', 'grp-b');
      group.items.forEach(function (item) {
        var it = el('div', 'it');
        var row = el('button', 'row');
        row.type = 'button';
        var ck = el('span', 'ck');
        var em = el('span', 'em', item.em);
        ck.setAttribute('aria-hidden', 'true');
        em.setAttribute('aria-hidden', 'true');
        var tx = el('span', 'tx');
        var sub = el('span', 'sub');
        tx.appendChild(el('span', 'nm', item.name));
        tx.appendChild(sub);
        var amt = el('span', 'amt');
        row.appendChild(ck);
        row.appendChild(em);
        row.appendChild(tx);
        row.appendChild(amt);
        row.addEventListener('click', function () {
          if (state[item.id] || waiting[item.id]) {
            delete state[item.id];
            delete waiting[item.id];
          } else if (maxOf(item) >= 1) {
            state[item.id] = '1/1';
          } else {
            waiting[item.id] = true;
          }
          save();
          render();
        });
        it.appendChild(row);

        var seg = el('div', 'seg');
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', 'Jouw deel van ' + item.name);
        var opts = optionsFor(item).map(function (opt) {
          var b = el('button', 'sg', opt.label);
          b.type = 'button';
          b.addEventListener('click', function () {
            state[item.id] = opt.key;
            delete waiting[item.id];
            save();
            render();
          });
          seg.appendChild(b);
          opt.node = b;
          return opt;
        });
        it.appendChild(seg);
        body.appendChild(it);
        nodes[item.id] = { it: it, row: row, sub: sub, amt: amt, seg: seg, opts: opts };
      });
      sec.appendChild(body);
      list.appendChild(sec);
    });
  }

  function setText(name, text) {
    var found = document.querySelectorAll('[data-bon="' + name + '"]');
    for (var i = 0; i < found.length; i++) found[i].textContent = text;
  }

  function render() {
    var total = tipShare;
    var picked = 0;
    ITEMS.forEach(function (item) {
      var n = nodes[item.id];
      var chosen = null;
      n.opts.forEach(function (o) {
        var hit = o.key === state[item.id];
        o.node.setAttribute('aria-pressed', hit ? 'true' : 'false');
        if (hit) chosen = o;
      });
      var wait = !chosen && !!waiting[item.id];
      var cents = lineCents(item, chosen);
      total += cents;
      if (chosen) picked++;
      n.it.classList.toggle('on', !!chosen);
      n.it.classList.toggle('wait', wait);
      n.row.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      n.row.setAttribute('aria-expanded', chosen || wait ? 'true' : 'false');
      n.seg.hidden = !(chosen || wait);
      n.amt.textContent = chosen ? eur(cents) : eur(item.cents);
      if (wait) n.sub.textContent = 'Kies je deel';
      else if (chosen && chosen.d > 1) n.sub.textContent = chosen.label + ' van ' + eur(item.cents);
      else if (chosen && chosen.n > 1) n.sub.textContent = chosen.n + ' × ' + eur(item.cents);
      else n.sub.textContent = restSub(item);
    });
    var pct = Math.round(total / BILL_CENTS * 100);
    document.documentElement.style.setProperty('--pct', String(pct));
    document.documentElement.classList.toggle('has-pick', picked > 0);
    setText('total', eur(total));
    setText('sub', eur(total - tipShare));
    setText('num', num(total));
    setText('tip', eur(tipShare));
    setText('pct', pct + '%');
    setText('count', picked === 0
      ? 'Nu alleen de fooi'
      : picked + (picked === 1 ? ' regel' : ' regels') + ' en de fooi');
    return total;
  }

  function init() {
    var list = document.querySelector('[data-bon="list"]');
    if (!list) return;
    build(list);

    var pays = document.querySelectorAll('[data-bon="pay"]');
    for (var i = 0; i < pays.length; i++) {
      pays[i].href = TIKKIE;
      pays[i].target = '_blank';
      pays[i].rel = 'noopener';
      // Een Tikkie-link kan geen bedrag meekrijgen. Zet het bedrag daarom op het
      // klembord zodra iemand naar Tikkie gaat, dan hoeft die het alleen te plakken.
      pays[i].addEventListener('click', function () {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(num(render())).catch(function () { /* dan typt de betaler het zelf */ });
          }
        } catch (e) { /* idem */ }
      });
    }

    var copy = document.querySelector('[data-bon="copy"]');
    if (copy) {
      var label = copy.textContent;
      copy.addEventListener('click', function () {
        var text = num(render());
        function done(msg) {
          copy.textContent = msg;
          setTimeout(function () { copy.textContent = label; }, 1800);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            function () { done(text + ' gekopieerd'); },
            function () { done('Kopiëren lukt niet'); }
          );
        } else {
          done('Kopiëren lukt niet');
        }
      });
    }

    var reset = document.querySelector('[data-bon="reset"]');
    if (reset) {
      reset.addEventListener('click', function () {
        state = {};
        waiting = {};
        save();
        render();
      });
    }

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
