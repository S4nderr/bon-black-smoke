/* Rekenkern van de bon: bouwt de regels in [data-bon="list"] en vult de bedragen in.
   De pagina zelf regelt de opmaak, het printen en de stempel. */
(function () {
  'use strict';

  var TIKKIE = 'https://tikkie.me/pay/jba8bmmop7rt5h8gdrna';
  var TIP_CENTS = 2000;
  var PAYERS = 6;
  var KEY = 'bon-black-smoke-2026-11-28';
  var FRACTIONS = [[1, 4], [1, 3], [1, 2]];
  var NBSP = ' ';

  // Bedragen in centen. qty = aantal op de bon, max = hoeveel hele stuks je kunt kiezen.
  var GROUPS = [
    { title: 'Drinken', items: [
      { id: 'swinckels', name: 'Swinckels 0%', cents: 550, qty: 1 },
      { id: 'labamba', name: 'La Bamba', cents: 550, qty: 2, max: 2 },
      { id: 'negroni', name: 'Aged Negroni', cents: 1450, qty: 4, max: 4 },
      { id: 'colazero', name: 'Coca-Cola Zero', cents: 300, qty: 1 },
      { id: 'sprite', name: 'Sprite', cents: 300, qty: 1 }
    ] },
    { title: 'Eten', items: [
      { id: 'burger', name: 'Birria Burger', cents: 2850, qty: 1 },
      { id: 'brisket', name: '9 to 1 Brisket', cents: 4150, qty: 1 },
      { id: 'platter', name: 'Beef Platters', cents: 24000, qty: 2, max: 0, together: true,
        fractions: [[1, 6], [1, 5], [1, 4], [1, 3], [1, 2]] },
      { id: 'voodoo', name: 'Voodoo Fries', cents: 400, qty: 1 },
      { id: 'plain', name: 'Plain Fries', cents: 250, qty: 1 },
      { id: 'skewer', name: 'Bourdain Skewer', cents: 950, qty: 1 },
      { id: 'taco', name: 'Birria Taco', cents: 1550, qty: 3, max: 3 }
    ] }
  ];

  var ITEMS = [];
  GROUPS.forEach(function (g) { g.items.forEach(function (it) { ITEMS.push(it); }); });

  function maxOf(item) { return item.max === undefined ? 1 : item.max; }

  function optionsFor(item) {
    var opts = [];
    (item.fractions || FRACTIONS).forEach(function (f) {
      opts.push({ key: f[0] + '/' + f[1], label: f[0] + '/' + f[1], n: f[0], d: f[1] });
    });
    for (var k = 1; k <= maxOf(item); k++) {
      opts.push({ key: k + '/1', label: k + 'x', n: k, d: 1 });
    }
    return opts;
  }

  function num(cents) { return (cents / 100).toFixed(2).replace('.', ','); }
  function eur(cents) { return '€' + NBSP + num(cents); }

  function lineCents(item, opt) {
    return opt ? Math.round(item.cents * opt.n / opt.d) : 0;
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
      group.items.forEach(function (item) {
        var it = el('div', 'it');
        var row = el('button', 'row');
        row.type = 'button';
        var q = el('span', 'q');
        var tx = el('span', 'tx');
        var sub = el('span', 'sub');
        tx.appendChild(el('span', 'nm', item.name));
        tx.appendChild(sub);
        var amt = el('span', 'amt');
        row.appendChild(q);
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
          var b = el('button', 'sg');
          b.type = 'button';
          var bx = el('span', 'bx');
          bx.setAttribute('aria-hidden', 'true');
          b.appendChild(bx);
          b.appendChild(el('span', 'lb', opt.label));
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
        sec.appendChild(it);
        nodes[item.id] = { it: it, row: row, q: q, sub: sub, amt: amt, seg: seg, opts: opts };
      });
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
      n.q.textContent = chosen ? chosen.label : (wait ? '?' : String(item.qty));
      n.amt.textContent = chosen ? num(cents) : num(item.cents);
      if (wait) n.sub.textContent = 'Kruis je deel aan';
      else if (chosen && chosen.d > 1) n.sub.textContent = 'van ' + num(item.cents);
      else if (chosen && chosen.n > 1) n.sub.textContent = chosen.n + ' x ' + num(item.cents);
      else n.sub.textContent = item.together ? 'samen' : '';
    });
    document.documentElement.classList.toggle('has-pick', picked > 0);
    setText('total', eur(total));
    setText('sub', eur(total - tipShare));
    setText('tip', eur(tipShare));
    setText('count', picked === 0
      ? 'Alleen fooi'
      : picked + (picked === 1 ? ' regel' : ' regels') + ' + fooi');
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
    // Voor de pagina: het bedrag van dit moment, zoals het in Tikkie moet (bijv. "59,08")
    window.BonBedrag = function () { return num(render()); };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
