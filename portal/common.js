// أدوات مشتركة بين حساب العميل ولوحة الفريق
const CFG = window.BANCAM_PORTAL || {};
const READY = !!(CFG.url && CFG.key);
const sb = READY ? window.supabase.createClient(CFG.url, CFG.key) : null;
const app = document.getElementById('app');

// يبني عناصر الصفحة بالنص فقط (بدون innerHTML) حتى لا يُنفَّذ أي كود داخل البيانات
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v === false || v == null) return;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'disabled', 'selected', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v);
  });
  kids.flat().forEach(c => { if (c != null && c !== false) el.append(c); });
  return el;
}
const show = (...nodes) => app.replaceChildren(...nodes);
const num = v => h('span', { class: 'num' }, String(v));
const sar = n => h('span', {}, num(Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })), ' ريال');
const size = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const waLink = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
const paidOf = o => (o.payments || []).filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount), 0);
const fact = (k, v) => v === '' || v == null ? null : h('div', {}, h('dt', {}, k), h('dd', {}, v));

const ERR = {
  not_allowed: 'حسابك لا يملك صلاحية هذا الإجراء.', order_not_found: 'الطلب غير موجود.', total_missing: 'حدّد إجمالي الطلب أولاً.',
  invalid_amount: 'المبلغ غير صحيح أو أكبر من المتبقي.', total_below_paid: 'الإجمالي أقل من المبلغ المدفوع.', no_files: 'ارفع ملفاً واحداً على الأقل أولاً.',
  payments_disabled: 'الدفع الإلكتروني غير مفعّل حالياً.', already_paid: 'هذا الطلب مدفوع بالكامل.', order_cancelled: 'هذا الطلب ملغي.',
  orders_email_check: 'البريد الإلكتروني غير صحيح.', orders_check: 'العربون أكبر من الإجمالي.',
  'maximum allowed size': 'حجم الملف أكبر من الحد المسموح في خطة Supabase الحالية.', '413': 'حجم الملف أكبر من الحد المسموح في خطة Supabase الحالية.',
  'expired or is invalid': 'الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزاً جديداً.', 'rate limit': 'طلبات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.', 'security purposes': 'انتظر دقيقة قبل طلب رمز جديد.',
  'Failed to fetch': 'تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.'
};
function errText(e) {
  const m = String((e && e.message) || e || '');
  const k = Object.keys(ERR).find(x => m.includes(x));
  if (!k) console.error(e);
  return k ? ERR[k] : 'حدث خطأ غير متوقع. حاول مرة أخرى.';
}
// يعطّل الزر أثناء التنفيذ ويعرض الخطأ في مكانه
async function run(btn, out, fn) {
  btn.disabled = true; out.textContent = ''; out.className = 'bad';
  try { await fn(); } catch (e) { out.textContent = errText(e); } finally { btn.disabled = false; }
}
async function must(q) { const { data, error } = await q; if (error) throw error; return data; }
async function openFile(f) {
  const { signedUrl } = await must(sb.storage.from('deliveries').createSignedUrl(f.path, 600, { download: f.name }));
  const a = h('a', { href: signedUrl, rel: 'noopener' }); document.body.append(a); a.click(); a.remove();
}
async function thumbs(files) {
  const list = files.map(f => f.thumb_path).filter(Boolean);
  if (!list.length) return {};
  const { data } = await sb.storage.from('deliveries').createSignedUrls(list, 3600);
  return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
}
const ext = f => (f.name.split('.').pop() || '').slice(0, 5).toUpperCase();

function loginView(title, hint, onDone) {
  const out = h('p', { class: 'bad', role: 'alert' });
  const email = h('input', { type: 'email', id: 'email', required: '', autocomplete: 'email', inputmode: 'email', dir: 'ltr', maxlength: 120 });
  const b1 = h('button', { class: 'btn gold wide' }, 'أرسل رمز الدخول');
  const send = async () => { await must(sb.auth.signInWithOtp({ email: email.value.trim().toLowerCase() })); };
  const step1 = h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); run(b1, out, async () => { await send(); codeStep(); }); } },
    h('label', { for: 'email' }, 'البريد الإلكتروني', email), b1);
  const box = h('section', { class: 'card login stack' }, h('h1', {}, title), h('p', { class: 'muted' }, hint), step1, out);
  function codeStep() {
    const code = h('input', { class: 'code', id: 'code', required: '', inputmode: 'numeric', autocomplete: 'one-time-code', dir: 'ltr', maxlength: 10 });
    const b2 = h('button', { class: 'btn gold wide' }, 'دخول');
    const again = h('button', { type: 'button', class: 'btn small', onclick: () => run(again, out, async () => { await send(); out.className = 'good'; out.textContent = 'أرسلنا رمزاً جديداً.'; }) }, 'إعادة الإرسال');
    const back = h('button', { type: 'button', class: 'btn small', onclick: () => { out.textContent = ''; step2.replaceWith(step1); } }, 'تغيير البريد');
    const step2 = h('form', { class: 'stack', onsubmit: e => {
      e.preventDefault();
      run(b2, out, async () => {
        const token = code.value.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
        await must(sb.auth.verifyOtp({ email: email.value.trim().toLowerCase(), token, type: 'email' })); await onDone();
      });
    } }, h('label', { for: 'code' }, 'أرسلنا رمز الدخول إلى ', num(email.value.trim()), code), b2, h('div', { class: 'row' }, again, back));
    step1.replaceWith(step2); code.focus();
  }
  show(box); email.focus();
}

async function start(onUser, title, hint) {
  if (!READY) return show(h('section', { class: 'card login stack' }, h('h1', {}, title), h('p', {}, 'هذه الصفحة غير مفعّلة بعد.'), h('a', { class: 'btn', href: '/' }, 'العودة إلى الموقع')));
  const out = document.getElementById('logout');
  const enter = async () => {
    const { data } = await sb.auth.getSession();
    out.hidden = !data.session;
    document.getElementById('who').textContent = data.session ? data.session.user.email : '';
    if (!data.session) return loginView(title, hint, enter);
    try { await onUser(data.session.user); }
    catch (e) { show(h('section', { class: 'card stack' }, h('p', { class: 'bad' }, errText(e)), h('button', { class: 'btn', onclick: enter }, 'إعادة المحاولة'))); }
  };
  out.addEventListener('click', async () => { await sb.auth.signOut({ scope: 'local' }); enter(); });
  await enter();
}
