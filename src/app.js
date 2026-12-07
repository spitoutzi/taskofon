/* Task Nest — renderer */

// Browser fallback so the UI can be previewed outside Electron (never used inside the app).
const IN_APP = navigator.userAgent.includes('Electron');
const api = window.nest || (IN_APP ? null : {
  load: async () => { try { const d = JSON.parse(localStorage.getItem('tasknest')); return d ? { status: 'ok', data: d } : { status: 'empty' }; } catch { return { status: 'empty' }; } },
  save: (d) => { localStorage.setItem('tasknest', JSON.stringify(d)); return true; },
  expandSide: async () => 'left',
  setExpanded: async () => 'left',
  setMini: async (on) => on,
  minimize: async () => {},
  hide: () => {},
  togglePin: async () => false,
  getPin: async () => false,
  onPinChanged: () => {},
  getAutoStart: async () => false,
  setAutoStart: async (v) => v,
  quit: () => {},
  openData: () => {},
});

const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

const EMOJIS = ['💼', '🏠', '📚', '🏡', '💪', '🎨', '🛒', '✈️', '💡', '🎯', '🌱', '💰', '🧘', '🎮', '🍳', '❤️', '🐾', '📝'];
const PRIORITY = {
  high: { label: 'High', color: '#C85250', level: 3 },
  medium: { label: 'Medium', color: '#C27C1E', level: 2 },
  low: { label: 'Low', color: '#7E9A80', level: 1 },
  none: { label: 'Не задан', color: '#D8D6D0', level: 0 },
};

// ---------- state ----------
let S = null;
let openId = null;
let saveTimer = null;
let tagPickerState = null;

function seed() {
  const c = [
    { id: uid(), name: 'Work', icon: '💼' },
    { id: uid(), name: 'Personal', icon: '🏠' },
    { id: uid(), name: 'Study', icon: '📚' },
    { id: uid(), name: 'Home', icon: '🏡' },
  ];
  const t = (catId, title, time, done = false, extra = {}) => ({
    id: uid(), catId, title, time, done, date: todayISO(), desc: '', priority: 'none',
    tags: [], subtasks: [], comments: [], commentDraft: null, commentEditDraft: null, createdAt: Date.now(), ...extra,
  });
  return {
    version: 2,
    activeCat: c[0].id,
    categories: c,
    tasks: [
      t(c[0].id, 'Reply to client emails', '09:00', true),
      t(c[0].id, 'Finish project proposal', '11:00', false, {
        desc: 'Finalize the proposal. Include timeline, scope and pricing details.',
        priority: 'high', tags: ['Work', 'Proposal'],
        subtasks: [
          { id: uid(), text: 'Outline key points', done: true },
          { id: uid(), text: 'Add timeline and milestones', done: true },
          { id: uid(), text: 'Include pricing details', done: false },
          { id: uid(), text: 'Proofread and polish', done: false },
        ],
        comments: [{ id: crypto.randomUUID(), text: 'Keep it concise and focus on business value. ✨', createdAt: Date.now(), updatedAt: null, source: 'user' }],
      }),
      t(c[0].id, 'Team sync meeting', '13:00', true),
      t(c[0].id, 'Update roadmap', '15:00'),
      t(c[1].id, 'Call mom', '18:00', false, { priority: 'medium' }),
      t(c[2].id, 'Read one chapter', '', false),
      t(c[3].id, 'Water the plants 🌿', '08:00', false),
    ],
  };
}

let canSave = false;
function saveSnapshot(snapshot) {
  if (!canSave || !snapshot) return false;
  clearTimeout(saveTimer);
  let saved = false;
  try { saved = (api.saveSync || api.save)(snapshot) === true; } catch { saved = false; }
  $('#saveError').hidden = saved;
  $('#dCommentDraftStatus').textContent = saved && task(openId)?.commentDraft ? 'Черновик сохранён' : saved ? '' : 'Не сохранено';
  return saved;
}
function persist() {
  if (!canSave || !S) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSnapshot(S), 250);
}
$('#retrySave').onclick = () => saveSnapshot(S);
window.addEventListener('beforeunload', event => {
  clearTimeout(saveTimer);
  if (S && canSave && !saveSnapshot(S)) { event.preventDefault(); event.returnValue = ''; }
});

const cat = (id) => S.categories.find((c) => c.id === id);
const task = (id) => S.tasks.find((t) => t.id === id);
const catTasks = () => S.tasks.filter((t) => t.catId === S.activeCat);

// ---------- formatting ----------
function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function fmtDate(iso, compact = false) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d - today) / 86400000);
  const md = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (diff === 0) return compact ? 'Today' : `Today, ${md}`;
  if (diff === 1) return compact ? 'Tomorrow' : `Tomorrow, ${md}`;
  if (diff === -1) return compact ? 'Yesterday' : `Yesterday, ${md}`;
  if (compact) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
function tagColor(name) {
  const palette = [['#C8DBF7','#365780'], ['#CFE5C7','#446849'], ['#F4D591','#6F5125'],
    ['#F0C3D4','#7A3F58'], ['#D8C8EE','#5E4678'], ['#BDE2D9','#2C5D56'],
    ['#F2C6A7','#704626'], ['#F0BCB8','#823F3D']];
  let hash = 2166136261;
  for (const char of name) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  return palette[((hash ^ (hash >>> 16)) >>> 0) % palette.length];
}

