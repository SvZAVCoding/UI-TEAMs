/* ========== 7. Уведомления, диалоги, буфер обмена ========== */
function toast(text, kind) {
  const node = el('<div class="toast ' + (kind || '') + '">' + icon(kind === 'err' ? 'alert' : (kind === 'ok' ? 'check' : 'info')) + '<span>' + esc(text) + '</span></div>');
  $('toasts').appendChild(node);
  setTimeout(function () { node.remove(); }, 4200);
}

function openModal(html, cls) {
  const bg = el('<div class="modal-bg"><div class="modal ' + (cls || '') + '" role="dialog" aria-modal="true">' + html + '</div></div>');
  const close = function () { bg.remove(); };
  bg.addEventListener('click', function (e) { if (e.target === bg) { close(); } });
  bg.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', close); });
  $('modals').appendChild(bg);
  const first = bg.querySelector('input, textarea, select, button.btn-primary');
  if (first) { first.focus(); }
  return { node: bg, close: close };
}

function confirmDialog(text) {
  return new Promise(function (resolve) {
    const m = openModal('<div class="modal-head"><h3>Подтвердите действие</h3></div>' +
      '<div class="modal-body"><p>' + esc(text) + '</p></div>' +
      '<div class="modal-foot"><button class="btn" type="button" data-no>Отмена</button><button class="btn btn-primary" type="button" data-yes>Да</button></div>', 'small');
    m.node.querySelector('[data-yes]').addEventListener('click', function () { m.close(); resolve(true); });
    m.node.querySelector('[data-no]').addEventListener('click', function () { m.close(); resolve(false); });
  });
}

function copyFallback(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
  area.remove();
  return ok;
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return copyFallback(text); });
  }
  return Promise.resolve(copyFallback(text));
}

