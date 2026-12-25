/* ===========================================================================
 *  cart.js — سلّة الزبون وإتمام الطلب  (فرونت اند فقط)
 *
 *  • لا قاعدة بيانات ولا أي استدعاء لخادم: السلة تُحفظ في localStorage.
 *  • يجهّز رسالة واتساب منظّمة ويفتحها على رقم المقهى من config.js.
 *  • يطلب الموقع تلقائيًا أول مرة (Geolocation) ويربطه بخرائط جوجل،
 *    وإن رفض الزبون يبقى بإمكانه كتابة الموقف يدويًا.
 *  • يعرض معاينة كاملة للرسالة قبل الإرسال + زر نسخ،
 *    ويمنع ضياع السلة لو تعذّر فتح واتساب (زر تراجع).
 *
 *  لا يغيّر أي شيء في شكل المنيو — يضيف زرًا فقط إلى كل بطاقة لها سعر.
 * =========================================================================== */
(function () {
    'use strict';

    if (window.__khCartReady) return;
    window.__khCartReady = true;

    var C = window.KH_CONFIG || {};
    var CUR = C.CURRENCY || 'د.ل';
    /* صفحة الكماليات تعرّف KH_SHOP_CART قبل هذا الملف؛ غير ذلك فالسلة للمقهى */
    var SHOP = window.KH_SHOP_CART || null;
    var WA = SHOP ? SHOP.whatsapp : (C.WHATSAPP || '218914041333');
    var STORE = SHOP ? 'kh_shop_cart_v1' : 'kh_cart_v1';
    var WHO = 'kh_customer_v1';   // الاسم والهاتف لتسهيل الطلب القادم
    var ASK = 'يُحدَّد عند التأكيد';

    var CART = load();
    var formOpen = false, busy = false, geoTried = false, lastCart = null, lastForm = null;

    /* ================================================================ utils */
    function $(id) { return document.getElementById(id); }
    function num(s) {
        if (s == null) return 0;
        if (typeof s === 'number') return s;
        var m = String(s).replace(/[^\d.]/g, '');
        if (!m) return 0;
        var n = parseFloat(m);
        return isFinite(n) ? n : 0;
    }
    function fmt(n) {
        var v = Math.round(n * 100) / 100;
        return (v % 1 === 0 ? v.toLocaleString('en') : v.toFixed(2).replace(/\.?0+$/, ''))
               + ' ' + CUR;
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function load() {
        try { var s = localStorage.getItem(STORE); return s ? JSON.parse(s) : []; }
        catch (e) { return []; }
    }
    function save() { try { localStorage.setItem(STORE, JSON.stringify(CART)); } catch (e) {} }

    /* ============================================================== الموقع */
    function mapUrl(c) {
        return 'https://www.google.com/maps?q=' + c.lat + ',' + c.lon;
    }
    function getGeo(cb) {
        if (!navigator.geolocation) return cb(null, 'unsupported');
        navigator.geolocation.getCurrentPosition(
            function (p) {
                cb({ lat: p.coords.latitude.toFixed(6), lon: p.coords.longitude.toFixed(6) }, null);
            },
            function (e) { cb(null, e && e.code === 1 ? 'denied' : 'error'); },
            { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
        );
    }
    function locValue() { var el = $('khLoc'); return el ? el.value.trim() : ''; }

    /* ============================================================ DOM build */
    var ov, cartEl, pickEl, toastEl, fab, body, form, msg, goBtn;

    function build() {
        var wrap = document.createElement('div');
        wrap.innerHTML =
            '<button class="kh-fab" id="khFab" type="button" aria-label="سلّة الطلب">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM7.2 14h9.45a2 2 0 0 0 1.94-1.52l1.5-6A1 1 0 0 0 19.11 5H6.21l-.44-2.16A1 1 0 0 0 4.79 2H2v2h1.87l2.7 12.63A2 2 0 0 0 8.55 18H7.2z"/></svg>' +
              '<span class="kh-count" id="khCount" style="display:none">0</span>' +
            '</button>' +

            '<div class="kh-ov" id="khOv"></div>' +

            '<aside class="kh-cart" id="khCart" role="dialog" aria-modal="true" aria-labelledby="khTitle" tabindex="-1">' +
              '<div class="kh-hd">' +
                '<h2 id="khTitle">سلّة الطلب</h2>' +
                '<button class="kh-x" id="khClose" type="button" aria-label="إغلاق">✕</button>' +
              '</div>' +
              '<div class="kh-body" id="khBody"></div>' +
              '<div class="kh-sum">' +
                '<div class="kh-row"><span id="khItemsLbl">عدد الأصناف</span><b id="khItems">0</b></div>' +
                '<div class="kh-total"><span>الإجمالي</span><span class="kh-amt" id="khTotal">0</span></div>' +

                '<div class="kh-form" id="khForm">' +
                  '<div class="kh-f">' +
                    '<div class="kh-two">' +
                      '<div><label for="khName">الاسم <span class="req">*</span></label>' +
                        '<input id="khName" type="text" autocomplete="name" placeholder="اسمك"></div>' +
                      '<div><label for="khPhone">رقم الهاتف <span class="req">*</span></label>' +
                        '<input id="khPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="09xxxxxxxx"></div>' +
                    '</div>' +

                    '<label>طريقة الاستلام</label>' +
                    '<div class="kh-pay">' +
                      '<label><input type="radio" name="khFul" value="pickup" checked><span>' + (SHOP ? 'استلام من المحل' : 'استلام من المقهى') + '</span></label>' +
                      '<label><input type="radio" name="khFul" value="delivery"><span>توصيل</span></label>' +
                    '</div>' +

                    '<label for="khLoc" id="khLocLbl"></label>' +
                    '<div class="kh-loc">' +
                      '<input id="khLoc" type="text" placeholder="">' +
                      '<button type="button" id="khGeo" class="kh-geo">تحديد موقعي</button>' +
                    '</div>' +

                    (SHOP ? '<label for="khCar">نوع السيارة وسنة الصنع <span class="kh-opt">اختياري</span></label>' +
                            '<input id="khCar" type="text" placeholder="مثال: كامري 2015">' : '') +

                    '<label for="khNote">ملاحظة (اختياري)</label>' +
                    '<textarea id="khNote" placeholder="' + (SHOP ? 'أي تفاصيل إضافية للطلب' : 'مثال: بدون سكر…') + '"></textarea>' +

                    '<div class="kh-msg" id="khMsg"></div>' +
                  '</div>' +
                '</div>' +

                '<button class="kh-go" id="khGo" type="button">إتمام الطلب</button>' +
              '</div>' +
            '</aside>' +

            '<div class="kh-pick" id="khPick" role="dialog" aria-modal="true" aria-labelledby="khPickTitle" tabindex="-1">' +
              '<h3 id="khPickTitle">اختر</h3>' +
              '<div class="kh-psub" id="khPickSub"></div>' +
              '<div id="khPickOpts"></div>' +
            '</div>' +

            '<div class="kh-toast" id="khToast" role="status" aria-live="polite"></div>';

        while (wrap.firstChild) document.body.appendChild(wrap.firstChild);

        fab = $('khFab'); ov = $('khOv'); cartEl = $('khCart'); pickEl = $('khPick');
        toastEl = $('khToast'); body = $('khBody');
        form = $('khForm'); msg = $('khMsg'); goBtn = $('khGo');

        $('khClose').addEventListener('click', closeCart);
        ov.addEventListener('click', function () { closePick(); closeCart(); });
        fab.addEventListener('click', openCart);
        $('khGo').addEventListener('click', submit);

        /* زر تحديد الموقع داخل النموذج */
        $('khGeo').addEventListener('click', function () {
            setMsg('جارٍ تحديد موقعك من الخرائط…', 'ok');
            getGeo(function (c, err) {
                if (c) {
                    $('khLoc').value = mapUrl(c);
                    setMsg('تم تحديد الموقع ✓', 'ok');
                } else {
                    setMsg(err === 'denied'
                        ? 'تم رفض إذن الموقع — اكتب الموقف يدويًا.'
                        : 'تعذّر تحديد الموقع — اكتب الموقف يدويًا.', 'err');
                }
            });
        });

        /* اختيار الحجم/التشكيلة في النافذة المنبثقة */
        $('khPickOpts').addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('.kh-opt-b') : null;
            if (!b || !pickItem || !pickInfo) return;
            var item = pickItem;
            var o = pickInfo.options[Number(b.dataset.i)];
            if (!o) return;
            closePick();                 // يصفّر pickItem — التقطنا قبل الإغلاق
            addLine(item, o.label, o.n);
        });

        /* طريقة الاستلام تغيّر حقل الموقع */
        Array.prototype.forEach.call(document.querySelectorAll('input[name="khFul"]'), function (r) {
            r.addEventListener('change', syncFul);
        });
        syncFul();
        form.addEventListener('input', function () { setMsg(''); });

        /* أزرار الكمية والحذف داخل السلة */
        body.addEventListener('click', function (e) {
            var b = e.target.closest ? e.target.closest('[data-a]') : null;
            if (!b) return;
            var line = b.closest('.kh-line');
            var i = line ? Number(line.dataset.i) : -1;
            var l = CART[i];
            if (!l) return;
            var a = b.dataset.a;
            if (a === 'inc') l.qty++;
            else if (a === 'dec') { l.qty--; if (l.qty < 1) CART.splice(i, 1); }
            else if (a === 'rm') CART.splice(i, 1);
            if (!CART.length) { formOpen = false; setMsg(''); }
            save(); renderFab(); renderCart();
        });

        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            if (pickEl.classList.contains('on')) closePick();
            else if (cartEl.classList.contains('on')) closeCart();
        });

        fillWho();
        if (SHOP) syncPrices();
        renderFab(); renderCart();
    }

    function fillWho() {
        try {
            var w = JSON.parse(localStorage.getItem(WHO) || '{}');
            if (w.name) $('khName').value = w.name;
            if (w.phone) $('khPhone').value = w.phone;
            if ($('khCar') && w.car) $('khCar').value = w.car;
        } catch (e) {}
    }

    /* السلة المحفوظة تُحدَّث بأسعار وأصناف الكماليات الحالية */
    function syncPrices() {
        CART = CART.filter(function (l) {
            var it = findItem(l.id);
            if (!it) return false;
            l.ar = cleanName(it.name); l.img = it.img || ''; l.unit = priceInfo(it).n;
            return true;
        });
        save();
    }

    function lineTotal(l) {
        return l.unit ? fmt(l.unit) + ' × ' + l.qty + ' = ' + fmt(l.unit * l.qty)
                      : 'الكمية ' + l.qty + ' — السعر ' + ASK;
    }
    function totalText() {
        var t = subtotal(), open = CART.some(function (l) { return !l.unit; });
        if (!open) return fmt(t);
        return t ? fmt(t) + ' + أصناف تُسعَّر' : ASK;
    }

    /* ========================================================= item helpers */
    function findItem(id, name) {
        if (SHOP) {
            for (var k = 0; k < SHOP.items.length; k++) {
                if (String(SHOP.items[k].id) === String(id)) return SHOP.items[k];
            }
            return null;
        }
        if (typeof ALL === 'undefined') return null;
        for (var i = 0; i < ALL.length; i++) {
            if (String(ALL[i].id) === String(id) && (name == null || ALL[i].ar === name)) return ALL[i];
        }
        return null;
    }

    /** يعيد خيارات/سعر الصنف، أو null إن لم يكن له سعر (بوكس الاختيار) */
    function priceInfo(item) {
        if (SHOP) {
            /* صنف بلا سعر رقمي واضح يُطلب أيضًا ويُسعَّر عند التأكيد */
            var p = latinDigits(item.price == null ? '' : item.price).replace('٫', '.').trim();
            return { multi: false, n: /^\d+(\.\d+)?\s*(د\.?ل\.?)?$/.test(p) ? parseFloat(p) : 0, options: null };
        }
        var list = null;
        if (item.prices && item.prices.length) {
            list = item.prices.map(function (p) {
                return { label: p.label, text: p.price, n: num(p.price) };
            });
        } else if (item.variants && item.variants.length) {
            list = item.variants.map(function (v) {
                return { label: v.name, text: v.price, n: num(v.price) };
            });
        }
        if (list) {
            return { multi: true, options: list.filter(function (o) { return o.n > 0; }) };
        }
        if (item.price) {
            var n = num(item.price);
            if (n > 0) return { multi: false, n: n, text: item.price, options: null };
        }
        return null;
    }

    function syncFul() {
        var del = (document.querySelector('input[name="khFul"]:checked') || {}).value === 'delivery';
        $('khLocLbl').innerHTML = del
            ? 'عنوان التوصيل <span class="req">*</span>'
            : 'رقم الموقف / وصف السيارة <span class="kh-opt">اختياري</span>';
        $('khLoc').placeholder = del ? 'اكتب العنوان أو حدّد موقعك' : 'مثال: كامري بيضاء أمام المقهى';
        $('khGeo').style.display = del ? '' : 'none';
        if (SHOP) {   // عند الاستلام من المحل يكفي حقل «نوع السيارة»
            $('khLocLbl').style.display = del ? '' : 'none';
            $('khLoc').parentNode.style.display = del ? '' : 'none';
            if (!del) $('khLoc').value = '';
        }
        if (!del && /^https:\/\/www\.google\.com\/maps/.test($('khLoc').value)) $('khLoc').value = '';
        setMsg('');
    }

    /* ============================================================ decorate */
    function decorate() {
        if (SHOP) return;   // بطاقات الكماليات فيها زر إضافة خاص بها
        var cards = document.querySelectorAll(SHOP ? '.cw-card' : '.card');
        Array.prototype.forEach.call(cards, function (card) {
            if (card.dataset.kh) return;
            card.dataset.kh = '1';
            var item = findItem(card.dataset.id, card.dataset.name);
            if (!item || item.out) return;
            var info = priceInfo(item);
            if (!info) return;   // بوكس الاختيار المخصص — لا سعر له

            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'kh-add';
            b.innerHTML = info.multi
                ? '<span class="kh-plus">＋</span> اختر الحجم'
                : '<span class="kh-plus">＋</span> أضف للسلة';
            b.setAttribute('aria-label', info.multi
                ? 'اختر الحجم وأضف ' + item.ar
                : 'أضف ' + item.ar + ' إلى السلة');
            b.addEventListener('click', function (e) {
                e.stopPropagation();
                addFlow(item, info);
            });

            var host = card.querySelector(SHOP ? '.cw-body' : '.bdy') || card;
            host.appendChild(b);
        });
    }

    function wrapRender() {
        if (typeof renderGrid !== 'function' || renderGrid.__kh) return;
        var orig = renderGrid;
        var w = function () {
            var r = orig.apply(this, arguments);
            decorate();
            return r;
        };
        w.__kh = true;
        renderGrid = w;
    }

    /* ============================================================== add */
    function addFlow(item, info) {
        if (!info) return;
        if (!info.multi) { addLine(item, null, info.n); return; }
        if (info.options.length === 1) { addLine(item, info.options[0].label, info.options[0].n); return; }
        openPick(item, info);
    }

    /** اسم الصنف كما يظهر في الرسالة: بلا مسافات مكررة في الوسط ولا في الطرفين */
    function cleanName(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

    function addLine(item, label, unit, qty, note) {
        var nm = cleanName(SHOP ? item.name : item.ar);
        qty = qty || 1;
        note = cleanName(note);
        var key = String(item.id) + '|' + (label || '') + '|' + note;
        var found = null;
        for (var i = 0; i < CART.length; i++) {
            if (String(CART[i].id) + '|' + (CART[i].label || '') + '|' + (CART[i].note || '') === key) { found = CART[i]; break; }
        }
        if (found) found.qty += qty;
        else CART.push({
            id: item.id, ar: nm, it: item.it || '', img: item.img || '',
            label: label || '', unit: unit, qty: qty, note: note
        });
        save(); renderFab(); renderCart();
        toast('أُضيف إلى السلة');
        if (fab) { fab.classList.remove('kh-pulse'); void fab.offsetWidth; fab.classList.add('kh-pulse'); }
    }

    /* ======================================== الاختيار داخل صفحة الصنف */
    function mountDetail(item, done, customHost) {
        /* يمكن تمرير حاوية تفاصيل خاصة بصفحة الكماليات؛ الافتراضي يبقى للكافيه */
        var host = customHost || document.querySelector('#dP .pord');
        if (!host) return;
        var info = priceInfo(item);
        var price = $('pPC'), list = $('pVs');
        if (list) { list.style.display = 'none'; list.innerHTML = ''; }

        if (!info || (info.multi && !info.options.length)) {
            host.innerHTML = item.customBox
                ? '<p class="kh-hint">أضف الأصناف التي تريدها من المنيو إلى السلة، واكتب «' + esc(cleanName(item.ar)) + '» في ملاحظة الطلب.</p>'
                : '';
            return;
        }

        var opts = info.multi ? info.options : null;
        var sel = !opts ? null : (opts.length === 1 ? 0 : -1);
        var qty = 1;
        if (price) price.style.display = opts ? 'none' : 'block';

        host.innerHTML =
            (opts
              ? '<fieldset class="kh-sizes"><legend>اختر الحجم أو النوع</legend>' +
                opts.map(function (o, i) {
                    return '<label class="kh-size"><input type="radio" name="khSize" value="' + i + '"' +
                           (i === sel ? ' checked' : '') + '><span><b>' + esc(o.label) + '</b><em>' +
                           esc(o.text) + '</em></span></label>';
                }).join('') + '</fieldset>'
              : '') +
            '<div class="kh-dq"><span>الكمية</span><div class="kh-qty">' +
              '<button type="button" data-q="-1" aria-label="إنقاص">−</button>' +
              '<span id="khDQ">1</span>' +
              '<button type="button" data-q="1" aria-label="زيادة">＋</button>' +
            '</div></div>' +
            '<input id="khDNote" class="kh-dnote" type="text" maxlength="120" aria-label="ملاحظة على الصنف" placeholder="' + (SHOP ? 'ملاحظة على الصنف (اختياري)' : 'ملاحظة على الصنف (مثال: بدون سكر)') + '">' +
            '<button id="khDAdd" class="add-to-cart" type="button"></button>';

        var btn = $('khDAdd');
        function unit() { return opts ? (sel >= 0 ? opts[sel].n : 0) : info.n; }
        function paint() {
            $('khDQ').textContent = qty;
            var ready = !opts || sel >= 0;
            btn.classList.toggle('kh-wait', !ready);
            btn.textContent = ready ? 'أضف للسلة · ' + fmt(unit() * qty) : 'اختر الحجم أولاً';
        }
        host.onclick = function (e) {
            var q = e.target.closest('[data-q]');
            if (q) { qty = Math.min(50, Math.max(1, qty + Number(q.dataset.q))); paint(); }
        };
        host.onchange = function (e) {
            if (e.target.name === 'khSize') { sel = Number(e.target.value); e.target.closest('.kh-sizes').classList.remove('kh-need'); paint(); }
        };
        btn.onclick = function () {
            if (opts && sel < 0) {
                var box = host.querySelector('.kh-sizes');
                box.classList.remove('kh-need'); void box.offsetWidth; box.classList.add('kh-need');
                box.querySelector('input').focus();
                return;
            }
            btn.disabled = true;
            addLine(item, opts ? opts[sel].label : null, unit(), qty, $('khDNote').value);
            if (done) done();
        };
        paint();
    }
    window.KHCart = { mountDetail: mountDetail, decorate: decorate };

    /* =========================================================== picker */
    var pickItem = null, pickInfo = null;

    function openPick(item, info) {
        pickItem = item; pickInfo = info;
        $('khPickTitle').textContent = item.ar;
        $('khPickSub').textContent = item.it || 'اختر الحجم أو التشكيلة';
        var html = info.options.map(function (o, i) {
            return '<button class="kh-opt-b" type="button" data-i="' + i + '">' +
                   '<span class="kh-on">' + esc(o.label) + '</span>' +
                   '<span class="kh-op">' + esc(o.text) + '</span></button>';
        }).join('');
        $('khPickOpts').innerHTML = html;

        ov.classList.add('on');
        pickEl.classList.add('on');
        var first = pickEl.querySelector('.kh-opt-b');
        if (first) first.focus();
    }

    function closePick() {
        if (!pickEl.classList.contains('on')) return;
        pickEl.classList.remove('on');
        if (!cartEl.classList.contains('on')) ov.classList.remove('on');
        pickItem = null; pickInfo = null;
    }

    /* ============================================================== fab */
    function count() {
        return CART.reduce(function (s, l) { return s + l.qty; }, 0);
    }
    function subtotal() {
        return CART.reduce(function (s, l) { return s + l.qty * (l.unit || 0); }, 0);
    }
    function renderFab() {
        var n = count();
        $('khCount').textContent = n;
        $('khCount').style.display = n ? 'flex' : 'none';
        fab.classList.toggle('on', n > 0);
    }

    /* ============================================================= drawer */
    function openCart() {
        if (!CART.length) { toast('السلة فارغة'); return; }
        renderCart();
        if (toastEl) toastEl.classList.remove('on');   // لا يغطي الإجمالي
        ov.classList.add('on');
        cartEl.classList.add('on');
        $('khClose').focus();
    }
    function closeCart() {
        if (!cartEl.classList.contains('on')) return;
        cartEl.classList.remove('on');
        if (!pickEl.classList.contains('on')) ov.classList.remove('on');
        try { fab.focus(); } catch (e) {}
    }

    function renderCart() {
        if (!body) return;
        $('khItems').textContent = count();
        $('khTotal').textContent = totalText();

        if (!CART.length) {
            body.innerHTML = '<div class="kh-empty"><span class="kh-emoji">'
                             + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49c.08-.14.12-.31.12-.49 0-.55-.45-1-1-1H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z"/></svg>'
                             + '</span>'
                             + 'السلة فارغة<br>' + (SHOP ? 'أضف الأصناف التي تريدها' : 'أضف ما يعجبك من المنيو') + '</div>';
            form.classList.remove('on'); formOpen = false;
            goBtn.textContent = 'إتمام الطلب';
            return;
        }

        body.innerHTML = CART.map(function (l, i) {
            return '<div class="kh-line" data-i="' + i + '">' +
                (l.img ? '<img src="' + esc(l.img) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">'
                       : '<div style="width:52px;height:52px;border-radius:11px;background:#EFE9DF;flex-shrink:0"></div>') +
                '<div class="kh-li">' +
                  '<div class="kh-nm">' + esc(l.ar) + '</div>' +
                  (l.label ? '<div class="kh-vt">' + esc(l.label) + '</div>' : '') +
                  (l.note ? '<div class="kh-vt">✎ ' + esc(l.note) + '</div>' : '') +
                  '<div class="kh-pr">' + lineTotal(l) + '</div>' +
                '</div>' +
                '<div class="kh-qty">' +
                  '<button type="button" data-a="dec" aria-label="إنقاص">−</button>' +
                  '<span>' + l.qty + '</span>' +
                  '<button type="button" data-a="inc" aria-label="زيادة">＋</button>' +
                '</div>' +
                '<button class="kh-rm" type="button" data-a="rm" aria-label="حذف">'
                + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>'
                + '</button>' +
            '</div>';
        }).join('');

        if (formOpen) form.classList.add('on');
    }

    function openForm() {
        if (!CART.length) return;
        formOpen = true;
        geoTried = false;
        form.classList.add('on');
        goBtn.textContent = 'إرسال الطلب عبر واتساب';
        $('khName').focus();
    }

    /* ============================================================= submit */
    function setMsg(text, kind) {
        msg.textContent = text || '';
        msg.className = 'kh-msg' + (text ? ' ' + (kind || 'err') + ' on' : '');
    }

    function formData() {
        return {
            name: ($('khName').value || '').trim(),
            phone: ($('khPhone').value || '').trim(),
            note: ($('khNote').value || '').trim(),
            car: $('khCar') ? $('khCar').value.trim() : '',
            ful: (document.querySelector('input[name="khFul"]:checked') || {}).value || 'pickup'
        };
    }

    function collect() {
        var d = formData();
        if (!d.name) { setMsg('اكتب اسمك من فضلك'); $('khName').focus(); return null; }
        var digits = latinDigits(d.phone).replace(/\D/g, '');
        if (digits.length < 9) { setMsg('رقم الهاتف غير صحيح'); $('khPhone').focus(); return null; }
        if (d.ful === 'delivery' && !locValue()) {
            setMsg('اكتب عنوان التوصيل أو اضغط «تحديد موقعي»'); $('khLoc').focus(); return null;
        }
        setMsg('');
        return d;
    }

    /* --------------------------------------------------- نص الرسالة الكامل */
    /** أرقام عربية/فارسية → لاتينية */
    function latinDigits(v) {
        return String(v).replace(/[٠-٩۰-۹]/g, function (c) { return c.charCodeAt(0) & 15; });
    }
    function buildMsg(d, loc) {
        var SEP = '━━━━━━━━━━━━';
        var del = d.ful === 'delivery';
        var now = new Date();
        function p2(n) { return (n < 10 ? '0' : '') + n; }
        var L = [];
        L.push(SHOP ? '🚗 *طلب جديد — زيوت وكماليات KH*' : '☕ *طلب جديد — KH IL VOSTRO CAFFE*');
        L.push('🔖 *رقم الطلب:* ' + (SHOP ? 'S' : 'C') + '-' + p2(now.getDate()) + p2(now.getMonth() + 1) + '-' + String(now.getTime()).slice(-4));
        L.push('🕒 ' + p2(now.getDate()) + '/' + p2(now.getMonth() + 1) + '/' + now.getFullYear()
             + ' - ' + p2(now.getHours()) + ':' + p2(now.getMinutes()));
        L.push(SEP);
        L.push('👤 *الاسم:* ' + d.name);
        L.push('📞 *الهاتف:* ' + d.phone);
        L.push((del ? '🛵 *توصيل*' : (SHOP ? '🏠 *استلام من المحل*' : '🏠 *استلام من المقهى*')));
        if (loc) L.push('📍 *' + (del ? 'العنوان' : 'الموقف / السيارة') + ':* ' + loc);
        if (d.car) L.push('🚘 *السيارة:* ' + d.car);
        L.push(SEP);
        L.push('🧾 *تفاصيل الطلب*');
        CART.forEach(function (l, i) {
            L.push('');
            L.push((i + 1) + ') *' + l.ar + '*' + (l.label ? ' — ' + l.label : ''));
            L.push('     ' + lineTotal(l));
            if (l.note) L.push('     ✎ ' + l.note);
        });
        L.push(SEP);
        L.push('عدد القطع: ' + count());
        L.push('💰 *الإجمالي: ' + totalText() + '*');
        if (d.note) { L.push(''); L.push('📝 *ملاحظة:* ' + d.note); }
        L.push('');
        L.push('✅ أرجو تأكيد الطلب وتجهيزه.');
        return L.join('\n');
    }

    /* ------------------------------------------------------------- الإرسال */
    function submit() {
        if (busy || !CART.length) return;
        if (!formOpen) { openForm(); return; }
        var d = collect();
        if (!d) return;
        sendOrder(d, locValue());
    }

    /**
     * نستخدم api.whatsapp.com مباشرة: رابط wa.me يفسد الرموز التعبيرية
     * أثناء إعادة التوجيه ويحوّلها إلى � (مُختبَر ومُثبَت).
     */
    function sendOrder(d, loc) {
        var url = 'https://api.whatsapp.com/send?phone=' + WA
                + '&text=' + encodeURIComponent(buildMsg(d, loc));
        var w = null;
        try { w = window.open(url, '_blank'); } catch (e) {}

        if (!w) {
            window.location.href = url;   // المتصفح حجب النافذة: نفتح في نفس الصفحة، والسلة محفوظة
            return false;
        }
        finish();
        return true;
    }

    /* تُستدعى فقط بعد فتح واتساب بنجاح — نحتفظ بلقطة للسلة والنموذج لزر التراجع */
    function finish() {
        lastCart = CART.slice();
        lastForm = { d: formData(), loc: locValue() };
        CART = []; save(); renderFab();
        try { localStorage.setItem(WHO, JSON.stringify({ name: lastForm.d.name, phone: lastForm.d.phone, car: lastForm.d.car })); } catch (e) {}
        formOpen = false; geoTried = false;
        form.classList.remove('on');
        $('khNote').value = ''; $('khLoc').value = '';   // يبقى الاسم والهاتف للطلب القادم
        renderCart();
        setTimeout(closeCart, 900);
        toastUndo('تم فتح واتساب ✓ أرسل الرسالة لإتمام الطلب', function () {
            CART = lastCart || [];
            var f = lastForm;
            lastCart = null; lastForm = null;
            save(); renderFab(); renderCart();
            if (f) {
                $('khName').value = f.d.name || '';
                $('khPhone').value = f.d.phone || '';
                $('khNote').value = f.d.note || '';
                $('khLoc').value = f.loc || '';
                if ($('khCar')) $('khCar').value = f.d.car || '';
                var ful = document.querySelector('input[name="khFul"][value="' + (f.d.ful || 'pickup') + '"]');
                if (ful) ful.checked = true;
            }
            openForm();
            syncFul();
            setMsg('استُعيدت السلة ✓', 'ok');
        });
    }

    /* ============================================================== toast */
    function toast(text) {
        toastEl.textContent = text;
        toastEl.classList.add('on');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { toastEl.classList.remove('on'); }, 2200);
    }

    function toastUndo(text, fn) {
        toastEl.textContent = text;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'kh-undo';
        b.textContent = 'تراجع';
        b.addEventListener('click', function () {
            fn();
            toastEl.classList.remove('on');
        });
        toastEl.appendChild(b);
        toastEl.classList.add('on');
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { toastEl.classList.remove('on'); lastCart = null; }, 8000);
    }

    /* =============================================================== init */
    function boot() {
        if (!document.body) return;
        build();
        wrapRender();
        decorate();
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () { wrapRender(); decorate(); });
        }
    }

    boot();
})();
