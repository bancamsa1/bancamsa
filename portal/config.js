// إعدادات بوابة العملاء. القيمتان من Supabase ← Project Settings ← API Keys.
// هذا الملف عام: ضع Publishable key فقط (يبدأ بـ sb_publishable_). لا تضع Secret key هنا أبداً.
window.BANCAM_PORTAL = {
  url: '',                 // مثال: https://abcdefgh.supabase.co
  key: '',                 // مثال: sb_publishable_xxxxxxxx
  paymentsEnabled: false,  // تصبح true بعد ربط بوابة الدفع
  whatsapp: '966530080718'
};