function download(name, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

/* ========== 8. Экспорт и импорт протокола ========== */
/* В протоколе роли слоя 1 записываются как L1:slug — иначе qa-engineer и release-manager слоёв 1 и 2 неотличимы. */
function ownerLabel(role) {
  return role.layer === 1 ? 'L1:' + role.slug : role.slug;
}

function exportMarkdown() {
  const project = state.project;
  const participants = ['human'].concat(seatedKeys().filter(function (k) { return k !== '0:human'; }).map(function (k) { return ownerLabel(roleRef(k)); }));
  const closed = state.stage === 'closed';
  const out = [
    '<!--', 'zai-template: v1', 'version: 1.0.0', 'updated: ' + today(),
    'description: Протокол совещания ' + state.meeting.id + ' (' + state.meeting.type + '): повестка, решения, задачи, отчёты ролей. Единственный источник решений совещания.', '-->', '',
    '# ' + state.meeting.id + ' — ' + state.meeting.type, '', '```yaml',
    'id: ' + state.meeting.id,
    'type: ' + state.meeting.type,
    'project_id: ' + (project.id || 'P-XXXX'),
    'moderator: producer',
    'participants: [' + participants.join(', ') + ']',
    'status: ' + (closed ? 'closed' : 'open'),
    '```', ''
  ];
  if (state.agenda.items.length) {
    out.push('## Повестка', '');
    state.agenda.items.forEach(function (it) {
      out.push(it.n + '. ' + it.text + (it.status === 'deferred' ? ' — перенесён' : ''));
    });
    out.push('');
  }
  out.push('## Решения');
  state.decisions.forEach(function (d) {
    out.push('- **' + d.text + '** — владелец: ' + ownerLabel(d.owner) + (d.due ? ', срок ' + d.due : '') + (d.status === 'vetoed' ? ' (наложено вето человека — решение отменено)' : ''));
  });
  out.push('', '## Задачи');
  state.tasks.forEach(function (t) {
    out.push('- ' + t.id + ' → ' + ownerLabel(t.owner) + ': ' + t.title + ' (приёмка: ' + t.acceptance + '; статус: ' + (STATUS_NAMES[t.status] || t.status) + ')');
  });
  out.push('', '## Отчёты');
  state.log.filter(function (item) { return item.kind === 'report'; }).forEach(function (r) {
    out.push('- **' + ownerLabel(r.role) + '**: сделано: ' + r.done + '; далее: ' + r.next + '; блокеры: ' + r.blockers);
  });
  if ((state.files || []).length) {
    out.push('', '## Файлы');
    state.files.forEach(function (f) {
      out.push('- ' + f.name + ' (' + f.id + ', ' + fmtSize(f.size) + ')');
    });
  }
  if ((state.queue || []).length) {
    const byStatus = function (st) { return state.queue.filter(function (m) { return (m.status || 'pending') === st; }).length; };
    out.push('', '## Очередь сообщений');
    out.push('- Всего сообщений: ' + state.queue.length + ' (передано: ' + byStatus('routed') + ', закрыто: ' + byStatus('done') + ', ожидает: ' + byStatus('pending') + ')');
    state.queue.slice().reverse().slice(0, 10).forEach(function (m) {
      const from = m.from && m.from.slug === 'human' ? 'человек' : ownerLabel(m.from || { slug: 'role', layer: m.from ? m.from.layer : 2 });
      out.push('- ' + m.id + ' · ' + from + ': ' + m.text + ' (' + (m.status || 'pending') + ')');
    });
  }
  if (closed) {
    out.push('', '## Итог', '**' + (state.summary || 'Совещание ' + state.meeting.id + ' закрыто, решения и задачи зафиксированы') + '** — совещание закрыто ' + state.closed + '.');
  }
  return out.join('\n') + '\n';
}

function openExport() {
  const name = state.meeting.id + '-' + state.meeting.type;
  const md = exportMarkdown();
  const js = JSON.stringify(state, null, 2);
  let tab = 'md';
  const m = openModal('<div class="modal-head"><h3>Протокол ' + esc(state.meeting.id) + '</h3>' +
    '<button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body"><p class="muted">Markdown-протокол — черновик для ИИ: он переносит решения, задачи и отчёты в репозиторий студии командами tools/meeting.py. JSON — полное состояние совещания для возобновления.</p>' +
    '<div class="seg" role="group" aria-label="Формат экспорта"><button type="button" class="on" data-exp="md">Протокол (Markdown)</button><button type="button" data-exp="js">Состояние (JSON)</button></div>' +
    '<pre id="expPre" style="margin-top:12px"></pre></div>' +
    '<div class="modal-foot"><button class="btn" type="button" data-close>Закрыть</button>' +
    '<button class="btn" type="button" id="expCopy">' + icon('copy') + 'Копировать</button>' +
    '<button class="btn btn-primary" type="button" id="expSave">' + icon('download') + 'Скачать</button></div>');
  const pre = m.node.querySelector('#expPre');
  const show = function () { pre.textContent = tab === 'md' ? md : js; };
  show();
  m.node.querySelectorAll('[data-exp]').forEach(function (b) {
    b.addEventListener('click', function () {
      tab = b.dataset.exp;
      m.node.querySelectorAll('[data-exp]').forEach(function (x) { x.classList.toggle('on', x === b); });
      show();
    });
  });
  m.node.querySelector('#expCopy').addEventListener('click', function () {
    copyText(tab === 'md' ? md : js).then(function (ok) { toast(ok ? 'Скопировано' : 'Не удалось скопировать — выделите текст вручную', ok ? 'ok' : 'err'); });
  });
  m.node.querySelector('#expSave').addEventListener('click', function () {
    download(tab === 'md' ? name + '.md' : name + '.json', tab === 'md' ? md : js);
  });
}

function importDialog() {
  const m = openModal('<div class="modal-head"><h3>Импорт состояния совещания</h3><button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body"><p class="muted">Вставьте JSON состояния (экспорт «Состояние (JSON)»). Текущее совещание будет заменено.</p>' +
    '<textarea id="impText" style="width:100%;min-height:180px;font:12px/1.5 var(--mono);border:1px solid var(--line-2);border-radius:10px;padding:10px;background:var(--surface-3)" aria-label="JSON состояния"></textarea></div>' +
    '<div class="modal-foot"><button class="btn" type="button" data-close>Отмена</button><button class="btn btn-primary" type="button" id="impRun">Импортировать</button></div>');
  m.node.querySelector('#impRun').addEventListener('click', function () {
    const parsed = parsePacket(m.node.querySelector('#impText').value);
    if (parsed.error || !parsed.packet || parsed.packet.schema !== 'zai-meeting-state/1' || !Array.isArray(parsed.packet.log)) {
      toast('Это не состояние совещания: ожидался JSON с schema «zai-meeting-state/1».', 'err');
      return;
    }
    state = parsed.packet;
    m.close();
    save();
    rebuildTranscript();
    renderAll();
    toast('Состояние совещания восстановлено.', 'ok');
  });
}

function requestRoleDialog() {
  const seated = seatedKeys();
  const options = Object.keys(L2).filter(function (slug) { return seated.indexOf('2:' + slug) < 0; })
    .map(function (slug) { return '<option value="' + slug + '">' + esc(L2[slug][0]) + ' — зона ' + esc(L2[slug][1]) + '</option>'; }).join('');
  const m = openModal('<div class="modal-head"><h3>Запросить роль у отдела кадров</h3><button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body"><p class="muted">Запрос уйдёт продюсеру и отделу кадров сообщением раунда. Роль подключается после вашего решения по кандидату.</p>' +
    '<div class="field"><label for="rrRole">Роль из каталога студии</label><select id="rrRole">' + options + '</select></div>' +
    '<div class="field" style="margin-top:10px"><label for="rrWhy">Почему нужна роль</label><input id="rrWhy" type="text" maxlength="200" placeholder="Например: задача на статистику за неделю без исполнителя"></div></div>' +
    '<div class="modal-foot"><button class="btn" type="button" data-close>Отмена</button><button class="btn btn-primary" type="button" id="rrSend">Отправить запрос</button></div>', 'small');
  m.node.querySelector('#rrSend').addEventListener('click', function () {
    const slug = m.node.querySelector('#rrRole').value;
    const why = m.node.querySelector('#rrWhy').value.trim() || 'задача без исполнителя';
    m.close();
    humanAction({ type: 'message', to: '2:hr-department', text: 'Запросить роль «' + L2[slug][0] + '» (зона ' + L2[slug][1] + '): ' + why });
  });
}

function openRoleCard(key) {
  /* Окно роли (v1.9.3): клик по роли в зале открывает компактную карточку — мандат,
   * миссия и первые обязанности из карточки роли, ссылка на полный промпт в репозитории. */
  const info = infoOf(roleRef(key));
  const card = ROLE_PROMPTS[key];
  const body = card
    ? '<div class="rc-mission">' + esc(card.mission) + '</div>' +
      (card.duties && card.duties.length
        ? '<ol class="rc-duties">' + card.duties.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ol>'
        : '') +
      '<a class="rc-link" href="' + esc(card.link) + '" target="_blank" rel="noopener">Полная карточка роли ↗</a>'
    : '<p class="muted">Карточка роли с промптом — в репозитории платформы. В зале у роли мандат: ' + esc(info.sub) + '.</p>';
  openModal('<div class="modal-head"><h3>' + esc(info.title) + '</h3>' +
    '<button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body role-card-body"><div class="rc-zone">' + esc(info.sub) + '</div>' + body + '</div>',
    'small role-card-modal');
}

function closeDialog() {
  const m = openModal('<div class="modal-head"><h3>Закрыть совещание</h3><button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body"><p class="muted">Подпись человека закрывает совещание. Незакрытые пункты повестки переносятся решением продюсера.</p>' +
    '<div class="field"><label for="closeSum">Итог одним предложением</label><input id="closeSum" type="text" maxlength="240" placeholder="Например: кикофф проведён, бриф и архитектура утверждены, 4 задачи в работе"></div></div>' +
    '<div class="modal-foot"><button class="btn" type="button" data-close>Отмена</button><button class="btn btn-primary" type="button" id="closeRun">Подписать и закрыть</button></div>', 'small');
  m.node.querySelector('#closeRun').addEventListener('click', function () {
    const text = m.node.querySelector('#closeSum').value.trim();
    m.close();
    humanAction({ type: 'close', text: text });
  });
}

function menuDialog() {
  const m = openModal('<div class="modal-head"><h3>Меню совещания</h3><button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body"><div class="panel-actions" style="margin-top:0">' +
    '<button class="btn" type="button" data-menu="export">' + icon('download') + 'Экспорт протокола</button>' +
    '<button class="btn" type="button" data-menu="import">' + icon('copy') + 'Импорт состояния</button>' +
    '<button class="btn" type="button" data-menu="help">' + icon('help') + 'Как это работает</button>' +
    '<button class="btn" type="button" data-menu="launch">' + icon('panel') + 'К списку совещаний</button>' +
    '<button class="btn btn-danger" type="button" data-menu="reset">' + icon('refresh') + 'Начать заново</button>' +
    '</div></div>', 'small');
  m.node.querySelectorAll('[data-menu]').forEach(function (b) {
    b.addEventListener('click', function () { m.close(); runMenu(b.dataset.menu); });
  });
}

async function runMenu(name) {
  if (name === 'export') { openExport(); }
  if (name === 'import') { importDialog(); }
  if (name === 'help') { helpDialog(); }
  if (name === 'launch') {
    /* «К списку совещаний» — на главную страницу без токена (v1.9.2): там карта всех
     * совещаний моста, а не только то, из которого вышли. */
    if (netToken() && (location.protocol === 'http:' || location.protocol === 'https:')) {
      location.href = '/';
      return;
    }
    showLaunch();
  }
  if (name === 'reset') {
    if (!(await confirmDialog('Текущее совещание будет удалено вместе с историей. Начать заново?'))) { return; }
    playing = false;
    startMeeting(launchConfig || manualConfig());
  }
}

function schemeSvg() {
  const box = function (x, title, sub) {
    return '<rect class="s-box" x="' + x + '" y="62" width="140" height="86" rx="14"/>' +
      '<text class="s-title" x="' + (x + 70) + '" y="96" text-anchor="middle" font-size="14">' + title + '</text>' +
      '<text x="' + (x + 70) + '" y="118" text-anchor="middle" font-size="11.5">' + sub + '</text>';
  };
  const arrow = function (x1, x2, label) {
    const mid = (x1 + x2) / 2;
    return '<path class="s-arrow" stroke-width="1.6" marker-end="url(#s-arr)" d="M' + x1 + ' 96H' + (x2 - 4) + '"/>' +
      '<text x="' + mid + '" y="52" text-anchor="middle" font-size="11">' + label + '</text>';
  };
  return '<svg class="scheme" viewBox="0 0 660 160" role="img" aria-label="Схема: человек, очередь, интерфейс, чат с ИИ, роли студии и репозиторий">' +
    '<defs><marker id="s-arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path class="s-head" d="M0 0 8 4 0 8z"/></marker></defs>' +
    box(8, 'Вы', 'пишете когда угодно') +
    arrow(150, 172, 'в очередь') +
    box(174, 'Очередь', 'человек и роли → координатор') +
    arrow(316, 338, 'раунд') +
    box(340, 'Чат с ИИ', 'роли отвечают пакетом') +
    arrow(482, 504, 'действия') +
    box(506, 'Студия', 'кадры, задачи, протокол') +
    '<path class="s-arrow" stroke-width="1.4" stroke-dasharray="4 3" d="M244 148V104" marker-end="url(#s-arr)"/>' +
    '<text x="252" y="144" font-size="10.5">в зал и на доску</text>' +
    '<text x="186" y="152" font-size="10.5">интерфейс: зал · повестка · доска</text></svg>';
}

function helpDialog() {
  const m = openModal('<div class="modal-head"><h3>Как работает совещание</h3><button class="icon-btn" type="button" data-close aria-label="Закрыть">' + icon('x') + '</button></div>' +
    '<div class="modal-body">' + schemeSvg() +
    '<p style="margin-top:12px"><b>1. Запуск.</b> Команда в чате «Запусти совещание по проекту …» собирает зал: для нового проекта — роли слоя 1 (владелец продукта, архитектор, критик, генератор идей, инженер по качеству, HR платформы, координатор потока) и ядро студии (продюсер, отдел кадров). Интерфейс открывается в ожидании вашего первого сообщения.</p>' +
    '<p><b>2. Очередь и раунды.</b> Писать можно в любой момент — и вам, и ролям: очередь двусторонняя. Пока роли отвечают, ваши сообщения копятся в очереди (кнопка «＋» кладёт в очередь и в тишине — так можно накопить несколько мыслей и передать одним пакетом); роли тоже отправляют сообщения в очередь, если адресат занят. Координатор потока — зарегистрированная роль платформы — передаёт всё в порядке поступления, статусы видны в панели «Очередь» и точками в зале (формирует ответ / ответила). Ваше действие (сообщение, утверждение повестки, решение по кандидату, вето) образует раунд. Роли отвечают репликами из четырёх блоков — Статус, Факт, Задача, Запрос — и говорят только по своей зоне.</p>' +
    '<p><b>3. Кадры.</b> Если задаче нужна зона, которой нет в зале, отдел кадров предлагает роль. Вы подключаете или отклоняете кандидата; подключённая роль проходит Академию и садится в зал.</p>' +
    '<p><b>4. Реализация параллельно.</b> Решения превращаются в задачи на доске. Исполнители отчитываются прогрессом с подтверждением — файлами, тестами, цифрами.</p>' +
    '<p><b>5. Мост к ИИ.</b> Страница не вызывает модель сама: на сервере моста раунды уходят ИИ-оператору автоматически, ответы ролей появляются в окне сами (онлайн-режим). Совещание, созданное прямо в окне, подключается к мосту при создании. Если страница открыта не с сервера моста, работает режим ручной передачи: пакет раунда копируется в чат, ответный пакет вставляется обратно. Сообщения, написанные пока раунд в полёте, копятся в очереди и уходят следующим раундом. В демо-режиме отвечает встроенный сценарий, а не модель.</p>' +
    '<p><b>6. Закрытие.</b> Все пункты повестки закрываются решением или задачей, вы подписываете итог — интерфейс готовит протокол Markdown для переноса в репозиторий студии.</p>' +
    '</div><div class="modal-foot"><button class="btn btn-primary" type="button" data-close>Понятно</button></div>');
  return m;
}

