/**
 * Barrie Workflow Automation — interactions
 * Navbar scroll state, mobile menu, smooth scroll, reveal animations,
 * and Web3Forms form submission (free, emails each enquiry to James).
 */

// Web3Forms access key for the "Barrie Web Automation" form (James's free
// Web3Forms account, created Jun 24, 2026). It's meant to sit in the page code
// (it only lets people send messages to his inbox), so it isn't a secret.
const WEB3FORMS_KEY = 'efa8ef6c-1dbe-49a4-a9b7-d8c8f07370f7';
document.addEventListener('DOMContentLoaded', () => {

    /* ---------------- Navbar scroll state ---------------- */
    const nav = document.getElementById('nav');
    const onScroll = () => {
        if (window.scrollY > 40) nav.classList.add('scrolled');
        else nav.classList.remove('scrolled');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    /* ---------------- Mobile menu ---------------- */
    const toggle = document.getElementById('navToggle');
    const mobile = document.getElementById('navMobile');
    const icon = document.getElementById('navIcon');
    const OPEN = 'M6 18L18 6M6 6l12 12';
    const CLOSED = 'M4 6h16M4 12h16M4 18h16';
    let open = false;

    const setMenu = (state) => {
        open = state;
        mobile.classList.toggle('open', open);
        icon.querySelector('path').setAttribute('d', open ? OPEN : CLOSED);
        toggle.setAttribute('aria-expanded', String(open));
    };

    toggle.addEventListener('click', () => setMenu(!open));
    mobile.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMenu(false)));

    /* ---------------- Smooth scroll with fixed-nav offset ---------------- */
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            const id = this.getAttribute('href');
            if (id.length <= 1) return;
            const target = document.querySelector(id);
            if (!target) return;
            e.preventDefault();
            const top = target.getBoundingClientRect().top + window.pageYOffset - 84;
            window.scrollTo({ top, behavior: 'smooth' });
        });
    });

    /* ---------------- Reveal on scroll ---------------- */
    const reveals = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window) {
        const obs = new IntersectionObserver((entries) => {
            entries.forEach((entry, i) => {
                if (entry.isIntersecting) {
                    setTimeout(() => entry.target.classList.add('in'), (i % 3) * 90);
                    obs.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
        reveals.forEach(el => obs.observe(el));
    } else {
        reveals.forEach(el => el.classList.add('in'));
    }

    /* ---------------- Pricing plan → pre-select form + highlight card ---------------- */
    const priceCards = document.querySelectorAll('.price-card');
    document.querySelectorAll('.plan-select').forEach(btn => {
        btn.addEventListener('click', () => {
            const plan = btn.getAttribute('data-plan');
            const select = document.getElementById('service');
            if (select && plan) select.value = plan;
            // Highlight selected card, remove from others
            priceCards.forEach(card => card.classList.remove('selected'));
            btn.closest('.price-card').classList.add('selected');
        });
    });

    /* ---------------- Contact form (Web3Forms) ---------------- */
    const form = document.getElementById('contactForm');
    const submitBtn = document.getElementById('submitBtn');
    const success = document.getElementById('successMsg');

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const original = submitBtn.innerHTML;
            submitBtn.innerHTML = '<span class="spinner"></span><span>Sending...</span>';
            submitBtn.disabled = true;
            submitBtn.style.opacity = '0.75';
            submitBtn.style.cursor = 'not-allowed';

            const data = new FormData(form);
            const name = data.get('name') || '';
            const company = data.get('company') || '';

            try {
                if (WEB3FORMS_KEY.startsWith('PASTE_')) throw new Error('Form key not set');
                const res = await fetch('https://api.web3forms.com/submit', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        access_key: WEB3FORMS_KEY,
                        subject: `New BWA enquiry: ${company || name}`,
                        from_name: 'bwabarrie.ca contact form',
                        name,
                        email: data.get('email') || '',
                        phone: data.get('phone') || '',
                        company,
                        plan: data.get('service') || '',
                        message: data.get('message') || '',
                        botcheck: data.get('botcheck') ? true : ''
                    })
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok || result.success === false) throw new Error('Send failed');

                form.style.display = 'none';
                success.classList.add('show');
                form.reset();

            } catch (err) {
                // Never leave someone stuck: give them the direct routes.
                submitBtn.innerHTML = '<span>Couldn’t send. Email james@bwabarrie.ca or call (705) 300-2404.</span>';
                setTimeout(() => {
                    submitBtn.innerHTML = original;
                    submitBtn.disabled = false;
                    submitBtn.style.opacity = '';
                    submitBtn.style.cursor = '';
                }, 8000);
            }
        });
    }

    /* ---------------- Price builder ----------------
       The only prices on the site. If prices change, change them here AND in
       index.html (plan cards, form options, JSON-LD), prices.html, faq.html
       and llms.txt together. */
    const builder = document.getElementById('builder');
    if (builder) {
        const PLANS = {
            website: { name: 'Website', setup: 500, monthly: 100, option: 'Website ($500 setup + $100/mo)' },
            booking: { name: 'Website + Booking or Ordering', setup: 750, monthly: 150, option: 'Website + Booking or Ordering ($750 setup + $150/mo)' }
        };
        const LOGO = 150;      // one time
        const HOURLY = 50;     // extra changes, per hour
        const MAX_HOURS = 10;
        let hours = 0;

        const money = (n) => '$' + n.toLocaleString('en-CA');
        const $ = (id) => document.getElementById(id);
        const logo = $('bLogo'), custom = $('bCustom');

        const quote = () => {
            const key = builder.querySelector('input[name="bPlan"]:checked').value;
            const plan = PLANS[key];
            const lines = [[plan.name + ' setup', plan.setup]];
            if (logo.checked) lines.push(['Logo', LOGO]);
            const start = lines.reduce((sum, l) => sum + l[1], 0);
            const changes = hours * HOURLY;
            return { key, plan, lines, start, changes, year: start + changes + plan.monthly * 12 };
        };

        const render = () => {
            const q = quote();
            $('bStart').textContent = money(q.start);
            $('bMonth').textContent = money(q.plan.monthly);
            $('bYear').textContent = money(q.year);
            $('bHr').textContent = hours + ' h';
            const rows = q.lines.map(l => `<li><span>${l[0]}</span><span>${money(l[1])}</span></li>`);
            if (hours) rows.push(`<li><span>Extra changes, ${hours} h (billed only if used)</span><span>${money(q.changes)}</span></li>`);
            if (custom.checked) rows.push('<li><span>Online store or custom tool</span><span>quoted</span></li>');
            $('bLines').innerHTML = rows.join('');
        };

        builder.addEventListener('change', render);

        // On phones the builder starts closed behind a button (styles.css hides it
        // only at phone width). Any link to #builder opens it, and so does the button.
        const toggle = $('builderToggle');
        const openBuilder = () => {
            builder.classList.remove('is-closed');
            if (toggle) toggle.setAttribute('aria-expanded', 'true');
        };
        if (toggle && location.hash !== '#builder') {
            builder.classList.add('is-closed');
            toggle.addEventListener('click', openBuilder);
            document.querySelectorAll('a[href="#builder"]').forEach(a => a.addEventListener('click', openBuilder));
        }
        $('bHrPlus').addEventListener('click', () => { hours = Math.min(MAX_HOURS, hours + 1); render(); });
        $('bHrMinus').addEventListener('click', () => { hours = Math.max(0, hours - 1); render(); });

        // "Send me this quote": pick the plan in the form and write the quote into the message.
        let lastAuto = '';
        $('bSend').addEventListener('click', () => {
            const q = quote();
            const select = document.getElementById('service');
            const message = document.getElementById('message');
            if (select) select.value = q.plan.option;
            const extras = [];
            if (logo.checked) extras.push('logo ' + money(LOGO));
            if (hours) extras.push(`${hours} h of extra changes ${money(q.changes)} (only if used)`);
            if (custom.checked) extras.push('online store or custom tool (to be quoted)');
            const text = 'My quote from the price builder:\n'
                + `Plan: ${q.plan.name}\n`
                + `Extras: ${extras.length ? extras.join(', ') : 'none'}\n`
                + `To get started: ${money(q.start)}. Each month: ${money(q.plan.monthly)}. First year, all in: ${money(q.year)}.\n\n`;
            if (message && (!message.value.trim() || message.value === lastAuto)) {
                message.value = text;
                lastAuto = text;
            }
            priceCards.forEach(card => card.classList.remove('selected'));
        });

        render();
    }

    /* ---------------- "How AI finds a business" example ----------------
       The words are already in the page. This only plays them in: the question
       types out, the answer fades in, then each source lights up the matching
       fact on the left. Skipped for people who ask for less motion. */
    const chat = document.getElementById('ai-demo');
    if (chat && 'IntersectionObserver' in window) {
        const qEl = document.getElementById('aiQ');
        const aEl = document.getElementById('aiA');
        const srcs = Array.from(document.querySelectorAll('#aiSrc li'));
        const facts = Array.from(document.querySelectorAll('.fact'));
        const question = qEl.textContent.trim();
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let timers = [];
        const later = (fn, ms) => timers.push(setTimeout(fn, ms));

        const play = () => {
            timers.forEach(clearTimeout); timers = [];
            facts.forEach(f => f.classList.remove('lit'));
            if (calm) return;
            chat.classList.add('playing');
            aEl.classList.remove('on');
            srcs.forEach(li => li.classList.remove('on'));
            qEl.textContent = '';
            qEl.classList.add('typing');
            let t = 300;
            for (let i = 1; i <= question.length; i++) {
                later(() => { qEl.textContent = question.slice(0, i); }, t);
                t += 26;
            }
            later(() => { qEl.classList.remove('typing'); }, t);
            t += 500;
            later(() => aEl.classList.add('on'), t);
            t += 900;
            srcs.forEach(li => {
                later(() => {
                    li.classList.add('on');
                    facts.forEach(f => f.classList.toggle('lit', f.dataset.fact === li.dataset.fact));
                }, t);
                t += 1100;
            });
            later(() => facts.forEach(f => f.classList.remove('lit')), t + 900);
        };

        const seen = new IntersectionObserver((entries) => {
            if (entries.some(e => e.isIntersecting)) { play(); seen.disconnect(); }
        }, { threshold: 0.45 });
        seen.observe(chat);
        const replay = document.getElementById('aiReplay');
        if (calm) replay.hidden = true;
        else replay.addEventListener('click', play);
    }

    /* ---------- Before / after slider ----------
       Drag anywhere on the picture, or use the arrow keys on the hidden range. */
    const ba = document.getElementById('ba');
    if (ba) {
        const range = ba.querySelector('.ba__range');
        const set = (v) => {
            v = Math.max(0, Math.min(100, v));
            ba.style.setProperty('--pos', v + '%');
            range.value = Math.round(v);
        };
        const fromPointer = (ev) => {
            const r = ba.getBoundingClientRect();
            set((ev.clientX - r.left) / r.width * 100);
        };
        let dragging = false;
        ba.addEventListener('pointerdown', (ev) => {
            dragging = true;
            if (ba.setPointerCapture) ba.setPointerCapture(ev.pointerId);
            fromPointer(ev);
        });
        ba.addEventListener('pointermove', (ev) => { if (dragging) fromPointer(ev); });
        ['pointerup', 'pointercancel'].forEach(n => ba.addEventListener(n, () => { dragging = false; }));
        range.addEventListener('input', () => set(+range.value));
    }
});
