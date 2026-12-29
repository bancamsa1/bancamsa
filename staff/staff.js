// لوحة الفريق: الطلبات والمدفوعات ورفع الملفات (الصلاحيات مطبّقة في قاعدة البيانات)
const STATUSES = ['جديد', 'بانتظار العربون', 'مؤكد', 'تم التصوير', 'قيد الإنتاج', 'جاهز للمراجعة', 'تم التسليم', 'ملغي'];
const METHODS = { gateway: 'دفع إلكتروني', bank_transfer: 'تحويل بنكي', cash: 'نقد' };
const rpc = (fn, args) => must(sb.rpc(fn, args));
let me = null, orders = [], filter = { q: '', status: '' }, uploading = false;
const isAdmin = () => me.role === 'admin';

async function enter(user) {
  me = (await must(sb.from('staff').select('*').eq('email', user.email.toLowerCase())))[0];
  if (!me || !me.active) return show(h('section', { class: 'card login stack' }, h('h1', {}, 'لوحة الفريق'), h('p', {}, 'هذا البريد غير مسجل ضمن الفريق.'), h('a', { class: 'btn', href: '/account/' }, 'الذهاب إلى حساب العميل')));
  await list();
}
async function list() {
  orders = await must(sb.from('orders').select('*, payments(*), order_files(*)').order('created_at', { ascending: false }).limit(500));
  const box = h('div', { class: 'list' });
  const draw = () => {
    const q = filter.q.trim().toLowerCase();
    const rows = orders.filter(o => (!filter.status || o.status === filter.status) && (!q || [o.ticket_id, o.customer_name, o.phone, o.email].join(' ').toLowerCase().includes(q)));
    box.replaceChildren(...(rows.length ? rows.map(o => h('button', { class: 'item', onclick: () => detail(o.id) },
      h('span', { class: 'row between' }, h('b', {}, o.customer_name || 'بلا اسم'), h('span', { class: 'tag' + (o.status === 'ملغي' ? ' off' : '') }, o.status)),
      h('span', { class: 'row muted' }, num(o.ticket_id), o.shoot_date && num(o.shoot_date), o.package_name, !o.email && h('span', { class: 'bad' }, 'بلا بريد: لا يراه العميل'))))
      : [h('p', { class: 'muted' }, 'لا توجد طلبات مطابقة.')]));
  };
  draw();
  show(h('div', { class: 'stack' }, h('h1', {}, 'الطلبات'),
    h('div', { class: 'grid2' }, h('label', {}, 'بحث', h('input', { type: 'search', value: filter.q, placeholder: 'الاسم أو الجوال أو رقم الطلب', oninput: e => { filter.q = e.target.value; draw(); } })),
      h('label', {}, 'الحالة', h('select', { onchange: e => { filter.status = e.target.value; draw(); } }, h('option', { value: '' }, 'كل الحالات'), STATUSES.map(s => h('option', { value: s, selected: s === filter.status }, s))))), box));
}

async function detail(id) {
  const o = await must(sb.from('orders').select('*, payments(*), order_files(*)').eq('id', id).single());
  const urls = await thumbs(o.order_files), again = () => detail(id);
  show(h('div', { class: 'stack' }, h('button', { class: 'btn small', onclick: () => { if (!uploading || confirm('الرفع لم يكتمل. هل تريد الخروج؟')) list(); } }, 'كل الطلبات'),
    h('section', { class: 'card stack' }, h('div', { class: 'row between' }, h('h1', {}, o.customer_name), num(o.ticket_id)),
      h('dl', { class: 'facts' }, fact('الجوال', num('0' + o.phone.replace(/^966/, ''))), fact('الباقة', o.package_name), fact('الموعد', o.shoot_date && h('span', {}, num(o.shoot_date), ' ' + o.shoot_time)), fact('الموقع', o.location), fact('الإضافات', o.addons)),
      statusBox(o, again)),
    moneyBox(o, again), filesBox(o, urls, again)));
}

function statusBox(o, again) {
  const out = h('p', { class: 'bad', role: 'alert' });
  const sel = h('select', { onchange: () => run(sel, out, async () => { await rpc('staff_set_status', { p_order: o.id, p_status: sel.value }); await again(); }) }, STATUSES.map(s => h('option', { value: s, selected: s === o.status }, s)));
  return h('div', {}, h('label', {}, 'حالة الطلب', sel), o.status_pending && h('p', { class: 'muted' }, 'تصل الحالة إلى Google Sheet خلال 10 دقائق.'), out);
}