// Pull a time like "5pm", "at 9:30am" or "17:00" off the end of a quick-add title.
function parseQuickAdd(text) {
  let title = text.trim(), time = '', priority = 'none';
  const pr = title.match(/\s!(high|med|medium|low)\b/i);
  if (pr) { priority = { high: 'high', med: 'medium', medium: 'medium', low: 'low' }[pr[1].toLowerCase()]; title = title.replace(pr[0], ''); }
  const m = title.match(/\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*$/i) || title.match(/\s+(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\s*$/);
  if (m) {
    let h = +m[1]; const min = m[2] ? +m[2] : 0; const ap = m[3]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h < 24 && min < 60) { time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`; title = title.slice(0, m.index); }
  }
  return { title: title.trim() || text.trim(), time, priority };
}

// ---------- category counters ----------
function renderStats() {
  // tab counters
  document.querySelectorAll('.tab[data-id]').forEach((el) => {
    const n = S.tasks.filter((t) => t.catId === el.dataset.id && !t.done).length;
    const c = el.querySelector('.count'); if (c) c.textContent = n || '';
  });

}

// ---------- tabs ----------
// Only translate a vertical mouse wheel; horizontal/diagonal touchpad gestures
// retain Chromium's native scrolling and momentum. Keep Ctrl+wheel untouched.
$('#tabs').addEventListener('wheel', (event) => {
  const nav = event.currentTarget;
  if (event.ctrlKey || event.deltaX !== 0 || !event.deltaY || nav.scrollWidth <= nav.clientWidth) return;
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? parseFloat(getComputedStyle(nav).fontSize)
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? nav.clientWidth : 1;
  nav.scrollLeft += event.deltaY * unit;
  event.preventDefault();
}, { passive: false });

function renderTabs() {
  const nav = $('#tabs');
  nav.innerHTML = S.categories.map((c) => `
    <button class="tab ${c.id === S.activeCat ? 'active' : ''}" data-id="${c.id}" draggable="true" title="Drag to reorder · right-click for options">
      <span class="emoji">${c.icon}</span><span class="name">${esc(c.name)}</span><span class="count"></span>
    </button>`).join('') + `<button class="tab add" id="addCat" title="New category">+</button>`;

  nav.querySelectorAll('.tab[data-id]').forEach((el) => {
    el.onclick = () => selectCat(el.dataset.id);
    el.ondblclick = () => renameCat(el.dataset.id);
    el.oncontextmenu = (e) => { e.preventDefault(); catMenu(el.dataset.id, el); };
  });
  $('#addCat').onclick = addCat;
  // Counters are populated by renderStats immediately after renderTabs.
  // Reveal the final tab width, not the narrower counter-less placeholder.
  requestAnimationFrame(() => nav.querySelector('.tab.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
}

// ----- reorder lists: drag a tab, or use the right-click menu -----
function moveCat(id, toIndex) {
  const from = S.categories.findIndex((c) => c.id === id);
  if (from < 0) return;
  toIndex = Math.max(0, Math.min(S.categories.length - 1, toIndex));
  if (from === toIndex) return;
  const before = new Map([...document.querySelectorAll('.tab[data-id]')].map((el) => [el.dataset.id, el.getBoundingClientRect().left]));
  const [c] = S.categories.splice(from, 1);
  S.categories.splice(toIndex, 0, c);
  persist();
  renderTabs();
  renderStats();
  // glide tabs into their new spots
  document.querySelectorAll('.tab[data-id]').forEach((el) => {
    const dx = (before.get(el.dataset.id) ?? 0) - el.getBoundingClientRect().left;
    if (Math.abs(dx) > 1) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

let dragCat = null;
const tabsNav = $('#tabs');
const clearDropMarks = () => tabsNav.querySelectorAll('.tab').forEach((el) => el.classList.remove('drop-before', 'drop-after', 'dragging'));
tabsNav.addEventListener('dragstart', (e) => {
  const el = e.target.closest('.tab[data-id]'); if (!el) return;
  dragCat = el.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragCat);
  requestAnimationFrame(() => el.classList.add('dragging'));
});
tabsNav.addEventListener('dragover', (e) => {
  if (!dragCat) return;
  e.preventDefault();
  const el = e.target.closest('.tab[data-id]');
  tabsNav.querySelectorAll('.tab').forEach((t) => t.classList.remove('drop-before', 'drop-after'));
  if (!el || el.dataset.id === dragCat) return;
  const r = el.getBoundingClientRect();
  el.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  // auto-scroll when dragging near the edges
  const nr = tabsNav.getBoundingClientRect();
  if (e.clientX < nr.left + 30) tabsNav.scrollLeft -= 8;
  if (e.clientX > nr.right - 30) tabsNav.scrollLeft += 8;
});
tabsNav.addEventListener('drop', (e) => {
  if (!dragCat) return;
  e.preventDefault();
  const el = e.target.closest('.tab[data-id]');
  const id = dragCat;
  clearDropMarks();
  dragCat = null;
  if (!el || el.dataset.id === id) return;
  const r = el.getBoundingClientRect();
  const after = e.clientX >= r.left + r.width / 2;
  const without = S.categories.filter((c) => c.id !== id);
  let to = without.findIndex((c) => c.id === el.dataset.id) + (after ? 1 : 0);
  moveCat(id, to);
});
tabsNav.addEventListener('dragend', () => { dragCat = null; clearDropMarks(); });

function selectCat(id) {
  if (S.activeCat === id) return;
  S.activeCat = id;
  persist();
  closeDetail();
  renderTabs();
  renderList();
  renderStats();
}

function addCat() {
  const c = { id: uid(), name: 'New list', icon: EMOJIS[(S.categories.length + 4) % EMOJIS.length] };
  S.categories.push(c);
  S.activeCat = c.id;
  persist();
  renderTabs(); renderList(); renderStats();
  renameCat(c.id);
}

function renameCat(id) {
  const el = document.querySelector(`.tab[data-id="${id}"] .name`);
  if (!el) return;
  const c = cat(id);
  const input = document.createElement('input');
  input.value = c.name;
  el.replaceWith(input);
  input.focus(); input.select();
  const finish = (ok) => {
    if (ok && input.value.trim()) c.name = input.value.trim();
    persist(); renderTabs(); renderStats();
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.onblur = null; finish(false); } };
  input.onblur = () => finish(true);
  input.onclick = (e) => e.stopPropagation();
}

function catMenu(id, anchor) {
  const c = cat(id);
  showMenu(anchor, [
    { icon: '✏️', label: 'Rename', onClick: () => renameCat(id) },
    { icon: '⬅️', label: 'Move left', disabled: S.categories[0].id === id, onClick: () => moveCat(id, S.categories.findIndex((x) => x.id === id) - 1) },
    { icon: '➡️', label: 'Move right', disabled: S.categories[S.categories.length - 1].id === id, onClick: () => moveCat(id, S.categories.findIndex((x) => x.id === id) + 1) },
    { custom: () => {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="menu-label">Icon</div><div class="emoji-grid">${EMOJIS.map((e) => `<button>${e}</button>`).join('')}</div>`;
      wrap.querySelectorAll('.emoji-grid button').forEach((b) => b.onclick = () => { c.icon = b.textContent; persist(); renderTabs(); renderStats(); closeMenu(); });
      return wrap;
    } },
    { sep: true },
    { icon: '🗑️', label: 'Delete list', danger: true, disabled: S.categories.length <= 1, onClick: () => deleteCat(id) },
  ]);
}

function deleteCat(id) {
  if (S.categories.length <= 1) return;
  const idx = S.categories.findIndex((c) => c.id === id);
  const removedCat = S.categories[idx];
  const removedTasks = S.tasks.filter((t) => t.catId === id);
  S.categories.splice(idx, 1);
  S.tasks = S.tasks.filter((t) => t.catId !== id);
  if (S.activeCat === id) S.activeCat = S.categories[Math.max(0, idx - 1)].id;
  closeDetail();
  persist(); renderTabs(); renderList(); renderStats();
  toast(`Deleted “${removedCat.name}”`, () => {
    S.categories.splice(idx, 0, removedCat);
    S.tasks.push(...removedTasks);
    S.activeCat = removedCat.id;
    persist(); renderTabs(); renderList(); renderStats();
  });
}

// ---------- task list ----------
const ICON_CAL = '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const ICON_SUB = '<svg viewBox="0 0 24 24"><path d="M5 12l4 4 10-10"/></svg>';

const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

const STATUS = {
  todo: { label: 'To do' },
  progress: { label: 'In progress' },
  done: { label: 'Completed' },
};
const STATUS_RANK = { todo: 0, progress: 1 };
const PRIORITY_RANK = { high: 0, medium: 1, low: 2, none: 3 };

function setStatus(t, s) {
  if (t.status === s) return;
  t.status = s;
  t.done = s === 'done';
  t.doneAt = t.done ? Date.now() : null;
}

