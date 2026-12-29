// حساب العميل: طلباته ومدفوعاته وملفاته فقط (الصلاحيات مطبّقة في قاعدة البيانات)
const STEPS = ['استلام الطلب', 'تأكيد الموعد', 'التصوير', 'الإنتاج', 'التسليم'];
const STEP_OF = { 'جديد': 0, 'بانتظار العربون': 0, 'مؤكد': 1, 'تم التصوير': 2, 'قيد الإنتاج': 3, 'جاهز للمراجعة': 3, 'تم التسليم': 4 };

async function load() {
  const orders = await must(sb.from('orders').select('*, payments(*), order_files(*)').order('created_at', { ascending: false }));
  const files = orders.flatMap(o => o.order_files);
  const urls = await thumbs(files);
  const back = new URLSearchParams(location.search).has('paid');
  show(h('div', { class: 'stack' },
    h('div', { class: 'row between' }, h('h1', {}, 'طلباتي'), h('a', { class: 'btn', href: '/#booking-section' }, 'حجز جديد')),
    back && h('p', { class: 'notice' }, 'عدت من صفحة الدفع. تظهر الدفعة هنا بعد أن تؤكدها بوابة الدفع. ', h('button', { class: 'btn small', onclick: load }, 'تحديث')),
    orders.length ? orders.map(o => orderCard(o, urls)) : empty()));
}

function empty() {
  return h('section', { class: 'card stack' }, h('h2', {}, 'لا توجد طلبات مرتبطة ببريدك'),
    h('p', { class: 'muted' }, 'إذا حجزت ببريد آخر أو عبر واتساب، فأرسل لنا رقم الطلب وبريدك لنربطه بحسابك.'),
    h('a', { class: 'btn gold', target: '_blank', rel: 'noopener', href: waLink(CFG.whatsapp, 'السلام عليكم، أرغب في ربط طلبي بحسابي في الموقع. رقم الطلب: ') }, 'ربط طلبي عبر واتساب'));
}

function orderCard(o, urls) {
  const cancelled = o.status === 'ملغي', at = STEP_OF[o.status] ?? 0;
  return h('article', { class: 'card stack', 'data-ticket': o.ticket_id },
    h('div', { class: 'row between' }, h('div', {}, h('h2', {}, o.package_name || 'طلب تصوير'), h('span', { class: 'muted' }, 'رقم الطلب ', num(o.ticket_id))),
      h('span', { class: 'tag' + (cancelled ? ' off' : '') }, o.status)),
    !cancelled && h('ol', { class: 'steps', 'aria-label': 'مراحل الطلب' }, STEPS.map((s, i) => h('li', { class: i < at ? 'done' : i === at ? 'now' : '', 'aria-current': i === at ? 'step' : null }, s))),
    h('dl', { class: 'facts' }, fact('موعد التصوير', o.shoot_date && h('span', {}, num(o.shoot_date), o.shoot_time ? ' · ' + o.shoot_time : '')),
      fact('الموقع', o.location === '-' ? '' : o.location), fact('الإضافات', o.addons === 'لا يوجد' ? '' : o.addons), fact('موعد التسليم المتوقع', o.delivery_date && num(o.delivery_date))),
    h('hr', { class: 'sep' }), money(o, cancelled), h('hr', { class: 'sep' }), filesBox(o, urls));
}

function money(o, cancelled) {
  const paid = paidOf(o), box = h('section', { class: 'stack' }, h('h3', {}, 'الدفع'));
  if (o.total == null) { box.append(h('p', { class: 'muted' }, 'لم يُحدد السعر النهائي بعد. سنؤكده معك عبر واتساب.')); return box; }
  const left = Math.max(0, Number(o.total) - paid), dep = Math.max(0, Number(o.deposit || 0) - paid);
  box.append(h('dl', { class: 'facts' }, fact('الإجمالي', sar(o.total)), fact('المدفوع', sar(paid)), fact('المتبقي', sar(left))));
  if (!left) { box.append(h('p', { class: 'good' }, 'مدفوع بالكامل')); return box; }
  if (cancelled) return box;
  const amount = dep || left, label = dep ? 'العربون' : 'المبلغ المتبقي';
  if (CFG.paymentsEnabled) {
    const out = h('p', { class: 'bad', role: 'alert' });
    const btn = h('button', { class: 'btn gold', onclick: () => run(btn, out, async () => {
      // المتصفح يرسل رقم الطلب فقط؛ المبلغ تحسبه قاعدة البيانات
      const r = await must(sb.functions.invoke('pay', { body: { order_id: o.id } }));
      if (!r || !/^https:\/\//.test(r.url)) throw new Error('bad_checkout_url');
      location.assign(r.url);
    }) }, `ادفع ${label}: `, sar(amount));
    box.append(btn, out);
  } else {
    box.append(h('div', { class: 'row' }, h('span', { class: 'muted' }, `${label} المطلوب: `, sar(amount), '، بالتحويل البنكي.'),
      h('a', { class: 'btn small', target: '_blank', rel: 'noopener', href: waLink(CFG.whatsapp, `السلام عليكم، أرغب في دفع ${label} (${amount} ريال) للطلب ${o.ticket_id}.`) }, 'طلب بيانات الحساب')));
  }
  return box;
}

function filesBox(o, urls) {
  const box = h('section', { class: 'stack' }, h('h3', {}, 'الصور والملفات')), list = o.order_files;
  if (!list.length) { box.append(h('p', { class: 'muted' }, 'ستظهر ملفاتك هنا عندما تصبح جاهزة.')); return box; }
  const open = o.release_override || (o.total != null && paidOf(o) >= Number(o.total));
  const out = h('p', { class: 'bad', role: 'alert' });
  const group = (title, files, locked) => {
    if (!files.length) return;
    const all = h('button', { class: 'btn small', onclick: () => run(all, out, async () => { for (const f of files) { await openFile(f); await new Promise(r => setTimeout(r, 900)); } }) }, 'تنزيل الكل');
    box.append(h('div', { class: 'row between' }, h('span', { class: 'muted' }, title + ' ', num(files.length)), !locked && files.length > 1 && all),
      h('div', { class: 'files' }, files.map(f => {
        const btn = h('button', { class: 'btn small wide', disabled: locked, 'aria-label': 'تنزيل ' + f.name, onclick: () => run(btn, out, () => openFile(f)) }, locked ? 'مقفل' : 'تنزيل');
        return h('div', { class: 'file' }, h('div', { class: 'pic' }, urls[f.thumb_path] ? h('img', { src: urls[f.thumb_path], alt: f.name, loading: 'lazy' }) : ext(f)),
          h('div', { class: 'info' }, h('b', { title: f.name }, f.name), num(size(f.size))), btn);
      })));
  };
  group('للمراجعة', list.filter(f => f.kind === 'preview'), false);
  const finals = list.filter(f => f.kind === 'final');
  if (finals.length && !open) box.append(h('p', { class: 'notice' }, 'ملفاتك النهائية جاهزة، وتُفتح للتنزيل بعد سداد المبلغ المتبقي.'));
  group('الملفات النهائية', finals, !open);
  box.append(out);
  return box;
}

start(load, 'حسابي', 'اكتب البريد الذي استخدمته في الحجز، ونرسل لك رمزاً للدخول. لا تحتاج إلى كلمة مرور.');