function moneyBox(o, again) {
  const out = h('p', { class: 'bad', role: 'alert' }), paid = paidOf(o), admin = isAdmin();
  const email = h('input', { type: 'email', dir: 'ltr', value: o.email || '', disabled: !admin });
  const total = h('input', { type: 'number', min: 0, step: '0.01', value: o.total ?? '', disabled: !admin });
  const dep = h('input', { type: 'number', min: 0, step: '0.01', value: o.deposit ?? '', disabled: !admin });
  const rel = h('input', { type: 'checkbox', checked: o.release_override, disabled: !admin });
  const save = h('button', { class: 'btn gold', onclick: () => run(save, out, async () => {
    await rpc('staff_save_order', { p_order: o.id, p_email: email.value, p_total: total.value === '' ? null : Number(total.value), p_deposit: dep.value === '' ? null : Number(dep.value), p_release: rel.checked }); await again();
  }) }, 'حفظ');
  const amount = h('input', { type: 'number', min: 1, step: '0.01', value: o.total == null ? '' : (Math.max(0, Number(o.deposit || 0) - paid) || Math.max(0, o.total - paid)) });
  const method = h('select', {}, h('option', { value: 'bank_transfer' }, METHODS.bank_transfer), h('option', { value: 'cash' }, METHODS.cash));
  const note = h('input', { maxlength: 200, placeholder: 'مثال: رقم الحوالة' });
  const add = h('button', { class: 'btn', onclick: () => run(add, out, async () => {
    await rpc('staff_add_payment', { p_order: o.id, p_amount: Number(amount.value), p_method: method.value, p_note: note.value }); await again();
  }) }, 'تسجيل الدفعة');
  const rows = o.payments.filter(p => p.status === 'paid' || p.status === 'void').sort((a, b) => a.paid_at < b.paid_at ? -1 : 1).map(p => {
    const v = h('button', { class: 'btn small', onclick: () => { if (confirm('إلغاء هذه الدفعة؟ ستبقى في السجل كدفعة ملغاة.')) run(v, out, async () => { await rpc('staff_void_payment', { p_payment: p.id }); await again(); }); } }, 'إلغاء');
    return h('div', { class: 'row between' }, h('span', {}, sar(p.amount), ' · ', METHODS[p.method], ' · ', num(String(p.paid_at).slice(0, 10)), p.note && p.status === 'paid' ? ' · ' + p.note : ''), p.status === 'void' ? h('span', { class: 'tag off' }, 'ملغاة') : admin && p.method !== 'gateway' && v);
  });
  return h('section', { class: 'card stack' }, h('h2', {}, 'الحساب والدفع'),
    h('div', { class: 'grid2' }, h('label', {}, 'بريد العميل (به يدخل إلى حسابه)', email), h('label', {}, 'الإجمالي (ريال)', total), h('label', {}, 'العربون (ريال)', dep)),
    h('label', { class: 'row' }, rel, 'فتح الملفات النهائية قبل اكتمال السداد'), admin ? save : h('p', { class: 'muted' }, 'تعديل البريد والمبالغ متاح للمسؤولين فقط.'),
    h('hr', { class: 'sep' }), h('dl', { class: 'facts' }, fact('المدفوع', sar(paid)), fact('المتبقي', o.total == null ? 'حدّد الإجمالي' : sar(Math.max(0, o.total - paid)))), rows,
    admin && o.total != null && paid < o.total && h('div', { class: 'grid2' }, h('label', {}, 'المبلغ المستلم', amount), h('label', {}, 'الطريقة', method), h('label', {}, 'ملاحظة', note), add), out);
}

// صورة مصغّرة تُصنع في المتصفح، حتى لا تُحمَّل الصور الأصلية للعرض
async function makeThumb(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
    const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
  } catch (e) { return null; }
}
function upload(path, file, onPct) {
  if (file.size <= 6 * 1048576) return must(sb.storage.from('deliveries').upload(path, file, { contentType: file.type || 'application/octet-stream' }));
  // الملفات الكبيرة: رفع مجزأ يكمل بعد انقطاع الإنترنت
  return new Promise((ok, no) => new tus.Upload(file, {
    endpoint: CFG.url.replace('.supabase.co', '.storage.supabase.co') + '/storage/v1/upload/resumable', chunkSize: 6 * 1048576, retryDelays: [0, 3000, 5000, 10000, 20000],
    uploadDataDuringCreation: true, storeFingerprintForResuming: false,
    metadata: { bucketName: 'deliveries', objectName: path, contentType: file.type || 'application/octet-stream', cacheControl: '3600' },
    onBeforeRequest: async req => { const { data } = await sb.auth.getSession(); req.setHeader('authorization', 'Bearer ' + data.session.access_token); req.setHeader('apikey', CFG.key); },
    onProgress: (a, b) => onPct(a / b), onSuccess: ok, onError: no
  }).start());
}

