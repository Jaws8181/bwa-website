/* BWA starter kit. One script for every client site: menu, today's hours,
   quick switches, and the demo ordering, booking, owner's screen and contact form.
   No libraries, nothing stored on a server. */
(function () {
    'use strict';
    var body = document.body;
    var DEMO = body.getAttribute('data-demo') === '1';
    var FEATURE = body.getAttribute('data-feature');          // 'order', 'book' or ''
    var KEY = 'kit-switches-' + body.getAttribute('data-site');
    var $ = function (s, el) { return (el || document).querySelector(s); };
    var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
    var money = function (n) { return '$' + (Math.round(n * 100) % 100 === 0 ? n.toFixed(0) : n.toFixed(2)); };

    /* ---- Demo ordering sites: pretend orders and stock, kept in this browser only ---- */
    var DATA = null;
    try { var dataEl = $('#kitData'); DATA = dataEl ? JSON.parse(dataEl.textContent) : null; } catch (err) { DATA = null; }
    var OKEY = 'kit-orders-' + body.getAttribute('data-site'), SKEY = 'kit-stock-' + body.getAttribute('data-site');
    function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (err) { return null; } }
    function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (err) { /* private mode */ } }
    function orders() { return load(OKEY) || (DATA ? JSON.parse(JSON.stringify(DATA.seed)) : []); }
    function left(id) {                                           // how many of an item are left today
        if (!DATA) return Infinity;
        var item = DATA.items.filter(function (i) { return i.id === id; })[0];
        if (!item) return Infinity;
        var used = 0;
        orders().forEach(function (o) { o.lines.forEach(function (l) { if (l.id === id) used += l.qty; }); });
        return Math.max(0, item.stock + ((load(SKEY) || {})[id] || 0) - used);
    }

    /* ---- Menu (phones) ---- */
    var menu = $('.top__menu'), nav = $('#nav');
    if (menu && nav) {
        menu.addEventListener('click', function () {
            var open = nav.classList.toggle('open');
            menu.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    /* ---- Today's hours ---- */
    var today = new Date();
    var todayRow = null;
    $$('.hours tr').forEach(function (tr) {
        if ((',' + tr.getAttribute('data-dow') + ',').indexOf(',' + today.getDay() + ',') > -1) {
            tr.classList.add('is-today');
            todayRow = todayRow || tr;
        }
    });
    function setPill(state) {
        $$('#openPill').forEach(function (pill) {
            var closed = state.closed || !todayRow || todayRow.getAttribute('data-closed') === '1';
            pill.textContent = closed ? 'Closed today' : 'Open today, ' + todayRow.querySelector('td').textContent;
            pill.classList.toggle('is-closed', closed);
        });
    }

    /* ---- Quick switches: closed today, sold out, paused, a notice ----
       Real sites read status.json (BWA edits that one small file).
       Demo sites use the panel in the corner and remember it in this browser only. */
    function apply(state) {
        var notice = $('#notice');
        var text = state.notice || '';
        if (!text && state.closed) text = 'Closed today. Back at our usual hours tomorrow.';
        if (!text && state.booked) text = 'Fully booked today. Tomorrow still has openings.';
        if (notice) { notice.textContent = text; notice.hidden = !text; }
        setPill(state);

        $$('[data-item]').forEach(function (li) {
            var out = (state.sold || []).indexOf(li.getAttribute('data-item')) > -1 || left(li.getAttribute('data-item')) <= 0;
            li.classList.toggle('soldout', out);
            if (out) { var o = $('output', li); if (o) o.textContent = '0'; }
            var radio = $('input[type="radio"]', li);
            if (radio) { radio.disabled = out; if (out) radio.checked = false; }
        });

        var off = state.paused || (FEATURE === 'order' && state.closed);
        var paused = $('#paused'), feat = $('#feature'), fin = $('#done');
        if (paused) paused.hidden = !off;
        if (feat && !(fin && !fin.hidden)) feat.hidden = !!off;
        var todayChip = $('#days .chip[data-today="1"]');
        if (todayChip) {
            var gone = !!(state.closed || state.booked);
            todayChip.disabled = gone;
            if (gone && todayChip.getAttribute('aria-pressed') === 'true') todayChip.setAttribute('aria-pressed', 'false');
        }
        document.dispatchEvent(new CustomEvent('kit:state'));
    }

    var state = { closed: false, sold: [], paused: false, booked: false, notice: '' };

    if (DEMO) {
        try { var saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) state = saved; } catch (err) { /* private mode */ }
        var panel = $('#switches');
        if (panel) {
            var tab = $('.switches__tab', panel);
            var small = window.matchMedia('(max-width: 899px)').matches;   // phones: a sheet that opens; wide screens: always showing
            var shut = small && location.hash !== '#switches';
            panel.classList.toggle('is-shut', shut);
            tab.setAttribute('aria-expanded', shut ? 'false' : 'true');
            tab.addEventListener('click', function () {
                if (!window.matchMedia('(max-width: 899px)').matches) return;
                var s = panel.classList.toggle('is-shut');
                tab.setAttribute('aria-expanded', s ? 'false' : 'true');
            });
            $$('input[data-switch]', panel).forEach(function (input) {
                var kind = input.getAttribute('data-switch');
                var id = input.getAttribute('data-item-id');
                input.checked = kind === 'sold' ? state.sold.indexOf(id) > -1 : !!state[kind];
                input.addEventListener('change', function () {
                    if (kind === 'sold') state.sold = input.checked ? [id] : [];
                    else state[kind] = input.checked;
                    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) { /* private mode */ }
                    apply(state);
                });
            });
        }
    } else {
        fetch('status.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (s) {
            if (!s) return;
            var iso = today.getFullYear() + '-' + ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
            state = { closed: (s.closed_on || []).indexOf(iso) > -1, sold: s.sold_out || [], paused: !!s.paused, booked: false, notice: s.notice || '' };
            apply(state);
        }).catch(function () { /* no status file: the site just shows its normal hours */ });
    }

    /* ---- Shared by ordering and booking ---- */
    var place = $('#place'), line = $('#basketLine'), done = $('#done'), feature = $('#feature');
    function pick(group, chip) {
        $$('.chip', group).forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
    }
    function picked(group) { var c = group && $('.chip[aria-pressed="true"]:not([disabled])', group); return c ? c.getAttribute('data-slot') : ''; }
    function finish(time, text) {
        $('#doneTime').textContent = time;
        $('#doneLine').textContent = text;
        feature.hidden = true; done.hidden = false; done.focus();
        done.scrollIntoView({ block: 'center' });
    }

    /* ---- Pickup ordering (demo: nothing is ordered, charged or stored) ---- */
    var orderList = $('.list--order');
    if (orderList && place) {
        var slots = $('#slots');
        var refresh = function () {
            var count = 0, total = 0;
            $$('li', orderList).forEach(function (li) {
                var q = li.classList.contains('soldout') ? 0 : +$('output', li).textContent;
                count += q; total += q * +li.getAttribute('data-price');
            });
            var slot = picked(slots);
            line.textContent = count ? count + (count === 1 ? ' item' : ' items') + ' · ' + money(total) + (slot ? ' · pickup ' + slot : ' · pick a time') : 'Your basket is empty.';
            place.disabled = !(count && slot);
            return { count: count, total: total, slot: slot };
        };
        orderList.addEventListener('click', function (ev) {
            var btn = ev.target.closest('button'); if (!btn) return;
            var out = $('output', btn.parentNode);
            var q = +out.textContent + (btn.classList.contains('qty__plus') ? 1 : -1);
            out.textContent = Math.max(0, Math.min(12, left(btn.closest('li').getAttribute('data-item')), q));
            refresh();
        });
        slots.addEventListener('click', function (ev) { var c = ev.target.closest('.chip'); if (c) { pick(slots, c); refresh(); } });
        place.addEventListener('click', function () {
            var r = refresh(); if (!r.count || !r.slot) return;
            var names = $$('li', orderList).filter(function (li) { return +$('output', li).textContent > 0 && !li.classList.contains('soldout'); })
                .map(function (li) { return $('output', li).textContent + ' × ' + li.getAttribute('data-name'); });
            if (DEMO && DATA) {                                   // so it shows up on the owner's screen
                var list = orders();
                list.push({
                    id: 'you' + Date.now(), who: 'Your order', mine: true, slot: r.slot, total: r.total, status: 'new',
                    lines: $$('li', orderList).filter(function (li) { return +$('output', li).textContent > 0 && !li.classList.contains('soldout'); })
                        .map(function (li) { return { id: li.getAttribute('data-item'), name: li.getAttribute('data-name'), qty: +$('output', li).textContent, price: +li.getAttribute('data-price') }; })
                });
                save(OKEY, list);
            }
            finish(r.slot, names.join(', ') + '. Total ' + money(r.total) + ', pay at pickup.');
        });
        document.addEventListener('kit:state', refresh);
    }

    /* ---- Booking (demo: nothing is booked or stored) ---- */
    var days = $('#days');
    if (days && place) {
        var open = days.getAttribute('data-open').split(',').map(Number);
        var names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        for (var i = 0, made = 0; i < 14 && made < 5; i++) {
            var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
            if (open.indexOf(d.getDay()) === -1) continue;
            var chip = document.createElement('button');
            chip.type = 'button'; chip.className = 'chip';
            var label = i === 0 ? 'Today' : names[d.getDay()] + ' ' + months[d.getMonth()] + ' ' + d.getDate();
            chip.textContent = label; chip.setAttribute('data-slot', label);
            if (i === 0) chip.setAttribute('data-today', '1');
            days.appendChild(chip); made++;
        }
        var times = $('#slots');
        var check = function () {
            var svc = $('input[name="service"]:checked'), day = picked(days), time = picked(times);
            line.textContent = svc && day && time ? svc.value + ' · ' + day + ' at ' + time : 'Pick a service, a day and a time.';
            place.disabled = !(svc && day && time);
            return { svc: svc && svc.value, day: day, time: time };
        };
        days.addEventListener('click', function (ev) { var c = ev.target.closest('.chip'); if (c && !c.disabled) { pick(days, c); check(); } });
        times.addEventListener('click', function (ev) { var c = ev.target.closest('.chip'); if (c) { pick(times, c); check(); } });
        $$('input[name="service"]').forEach(function (r) { r.addEventListener('change', check); });
        place.addEventListener('click', function () {
            var r = check(); if (!r.svc || !r.day || !r.time) return;
            finish(r.day + ' at ' + r.time, r.svc + '. A reminder goes out the day before.');
        });
        document.addEventListener('kit:state', check);
    }

    /* ---- Owner's screen (demo): today's orders, stock and the day's total ---- */
    var board = $('#board');
    if (board && DATA) {
        var el = function (tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
        var NEXT = { 'new': ['ready', 'Mark ready'], 'ready': ['done', 'Picked up'] };
        var render = function () {
            var list = orders(), total = 0;
            ['new', 'ready', 'done'].forEach(function (st) {
                var col = $('[data-col="' + st + '"]', board), these = list.filter(function (o) { return o.status === st; });
                col.textContent = '';
                $('[data-count="' + st + '"]', board).textContent = these.length;
                if (!these.length) col.appendChild(el('p', 'col__empty', st === 'new' ? 'Nothing waiting. Place a pretend order to see one land here.' : 'Nothing here yet.'));
                these.forEach(function (o) {
                    var card = el('article', 'card ticket' + (o.mine ? ' is-mine' : '') + (st === 'done' ? ' is-done' : ''));
                    if (o.mine) card.appendChild(el('span', 'ticket__tag', 'You just placed this'));
                    var head = el('div', 'ticket__head');
                    head.appendChild(el('span', 'ticket__time', 'Pickup ' + o.slot));
                    head.appendChild(el('span', 'ticket__who', o.who));
                    card.appendChild(head);
                    var ul = el('ul');
                    o.lines.forEach(function (l) { ul.appendChild(el('li', '', l.qty + ' \u00d7 ' + l.name)); });
                    card.appendChild(ul);
                    var foot = el('div', 'ticket__foot');
                    foot.appendChild(el('span', 'ticket__total', money(o.total) + ', pay at pickup'));
                    if (NEXT[st]) { var b = el('button', 'btn btn--solid', NEXT[st][1]); b.type = 'button'; b.setAttribute('data-order', o.id); b.setAttribute('data-to', NEXT[st][0]); foot.appendChild(b); }
                    card.appendChild(foot);
                    col.appendChild(card);
                });
            });
            list.forEach(function (o) { total += o.total; });
            $('#statOrders').textContent = list.length;
            $('#statNew').textContent = list.filter(function (o) { return o.status === 'new'; }).length;
            $('#statTotal').textContent = money(total);

            var stock = $('#stock');
            stock.textContent = '';
            DATA.items.forEach(function (i) {
                var n = left(i.id), li = el('li');
                li.appendChild(el('div')).appendChild(el('b', '', i.name));
                li.appendChild(el('span', 'stock__left' + (n === 0 ? ' is-out' : n <= 3 ? ' is-low' : ''), n === 0 ? 'Sold out' : (n <= 3 ? 'Only ' : '') + n + ' left'));
                var qty = el('div', 'qty');
                [['qty__minus', '\u2212', -1, 'One less '], ['qty__plus', '+', 1, 'One more ']].forEach(function (d) {
                    var b = el('button', d[0], d[1]); b.type = 'button'; b.setAttribute('data-stock', i.id); b.setAttribute('data-by', d[2]);
                    b.setAttribute('aria-label', d[3] + i.name); if (d[2] < 0 && n === 0) b.disabled = true; qty.appendChild(b);
                });
                li.appendChild(qty);
                stock.appendChild(li);
            });
        };
        board.addEventListener('click', function (ev) {
            var b = ev.target.closest('button[data-order]'); if (!b) return;
            var list = orders();
            list.forEach(function (o) { if (o.id === b.getAttribute('data-order')) o.status = b.getAttribute('data-to'); });
            save(OKEY, list); render();
        });
        $('#stock').addEventListener('click', function (ev) {
            var b = ev.target.closest('button[data-stock]'); if (!b) return;
            var id = b.getAttribute('data-stock'), by = +b.getAttribute('data-by');
            if (by < 0 && left(id) === 0) return;
            var adj = load(SKEY) || {}; adj[id] = (adj[id] || 0) + by;
            save(SKEY, adj); render();
            var same = $('button[data-stock="' + id + '"][data-by="' + by + '"]'); if (same && !same.disabled) same.focus();
        });
        $('#resetDemo').addEventListener('click', function () {
            save(OKEY, null); save(SKEY, null);                    // null means: back to the sample orders
            render();
        });
        window.addEventListener('storage', render);                // an order placed in another tab lands here by itself
        render();
    }

    var again = $('#again');
    if (again) again.addEventListener('click', function () { location.reload(); });

    /* ---- Contact form: Web3Forms on real sites, pretend on demos ---- */
    var form = $('#contactForm');
    if (form) {
        form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var msg = $('#formDone'), btn = $('button[type="submit"]', form);
            var show = function (t) { msg.textContent = t; msg.hidden = false; };
            if (DEMO) { form.reset(); show('Demo: nothing was sent. On a real site this lands in the owner’s inbox.'); return; }
            if (form.botcheck.checked) return;
            btn.disabled = true;
            fetch('https://api.web3forms.com/submit', {
                method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    access_key: form.getAttribute('data-key'),
                    subject: 'Website message for ' + form.getAttribute('data-name'),
                    name: form.name.value, contact: form.contact.value, message: form.message.value
                })
            }).then(function (r) { return r.json(); }).then(function (j) {
                if (!j.success) throw new Error('not sent');
                form.reset(); show('Thanks. Your message is on its way.');
            }).catch(function () {
                show('That didn’t send. Please call us instead.');
            }).then(function () { btn.disabled = false; });
        });
    }

    apply(state);
})();