function statusPill(s, extra = '') {
  return `<button class="status-pill st-${s} ${extra}"><span class="sdot"></span>${STATUS[s].label}</button>`;
}

function priorityScale(value, withLabel = false) {
  const p = PRIORITY[value] || PRIORITY.none;
  return `<span class="priority-indicator" title="Priority: ${esc(p.label)}"${withLabel ? '' : ` role="img" aria-label="Priority: ${esc(p.label)}"`}>
    <span class="priority-scale" aria-hidden="true" style="--priority-tone:${p.color}">${[1, 2, 3].map(n => `<i class="priority-bar${n <= p.level ? ' active' : ''}"></i>`).join('')}</span>${withLabel ? `<span class="priority-label">${esc(p.label)}</span>` : ''}</span>`;
}

function statusMenu(anchor, t, after) {
  showMenu(anchor, ['todo', 'progress', 'done'].map((s) => ({
    icon: `<span class="status-pill st-${s} mini"><span class="sdot"></span></span>`,
    label: STATUS[s].label, checked: t.status === s,
    onClick: () => {
      const wasDone = t.status === 'done';
      setStatus(t, s);
      persist();
      after?.(s, wasDone);
    },
  })));
}

function taskRow(t, i, still = false) {
  const subsDone = t.subtasks.filter((s) => s.done).length;
  const meta = [];

  if (t.date || t.time) meta.push(`<span class="mi due-meta${t.date && !t.done && t.date < todayISO() ? ' overdue' : ''}" title="${esc([t.date, t.time].filter(Boolean).join(' · '))}">${ICON_CAL}<span>${esc([fmtDate(t.date, true), fmtTime(t.time)].filter(Boolean).join(' · '))}</span></span>`);
  if (t.subtasks.length) meta.push(`<span class="mi">${ICON_SUB}${subsDone}/${t.subtasks.length}</span>`);
  return `
    <li class="task ${t.status === 'done' ? 'done' : ''} ${t.id === openId ? 'selected' : ''} ${still ? 'still' : ''}" data-id="${t.id}" style="--i:${i}">
      <button class="check" title="Complete">${ICON_CHECK}</button>
      <div class="t-main">
        <div class="t-title">${esc(t.title)}</div>
        <div class="t-meta">${meta.join('')}</div>
        ${t.tags.length ? `<div class="t-tags" title="${esc(t.tags.join(' · '))}">${t.tags.slice(0, 3).map(name => {
          const [bg, fg] = tagColor(name);
          return `<span class="chip" style="background:${bg};color:${fg}">${esc(name)}</span>`;
        }).join('')}${t.tags.length > 3 ? `<span class="tag-more" aria-label="${esc(t.tags.slice(3).join(', '))}">+${t.tags.length - 3}</span>` : ''}</div>` : ''}
      </div>
      <div class="t-side">${statusPill(t.status)}${priorityScale(t.priority)}</div>
    </li>`;
}

// To do first, then In progress; inside each, High → Medium → Low → none; then the order they were added.
function sortActive(list) {
  return list
    .filter((t) => t.status !== 'done')
    .map((t, i) => [t, i])
    .sort(([a, ai], [b, bi]) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      PRIORITY_RANK[a.priority || 'none'] - PRIORITY_RANK[b.priority || 'none'] ||
      ai - bi)
    .map(([t]) => t);
}

function rowPositions() {
  const m = new Map();
  document.querySelectorAll('#tasks .task').forEach((el) => m.set(el.dataset.id, el.getBoundingClientRect().top));
  return m;
}

