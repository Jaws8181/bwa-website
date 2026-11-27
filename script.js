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
});
