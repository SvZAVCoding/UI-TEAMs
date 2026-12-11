'use strict';

/* ===== 0. Страховка: любая ошибка видна пользователю, а не «мёртвые кнопки» ===== */
function showFatal(what, err) {
  var d = document.getElementById('appErr');
  if (!d) {
    d = document.createElement('div');
    d.id = 'appErr';
    d.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:9998;padding:12px 18px;background:#7a1f1a;color:#fff;font:13px/1.5 system-ui,sans-serif;white-space:pre-wrap;';
    (document.body || document.documentElement).appendChild(d);
  }
  d.textContent = what + ': ' + (err && err.message ? err.message : String(err)) + ' — передайте этот текст в чат, файл починят.';
}
window.addEventListener('error', function (e) { showFatal('Ошибка интерфейса', (e && e.error) || e); });