function filesBox(o, urls, again) {
  const out = h('p', { class: 'bad', role: 'alert' }), prog = h('i'), bar = h('div', { class: 'bar', hidden: true }, prog), state = h('p', { class: 'muted' });
  const kind = h('select', {}, h('option', { value: 'final' }, 'ملفات نهائية (تُفتح بعد السداد)'), h('option', { value: 'preview' }, 'للمراجعة (تُفتح قبل السداد)'));
  const pick = h('input', { type: 'file', multiple: '' });
  const go = h('button', { class: 'btn gold', onclick: () => run(go, out, async () => {
    const files = Array.from(pick.files); if (!files.length) return;
    uploading = true; bar.hidden = false; const failed = [];
    for (const [i, f] of files.entries()) {
      const pct = p => { prog.style.width = Math.round((i + p) / files.length * 100) + '%'; };
      state.textContent = `رفع ${i + 1} من ${files.length}: ${f.name}`; pct(0);
      const base = o.id + '/' + crypto.randomUUID(), path = base + '.' + (f.name.split('.').pop() || 'bin').replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
      try {
        await upload(path, f, pct);
        const t = await makeThumb(f); let tp = null;
        if (t) { tp = base + '-thumb.jpg'; await must(sb.storage.from('deliveries').upload(tp, t, { contentType: 'image/jpeg' })); }
        await rpc('staff_add_file', { p_order: o.id, p_kind: kind.value, p_name: f.name, p_path: path, p_size: f.size, p_mime: f.type, p_thumb: tp });
      } catch (e) { failed.push(f.name + ': ' + errText(e)); }
      pct(1);
    }
    uploading = false;
    if (!failed.length) return again();
    bar.hidden = true; state.textContent = `اكتمل ${files.length - failed.length} من ${files.length}. اختر الملفات التي لم تُرفع وأعد المحاولة.`; out.textContent = failed.join(' · ');
  }) }, 'رفع الملفات');
  const pub = h('button', { class: 'btn' + (o.files_published_at ? '' : ' gold'), onclick: () => run(pub, out, async () => { await rpc('staff_publish_files', { p_order: o.id, p_publish: !o.files_published_at }); await again(); }) }, o.files_published_at ? 'إخفاء الملفات عن العميل' : 'إظهار الملفات للعميل');
  const msg = `السلام عليكم ${o.customer_name}، ملفات طلبك ${o.ticket_id} جاهزة. ادخل إلى حسابك بالبريد المسجل في الطلب: https://bancamsa.com/account/`;
  return h('section', { class: 'card stack' }, h('div', { class: 'row between' }, h('h2', {}, 'الصور والملفات'), h('span', { class: 'tag' + (o.files_published_at ? '' : ' off') }, o.files_published_at ? 'ظاهرة للعميل' : 'مخفية عن العميل')),
    h('div', { class: 'grid2' }, h('label', {}, 'اختر الملفات', pick), h('label', {}, 'النوع', kind), go), bar, state, out,
    h('div', { class: 'files' }, o.order_files.map(f => {
      const dl = h('button', { class: 'btn small wide', onclick: () => run(dl, out, () => openFile(f)) }, 'تنزيل');
      const del = h('button', { class: 'btn small wide', 'aria-label': 'حذف ' + f.name, onclick: () => { if (confirm('حذف «' + f.name + '» نهائياً؟')) run(del, out, async () => { await must(sb.storage.from('deliveries').remove([f.path, f.thumb_path].filter(Boolean))); await rpc('staff_remove_file', { p_file: f.id }); await again(); }); } }, 'حذف');
      return h('div', { class: 'file' }, h('div', { class: 'pic' }, urls[f.thumb_path] ? h('img', { src: urls[f.thumb_path], alt: f.name, loading: 'lazy' }) : ext(f)), h('div', { class: 'info' }, h('b', { title: f.name }, f.name), num(size(f.size)), ' ', f.kind === 'final' ? 'نهائي' : 'للمراجعة'), dl, del);
    })),
    o.order_files.length > 0 && h('div', { class: 'row' }, pub, o.files_published_at && o.email && h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: waLink(o.phone, msg) }, 'إبلاغ العميل عبر واتساب')),
    !o.email && h('p', { class: 'bad' }, 'أضف بريد العميل أعلاه حتى يستطيع رؤية الطلب.'));
}
addEventListener('beforeunload', e => { if (uploading) e.preventDefault(); });
start(enter, 'لوحة الفريق', 'اكتب بريدك المسجل ضمن الفريق، ونرسل لك رمزاً للدخول.');