// FLIP: rows glide from their old spot to their new one after a re-sort.
function glide(before) {
  document.querySelectorAll('#tasks .task').forEach((el) => {
    const top = before.get(el.dataset.id);
    if (top == null) { el.classList.remove('still'); return; }
    const dy = top - el.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

function renderList({ animate = false } = {}) {
  const ul = $('#tasks');
  const all = catTasks();
  if (!all.length) {
    ul.innerHTML = `<li class="empty"><span class="big">🌱</span>Nothing here yet.<br/>Add your first task.</li>`;
    return;
  }
  const before = animate ? rowPositions() : null;
  const active = sortActive(all);
  const done = all.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

  let html = active.length
    ? active.map((t, i) => taskRow(t, i, animate)).join('')
    : `<li class="empty small"><span class="big">🌸</span>All caught up!</li>`;
  if (done.length) {
    html += `<li class="done-toggle ${S.showDone ? 'open' : ''}"><button id="doneToggle">
      <svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>Completed<span class="n">${done.length}</span></button></li>`;
    if (S.showDone) html += done.map((t, i) => taskRow(t, i, animate)).join('');
  }
  ul.innerHTML = html;
  if (before) glide(before);
}

// Re-sort after a status change; a row that is about to be hidden fades out first.
let reflowTimer;
function reflow(id, delay = 0) {
  clearTimeout(reflowTimer);
  reflowTimer = setTimeout(() => {
    const t = task(id);
    const li = document.querySelector(`.task[data-id="${id}"]`);
    if (t && li && t.status === 'done' && !S.showDone) {
      li.style.height = li.offsetHeight + 'px';
      li.classList.add('leaving');
      setTimeout(() => renderList({ animate: true }), 260);
    } else renderList({ animate: true });
  }, delay);
}

function updateRow(id) {
  const t = task(id);
  const li = document.querySelector(`.task[data-id="${id}"]`);
  if (!t || !li) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = taskRow(t, 0, true).trim();
  li.replaceWith(tmp.firstChild);
}

$('#tasks').addEventListener('click', (e) => {
  if (e.target.closest('#doneToggle')) {
    S.showDone = !S.showDone;
    persist();
    return renderList({ animate: true });
  }
  const li = e.target.closest('.task');
  if (!li) return;
  const id = li.dataset.id;
  if (e.target.closest('.check')) return toggleTask(id, li);

  if (e.target.closest('.status-pill')) {
    return statusMenu(e.target.closest('.status-pill'), task(id), (s, wasDone) => afterStatusChange(id, s, wasDone));
  }
  openId === id ? closeDetail() : openDetail(id);
});
$('#tasks').addEventListener('contextmenu', (e) => {
  const li = e.target.closest('.task');
  if (!li) return;
  e.preventDefault();
  taskMenu(li.dataset.id, { x: e.clientX, y: e.clientY });
});

function afterStatusChange(id, s, wasDone) {
  const li = document.querySelector(`.task[data-id="${id}"]`);
  if (li) {
    updateRow(id);
    if (s === 'done' && !wasDone) {
      const chk = document.querySelector(`.task[data-id="${id}"] .check`);
      chk.classList.add('pop'); burst(chk);
    }
  }
  if (openId === id) renderStatus();
  renderStats(s === 'done' && !wasDone);
  reflow(id, s === 'done' ? 650 : 150);
}

function toggleTask(id, li) {
  const t = task(id);
  setStatus(t, t.status === 'done' ? 'todo' : 'done');
  persist();
  li = li || document.querySelector(`.task[data-id="${id}"]`);
  if (li) {
    li.classList.toggle('done', t.done);
    const chk = li.querySelector('.check');
    chk.classList.remove('pop'); void chk.offsetWidth; chk.classList.add('pop');
    if (t.done) burst(chk);
    const pill = li.querySelector('.status-pill');
    pill.outerHTML = statusPill(t.status, 'swap');
  }
  if (openId === id) renderStatus();
  renderStats();
  reflow(id, t.done ? 650 : 200);
}

function burst(el) {
  const colors = ['#8CC79A', '#F2A7BB', '#F6C86B', '#9CC3F0', '#5DA271', '#C5A8F0'];
  for (let i = 0; i < 8; i++) {
    const p = document.createElement('span');
    p.className = 'burst';
    p.style.setProperty('--a', `${i * 45 + Math.random() * 20}deg`);
    p.style.background = colors[i % colors.length];
    el.appendChild(p);
    setTimeout(() => p.remove(), 650);
  }
}

function addTask(text) {
  const { title, time, priority } = parseQuickAdd(text);
  const t = {
    id: uid(), catId: S.activeCat, title, time, status: 'todo', done: false, date: todayISO(),
    desc: '', priority, tags: [], subtasks: [], comments: [], commentDraft: null, commentEditDraft: null, createdAt: Date.now(),
  };
  S.tasks.push(t);
  persist();
  renderList({ animate: true });
  document.querySelector(`.task[data-id="${t.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  renderStats();
}

function deleteTask(id) {
  const idx = S.tasks.findIndex((t) => t.id === id);
  if (idx < 0) return;
  const [removed] = S.tasks.splice(idx, 1);
  persist();
  if (openId === id) closeDetail();
  const li = document.querySelector(`.task[data-id="${id}"]`);
  const after = () => { renderList({ animate: true }); renderStats(); };
  if (li) { li.style.height = li.offsetHeight + 'px'; li.classList.add('leaving'); setTimeout(after, 260); } else after();
  toast(`Deleted “${removed.title.slice(0, 28)}”`, () => {
    S.tasks.splice(idx, 0, removed);
    persist(); renderList({ animate: true }); renderStats();
  });
}

function taskMenu(id, anchor) {
  const t = task(id);
  const others = S.categories.filter((c) => c.id !== t.catId);
  const setTo = (s) => () => { const was = t.status === 'done'; setStatus(t, s); persist(); afterStatusChange(id, s, was); };
  showMenu(anchor, [
    { icon: '📄', label: 'Open details', onClick: () => openDetail(id) },
    { label: 'Status', header: true },
    ...['todo', 'progress', 'done'].map((s) => ({
      icon: `<span class="status-pill st-${s} mini"><span class="sdot"></span></span>`,
      label: STATUS[s].label, checked: t.status === s, onClick: setTo(s),
    })),
    { label: 'Priority', header: true },
    ...['high', 'medium', 'low', 'none'].map((p) => ({
      icon: priorityScale(p),
      label: PRIORITY[p].label, checked: (t.priority || 'none') === p, onClick: () => setPriority(id, p),
    })),
    { sep: true },
    { icon: '📋', label: 'Duplicate', onClick: () => duplicateTask(id) },
    ...(others.length ? [{ sep: true }, { label: 'Move to', header: true }, ...others.map((c) => ({ icon: c.icon, label: c.name, onClick: () => moveTask(id, c.id) }))] : []),
    { sep: true },
    { icon: '🗑️', label: 'Delete', danger: true, onClick: () => deleteTask(id) },
  ]);
}

function duplicateTask(id) {
  const t = task(id);
  const copy = { ...structuredClone(t), id: uid(), title: t.title + ' (copy)', status: 'todo', done: false, doneAt: null, createdAt: Date.now() };
  copy.subtasks.forEach((s) => (s.id = uid()));
  copy.comments.forEach(c => { c.id = commentId(); });
  copy.commentDraft = null;
  copy.commentEditDraft = null;
  S.tasks.splice(S.tasks.indexOf(t) + 1, 0, copy);
  persist(); renderList({ animate: true }); renderStats();
}

function moveTask(id, catId) {
  const t = task(id);
  t.catId = catId;
  persist();
  if (openId === id) closeDetail();
  renderList({ animate: true }); renderStats();
  toast(`Moved to ${cat(catId).icon} ${cat(catId).name}`);
}

$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#addInput');
  if (!input.value.trim()) return;
  addTask(input.value);
  input.value = '';
});

// ---------- detail panel ----------
let animating = Promise.resolve();
let detailRevision = 0;

async function finishDetailMotion() {
  await new Promise(resolve => requestAnimationFrame(resolve));
  const transitions = $('#card').getAnimations().filter(animation => animation.transitionProperty === '--detail-reveal');
  await Promise.all(transitions.map(animation => animation.finished.catch(() => {})));
}

async function openDetail(id) {
  if (mini || miniTransition) return;
  if (!task(id)) return;
  const revision = ++detailRevision;
  openId = id;
  document.querySelectorAll('.task').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
  fillDetail();
  $('#detail').inert = false;
  if (document.body.classList.contains('expanded')) {
    // Keep an open panel stable; reversing a close continues from its current frame.
    document.body.classList.add('open');
    return;
  }
  animating = animating.then(async () => {
    if (revision !== detailRevision) return;
    await api.setExpanded(true);
    document.body.classList.add('expanded');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (revision !== detailRevision) return;
    document.body.classList.add('open');
    autosizeAll();
  });
  await animating;
  if (revision !== detailRevision) return;
  const t = task(id);
  if (t && t.title === '') $('#dTitle').focus();
}

async function closeDetail() {
  closeMenu();
  const revision = ++detailRevision;
  openId = null;
  $('#detail').inert = true;
  document.body.classList.remove('open');
  document.querySelectorAll('.task.selected').forEach((el) => el.classList.remove('selected'));
  animating = animating.then(async () => {
    if (revision !== detailRevision) return;
    await finishDetailMotion();
    if (revision !== detailRevision) return;
    // Clear the renderer flag before invoking native collapse. A new open must
    // queue expansion even if its event arrives before the IPC reply returns.
    document.body.classList.remove('expanded');
    await api.setExpanded(false);
  });
  await animating;
}

function autosize(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }
const autosizeAll = () => ['#dTitle', '#dDesc', '#dCommentInput', '.comment-edit-input'].forEach((s) => { const el = $(s); if (el) autosize(el); });

function fillDetail() {
  closeMenu();
  const t = task(openId);
  if (!t) return;
  $('#dTitle').value = t.title;
  $('#dDesc').value = t.desc || '';
  renderComments();
  $('#dTagExpand').setAttribute('aria-expanded', 'false');
  $('#dTagInput').value = '';
  $('.detail-scroll').scrollTop = 0;
  $('#dTags').scrollLeft = 0;
  requestAnimationFrame(() => { autosizeAll(); layoutTags(); });
  renderStatus();
  renderDateTime();
  renderPriority();
  renderTags();
  renderSubs();
  $('#dCreated').textContent = 'Created ' + new Date(t.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

function renderDateTime() {
  const t = task(openId);

  const due = $('#dDueCompact');
  $('#dDateCompactLabel').textContent = t.date ? fmtDate(t.date, true) : '';
  $('#dTimeCompactLabel').textContent = t.time ? fmtTime(t.time) : '';
  $('#dDateCompact').title = t.date ? 'Change date: ' + t.date : 'Set due date';
  $('#dTimeCompact').title = t.time ? 'Change time: ' + fmtTime(t.time) : 'Set time';
  $('#dDateCompact').setAttribute('aria-label', $('#dDateCompact').title);
  $('#dTimeCompact').setAttribute('aria-label', $('#dTimeCompact').title);
  $('#dDateCompact').classList.toggle('empty', !t.date);
  $('#dTimeCompact').classList.toggle('empty', !t.time);
  due.title = [t.date || 'No date', t.time || ''].filter(Boolean).join(' · ');
  due.classList.toggle('overdue', !!t.date && !t.done && t.date < todayISO());
}

function renderStatus() {
  const t = task(openId); if (!t) return;
  const button = $('#dStatus');
  button.className = `status-pill st-${t.status}`;
  button.innerHTML = `<span class="sdot"></span>${STATUS[t.status].label}`;
  const completed = $('#dCompleted');
  completed.hidden = t.status !== 'done';
  const date = Number.isFinite(t.doneAt) ? new Date(t.doneAt) : null;
  const known = date && !Number.isNaN(date.getTime());
  completed.dateTime = t.status === 'done' && known ? date.toISOString() : '';
  completed.textContent = t.status === 'done'
    ? 'Completed ' + (known ? date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '— time unavailable') : '';
  renderDateTime();
}
$('#dStatus').onclick = (e) => {
  const id = openId;
  statusMenu(e.currentTarget, task(id), (s, wasDone) => afterStatusChange(id, s, wasDone));
};


function setPriority(id, p) {
  const t = task(id);
  if (!t || t.priority === p) return;
  t.priority = p;
  persist();
  if (openId === id) renderPriority();
  updateRow(id);
  reflow(id, 150);
}

function renderPriority() {
  const p = task(openId).priority || 'none';

  $('#dPriorityCompact').innerHTML = priorityScale(p, true);
  $('#dPriorityCompact').title = 'Priority: ' + PRIORITY[p].label;
}

function renderTags() {
  const t = task(openId);
  const box = $('#dTags');
  const previous = [...box.children];
  const used = new Set();
  t.tags.forEach((name, i) => {
    let el = previous.find(node => !used.has(node) && node.dataset.tag === name);
    if (!el) {
      el = document.createElement('span'); el.className = 'chip tag'; el.dataset.tag = name; el.title = name;
      const [bg, fg] = tagColor(name); el.style.background = bg; el.style.color = fg;
      const label = document.createElement('span'); label.className = 'tag-name'; label.textContent = name;
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'x'; remove.textContent = '×';
      remove.title = 'Remove'; remove.setAttribute('aria-label', 'Remove ' + name);
      remove.onclick = () => {
        const current = task(openId); if (!current) return;
        const index = current.tags.indexOf(name); if (index < 0) return;
        current.tags.splice(index, 1); persist(); renderTags(); updateRow(current.id);
      };
      el.append(label, remove);
    }
    used.add(el);
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
  previous.filter(node => !used.has(node)).forEach(node => node.remove());
  layoutTags();
  if (tagPickerState) drawTagPicker(tagPickerState);
}

function layoutTags() {
  if (!S || !task(openId)) return;
  const box = $('#dTags'), toggle = $('#dTagExpand');
  // Measure the full single row without the disclosure taking up space. Measuring
  // wrapped scrollHeight would hide the next pill and make expanded rows oscillate.
  box.classList.remove('expanded', 'overflowing');
  toggle.hidden = true;
  const overflowing = box.scrollWidth > box.clientWidth + 1;
  toggle.hidden = !overflowing;
  const expanded = overflowing && toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', String(expanded));
  const available = Math.max(26, Math.floor($('#detail').getBoundingClientRect().bottom - box.getBoundingClientRect().top - 88));
  box.classList.toggle('expanded', expanded);
  box.classList.toggle('overflowing', overflowing && !expanded);
  box.style.maxHeight = (expanded ? available : 26) + 'px';
  toggle.title = expanded ? 'Свернуть теги' : 'Показать все теги';
  toggle.setAttribute('aria-label', toggle.title);
  if (!expanded) { box.scrollTop = 0; box.scrollLeft = 0; }
}
$('#dTagExpand').onclick = () => {
  closeMenu();
  const toggle = $('#dTagExpand'); toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  layoutTags();
};
new ResizeObserver(layoutTags).observe($('.detail-head'));

function renderSubs() {
  const t = task(openId);
  const done = t.subtasks.filter((s) => s.done).length;
  $('#dSubCount').textContent = `${done} / ${t.subtasks.length}`;
  $('#dSubs').innerHTML = t.subtasks.map((s) => `
    <li class="sub ${s.done ? 'done' : ''}" data-id="${s.id}">
      <button class="check ${s.done ? 'on' : ''}">${ICON_CHECK}</button>
      <span class="sub-text" contenteditable="plaintext-only" spellcheck="false">${esc(s.text)}</span>
      <button class="t-del" title="Remove">${ICON_X}</button>
    </li>`).join('');
}

// detail field bindings
function bindText(sel, key, after) {
  const el = $(sel);
  el.addEventListener('input', () => {
    const t = task(openId); if (!t) return;
    t[key] = key === 'title' ? el.value.replace(/\n/g, ' ') : el.value;
    autosize(el);
    persist();
    after?.();
  });
}
bindText('#dTitle', 'title', () => { updateRow(openId); layoutTags(); });
bindText('#dDesc', 'desc', () => updateRow(openId));
// ---------- comments ----------
const commentId = () => crypto.randomUUID();
const COMMENT_PENCIL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1L20 8a3.5 3.5 0 0 0-5-5L4 14Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
function commentTime(comment) {
  const value = comment.updatedAt ?? comment.createdAt;
  if (value === null) return '';
  const date = new Date(value);
  const label = date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `<time class="comment-time muted" datetime="${date.toISOString()}" title="${comment.updatedAt === null ? 'Опубликовано' : 'Последнее изменение'}">${esc(label)}${comment.updatedAt === null ? '' : `<span class="comment-edited" role="img" aria-label="Изменено">${COMMENT_PENCIL}</span>`}</time>`;
}
function renderComments() {
  const t = task(openId); if (!t) return;
  $('#dComments').innerHTML = (t.comments || []).map(c => {
    const edit = t.commentEditDraft?.commentId === c.id ? t.commentEditDraft : null;
    return `<article class="comment" data-comment-id="${esc(c.id)}">
      <div class="comment-meta">${c.source === 'legacy-notes' ? '<span class="comment-origin muted">Из прежних заметок</span>' : ''}${commentTime(c)}<button type="button" class="comment-edit" aria-label="Редактировать комментарий" title="Редактировать">${COMMENT_PENCIL}</button></div>
      <div class="comment-text">${esc(c.text)}</div>
      ${edit ? `<div class="comment-editing"><span class="comment-edit-label muted">Несохранённая правка</span><textarea class="comment-edit-input" aria-label="Правка комментария" rows="3">${esc(edit.text)}</textarea><div class="comment-actions"><button type="button" class="comment-cancel">Отмена</button><button type="button" class="comment-save comment-submit">Сохранить</button></div></div>` : ''}
    </article>`;
  }).join('');
  $('#dCommentInput').value = t.commentDraft?.text || '';
  $('#dCommentDraftStatus').textContent = t.commentDraft ? 'Черновик' : '';
  autosizeAll();
}
function commitComment(change) {
  if (!canSave || !task(openId)) return false;
  const candidate = structuredClone(S);
  const t = candidate.tasks.find(t => t.id === openId);
  if (!change(t)) return false;
  // Publish history and clear its draft atomically. Live state stays unchanged on refusal.
  if (!saveSnapshot(candidate)) return false;
  S = candidate;
  renderComments();
  return true;
}
function publishComment() {
  const saved = commitComment(t => {
    const draft = t.commentDraft;
    if (!draft?.text.trim()) return false;
    t.comments.push({ id: draft.id, text: draft.text, createdAt: Date.now(), updatedAt: null, source: 'user' });
    t.commentDraft = null;
    return true;
  });
  if (saved) $('#dCommentInput').focus();
}
function cancelCommentEdit() {
  const saved = commitComment(t => {
    if (!t.commentEditDraft) return false;
    t.commentEditDraft = null;
    return true;
  });
  if (saved) $('#dCommentInput').focus();
}
function saveCommentEdit() {
  const saved = commitComment(t => {
    const draft = t.commentEditDraft;
    if (!draft?.text.trim()) return false;
    const c = t.comments.find(c => c.id === draft.commentId);
    if (!c) return false;
    if (c.text !== draft.text) { c.text = draft.text; c.updatedAt = Date.now(); }
    t.commentEditDraft = null;
    return true;
  });
  if (saved) $('#dCommentInput').focus();
}
$('#dCommentForm').addEventListener('submit', event => { event.preventDefault(); publishComment(); });
const composingComments = new WeakSet();
for (const container of [$('#dCommentForm'), $('#dComments')]) {
  container.addEventListener('compositionstart', event => composingComments.add(event.target));
  container.addEventListener('compositionend', event => composingComments.delete(event.target));
  container.addEventListener('keydown', event => {
    if (!event.target.matches('#dCommentInput, .comment-edit-input')) return;
    if (event.isComposing || event.keyCode === 229 || composingComments.has(event.target)) { event.stopPropagation(); return; }
    if (event.key === 'Escape' && event.target.matches('.comment-edit-input')) {
      event.preventDefault(); event.stopPropagation(); cancelCommentEdit(); return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault(); event.stopPropagation();
      if (event.repeat) return;
      if (event.target.id === 'dCommentInput') publishComment(); else saveCommentEdit();
    }
  });
}
$('#dCommentInput').addEventListener('input', event => {
  const t = task(openId); if (!t) return;
  t.commentDraft = { id: t.commentDraft?.id || commentId(), text: event.target.value };
  $('#dCommentDraftStatus').textContent = 'Черновик';
  autosize(event.target); persist();
});
$('#dComments').addEventListener('click', event => {
  const row = event.target.closest('[data-comment-id]');
  const t = task(openId); if (!row || !t) return;
  const c = t.comments.find(c => c.id === row.dataset.commentId); if (!c) return;
  if (event.target.closest('.comment-save')) { saveCommentEdit(); return; }
  if (event.target.closest('.comment-cancel')) { cancelCommentEdit(); return; }
  if (event.target.closest('.comment-edit')) {
    // One edit draft per task: never replace an unfinished edit of another comment.
    if (!t.commentEditDraft) { t.commentEditDraft = { commentId: c.id, text: c.text }; persist(); }
    renderComments();
    const editor = $('.comment-edit-input');
    editor?.scrollIntoView({ block: 'nearest' }); editor?.focus();
  }
});
$('#dComments').addEventListener('input', event => {
  if (!event.target.matches('.comment-edit-input')) return;
  const t = task(openId); if (!t?.commentEditDraft) return;
  t.commentEditDraft.text = event.target.value;
  autosize(event.target); persist();
});
$('#dTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#dDesc').focus(); } });

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function setDate(v) { task(openId).date = v; persist(); renderDateTime(); updateRow(openId); }
function setTime(v) { task(openId).time = v; persist(); renderDateTime(); updateRow(openId); }

// Themed calendar popover (replaces the native date input)
function datePicker(anchor, value, onPick) {
  const view = value ? new Date(value + 'T00:00:00') : new Date();
  view.setDate(1);
  const wrap = document.createElement('div');
  wrap.className = 'cal';
  const today = todayISO();
  const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoOf(d); };
  const draw = (dir = 0) => {
    const start = new Date(view); start.setDate(1 - start.getDay());
    let days = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const iso = isoOf(d);
      const cls = [d.getMonth() !== view.getMonth() && 'out', iso === today && 'today', iso === value && 'sel'].filter(Boolean).join(' ');
      days += `<button class="day ${cls}" data-d="${iso}">${d.getDate()}</button>`;
    }
    wrap.innerHTML = `
      <div class="cal-quick">
        <button data-d="${shift(0)}">Today</button><button data-d="${shift(1)}">Tomorrow</button><button data-d="${shift(7)}">Next week</button>
      </div>
      <div class="cal-head">
        <span>${view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <div><button class="nav" data-nav="-1">‹</button><button class="nav" data-nav="1">›</button></div>
      </div>
      <div class="cal-grid ${dir < 0 ? 'from-left' : dir > 0 ? 'from-right' : ''}">
        ${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => `<span class="wd">${w}</span>`).join('')}${days}
      </div>
      <div class="pick-foot"><button class="clear">Clear</button></div>`;
    wrap.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { closeMenu(); onPick(b.dataset.d); });
    wrap.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => { const n = +b.dataset.nav; view.setMonth(view.getMonth() + n); draw(n); });
    wrap.querySelector('.clear').onclick = () => { closeMenu(); onPick(''); };
  };
  draw();
  showMenu(anchor, [{ custom: () => wrap }]);
}

// Themed time popover (replaces the native time input)
function timePicker(anchor, value, onPick) {
  const wrap = document.createElement('div');
  wrap.className = 'tp';
  const slots = [];
  for (let m = 0; m < 24 * 60; m += 15) slots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  wrap.innerHTML = `
    <div class="cal-quick">${['09:00', '12:00', '15:00', '18:00'].map((v) => `<button data-t="${v}">${fmtTime(v)}</button>`).join('')}</div>
    <div class="tp-list">${slots.map((v) => `<button class="slot ${v === value ? 'sel' : ''}" data-t="${v}">${fmtTime(v)}</button>`).join('')}</div>
    <div class="pick-foot"><button class="clear">Clear</button></div>`;
  wrap.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { closeMenu(); onPick(b.dataset.t); });
  wrap.querySelector('.clear').onclick = () => { closeMenu(); onPick(''); };
  showMenu(anchor, [{ custom: () => wrap }]);
  const target = wrap.querySelector('.slot.sel') || wrap.querySelector('[data-t="09:00"].slot');
  wrap.querySelector('.tp-list').scrollTop = target.offsetTop - 60;
}


$('#dDateCompact').onclick = (e) => datePicker(e.currentTarget, task(openId).date, setDate);
$('#dTimeCompact').onclick = (e) => timePicker(e.currentTarget, task(openId).time, setTime);

$('#dPriorityCompact').onclick = (e) => {
  const t = task(openId);
  showMenu(e.currentTarget, ['high', 'medium', 'low', 'none'].map((p) => ({
    icon: priorityScale(p),
    label: PRIORITY[p].label, checked: t.priority === p,
    onClick: () => setPriority(t.id, p),
  })));
};

function changePickerTag(session, name, create = false) {
  if (tagPickerState !== session || openId !== session.taskId || !task(openId)) return closeMenu();
  const t = task(session.taskId);
  if (create) {
    name = name.trim();
    const key = name.toLocaleLowerCase();
    if (!name || name.length > 24 || [...session.catalog, ...S.tasks.flatMap(t => t.tags)].some(x => x.trim().toLocaleLowerCase() === key)) return;
    session.catalog.push(name);
    session.catalog.sort((a, b) => a.localeCompare(b));
  }
  if (t.tags.includes(name)) { $('#dTagInput').value = ''; drawTagPicker(session); return; }
  t.tags.push(name);
  $('#dTagInput').value = '';
  persist(); renderTags(); updateRow(t.id);
  $('#dTagInput').focus({ preventScroll: true });
}

function drawTagPicker(session) {
  const t = task(session.taskId);
  if (!t || openId !== session.taskId) return closeMenu();
  const input = $('#dTagInput');
  const query = input.value.trim();
  const key = query.toLocaleLowerCase();
  const list = session.list;
  const scroll = list.scrollTop;
  session.active = -1;
  input.removeAttribute('aria-activedescendant');
  list.replaceChildren();
  session.catalog.filter(name => !t.tags.includes(name) && name.toLocaleLowerCase().includes(key)).forEach((name, i) => {
    const option = document.createElement('button');
    option.type = 'button'; option.tabIndex = -1; option.id = 'tagOption' + i;
    option.className = 'tag-option'; option.dataset.tag = name; option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    const [bg, fg] = tagColor(name); option.style.background = bg; option.style.color = fg;
    const label = document.createElement('span'); label.className = 'tag-option-name'; label.textContent = name;
    option.append(label); option.onclick = () => changePickerTag(session, name);
    list.append(option);
  });
  if (query && query.length <= 24 && !session.catalog.some(name => name.trim().toLocaleLowerCase() === key)) {
    const create = document.createElement('button');
    create.type = 'button'; create.tabIndex = -1; create.id = 'tagCreate'; create.className = 'tag-option tag-create';
    create.setAttribute('role', 'option'); create.setAttribute('aria-selected', 'false');
    create.textContent = `Создать тег «${query}»`;
    create.onclick = () => changePickerTag(session, query, true);
    list.append(create);
  }
  if (!list.children.length) {
    const empty = document.createElement('div'); empty.className = 'tag-picker-empty'; empty.setAttribute('role', 'status');
    empty.textContent = query.length > 24 ? 'Новое имя — до 24 символов' : query ? 'Нет совпадений' : 'Введи название нового тега';
    list.append(empty);
  }
  list.scrollTop = scroll;
  if (list.isConnected) positionMenu(list.closest('.menu'), $('#dTagAdd'));
}

function openTagPicker() {
  if (tagPickerState || !task(openId)) return;
  const input = $('#dTagInput');
  const query = input.value;
  const wrap = document.createElement('div'); wrap.className = 'tag-picker';
  const heading = document.createElement('div'); heading.className = 'tag-picker-heading'; heading.textContent = 'Выбери один или несколько тегов';
  const list = document.createElement('div'); list.id = 'tagOptions'; list.className = 'tag-options';
  list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Теги'); list.setAttribute('aria-multiselectable', 'true');
  const session = { taskId: openId, catalog: [...new Set(S.tasks.flatMap(t => t.tags))].sort((a, b) => a.localeCompare(b)), list, active: -1 };
  drawTagPicker(session);
  wrap.append(heading, list);
  showMenu($('#dTagAdd'), [{ custom: () => wrap }]);
  wrap.insertBefore(input, list);
  tagPickerState = session;
  input.value = query; input.setAttribute('aria-expanded', 'true');
  drawTagPicker(session);
  $('#dTagAdd').setAttribute('aria-expanded', 'true');
  input.focus({ preventScroll: true });
}
$('#dTagAdd').onclick = () => { openTagPicker(); $('#dTagInput').focus({ preventScroll: true }); };
$('#dTagInput').onfocus = $('#dTagInput').onclick = openTagPicker;
$('#dTagInput').oninput = () => { openTagPicker(); if (tagPickerState) drawTagPicker(tagPickerState); };
$('#dTagInput').addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape' && tagPickerState) { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
  if (e.key === 'Tab') { closeMenu(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); openTagPicker();
    const s = tagPickerState; if (!s) return;
    const options = [...s.list.querySelectorAll('[role=option]')]; if (!options.length) return;
    s.active = s.active < 0 ? (e.key === 'ArrowDown' ? 0 : options.length - 1) : (s.active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options.forEach((b, i) => b.classList.toggle('active', i === s.active));
    e.target.setAttribute('aria-activedescendant', options[s.active].id);
    options[s.active].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const session = tagPickerState;
    if (!session) return;
    const active = session.list.querySelector('.active');
    if (active) { active.click(); return; }
    const name = e.target.value.trim(); if (!name) return;
    if (task(session.taskId).tags.some(x => x.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
      e.target.value = ''; drawTagPicker(session); return;
    }
    const known = session.catalog.find(x => x.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
    changePickerTag(session, known || name, !known);
  } else if (e.key === 'Backspace' && !e.target.value && task(openId)?.tags.length) {
    e.preventDefault(); const t = task(openId); t.tags.pop(); persist(); renderTags(); updateRow(t.id);
  }
});

$('#dSubForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#dSubInput');
  const v = input.value.trim(); if (!v) return;
  task(openId).subtasks.push({ id: uid(), text: v, done: false });
  input.value = '';
  persist(); renderSubs(); updateRow(openId);
});
$('#dSubs').addEventListener('click', (e) => {
  const li = e.target.closest('.sub'); if (!li) return;
  const t = task(openId);
  const s = t.subtasks.find((x) => x.id === li.dataset.id);
  if (e.target.closest('.check')) {
    s.done = !s.done;
    li.classList.toggle('done', s.done);
    const chk = li.querySelector('.check');
    chk.classList.toggle('on', s.done);
    chk.classList.remove('pop'); void chk.offsetWidth; chk.classList.add('pop');
    if (s.done) burst(chk);
    $('#dSubCount').textContent = `${t.subtasks.filter((x) => x.done).length} / ${t.subtasks.length}`;
    persist(); updateRow(openId);
  } else if (e.target.closest('.t-del')) {
    t.subtasks = t.subtasks.filter((x) => x.id !== s.id);
    persist(); renderSubs(); updateRow(openId);
  }
});
$('#dSubs').addEventListener('input', (e) => {
  const li = e.target.closest('.sub'); if (!li) return;
  const s = task(openId).subtasks.find((x) => x.id === li.dataset.id);
  s.text = e.target.textContent;
  persist();
});
$('#dSubs').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList.contains('sub-text')) { e.preventDefault(); e.target.blur(); }
});

$('#dClose').onclick = closeDetail;
$('#dMore').onclick = (e) => taskMenu(openId, e.currentTarget);

// ---------- menus ----------
function closeMenu() {
  const input = $('#dTagInput');
  if (input.closest('.menu')) $('#tagInputHome').append(input);
  $('#menuLayer').innerHTML = '';
  tagPickerState = null;
  input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
  input.value = '';
  $('#dTagAdd').setAttribute('aria-expanded', 'false');
}

function showMenu(anchor, items) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu';
  for (const it of items) {
    if (it.sep) { m.insertAdjacentHTML('beforeend', '<div class="menu-sep"></div>'); continue; }
    if (it.header) { m.insertAdjacentHTML('beforeend', `<div class="menu-label">${esc(it.label)}</div>`); continue; }
    if (it.custom) { m.appendChild(it.custom()); continue; }
    const b = document.createElement('button');
    b.className = 'menu-item' + (it.danger ? ' danger' : '');
    b.innerHTML = `<span class="mi-icon">${it.icon || ''}</span><span>${esc(it.label)}</span>${it.checked ? '<span class="tick">✓</span>' : ''}`;
    if (it.disabled) { b.disabled = true; b.style.opacity = .4; b.style.cursor = 'default'; }
    b.onclick = () => { closeMenu(); it.onClick?.(); };
    m.appendChild(b);
  }
  $('#menuLayer').appendChild(m);
  positionMenu(m, anchor);
}

function positionMenu(m, anchor) {
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, right: anchor.x, top: anchor.y };
  let x = r.left, y = r.bottom + 4;
  const mw = m.offsetWidth, mh = m.offsetHeight;
  if (x + mw > innerWidth - 12) x = Math.max(12, (r.right ?? r.left) - mw);
  if (y + mh > innerHeight - 12) y = Math.max(12, r.top - mh - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
}
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.menu') && !(tagPickerState && e.target.closest('#dTags,#dTagAdd'))) closeMenu();
});
window.addEventListener('resize', () => { if (tagPickerState) closeMenu(); layoutTags(); });

// ---------- toast ----------
let toastTimer;
function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.remove('show'); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

// ---------- window buttons ----------
async function setPinUI(on) { $('#btnPin').classList.toggle('on', on); $('#btnPin').title = on ? 'Unpin (stop keeping on top)' : 'Keep on top'; }
$('#btnPin').onclick = async () => { const on = await api.togglePin(); setPinUI(on); toast(on ? '📌 Pinned — stays above other apps' : 'Unpinned — other apps can cover it'); };
api.onPinChanged(setPinUI);
$('#btnClose').onclick = () => api.hide();
$('#btnMinimize').onclick = () => api.minimize();

let mini = false;
let miniTransition = false;
$('#btnMini').onclick = async () => {
  if (miniTransition) return;
  const button = $('#btnMini');
  miniTransition = true;
  button.disabled = true;
  const nextMini = !mini;
  try {
    if (nextMini) {
      closeMenu();
      await closeDetail();
      document.body.classList.add('mini');
      await api.setMini(true);
    } else {
      await api.setMini(false);
      document.body.classList.remove('mini');
    }
    mini = nextMini;
    button.title = mini ? 'Expand' : 'Collapse';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!mini));
    button.querySelector('path').setAttribute('d', mini ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6');
  } catch (error) {
    document.body.classList.toggle('mini', mini);
    console.error('Could not change compact mode', error);
    toast('Could not change compact mode. Please try again.');
  } finally {
    button.disabled = false;
    miniTransition = false;
  }
};
$('.header').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) $('#btnMini').click(); });

$('#btnMenu').onclick = async (e) => {
  if (mini || miniTransition) return;
  const anchor = e.currentTarget;
  const auto = await api.getAutoStart();
  if (mini || miniTransition) return;
  const pinned = $('#btnPin').classList.contains('on');
  showMenu(anchor, [
    { icon: '🚀', label: 'Start with Windows', checked: auto, onClick: async () => { const v = await api.setAutoStart(!auto); toast(v ? 'Taskofon will open when you start your laptop' : 'Won’t open at startup'); } },
    { icon: '📌', label: 'Always on top', checked: pinned, onClick: () => $('#btnPin').click() },
    { sep: true },
    { icon: '🧹', label: 'Clear completed in this list', onClick: clearCompleted },
    { icon: '📁', label: 'Open data & backups folder', onClick: () => api.openData() },
    { sep: true },
    { label: 'Quick add tips', header: true },
    { icon: '⏰', label: '“Gym 6pm” sets a time', onClick: () => $('#addInput').focus() },
    { icon: '🚩', label: '“Pay rent !high” sets priority', onClick: () => $('#addInput').focus() },
    { sep: true },
    { icon: '👋', label: 'Quit Taskofon', danger: true, onClick: () => api.quit() },
  ]);
};

function clearCompleted() {
  const removed = S.tasks.map((t, index) => ({ task: t, index })).filter(({ task: t }) => t.catId === S.activeCat && t.done);
  if (!removed.length) return toast('Nothing to clear ✨');
  S.tasks = S.tasks.filter((t) => !(t.catId === S.activeCat && t.done));
  if (openId && !task(openId)) closeDetail();
  persist(); renderList(); renderStats();
  toast(`Cleared ${removed.length} completed`, () => {
    // Restore only what this action removed; survivors may have newer confirmed edits.
    for (const { task: t, index } of removed) {
      if (!task(t.id)) S.tasks.splice(Math.min(index, S.tasks.length), 0, t);
    }
    persist(); renderList(); renderStats();
  });
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('#menuLayer').children.length) return closeMenu();
    if (openId) return closeDetail();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); $('#addInput').focus(); }
});

// ---------- boot ----------
(async function init() {
  if (!api) return; // main process will reload the window once the bridge is ready
  let res = { status: 'error' };
  for (let i = 0; i < 6; i++) {
    res = await api.load().catch(() => ({ status: 'error' }));
    if (res.status !== 'error') break;
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
  if (res.status === 'error') {
    $('#tasks').innerHTML = `<li class="empty"><span class="big">🫣</span>Couldn't open your tasks.<br/>They're safe — restart Taskofon to try again.</li>`;
    return; // do NOT overwrite the file with anything
  }
  S = res.status === 'ok' ? res.data : seed();
  canSave = true;
  if (!cat(S.activeCat)) S.activeCat = S.categories[0].id;
  for (const t of S.tasks) {
    if (!STATUS[t.status]) t.status = t.done ? 'done' : 'todo';
    t.done = t.status === 'done';
  }

  persist();
  renderTabs();
  renderList();
  renderStats();
  setPinUI(await api.getPin());
})();
