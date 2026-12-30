(function(){
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
const esc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const KB = JSON.parse($('#kb').textContent);
const LOC = {}; (KB.locales || []).forEach(l => { LOC[l.code] = l; });
const NODE = {}; KB.nodes.forEach(n => { NODE[n.code] = n; });
const ORDER = KB.order || KB.nodes.map(n => n.code);
const LS_KEY = 'cc3.v1';

const SHIFTS = {
  day:   [{from:'07:00', to:'11:30'}, {from:'12:30', to:'17:30'}],
  early: [{from:'06:00', to:'11:00'}, {from:'12:00', to:'17:00'}],
  long:  [{from:'07:00', to:'19:00'}]
};
const SHIFT_LABEL = { day:'常白班 07:00–11:30 / 12:30–17:30', early:'早班 06:00–11:00 / 12:00–17:00', long:'长白班 07:00–19:00' };
const TEMPS = { cold:[-2,8], cool:[12,24], hot:[31,38] };
const SEASON = { spring:'春季', summer:'夏季', autumn:'秋季', winter:'冬季' };
const SITE = { indoor:'室内', semi:'半封闭', open:'露天' };
const TYPES = ['立体库货架安装','输送线 / 提升机','设备搬迁 / 改造','其他'];
const ROLES = ['分包（安装）','总包','厂商服务'];
const LANGS = [['zh','中文'],['en','英语'],['both','中文 + 英语'],['local','当地语言']];
const TARGET_LANG = { ar:'阿拉伯语', en:'英语', de:'德语', vi:'越南语', ja:'日语', zh:'中文', ms:'马来语', id:'印尼语' };
const WDS = ['周日','周一','周二','周三','周四','周五','周六'];

let PF = null, ST = null, MEM = null, Mod = null;
let cross = null, effects = [];
let sel = { x: null, y: null };
let timers = [], askSeq = 0, doneArm = 0, pendingLocate = null;
let D = null, OB = { step: 1, editing: false };
let tune = null, curKnob = 'wind', curAns = null;
let lastScriptParts = null, lastHandoverLines = null;

/* ================= 基础工具 ================= */
const pad = n => (n < 10 ? '0' : '') + n;
const hm = s => { const a = String(s || '00:00').split(':'); return (+a[0]) * 60 + (+a[1] || 0); };
const fmt = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const isoLocal = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
function toast(t) {
  const e = $('#toast'); e.textContent = t; e.classList.add('on');
  clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2400);
}
function deep(o) { return JSON.parse(JSON.stringify(o)); }
function saveS() { if (!PF || !ST) return; try { localStorage.setItem(LS_KEY, JSON.stringify({ v: 1, profile: PF, state: ST, mem: MEM })); } catch (e) {} }
function loadS() { try { const s = JSON.parse(localStorage.getItem(LS_KEY)); if (s && s.v === 1 && s.profile && s.state) return s; } catch (e) {} return null; }
function normMem() {
  MEM = MEM || {};
  MEM.outOfFrame = MEM.outOfFrame || []; MEM.asked = MEM.asked || [];
  MEM.brain = Object.assign({ mode: 'rule', endpoint: '', model: '', key: '' }, MEM.brain || {});
  if (MEM.live === undefined) MEM.live = true;
  if (!MEM.theme) MEM.theme = 'night';
  if (!MEM.skyLayout) MEM.skyLayout = 'board';
}
function applyTheme() {
  const day = !!(MEM && MEM.theme === 'day');
  document.body.classList.toggle('day', day);
  const lab = day ? '切换到夜间模式' : '切换到白天模式';
  const bt = $('#btnTheme'); if (bt) { bt.setAttribute('aria-label', lab); bt.setAttribute('title', lab); bt.setAttribute('aria-pressed', day ? 'true' : 'false'); }
  const ot = $('#obTheme'); if (ot) { ot.setAttribute('aria-label', lab); ot.setAttribute('title', lab); ot.setAttribute('aria-pressed', day ? 'true' : 'false'); }
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', day ? '#F4F2EE' : '#040A16');
}
function toggleTheme() {
  if (!MEM) MEM = {};
  MEM.theme = (MEM.theme === 'day') ? 'night' : 'day';
  saveS(); applyTheme();
  const f = $('#skyPanel');
  if (f && f.classList.contains('open')) renderSkyPanel();
  toast(MEM.theme === 'day' ? '已切到白天模式' : '已切到夜间模式');
}
function shiftKeyOf(p) {
  const sh = (p.schedule && p.schedule.shift) || [];
  if (sh.length === 1) return 'long';
  if (sh.length > 1 && hm(sh[0].from) === 360) return 'early';
  return 'day';
}
function clampMinutes(mins, key) {
  const sh = SHIFTS[key] || SHIFTS.day; const s = hm(sh[0].from), e = hm(sh[sh.length - 1].to);
  if (sh.length > 1) {
    const amEnd = hm(sh[0].to), pmStart = hm(sh[1].from);
    if (mins < s + 20) return s + 45;
    if (mins > amEnd - 8 && mins < pmStart + 8) return pmStart + 35;
    if (mins >= e - 40) return Math.max(pmStart + 60, e - 75);
    return mins;
  }
  if (mins < s + 20) return s + 45;
  if (mins > e - 40) return e - 65;
  return mins;
}
function nowIsoFor(key) {
  const d = new Date(); const m = clampMinutes(d.getHours() * 60 + d.getMinutes(), key);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + fmt(m);
}
function currentName() { const n = NODE[ST.current]; return n ? n.code + ' ' + n.name : '—'; }
function openCount() { return (ST.exceptions || []).filter(e => e.open).length; }
function nowDate() { return ST.now.slice(0, 10); }
function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function todayStr() { return dateStr(new Date()); }
function actualNowIso() { const d = new Date(); return dateStr(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function dateAdd(s, days) { const d = new Date(String(s || todayStr()) + 'T12:00:00'); d.setDate(d.getDate() + days); return dateStr(d); }
function clipTxt(t, n) { const x = String(t == null ? '' : t); return x.length > n ? x.slice(0, n) + '…' : x; }

/* ================= 引擎 ================= */
async function boot() {
  const bin = atob(WASM_B64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  Mod = await createCaptain({ wasmBinary: u8 });
  const put = s => { const n = Mod.lengthBytesUTF8(s) + 1, p = Mod._malloc(n); Mod.stringToUTF8(s, p, n); return p; };
  const kp = put(JSON.stringify(KB)); const rc = Mod._cc_init(kp); Mod._free(kp);
  if (rc !== 0) throw new Error('engine init ' + rc);
  run._put = put;
  const s = loadS();
  if (s) { PF = s.profile; ST = s.state; MEM = s.mem || {}; normMem(); applyTheme(); if (!ST.tuneBase) ST.tuneBase = { wind: (ST.weatherToday && ST.weatherToday.windForce) || 4, temp: 18, rain: 0, fog: 0, crew: (PF.crew && PF.crew.size) || 12, gd: (PF.crew && PF.crew.certs && PF.crew.certs['登高']) || 0 }; if (MEM.live !== false) { const an = actualNowIso(); if (ST.now.slice(0, 10) !== an.slice(0, 10)) ST.answers = []; ST.now = an; saveS(); } sel = { x: null, y: null }; refresh(); if (!MEM.tourSeen) setTimeout(() => { const ap = $('#askpage'); const ob = $('#onboard'); if ((!ap || !ap.classList.contains('open')) && (!ob || !ob.classList.contains('show'))) startTour(); }, 780); }
  else { normMem(); applyTheme(); startOnboard(false); }
}
function run(cmd) {
  const payload = Object.assign({ profile: PF, state: ST }, cmd);
  const p = run._put(JSON.stringify(payload));
  const r = Mod._cc_run(p); const s = Mod.UTF8ToString(r); Mod._cc_free(r); Mod._free(p);
  const j = JSON.parse(s); if (j.error) throw new Error(j.error); return j;
}

/* ================= 阶段一 · 磨盘（队长图谱） ================= */
const INNER = [['s1',-90,'① 锚定日计划','var(--s1)'],['s2',-45,'② 早会安排','var(--s2)'],['s3',0,'③ 检查','var(--s3)'],['s4',45,'④ 复检','var(--s4)'],['s6',135,'⑥ 复盘','var(--s6)'],['s7',180,'⑦ 物料准备','var(--s7)'],['s8',225,'⑧ 锚定明日','var(--s8)'],['j1',90,'⑤ 有异常？','var(--j1)'],['abn',114,'整改','var(--abn)',112],['s5',66,'明日安排','var(--s5)',112]];
const SECT = [['目标链',0,'var(--g0)'],['计划链',60,'var(--g1)'],['早会宣导',120,'var(--g2)'],['现场五问',180,'var(--g3)'],['复检统计',240,'var(--g4)'],['七项工具',300,'var(--g5)']];
const pol = (r, a) => ({ x: r * Math.cos(a * Math.PI / 180), y: r * Math.sin(a * Math.PI / 180) });
function arcPath(a0, a1, r0, r1) {
  const p0 = pol(r0, a0), p1 = pol(r1, a0), p2 = pol(r1, a1), p3 = pol(r0, a1);
  return 'M' + p0.x.toFixed(1) + ',' + p0.y.toFixed(1) + ' L' + p1.x.toFixed(1) + ',' + p1.y.toFixed(1) + ' A' + r1 + ',' + r1 + ' 0 0 1 ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1) + ' L' + p3.x.toFixed(1) + ',' + p3.y.toFixed(1) + ' A' + r0 + ',' + r0 + ' 0 0 0 ' + p0.x.toFixed(1) + ',' + p0.y.toFixed(1);
}
function millSVG(size, mini) {
  const R1 = mini ? 58 : 78, R2 = mini ? 88 : 112, rIn = mini ? 0 : 132, rOut = mini ? 0 : 156, nr = mini ? 15 : 19;
  let s = '<svg class="mill" width="' + size + '" height="' + size + '" viewBox="-160 -160 320 320" aria-label="队长图谱磨盘">';
  if (!mini) {
    s += '<g class="ring" data-ring="1">';
    for (const [n, b, c] of SECT) { const m = pol(144, b); s += '<path class="arc" data-sec="' + (b / 60) + '" style="--c:' + c + '" d="' + arcPath(b - 29, b + 29, rIn, rOut) + '"/><text class="sl" data-sl="' + (b / 60) + '" x="' + m.x.toFixed(1) + '" y="' + m.y.toFixed(1) + '" transform="rotate(' + (b + 90) + ' ' + m.x.toFixed(1) + ' ' + m.y.toFixed(1) + ')">' + n + '</text>'; }
    s += '</g><circle r="' + rIn + '" fill="none" stroke="#DCE4EC" stroke-width="1.5"/><g data-links="1"></g>';
  } else {
    s += '<circle r="' + (R2 + nr + 2) + '" fill="none" stroke="#E6EBF1" stroke-width="10"/>';
    for (const [n, b, c] of SECT) s += '<path class="arc" data-sec="' + (b / 60) + '" style="--c:' + c + '" d="' + arcPath(b - 27, b + 27, R2 + nr - 6, R2 + nr + 6) + '"/>';
  }
  s += '<circle r="34" class="cap"/><text class="cl" y="-5">队长</text><text class="cl" y="8" style="font-weight:400;font-size:8px;opacity:.8">日循环</text>';
  for (const [id, a, name, c, r2] of INNER) {
    const p = pol(r2 ? R2 : R1, a);
    s += '<circle class="inn" data-in="' + id + '" style="--c:' + c + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + nr + '"/><text class="nl" x="' + p.x.toFixed(1) + '" y="' + p.y.toFixed(1) + '">' + name.slice(0, 2) + '</text>';
  }
  return s + '</svg>';
}
function lightMill(root, inner, sec, animate) {
  if (!root) return 0;
  (root._timers || []).forEach(clearTimeout); root._timers = [];
  root.querySelectorAll('.inn').forEach(e => e.classList.remove('lit'));
  root.querySelectorAll('.arc').forEach(e => e.classList.remove('lit'));
  root.querySelectorAll('.sl').forEach(e => e.classList.remove('lit'));
  const lk = root.querySelector('[data-links]'); if (lk) lk.innerHTML = '';
  const ring = root.querySelector('[data-ring]');
  const inn = Array.isArray(inner) ? inner : (inner ? [inner] : []);
  if (ring && sec >= 0 && sec < SECT.length) ring.style.transform = 'rotate(' + (-SECT[sec][1]) + 'deg)';
  const finish = () => {
    inn.forEach(id => { const e = root.querySelector('[data-in="' + id + '"]'); if (e) e.classList.add('lit'); });
    if (sec >= 0 && sec < SECT.length) {
      const a = root.querySelector('[data-sec="' + sec + '"]'); if (a) a.classList.add('lit');
      const l = root.querySelector('[data-sl="' + sec + '"]'); if (l) l.classList.add('lit');
      if (lk) {
        const c = SECT[sec][2], m = pol(130, 0);
        inn.forEach(id => { const e = root.querySelector('[data-in="' + id + '"]'); if (!e) return; const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'); ln.setAttribute('x1', e.getAttribute('cx')); ln.setAttribute('y1', e.getAttribute('cy')); ln.setAttribute('x2', m.x); ln.setAttribute('y2', m.y); ln.setAttribute('class', 'link'); ln.style.setProperty('--c', c); lk.appendChild(ln); });
      }
    }
  };
  if (!animate) { finish(); return 0; }
  const push = (fn, ms) => { root._timers.push(setTimeout(fn, ms)); };
  inn.forEach((id, i) => push(() => { const e = root.querySelector('[data-in="' + id + '"]'); if (e) e.classList.add('lit'); }, 140 + i * 150));
  push(() => {
    if (sec >= 0 && sec < SECT.length) {
      const a = root.querySelector('[data-sec="' + sec + '"]'); if (a) a.classList.add('lit');
      const l = root.querySelector('[data-sl="' + sec + '"]'); if (l) l.classList.add('lit');
      if (lk) {
        const c = SECT[sec][2], m = pol(130, 0);
        inn.forEach(id => { const e = root.querySelector('[data-in="' + id + '"]'); if (!e) return; const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'); ln.setAttribute('x1', e.getAttribute('cx')); ln.setAttribute('y1', e.getAttribute('cy')); ln.setAttribute('x2', m.x); ln.setAttribute('y2', m.y); ln.setAttribute('class', 'link'); ln.style.setProperty('--c', c); lk.appendChild(ln); requestAnimationFrame(() => ln.classList.add('go')); });
      }
    }
  }, 140 + inn.length * 150 + 70);
  return 140 + inn.length * 150 + 70 + 480;
}

/* ================= 捏脸：草稿与画像 ================= */
function defaultDraft() {
  return {
    project: { name: '湖州某立体库项目', client: '客户方名称', type: TYPES[0], role: ROLES[0] },
    captain: 'new', country: 'CN', site: 'indoor', season: 'winter', standard: 'GB',
    weather: { wind: 4, temp: 18, rain: false, fog: false },
    crew: { size: 12, lang: 'zh', certs: { '登高': 5, '叉车': 1, '吊装指挥': 1, '焊工': 2 } },
    shiftKey: 'day', start: dateAdd(todayStr(), -30), end: dateAdd(todayStr(), 90), current: '5.8',
    nowD: todayStr(), nowT: actualNowIso().slice(11, 16), live: true,
    sourcing: 'local', customs: 0
  };
}
function draftFromProfile(p, st) {
  const d = defaultDraft();
  const pr = p.project || {}, geo = p.geo || {}, crew = p.crew || {}, sch = p.schedule || {}, w = (st && st.weatherToday) || {};
  d.project.name = pr.name || d.project.name; d.project.client = pr.client || ''; d.project.role = pr.role || ROLES[0]; d.project.type = pr.type || TYPES[0];
  d.captain = (p.captain && p.captain.mode) || 'new';
  d.country = LOC[geo.country] ? geo.country : 'CN'; d.site = geo.site || 'indoor'; d.season = (p.climate && p.climate.season) || 'winter';
  d.standard = (p.standards && p.standards.system) || (LOC[d.country] || {}).standard || 'GB';
  d.weather.wind = w.windForce || 4; d.weather.rain = !!w.rain; d.weather.fog = !!w.fog;
  const t = w.tempC || []; if (t.length) d.weather.temp = Math.round(t.reduce((a, b) => a + b, 0) / t.length);
  d.crew.size = crew.size || 12; d.crew.certs = Object.assign({ '登高': 0, '叉车': 0, '吊装指挥': 0, '焊工': 0 }, crew.certs || {});
  const cl = crew.languages || ['zh'];
  d.crew.lang = (cl.indexOf('zh') >= 0 && cl.indexOf('en') >= 0) ? 'both' : (cl.length === 1 && cl[0] === 'zh') ? 'zh' : (cl.length === 1 && cl[0] === 'en') ? 'en' : 'local';
  d.shiftKey = shiftKeyOf(p);
  if (sch.start) d.start = sch.start; if (sch.end) d.end = sch.end;
  if (st && st.now) { d.nowD = st.now.slice(0, 10); d.nowT = st.now.slice(11, 16); }
  d.live = !(MEM && MEM.live === false);
  if (st && st.current) d.current = st.current;
  const m = p.materials || {}; d.sourcing = m.sourcing || 'local'; d.customs = m.customsDays || 0;
  return d;
}
function weatherOf(d) { return { windForce: d.weather.wind, rain: d.weather.rain ? 1 : 0, fog: d.weather.fog ? 1 : 0, tempC: [d.weather.temp, d.weather.temp] }; }
function baseOfDraft(d) { return { wind: d.weather.wind, temp: d.weather.temp, rain: d.weather.rain ? 1 : 0, fog: d.weather.fog ? 1 : 0, crew: d.crew.size, gd: d.crew.certs['登高'] || 0 }; }
function buildProfile(d) {
  const loc = LOC[d.country] || LOC.CN;
  const langs = d.crew.lang === 'zh' ? ['zh'] : d.crew.lang === 'en' ? ['en'] : d.crew.lang === 'both' ? ['zh', 'en'] : (loc.langs || ['zh']).slice(0, 2);
  return {
    schema: 'captain-copilot/profile@0.2', __onboarded: true,
    project: { name: d.project.name.trim() || '未命名项目', code: '', client: d.project.client.trim(), role: d.project.role, type: d.project.type },
    geo: { country: d.country, region: '', site: d.site, timezone: loc.timezone != null ? loc.timezone : 8, voltage: loc.voltage || '' },
    climate: { season: d.season },
    standards: { system: d.standard, list: [] },
    crew: { size: d.crew.size, languages: langs, certs: deep(d.crew.certs), experience: d.captain === 'new' ? 'new' : 'old' },
    schedule: { start: d.start, end: d.end, shift: deep(SHIFTS[d.shiftKey] || SHIFTS.day), holidays: [] },
    materials: { sourcing: d.sourcing, customsDays: d.customs },
    captain: { mode: d.captain, name: '队长' },
    brain: { mode: 'rule', endpoint: '' }
  };
}
function buildState(p, d, nowIso) {
  const idx = Math.max(0, ORDER.indexOf(d.current));
  const status = {}, completedAt = {};
  ORDER.forEach((c, i) => { status[c] = i < idx ? 'done' : (i === idx ? 'doing' : 'todo'); });
  const base = new Date(nowIso);
  ORDER.slice(0, idx).forEach((c, i) => { completedAt[c] = isoLocal(new Date(base.getTime() - (240 + (idx - i) * 9) * 60000)); });
  return { schema: 'captain-copilot/state@0.2', now: nowIso, current: idx >= 0 ? d.current : ORDER[0], status, completedAt, exceptions: [], answers: [], outOfFrame: [], weatherToday: weatherOf(d), tuneBase: baseOfDraft(d) };
}

/* ================= 首页渲染 ================= */
function refresh() {
  cross = run({ op: 'cross' });
  effects = run({ op: 'effects' }).items || [];
  try { tune = run({ op: 'tune' }); } catch (e) { tune = null; }
  const hasX = cross.x.some(p => p.key === sel.x), hasY = cross.y.some(r => r.id === sel.y);
  if (sel.x === null || !hasX || !hasY) {
    const nx = cross.now.x, ny = cross.now.y;
    const c = cross.cells.find(c => c.x === nx && c.y === ny && c.tier === 2) || cross.cells.find(c => c.y === ny) || cross.cells.find(c => c.x === nx && c.tier === 2);
    sel = c ? { x: c.x, y: c.y } : { x: nx, y: ny };
  }
  renderTop(); renderAxis(); renderNowStrip(); renderKnobs(); renderCell(); renderHints(); syncBookDot(); renderSky();
}
function renderTop() {
  const loc = LOC[PF.geo.country] || {}; const w = ST.weatherToday || {};
  $('#projName').textContent = PF.project.name;
  const del = (effects || []).find(e => e.tag === '交付');
  const bits = [loc.name || PF.geo.country, (PF.crew.size || '') + ' 人', '标准 ' + (PF.standards.system || 'GB'), del ? del.value : '', '风 ' + (w.windForce || 0) + ' 级' + (w.rain ? ' 雨' : '') + (w.fog ? ' 雾' : '')].filter(Boolean);
  $('#metaLine').innerHTML = bits.map((b, i) => (i ? '<i>·</i>' : '') + '<span>' + esc(b) + '</span>').join('');
  document.title = '队长辅助系统-第二代 · ' + PF.project.name;
}
/* ================= 现场旋钮（滚轴滑动实际值，实时改留意项） ================= */
function knobApply(key, v) {
  if (!ST || !PF) return;
  if (key === 'wind') ST.weatherToday.windForce = v;
  else if (key === 'temp') ST.weatherToday.tempC = [v, v];
  else if (key === 'rain') ST.weatherToday.rain = v;
  else if (key === 'fog') ST.weatherToday.fog = v;
  else if (key === 'crew') PF.crew.size = v;
  else if (key === 'gd') { PF.crew.certs = PF.crew.certs || {}; PF.crew.certs['登高'] = v; }
}
function knobValText(it) {
  if (it.key === 'rain' || it.key === 'fog') return (it.labels || [])[it.value] != null ? it.labels[it.value] : String(it.value);
  return String(it.value);
}
function knobTabsHTML(items) {
  return items.map(i => '<button class="kn-tab ' + (i.key === curKnob ? 'on ' : '') + (i.value !== i.base ? 'diff' : '') + '" data-kn="' + i.key + '">' + esc(i.label) + ' <b>' + esc(knobValText(i)) + '</b>' + (i.key === 'wind' ? '级' : (i.key === 'temp' ? '℃' : (i.key === 'crew' || i.key === 'gd' ? '人' : ''))) + '</button>').join('');
}
function knobTicksHTML(it) {
  const span = Math.max(1, it.max - it.min);
  const pct = v => Math.max(0, Math.min(100, ((v - it.min) / span) * 100));
  let h = '';
  if (it.labels && it.labels.length) {
    it.labels.forEach((lb, idx) => { h += '<span class="tk ' + (idx === it.base ? 'base ' : '') + (idx === it.value ? 'on' : '') + '" style="left:' + pct(idx).toFixed(1) + '%">' + esc(lb) + '</span>'; });
    return h;
  }
  const bp = pct(it.base);
  const ticks = [it.min, Math.round((it.min + it.max) / 2), it.max];
  ticks.forEach((v, idx) => {
    const p = pct(v);
    if (Math.abs(p - bp) < 15) return;
    let st = 'left:' + p.toFixed(1) + '%;' + (idx === 0 ? 'transform:none' : (idx === ticks.length - 1 ? 'transform:translateX(-100%)' : ''));
    h += '<span class="tk" style="' + st + '">' + v + (it.unit || '') + '</span>';
  });
  let bst = 'left:' + bp.toFixed(1) + '%;' + (bp < 12 ? 'transform:none' : (bp > 88 ? 'transform:translateX(-100%)' : ''));
  h += '<span class="tk base" style="' + bst + '">示例 ' + it.base + (it.unit || '') + '</span>';
  return h;
}
function knobWatchHTML(it) {
  const W = { warn: '!', note: '≠', info: '·' };
  return (it.watch || []).map(w => '<li class="' + esc(w.tone) + '"><span class="ic">' + (W[w.tone] || '·') + '</span><span>' + esc(w.text) + '</span></li>').join('');
}
function renderKnobs() {
  const tabs = $('#knTabs'), body = $('#knBody');
  if (!tabs || !body) return;
  if (!tune || !tune.items || !tune.items.length) { tabs.innerHTML = ''; body.innerHTML = ''; return; }
  const items = tune.items;
  if (!items.some(i => i.key === curKnob)) curKnob = items[0].key;
  const it = items.find(i => i.key === curKnob);
  const pct = Math.max(0, Math.min(100, ((it.value - it.min) / Math.max(1, it.max - it.min)) * 100));
  tabs.innerHTML = knobTabsHTML(items);
  body.innerHTML = '<div class="kn-read" id="knRead"></div><div class="roller"><input id="knRange" type="range" min="' + it.min + '" max="' + it.max + '" step="' + it.step + '" value="' + it.value + '" style="--p:' + pct.toFixed(1) + '%" aria-label="' + esc(it.label) + '"></div><div class="kn-ticks" id="knTicks"></div><ul class="kn-watch" id="knWatch"></ul>';
  fillKnobParts();
}
function fillKnobParts() {
  if (!tune || !tune.items) return;
  const it = tune.items.find(i => i.key === curKnob); if (!it) return;
  const diff = it.value !== it.base;
  const sub = $('#knSub'); if (sub) sub.innerHTML = (tune.diffCount ? '<b>' + tune.diffCount + ' 项</b>和示例不一样' : '都和开场示例一致') + (tune.warnCount ? ' · ' + tune.warnCount + ' 项要留意' : '');
  const tabs = $('#knTabs'); if (tabs) tabs.innerHTML = knobTabsHTML(tune.items);
  const rd = $('#knRead');
  if (rd) rd.innerHTML = '<span class="lbl">实际</span><span class="rv">' + esc(knobValText(it)) + '</span>' + (it.unit ? '<span class="ru">' + esc(it.unit) + '</span>' : '') + '<span class="ex ' + (diff ? 'diff' : '') + '">' + esc(it.example) + '</span>' + (diff ? '<button class="kn-reset" data-knobreset="' + it.key + '">回到示例</button>' : '');
  const tk = $('#knTicks'); if (tk) tk.innerHTML = knobTicksHTML(it);
  const wk = $('#knWatch'); if (wk) wk.innerHTML = knobWatchHTML(it);
  const r = $('#knRange');
  if (r) {
    r.style.setProperty('--p', Math.max(0, Math.min(100, ((it.value - it.min) / Math.max(1, it.max - it.min)) * 100)).toFixed(1) + '%');
    if (document.activeElement !== r && +r.value !== it.value) r.value = it.value;
  }
}
$('#knobs').addEventListener('click', e => {
  const tb = e.target.closest('.kn-tab'); if (tb) { curKnob = tb.dataset.kn; renderKnobs(); return; }
  const rs = e.target.closest('[data-knobreset]');
  if (rs) {
    const it = tune && tune.items ? tune.items.find(i => i.key === rs.dataset.knobreset) : null; if (!it) return;
    knobApply(it.key, it.base); saveS(); refresh(); toast('已回到开场示例：' + it.example);
  }
});
$('#knobs').addEventListener('input', e => {
  const r = e.target.closest('#knRange'); if (!r) return;
  const v = +r.value;
  knobApply(curKnob, v); saveS();
  try { cross = run({ op: 'cross' }); effects = run({ op: 'effects' }).items || []; tune = run({ op: 'tune' }) || tune; } catch (err) {}
  renderTop(); renderAxis(); renderNowStrip(); renderCell(); fillKnobParts(); renderSky();
});

/* ================= 工具卡 / 检测卡：翻面卡组 ================= */
let lastDeck = null;
function showDeck(kind, code, title) {
  const d = run({ op: 'cards', code: code || ST.current });
  lastDeck = { kind: kind || 'tools', code: code || d.code || ST.current, title: title || '', d: d };
  renderDeck();
}
function renderDeck() {
  const L = lastDeck; if (!L) return; const d = L.d;
  let h = '<div class="deck-tabs"><button class="btn sm ' + (L.kind === 'tools' ? 'on' : '') + '" data-act="deck" data-kind="tools" data-code="' + esc(L.code) + '">工具卡 ' + (d.tools || []).length + '</button><button class="btn sm ' + (L.kind === 'tests' ? 'on' : '') + '" data-act="deck" data-kind="tests" data-code="' + esc(L.code) + '">检测卡 ' + (d.tests || []).length + '</button></div>';
  if (L.kind === 'tools') {
    if (!(d.tools || []).length) h += '<div class="deck-empty">这道工序知识包里没有单列工具卡。</div>';
    else {
      h += '<div class="deck">' + d.tools.map((t, i) => { const zh = t.zh || t.name || '工具'; const en = (t.zh && t.name && t.zh !== t.name) ? t.name : ''; const spec = (t.specs || []).slice(0, 2).map(sp => (sp.zh || sp.k || '') + '：' + String(sp.v || '').split(' ').slice(0, 5).join(' ')).join('；'); return '<div class="fcard" data-act="flip" role="button" tabindex="0"><div class="fcard-in"><div class="fcard-f tool"><span class="fc-no">工具卡 ' + pad(i + 1) + (t.src === 'V1' ? ' · V1' : '') + '</span>' + (t.img ? '<div class="fc-img"><img src="' + esc(t.img) + '" alt="' + esc(zh) + '" loading="lazy"></div>' : '') + '<div class="fc-nm">' + esc(zh) + (en ? '<small>' + esc(en) + '</small>' : '') + '</div><div class="fc-hint">用前提醒 / 规格</div></div><div class="fcard-b"><div class="fb-h">工具卡 ' + pad(i + 1) + ' · 用前提醒</div><div class="fb-t">' + esc(t.warn || t.note || '—') + '</div>' + (spec ? '<div class="fb-s">' + esc(spec) + '</div>' : '') + '</div></div></div>'; }).join('') + '</div>';
      h += '<p class="muted" style="margin-top:9px">点卡片翻面看提醒与规格；配图、完整用途与参数在四周的“工具卡”模块里点节点查看（V1 双语工具卡）。</p>';
    }
  } else {
    if (!(d.tests || []).length) h += '<div class="deck-empty">这道工序知识包里没有单列验收表。</div>';
    else {
      h += '<div class="deck">' + d.tests.map((t, i) => '<div class="fcard" data-act="flip" role="button" tabindex="0"><div class="fcard-in"><div class="fcard-f test"><span class="fc-no">检测卡 ' + pad(i + 1) + ' · ' + esc(t.system || 'GB') + '</span><div class="fc-nm">' + esc(t.table) + '</div>' + (t.inst ? '<div class="fc-inst">仪器：' + esc(t.inst) + '</div>' : '') + '<div class="fc-hint">验收口径（参考）</div></div><div class="fcard-b test"><div class="fb-h">验收口径 · 仅作参考</div><div class="fb-t">' + (t.items || []).map(it => '· ' + esc(it)).join('<br>') + '</div>' + (t.inst ? '<div class="fb-s">仪器：' + esc(t.inst) + '</div>' : '') + '</div></div></div>').join('') + '</div>';
      h += '<p class="muted" style="margin-top:9px">数值来自指导书与国标，默认只作参考；以现场实测、项目合同和你的判断为准。</p>';
    }
  }
  if (L.kind === 'tests' && d.materials && d.materials.length) {
    h += '<div class="sh-sec" style="margin-top:14px"><div class="sh-sec-h"><span class="lbl">这道的物料（顺带核对）</span></div>' + d.materials.map(m => '<div class="kv"><b>物料</b><div>' + esc(m.name) + ' ' + esc(m.qty || '') + (m.lead ? '（提前 ' + m.lead + ' 天订货）' : '') + '</div></div>').join('') + '</div>';
  }
  openSheet('工具卡 · 检测卡', d.code + ' ' + d.name + (L.title && L.title.indexOf(d.name) < 36 && L.title !== d.name && L.title.indexOf(d.name) < 0 ? ' · ' + L.title : ''), h);
}

const ROW_SHORT = { '进场 · 晨会': '进场晨会', '机具点检与安全交底': '机具点检', '明日准备核对': '明日准备' };
function rowShort(n) { return (ROW_SHORT[n] || n).replace('进场晨会', '晨会').replace('机具点检', '点检').replace('明日准备', '明日'); }

/* ================= 太空：星野 / 视差 / 星链（模块星辰化串联提醒） ================= */
function initSpace() {
  const far = $('#starsFar'), near = $('#starsNear'); if (!far) return;
  let seed = 20261230;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let hf = '', hn = '';
  for (let i = 0; i < 96; i++) { const x = (rnd() * 100).toFixed(2), y = (rnd() * 100).toFixed(2), s = (rnd() * 1.5 + 0.5).toFixed(1), d = (rnd() * 4 + 1.6).toFixed(1), dl = (rnd() * 5).toFixed(1); hf += '<i style="left:' + x + '%;top:' + y + '%;width:' + s + 'px;height:' + s + 'px;--d:' + d + 's;--dl:' + dl + 's"></i>'; }
  for (let i = 0; i < 26; i++) { const x = (rnd() * 100).toFixed(2), y = (rnd() * 100).toFixed(2), s = (rnd() * 1.9 + 1.1).toFixed(1), d = (rnd() * 3 + 2).toFixed(1), dl = (rnd() * 4).toFixed(1); hn += '<i style="left:' + x + '%;top:' + y + '%;width:' + s + 'px;height:' + s + 'px;--d:' + d + 's;--dl:' + dl + 's"></i>'; }
  far.innerHTML = hf; near.innerHTML = hn;
  initSkyStars();
}
let spRaf = 0;
function spaceParallax() {
  if (spRaf) return;
  spRaf = requestAnimationFrame(() => {
    spRaf = 0;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const near = $('#starsNear'), far = $('#starsFar');
    if (near) near.style.transform = 'translate3d(0,' + (-y * 0.11).toFixed(1) + 'px,0)';
    if (far) far.style.transform = 'translate3d(0,' + (-y * 0.04).toFixed(1) + 'px,0)';
  });
}
window.addEventListener('scroll', spaceParallax, { passive: true });
function currentCell() { return cross ? cross.cells.find(k => k.x === sel.x && k.y === sel.y) : null; }
function cleanMindT(t) { return String(t || '').replace(/^0\d\s*/, ''); }
function toolCountOf(code) {
  const node = NODE[code] || {};
  if (KB.step_tools && KB.step_tools[code]) return KB.step_tools[code].length;
  const fb = (KB.cat_tools || {})[node.category]; if (fb) return fb.length;
  return (node.tools || []).length;
}
/* ================= 模块知识：1 级 → 节点 2 级 → 详细 3 级 ================= */
let SKY = { info: null, key: null, level: 2, children: [], starIdx: -1, full: false, layout: 'board' };
let remAll = false, howOpen = false;
function skyInfo() {
  const c = currentCell();
  const code = (c && c.code) || ST.current;
  const node = NODE[code] || {};
  let cards = { tools: [], tests: [] };
  try { cards = run({ op: 'cards', code: code }); } catch (e) {}
  const ex = openCount(), oof = (MEM.outOfFrame || []).length;
  const diff = (tune && tune.diffCount) || 0, warn = (tune && tune.warnCount) || 0;
  const checks = (c && c.checks) || [];
  const pend = checks.filter(k => k.state !== 'ok').length;
  const abn = checks.some(k => k.state === 'abn');
  const nt = (cards.tools || []).length, na = (cards.tests || []).length;
  const mp = (node.mindPath || []).length;
  const list = [
    { key: 'knob', ch: '钮', label: '现场旋钮', top: true, left: 12, cls: diff ? 'amber' : (warn ? 'amber' : 'teal'), badge: diff || '', sub: diff ? (diff + ' 项偏离示例') : (warn ? (warn + ' 项要留意') : '与示例一致') },
    { key: 'mind', ch: '图', label: '导图', top: true, left: 37, cls: 'blue', badge: mp || '', sub: '阶段一 · 七图串联 + 30 节' },
    { key: 'script', ch: '会', label: '早会', top: true, left: 63, cls: ex ? 'amber' : 'blue', badge: '', sub: ex ? '把未闭环带进早会' : '早会稿已备好' },
    { key: 'book', ch: '账', label: '底账', top: true, left: 88, cls: oof ? 'violet' : 'blue', badge: oof || '', sub: oof ? (oof + ' 条待补') : '项目底账 · 大脑' },
    { key: 'cell', ch: '格', label: '格卡', top: false, left: 12, cls: abn ? 'red' : (pend ? 'amber' : 'teal'), badge: abn ? '!' : (pend || ''), sub: abn ? '本格有异常未闭环' : (pend ? (pend + ' 项待确认') : '本格已确认') },
    { key: 'tools', ch: '具', label: '工具卡', top: false, left: 37, cls: nt ? 'blue' : 'gray', badge: nt || '', sub: nt ? (nt + ' 张 V1 工具卡') : '本工序无单列工具' },
    { key: 'tests', ch: '检', label: '检测卡', top: false, left: 63, cls: na ? 'teal' : 'gray', badge: na || '', sub: na ? (na + ' 张验收表') : '本工序无验收表' },
    { key: 'hand', ch: '交', label: '交接', top: false, left: 88, cls: ex ? 'red' : 'teal', badge: ex || '', sub: ex ? (ex + ' 条未闭环') : '无未闭环' }
  ];
  const nowRow = (cross.y || []).find(r => r.id === cross.now.y) || {};
  const nowC = cross.cells.find(k => k.x === cross.now.x && k.y === cross.now.y);
  const nowG = nowC && nowC.guide && nowC.guide.q ? nowC.guide.q : '';
  const deliv = (effects || []).find(e => e.tag === '交付') || null;
  return { c: c, code: code, node: node, cards: cards, ex: ex, oof: oof, diff: diff, warn: warn, pend: pend, abn: abn, nt: nt, na: na, mp: mp, list: list, nowRow: nowRow, nowG: nowG, deliv: deliv };
}
function initSkyStars() {
  const host = $('#skyStars'); if (!host) return;
  let seed = 9127; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let h = '';
  for (let i = 0; i < 54; i++) { const x = (rnd() * 100).toFixed(2), y = (rnd() * 100).toFixed(2), sz = (rnd() * 1.6 + 0.6).toFixed(1), d = (rnd() * 4 + 1.6).toFixed(1), dl = (rnd() * 5).toFixed(1); h += '<i style="left:' + x + '%;top:' + y + '%;width:' + sz + 'px;height:' + sz + 'px;--d:' + d + 's;--dl:' + dl + 's"></i>'; }
  host.innerHTML = h;
}
function skyReminders(si) {
  const r = [];
  if (si.deliv && si.deliv.tone === 'warn') r.push({ cls: 'amber', text: '交付提醒：' + si.deliv.value + ' → “底账”', neb: 'book' });
  if (si.abn) r.push({ cls: 'red', text: '本格有异常 → 点开“格卡”写一句，再交班', neb: 'cell' });
  if (si.ex) r.push({ cls: 'red', text: '未闭环 ' + si.ex + ' 条 → 在“交接”里', neb: 'hand' });
  if (si.pend && !si.abn) r.push({ cls: 'amber', text: '本格还有 ' + si.pend + ' 项待确认 → “格卡”', neb: 'cell' });
  if (si.oof) r.push({ cls: 'violet', text: '待补清单 ' + si.oof + ' 条 → “底账”', neb: 'book' });
  if (si.diff) r.push({ cls: 'amber', text: '旋钮偏离示例 ' + si.diff + ' 项 → “旋钮”', neb: 'knob' });
  else if (si.warn) r.push({ cls: 'amber', text: '今天有 ' + si.warn + ' 项要留意 → “旋钮”', neb: 'knob' });
  return r;
}
function renderSky() {
  if (!cross || !ST || !tune) return;
  const si = skyInfo(); SKY.info = si;
  const layer = $('#nebulaLayer');
  if (layer) {
    layer.innerHTML = si.list.map(n => '<button class="nebula ' + n.cls + (n.top ? ' top' : ' bot') + '" data-neb="' + n.key + '" type="button" style="left:' + n.left + '%" title="' + esc(n.label + ' · ' + n.sub) + '" aria-label="' + esc(n.label + '：' + n.sub) + '"><span class="ncore"><i class="b1"></i><i class="b2"></i><i class="b3"></i><b>' + n.ch + '</b>' + (n.badge !== '' && n.badge != null ? '<em class="nb">' + esc(String(n.badge)) + '</em>' : '') + '</span><span class="nl">' + esc(n.label) + '</span></button>').join('');
  }
  const rem = skyReminders(si);
  const remEl = $('#skyRem');
  if (remEl) {
    if (!rem.length) { remEl.innerHTML = '<div class="sr-quiet"><i></i>现在没有待处理：没有未闭环、没有待补，旋钮也和示例一致。</div>'; return; }
    const chip = r => '<button class="sr-chip ' + r.cls + '" data-openneb="' + r.neb + '" type="button"><i></i>' + esc(r.text) + '</button>';
    const first = rem[0], rest = rem.slice(1);
    let h = '';
    h += '<button class="sr-primary ' + first.cls + '" data-openneb="' + first.neb + '" type="button"><span class="srp-k"><i></i>先处理</span><span class="srp-t">' + esc(first.text) + '</span><span class="srp-a">去看 ›</span></button>';
    if (rest.length) {
      if (remAll) h += '<div class="sr-rest">' + rest.map(chip).join('') + '<button class="sr-toggle" data-rem="less" type="button">收起 ↑</button></div>';
      else h += '<button class="sr-toggle" data-rem="more" type="button">还有 ' + rest.length + ' 条提醒 · 展开</button>';
    }
    remEl.innerHTML = h;
  }
}
function clockTick(force) {
  if (!PF || !ST || !cross || !MEM) return;
  if (MEM.live === false) return;
  const now = actualNowIso();
  if (now === ST.now) return;
  const oldDate = ST.now.slice(0, 10), oldY = cross.now.y, oldX = cross.now.x;
  const wasNow = (sel.x === oldX && sel.y === oldY);
  const sameDay = oldDate === now.slice(0, 10);
  ST.now = now;
  if (!sameDay) ST.answers = [];
  cross = run({ op: 'cross' });
  const ny = cross.now.y, nx = cross.now.x;
  if (wasNow) { const c = cross.cells.find(k => k.x === nx && k.y === ny && k.tier === 2) || cross.cells.find(k => k.y === ny && k.tier === 2); if (c) sel = { x: c.x, y: c.y }; }
  saveS(); refresh();
  if (!sameDay) { toast('新的一天（' + now.slice(0, 10) + '）：已按真实时间切到今天，未闭环异常保留'); return; }
  if (ny !== oldY) {
    const row = cross.y.find(r => r.id === ny) || {};
    const c2 = cross.cells.find(k => k.x === nx && k.y === ny && k.tier === 2) || cross.cells.find(k => k.y === ny && k.tier === 2);
    const q = c2 && c2.guide && c2.guide.q ? clipTxt(c2.guide.q, 22) : '点格卡看这一时段该干什么';
    toast('现在 ' + now.slice(11, 16) + ' · ' + (row.name || '') + '：' + q);
  }
}
setInterval(() => clockTick(), 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) clockTick(); });
function flashEl(el) { if (!el) return; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1000); }
function nebulaMeta(key) { const si = SKY.info || skyInfo(); return (si.list.find(n => n.key === key)) || { key: key, label: '模块', sub: '' }; }
function toolGroupOf(t) { const g = String((t && t.cls) || '').replace(/[^\u4e00-\u9fa5]/g, ''); return g || '工具'; }
function nebulaChildren(key) {
  const si = SKY.info || skyInfo(); const c = si.c, node = si.node, cards = si.cards || {};
  if (key === 'tools') return (cards.tools || []).map(t => ({ label: t.zh || t.name || '工具', sub: t.cls ? String(t.cls).replace(/[^\u4e00-\u9fa5]/g, '') : (t.src === 'V1' ? 'V1 工具卡' : '工具卡'), state: 'info', img: t.img || '', group: toolGroupOf(t), detail: { kind: 'tool', t: t } }));
  if (key === 'tests') return (cards.tests || []).map(t => ({ label: String(t.table || '验收表').slice(0, 12), sub: (t.system || 'GB') + ' 口径验收表', state: 'teal', group: '验收表', detail: { kind: 'test', t: t } }));
  if (key === 'mind') {
    const path = (node.mindPath || []).map((p, i) => ({ label: cleanMindT(p).slice(0, 14), sub: '导图路径 ' + (i + 1), state: i === (node.mindPath || []).length - 1 ? 'violet' : 'info', group: '当前工序 · 导图路径', detail: { kind: 'mindpath', path: node.mindPath || [], level: i, code: node.code, name: node.name } }));
    const brs = ((KB.mindtree && KB.mindtree.branches) || []).map(b => ({ label: cleanMindT(b.t).slice(0, 12), sub: 'V1 导图 · ' + ((b.c || []).length) + ' 支', state: 'info', group: 'V1 整合思维导图 · 十大分支', detail: { kind: 'mindbranch', branch: b } }));
    return path.concat(brs);
  }
  if (key === 'knob') return (tune.items || []).map(it => ({ label: it.label, sub: '实际 ' + knobValText(it) + (it.unit || '') + ' · 示例 ' + it.base + (it.unit || ''), state: it.value !== it.base ? 'amber' : (it.tone === 'warn' ? 'amber' : 'teal'), group: '现场旋钮', detail: { kind: 'knob', item: it } }));
  if (key === 'cell') {
    const checks = (c && c.checks) || [];
    if (checks.length) return checks.map((ck, i) => ({ label: String(ck.text).slice(0, 12), sub: ck.state === 'ok' ? '已确认' : (ck.state === 'abn' ? '异常' : '待确认'), state: ck.state === 'abn' ? 'red' : (ck.state === 'ok' ? 'teal' : 'amber'), group: '本格检查项', detail: { kind: 'check', i: i, ck: ck, code: c.code, row: c.y, title: c.title } }));
    return [{ label: c ? String(c.title).slice(0, 12) : '无安排', sub: c ? '这一格' : '十字轴交叉点', state: 'gray', group: '本格', detail: { kind: 'cellinfo', c: c } }];
  }
  if (key === 'script') { let parts = []; try { parts = (run({ op: 'script' }).parts) || []; } catch (e) {} return parts.map(p => ({ label: String(p.title || '').replace(/^[一二三四五六]、/, '').slice(0, 8), sub: (p.lines || []).length + ' 条宣导', state: 'violet', group: '今日早会 · 六段', detail: { kind: 'script', part: p } })); }
  if (key === 'hand') {
    let lines = []; try { lines = (run({ op: 'handover' }).lines) || []; } catch (e) {}
    if (!lines.length) return [{ label: '无未闭环', sub: '今天可安心交班', state: 'teal', group: '交接棒', detail: { kind: 'handover', line: '今天没有进行中的工序，也没有未闭环异常。' } }];
    return lines.map(l => ({ label: String(l).slice(0, 13), sub: String(l).indexOf('未闭环') === 0 ? '未闭环' : (String(l).indexOf('进行中') === 0 ? '进行中' : '明日准备'), state: String(l).indexOf('未闭环') === 0 ? 'red' : 'info', group: String(l).indexOf('未闭环') === 0 ? '未闭环异常' : '进行中与明日准备', detail: { kind: 'handover', line: l } }));
  }
  if (key === 'book') {
    const eff = (effects || []).map(e => ({ label: e.tag + ' · ' + e.label, sub: e.value, state: e.tone === 'warn' ? 'amber' : 'info', group: '项目底账 · 规则', detail: { kind: 'effect', e: e } }));
    const oof = (MEM.outOfFrame || []).map(o => ({ label: '待补：' + String(o.q).slice(0, 10), sub: '框架外', state: 'violet', group: '待补清单', detail: { kind: 'oof', o: o } }));
    return eff.concat(oof);
  }
  return [];
}
function treeHTML(nodes, depth) {
  if (!nodes || !nodes.length) return '';
  return nodes.map(n => '<div style="padding-left:' + (depth * 12) + 'px"><b style="font-weight:700">• ' + esc(n.t) + '</b></div>' + (n.c && n.c.length ? treeHTML(n.c, depth + 1) : '')).join('');
}
function secH(title, body, cls) { return '<div class="sd-sec ' + (cls || '') + '"><h4>' + esc(title) + '</h4>' + body + '</div>'; }
function zhOfLong(txt) { const s = String(txt || '').trim(); if (!s) return ''; const i = s.search(/[\u4e00-\u9fa5]/); return i >= 0 ? s.slice(i).trim() : s; }
function fxThinkHTML(steps, sub) {
  return '<section class="thinkbox fxthink"><div class="tb-h"><span class="tb-k">我的思考</span><span class="tb-s">' + esc(sub || '为什么给你看这些') + '</span></div><ol class="tb-list">' +
    (steps || []).map((x, i) => '<li><i>' + (i + 1) + '</i><span>' + esc(x) + '</span></li>').join('') + '</ol></section>';
}
function sdShell(hero, visual, sections, actions, brief, thumb) {
  return '<div class="sd-hero' + (thumb ? ' hasvis' : '') + '"><div class="sd-hero-t">' + hero + '</div>' + (thumb ? '<div class="sd-thumb">' + thumb + '</div>' : '') + '</div>' +
    '<div class="sd-brief"><div class="kp"><div class="kp-h"><span class="kp-k">先看重点</span><span class="kp-s">' + brief.length + ' 条，先抓这个</span></div><ol class="kp-list">' +
    brief.map((x, i) => '<li><i>' + (i + 1) + '</i><span>' + esc(x) + '</span></li>').join('') + '</ol></div>' +
    '<button class="kp-toggle" data-sky="full" type="button" aria-expanded="' + (SKY.full ? 'true' : 'false') + '">' + (SKY.full ? '收起完整内容 ↑' : '展开完整内容（规格 / 原文）↓') + '</button></div>' +
    (actions ? '<div class="sd-actions sd-actions-top">' + actions + '</div>' : '') +
    '<div class="sd-full' + (SKY.full ? ' open' : '') + '"><div class="sd-grid">' + (visual || '') + '<div class="sd-sections">' + sections + '</div></div></div>';
}
function starDetailHTML(key, k) {
  const d = k.detail || {}; const t = d.t;
  if (d.kind === 'tool') {
    const zh = t.zh || t.name || '工具'; const en = (t.zh && t.name && t.zh !== t.name) ? t.name : '';
    const hero = '<div class="sd-title">' + esc(zh) + (en ? '<span>' + esc(en) + '</span>' : '') + '</div><div class="sd-sub">' + esc(t.desc || '') + (t.cls ? ' · ' + esc(t.cls) : '') + (t.n ? ' · V1 工具卡 #' + pad(t.n) : '') + '</div>' +
      '<div class="sd-tags"><span class="tag blue">V1 双语工具卡</span><span class="tag">' + esc(toolGroupOf(t)) + '</span>' + (t.img ? '<span class="tag ok">含配图</span>' : '') + '</div>';
    const thumb = t.img ? '<img src="' + esc(t.img) + '" alt="' + esc(zh) + '">' : '';
    const visual = t.img ? '<div class="sd-visual"><span class="sd-vk">V1 工具卡配图</span><img src="' + esc(t.img) + '" alt="' + esc(zh) + '" loading="lazy"><span class="sd-vc">' + esc(zh) + (en ? ' · ' + esc(en) : '') + '</span></div>' : '';
    let secs = secH('做什么用（完整中英）', '<p>' + esc(t.use || '—') + '</p>', 'sd-use');
    secs += secH('使用前提醒（完整中英）', '<p>' + esc(t.warn || t.note || '—') + '</p>', 'sd-warn');
    if ((t.specs || []).length) secs += secH('规格与参数（V1 双语卡 · ' + t.specs.length + ' 条）', '<table class="spec-table">' + t.specs.map(sp => '<tr><td class="k">' + esc(sp.zh || sp.k || '') + (sp.k ? '<span class="en">' + esc(sp.k) + '</span>' : '') + '</td><td>' + esc(sp.v || '') + '</td></tr>').join('') + '</table>', 'wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="decktools" type="button">在工具卡组里翻看</button>';
    const useZ = zhOfLong(t.use).replace(/^用途[:：]?\s*/, ''), warnZ = zhOfLong(t.warn || t.note || '').replace(/^每次使用前检查[:：]?\s*/, '');
    const sp0 = (t.specs || [])[0]; const spTxt = sp0 ? ((sp0.zh || sp0.k || '') + ' ' + clipTxt(String(sp0.v || '').split(' ').slice(0, 6).join(' '), 34)) : '';
    const brief = [
      '做什么用：' + clipTxt(useZ || zhOfLong(t.use), 44),
      '用前最要紧：' + clipTxt(warnZ || zhOfLong(t.warn || t.note || ''), 50)
    ];
    if (spTxt) brief.push('一个关键规格：' + spTxt);
    return sdShell(hero, visual, secs, acts, brief, thumb);
  }
  if (d.kind === 'test') {
    const items = t.items || [];
    const hero = '<div class="sd-title">' + esc(t.table || '验收表') + '</div><div class="sd-sub">验收表 · ' + esc(t.system || 'GB') + ' 口径 · 仪器：' + esc(t.inst || '未单列') + '</div><div class="sd-tags"><span class="tag ok">检测卡</span><span class="tag">数值仅参考</span></div>';
    let secs = secH('验收项目', '<ul class="bl">' + (items.map(x => '<li>' + esc(x) + '</li>').join('') || '<li>暂无条目</li>') + '</ul>', 'sd-use');
    if (t.note) secs += secH('备注', '<p>' + esc(t.note) + '</p>', '');
    secs += secH('口径提醒', '<p>数值来自指导书与国标，默认只作参考与考虑项；以现场实测、项目合同和你的判断为准。</p>', 'sd-warn wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="decktests" type="button">在检测卡组里翻看</button>';
    const brief = [
      '验什么：' + clipTxt(items[0] || '按验收表逐项检查', 48),
      '用什么：' + clipTxt(t.inst || '按验收表指定仪器', 36),
      '口径：数值仅作参考；超差先整改，再复测'
    ];
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'mindpath') {
    const leaf = cleanMindT(d.path[d.level] || '');
    const rel = (KB.nodes || []).filter(n => (n.mindPath || []).some(p => cleanMindT(p) === cleanMindT(d.path[d.level] || ''))).map(n => n.code + ' ' + n.name);
    const hero = '<div class="sd-title">' + esc(leaf || '导图节点') + '</div><div class="sd-sub">阶段一 · 七图串联 · 第 ' + (d.level + 1) + ' 层 / 共 ' + d.path.length + ' 层 · 来自 V1 思维导图</div><div class="sd-tags"><span class="tag violet">导图路径</span><span class="tag">第 ' + (d.level + 1) + ' 层</span></div>';
    let secs = secH('完整路径', '<div class="sd-tree">' + d.path.map((p, i) => '<div class="treeln' + (i === d.level ? ' on' : '') + '" style="padding-left:' + (i * 12) + 'px">' + (i ? '↳ ' : '') + esc(cleanMindT(p)) + '</div>').join('') + '</div>', 'sd-use');
    if (rel.length) secs += secH('同在这条导图节点下的工序（' + rel.length + '）', '<div class="sd-sub" style="margin:0">' + esc(rel.join(' · ')) + '</div>', 'wide');
    secs += secH('这一问在导图里怎么用', '<p>阶段一七图（01 思路认知 → 02 早会宣导 → 03 检查纠偏 → 04 复检统计 → 05 辅助工具 → 06 PDCA 回顾）加上 07 作业指导书 30 节，是队长日循环的思考路径；每条工序的落点都在这条路径上。</p>', 'wide');
    const brief = [
      '这一层在讲：' + clipTxt(leaf || '导图节点', 36),
      '完整路径共 ' + d.path.length + ' 层，你现在看第 ' + (d.level + 1) + ' 层',
      rel.length ? ('同一节点下还连着 ' + rel.length + ' 道工序，可互相参照') : '它帮你把这道工序放回日循环里'
    ];
    return sdShell(hero, '', secs, '', brief);
  }
  if (d.kind === 'mindbranch') {
    const b = d.branch; const bc = b.c || [];
    const hero = '<div class="sd-title">' + esc(cleanMindT(b.t)) + '</div><div class="sd-sub">V1 整合思维导图 · ' + bc.length + ' 个分支 · 原文共 ' + bc.length + ' 支</div><div class="sd-tags"><span class="tag blue">V1 思维导图资产</span><span class="tag">十大分支之一</span></div>';
    const secs = secH('分支内容（V1 导图资产）', '<div class="sd-tree">' + (treeHTML(bc, 0) || '<p>这一支在导图里没有下级。</p>') + '</div>', 'sd-use wide');
    const brief = [
      '这一大支在讲：' + clipTxt(cleanMindT(b.t), 36),
      '下面有 ' + bc.length + ' 个下级分支' + (bc[0] ? '，如：' + clipTxt(cleanMindT(bc[0].t), 26) : ''),
      '先看前两三个重点，需要再展开看整棵树'
    ];
    return sdShell(hero, '', secs, '', brief);
  }
  if (d.kind === 'knob') {
    const it = d.item; const diff = it.value !== it.base; const ws = it.watch || [];
    const hero = '<div class="sd-title">' + esc(it.label) + ' · 实际 ' + esc(knobValText(it)) + esc(it.unit || '') + '</div><div class="sd-sub">' + esc(it.example || '') + (diff ? ' · 和示例不一样，留意项已跟着换' : ' · 和示例一致') + '</div>';
    const secs = secH('调到这个数后要考虑的', '<ul class="kn-watch">' + knobWatchHTML(it) + '</ul>', 'sd-use wide');
    const acts = '<button class="btn sm pri" data-sky="act" data-act="goknob" data-k="' + it.key + '" type="button">去现场旋钮拨这个值</button>';
    const brief = ws.slice(0, 2).map(w => clipTxt(w.text, 52));
    if (!brief.length) brief.push('这个值在当前范围内，暂时不用额外处理');
    brief.push('示例 ' + it.base + (it.unit || '') + '，实际 ' + knobValText(it) + (it.unit || '') + (diff ? '，已偏离' : '，一致'));
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'check') {
    const ck = d.ck; const stTxt = ck.state === 'ok' ? '已确认' : (ck.state === 'abn' ? '异常 · 已进未闭环' : '还没确认');
    const hero = '<div class="sd-title">' + esc(ck.text) + '</div><div class="sd-sub">格卡 · ' + esc(d.title || '') + ' · 当前：' + stTxt + '</div>';
    const secs = (ck.note ? secH('已记异常', '<p>' + esc(ck.note) + '</p>', 'sd-warn') : '') + secH('在这里直接记账', '<div class="sd-actions" style="margin-top:0"><button class="btn sm" data-sky="act" data-act="resp" data-r="ok" data-code="' + esc(d.code) + '" data-row="' + esc(d.row) + '" data-i="' + d.i + '" type="button">是 · 已确认</button><button class="btn sm" data-sky="act" data-act="resp" data-r="no" data-code="' + esc(d.code) + '" data-row="' + esc(d.row) + '" data-i="' + d.i + '" type="button">否 · 还没</button><button class="btn sm danger" data-sky="act" data-act="resp" data-r="abn" data-code="' + esc(d.code) + '" data-row="' + esc(d.row) + '" data-i="' + d.i + '" type="button">异常 · 记未闭环</button></div>', 'sd-use wide') + '<p class="muted" style="margin-top:8px">这里点的结果和格卡里点 是/否/异常 是同一本账；异常会写进交接。</p>';
    const brief = ['这项检查现在：' + stTxt, '就在下面点 是 / 否 / 异常 记账（和格卡同一本账）', '记异常会进未闭环，并在交接棒里带出'];
    return sdShell(hero, '', secs, '', brief);
  }
  if (d.kind === 'script') {
    const p = d.part; const lines = p.lines || [];
    const hero = '<div class="sd-title">' + esc(p.title || '早会段落') + '</div><div class="sd-sub">今日早会宣导脚本 · ' + lines.length + ' 条</div>';
    const secs = secH('这一段的原话', '<ul class="bl">' + (lines.map(l => '<li>' + esc(l) + '</li>').join('') || '<li>暂无内容</li>') + '</ul>', 'sd-use wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="script" type="button">打开早会全稿（可朗读/复制）</button>';
    const brief = ['这一段是：' + clipTxt(String(p.title || '').replace(/^[一二三四五六]、/, ''), 28), '共 ' + lines.length + ' 句原话，开口前先扫一眼', lines[0] ? '开头一句：' + clipTxt(lines[0], 34) : '这一段暂无内容'];
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'handover') {
    const hero = '<div class="sd-title">交接条目</div><div class="sd-sub">交接棒 · 给下一班的话</div>';
    const secs = secH('内容', '<p>' + esc(d.line) + '</p>', 'sd-use wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="handover" type="button">打开交接棒（可复制）</button>';
    const brief = ['这一条：' + clipTxt(d.line, 46), '交接顺序：进行中 → 未闭环异常 → 明日准备', '整段复制给下一班，可以点下面的“打开交接棒”'];
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'effect') {
    const e = d.e;
    const hero = '<div class="sd-title">' + esc(e.label) + '</div><div class="sd-sub"><span class="tag ' + (e.tone === 'warn' ? 'warn' : 'blue') + '">' + esc(e.tag) + '</span>' + esc(e.value) + '</div>';
    const secs = secH('这条规则怎么影响今天', '<p>' + esc(e.impact) + '</p>', 'sd-use wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="book" type="button">打开完整底账</button>';
    const brief = ['规则：' + clipTxt(e.label + ' — ' + e.value, 40), '对今天的影响：' + clipTxt(e.impact, 52), e.tone === 'warn' ? '这条要留意，今天排活时先考虑它' : '这条按常规执行即可'];
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'oof') {
    const o = d.o;
    const hero = '<div class="sd-title">' + esc(o.q) + '</div><div class="sd-sub">框架外 · 已记入待补清单（' + esc(o.at || '') + '）</div>';
    const secs = secH('处理方式', '<p>这一问不在现有知识包里，系统不会瞎编。它已经被记进待补清单，补进知识包后再回答。</p>' + (o.near ? '<p>可能相关：' + esc(o.near) + '</p>' : ''), 'sd-use wide');
    const acts = '<button class="btn sm" data-sky="act" data-act="book" type="button">打开底账 · 待补清单</button>';
    const brief = ['这一问不在现有知识包里', '系统没有瞎编，已记进待补清单', o.near ? ('可能相关：' + clipTxt(o.near, 36)) : '可以换个相近的问法再问'];
    return sdShell(hero, '', secs, acts, brief);
  }
  if (d.kind === 'cellinfo') {
    const c = d.c;
    if (!c) return '<div class="sd-hero"><div class="sd-title">这一格没有交叉安排</div><div class="sd-sub">滑轴换一格，或在四周模块里看其他内容。</div></div>';
    const secs = secH('内容', '<ul class="bl">' + ((c.lines || []).filter(l => String(l).indexOf('□ ') !== 0).map(l => '<li>' + esc(String(l).replace(/^！\s*/, '')) + '</li>').join('') || '<li>按十字轴安排执行。</li>') + '</ul>', 'sd-use wide');
    return sdShell('<div class="sd-title">' + esc(c.title) + '</div><div class="sd-sub">' + (c.tier === 2 ? '主要' : '顺手') + ' · 这一格</div>', '', secs, '', ['这一格：' + clipTxt(c.title, 34), (c.tier === 2 ? '这是主要格，优先照看' : '这是顺手可做的格'), '要做的事列在下面完整内容里'], '');
  }
  return '<div class="sd-hero"><div class="sd-title">' + esc(k.label) + '</div></div>';
}
function detailThinkHTML(key, k, idx, kids) {
  const d = k.detail || {}; const t = d.t; const n = '第 ' + pad(idx + 1) + ' / ' + kids.length + ' 项';
  if (d.kind === 'tool') { const zh = t.zh || t.name || '工具'; const en = (t.zh && t.name && t.zh !== t.name) ? t.name : ''; const nsp = (t.specs || []).length;
    return ['你点开的是「工具卡」' + n + '：' + zh + (en ? ' / ' + en : ''), '先抓三件事：做什么用、用前最要紧的一条、一个关键规格', nsp ? ('其余 ' + nsp + ' 条规格和中英原文收在“展开完整内容”，不用一次读完') : '记住用前提醒即可，规格已全部在上方']; }
  if (d.kind === 'test') return ['这是 ' + (t.system || 'GB') + ' 口径的验收表：' + clipTxt(t.table || '', 26), '先看验收项目和仪器，判断今天要抽哪几项', '数值只作参考；超差先整改，再复测'];
  if (d.kind === 'mindpath') { const leaf = cleanMindT(d.path[d.level] || ''); const rel = (KB.nodes || []).filter(n2 => (n2.mindPath || []).some(p => cleanMindT(p) === leaf)).length;
    return ['这是阶段一七图里的第 ' + (d.level + 1) + ' 层：' + clipTxt(leaf, 26), '完整路径共 ' + d.path.length + ' 层，你在看第 ' + (d.level + 1) + ' 层', rel ? ('同一节点下还连着 ' + rel + ' 道工序，可互相参照') : '它把这道工序放回队长日循环里']; }
  if (d.kind === 'mindbranch') { const b = d.branch; const bc = b.c || [];
    return ['这是 V1 整合导图的一个大分支：' + clipTxt(cleanMindT(b.t), 24), '它下面有 ' + bc.length + ' 个下级分支', '先看两三个重点，需要再展开看整棵树']; }
  if (d.kind === 'knob') { const it = d.item; const diff = it.value !== it.base;
    return ['你点的是现场旋钮：' + it.label, '实际 ' + knobValText(it) + (it.unit || '') + '，示例 ' + it.base + (it.unit || '') + (diff ? '（已偏离）' : '（一致）'), '先看“先看重点”里的留意项，再决定要不要去现场拨']; }
  if (d.kind === 'check') { const ck = d.ck; const stTxt = ck.state === 'ok' ? '已确认' : (ck.state === 'abn' ? '异常 · 已进未闭环' : '还没确认');
    return ['这是本格检查：' + clipTxt(ck.text, 24), '当前状态：' + stTxt, '先看重点，再在下面点 是/否/异常 记账；和格卡同一本账']; }
  if (d.kind === 'script') { const p = d.part; return ['这是今日早会的一段：' + clipTxt(String(p.title || '').replace(/^[一二三四五六]、/, ''), 22), '这一段共 ' + (p.lines || []).length + ' 句原话', '要整篇可以点“打开早会全稿”，能朗读 / 复制']; }
  if (d.kind === 'handover') return ['这是交接棒里的一条', '交接按 进行中 → 未闭环 → 明日准备 来说', '点“打开交接棒”可整段复制给下一班'];
  if (d.kind === 'effect') { const e = d.e; return ['这条规则来自你捏脸时的选择', '规则：' + e.label + '：' + e.value, '它今天对现场的影响写在“先看重点”里']; }
  if (d.kind === 'oof') return ['这一问不在现有知识包里', '系统不瞎编，已记进待补清单', '可以换个相近的问法，或补进知识包后再回答'];
  if (d.kind === 'cellinfo') return ['这一格没有交叉安排', '滑轴换一格，或在四周模块里看别的内容', '不用在这里记账'];
  return ['先看这道知识是什么', '再看它和当前格的关系', '最后决定要不要展开完整内容'];
}
function level2ThinkHTML(key, si, kids) {
  const code = si.code || ST.current, name = (si.node && si.node.name) || '';
  const c = si.c; const row = c ? ((cross.y || []).find(r => r.id === c.y) || {}) : {};
  const here = code + ' ' + name + ' × ' + (row.t || '') + ' ' + rowShort(row.name || '');
  if (key === 'tools') return ['你在十字轴看着：' + here, 'V1 里这道工序引用了 ' + kids.length + ' 张工具卡', '先看「' + ((kids[0] && kids[0].group) || '第一组') + '」这组；点开一张，先看“先看重点”'];
  if (key === 'tests') return ['当前工序 ' + code + ' 的要验项目有 ' + kids.length + ' 张验收表', '先看验收项目和仪器，再决定抽哪几项', '数值只作参考，以现场实测和合同为准'];
  if (key === 'mind') return ['阶段一七图给 ' + code + ' 指了 ' + (((si.node && si.node.mindPath) || []).length) + ' 层路径', 'V1 整合导图另有 10 大分支可参照', '先点最上面的路径层看清“为什么”，再看分支'];
  if (key === 'knob') return ['现场有 ' + kids.length + ' 个变量在影响今天的提醒', '带数字角标的 = 偏离示例或要留意', '先点带角标的那个，看它换了哪些留意项'];
  if (key === 'cell') return ['这一格：' + ((c && c.title) || '') + ' × ' + (row.t || ''), '本格有 ' + kids.length + ' 个检查项', '点一项直接记 是/否/异常，不用退回格卡'];
  if (key === 'script') return ['早会稿按六段生成：回顾 / 任务 / 天气 / 质量 / 物料 / 明日', '先点一段看原话，别一次读全稿', '要整篇可以点开一段后，用“打开早会全稿”'];
  if (key === 'hand') return [si.ex ? ('目前有 ' + si.ex + ' 条未闭环异常') : '目前没有未闭环异常', '交接按 进行中 → 未闭环 → 明日准备', '点一条看具体内容，或点“打开交接棒”整段复制'];
  if (key === 'book') return ['底账来自你捏脸时每个选择绑定的规则', si.oof ? ('另有 ' + si.oof + ' 条待补问题') : '目前没有待补问题', '点一条看它今天怎么影响现场'];
  return ['先看这个模块里有什么', '点一个节点看详细', '需要再展开完整内容'];
}

/* ---- 全屏知识视图：整屏切换、侧栏串联、三种排列 ---- */
function skySideHTML() {
  const si = SKY.info || skyInfo() || {};
  const c = si.c; const row = c ? ((cross.y || []).find(r => r.id === c.y) || {}) : {};
  const p = c ? ((cross.x || []).find(x => x.key === c.x) || {}) : {};
  const g = (c && c.guide) || {};
  const nebs = si.list || [];
  let h = '<aside class="fxside">';
  h += '<div class="fxside-card fxnow"><div class="fxside-k"><i></i>当前观察格 · 十字轴</div>' +
    '<div class="fxside-cell"><b>' + esc((p.key || '') + ' ' + (p.name || '')) + '</b><span>' + esc((row.t || '') + ' ' + rowShort(row.name || '')) + (c && c.title ? ' · ' + esc(c.title) : '') + '</span></div>' +
    (g.q ? '<div class="fxside-q"><i>?</i><span>' + esc(g.q) + '</span></div>' : '') +
    (g.act ? '<div class="fxside-act">' + esc(g.act) + '</div>' : '') +
    (g.src ? '<div class="fxside-src">截取自 ' + esc(g.src) + '</div>' : '') + '</div>';
  if (nebs.length) {
    h += '<div class="fxside-card"><div class="fxside-k">切换模块 · 串联提醒</div><div class="fxnebs">' +
      nebs.map(n => '<button class="fxneb' + (SKY.key === n.key ? ' on' : '') + '" data-openneb="' + n.key + '" type="button"><i></i><span>' + esc(n.label) + '</span>' + (n.badge !== '' && n.badge != null ? '<em>' + esc(String(n.badge)) + '</em>' : '') + '</button>').join('') +
      '</div></div>';
  }
  h += '<button class="fxbackbtn" data-sky="close" type="button">← 回到十字轴主屏</button></aside>';
  return h;
}
function fxCard(k, i, idx) {
  const img = k.img || '';
  return '<button class="fxcard st-' + k.state + (img ? ' withimg' : '') + '" data-sky="star" data-id="' + i + '" type="button">' +
    '<span class="fxc-top"><span class="fxc-no">' + pad(idx + 1) + '</span><span class="fxc-dot"></span></span>' +
    (img ? '<span class="fxc-img"><img src="' + esc(img) + '" alt="' + esc(k.label) + '" loading="lazy"></span>' : '') +
    '<span class="fxc-body"><b class="fxc-t">' + esc(k.label) + '</b><span class="fxc-s">' + esc(k.sub || '') + '</span></span>' +
    '<span class="fxc-a">›</span></button>';
}
function groupedChildren(kids) {
  const map = {}, order = [];
  kids.forEach((k, i) => { const g = k.group || '全部'; if (!map[g]) { map[g] = []; order.push(g); } map[g].push({ k: k, i: i }); });
  return order.map(g => ({ name: g, items: map[g] }));
}
function childrenHTML(kids, layout) {
  if (!kids.length) return '<div class="deck-empty">这个模块今天没有内容。</div>';
  if (layout === 'grid') return '<div class="fxgrid">' + kids.map((k, i) => fxCard(k, i, i)).join('') + '</div>';
  if (layout === 'list') return '<div class="fxlist">' + kids.map((k, i) => fxCard(k, i, i)).join('') + '</div>';
  return groupedChildren(kids).map(g => '<section class="fxgroup"><div class="fxgroup-h"><span class="fxgroup-dot"></span><b>' + esc(g.name) + '</b><em>' + g.items.length + '</em><i></i></div><div class="fxchips">' + g.items.map(o => fxCard(o.k, o.i, o.i)).join('') + '</div></section>').join('');
}
function renderSkyPanel() {
  const p = $('#skyPanel'); if (!p || !SKY.key) return;
  const meta = nebulaMeta(SKY.key); const kids = SKY.children || [];
  const layout = SKY.layout || (MEM && MEM.skyLayout) || 'board';
  const layBtns = [['board', '组合'], ['grid', '矩阵'], ['list', '清单']].map(x => '<button type="button" data-layout="' + x[0] + '" class="' + (layout === x[0] ? 'on' : '') + '" aria-pressed="' + (layout === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>').join('');
  const crumb = '十字轴主屏 <i>›</i> ' + esc(meta.label) + (SKY.level === 3 ? ' <i>›</i> 第 ' + pad(SKY.starIdx + 1) + ' 项' : '');
  const top = '<div class="fxtop"><button class="fxback" data-sky="close" type="button">← 十字轴</button><div class="fxcrumb">' + crumb + '</div><div class="fxlay" role="group" aria-label="排列方式"><span class="fxlay-k">排列</span>' + layBtns + '</div></div>';
  let main = '';
  if (SKY.level === 2) {
    const si = SKY.info || {};
    main = '<div class="fxhero"><div class="fxhero-l"><div class="fx-eyebrow"><i></i>知识视图 · 第 2 层 · ' + kids.length + ' 个节点</div><h2>' + esc(meta.label) + '</h2><p>' + esc(meta.sub) + ' · 所属 ' + esc(si.code || ST.current) + ' ' + esc((si.node && si.node.name) || '') + '</p></div><div class="fxstat"><b>' + pad(kids.length) + '</b><span>个知识节点</span></div></div>' +
      fxThinkHTML(level2ThinkHTML(SKY.key, si, kids), '为什么先给你看这些') +
      '<div class="fxcontent" data-layout="' + layout + '">' + childrenHTML(kids, layout) + '</div>';
  } else {
    const k = kids[SKY.starIdx]; if (!k) { SKY.level = 2; SKY.starIdx = -1; renderSkyPanel(); return; }
    main = '<div class="fxbackrow"><button class="sp-back" data-sky="back" type="button">← 回到' + esc(meta.label) + '</button><span class="fxpos">第 ' + pad(SKY.starIdx + 1) + ' / ' + kids.length + ' 项</span></div>' +
      fxThinkHTML(detailThinkHTML(SKY.key, k, SKY.starIdx, kids), '先抓重点，再决定要不要深挖') +
      '<div class="fxdetail" data-layout="' + layout + '"><div class="sd" id="sd">' + starDetailHTML(SKY.key, k) + '</div></div>';
  }
  p.innerHTML = top + '<div class="fxwrap">' + skySideHTML() + '<main class="fxmain">' + main + '</main></div>';
}
function openNebula(key) {
  SKY.info = skyInfo();
  SKY.key = key; SKY.level = 2; SKY.starIdx = -1; SKY.full = false; SKY.children = nebulaChildren(key); SKY.layout = (MEM && MEM.skyLayout) || 'board';
  const f = $('#focus'), p = $('#skyPanel'); if (!p) return;
  renderSkyPanel();
  if (f) { f.classList.add('open'); f.setAttribute('aria-hidden', 'false'); }
  p.classList.add('open'); p.setAttribute('aria-hidden', 'false');
  document.body.classList.add('fx-open');
  p.scrollTop = 0;
  tourSuspend();
}
function closeSkyPanel() { const was = !!SKY.key; const f = $('#focus'), p = $('#skyPanel'); if (p) { p.classList.remove('open'); p.setAttribute('aria-hidden', 'true'); p.innerHTML = ''; } if (f) { f.classList.remove('open'); f.setAttribute('aria-hidden', 'true'); } document.body.classList.remove('fx-open'); SKY.key = null; SKY.level = 2; SKY.children = []; SKY.starIdx = -1; if (was) tourResume(); }
function openNebulaStar(i) { SKY.starIdx = i; SKY.level = 3; const k = SKY.children && SKY.children[i]; const kind = k && k.detail && k.detail.kind; SKY.full = !!(kind === 'check' || kind === 'cellinfo'); renderSkyPanel(); const p = $('#skyPanel'); if (p) p.scrollTop = 0; }
function setSkyLayout(l) { SKY.layout = l; if (MEM) { MEM.skyLayout = l; saveS(); } renderSkyPanel(); const p = $('#skyPanel'); if (p) p.scrollTop = 0; }
function skyAct(ds) {
  const a = ds.act; const code = (SKY.info && SKY.info.code) || ST.current;
  if (a === 'decktools') { closeSkyPanel(); showDeck('tools', code, SKY.info && SKY.info.c ? SKY.info.c.title : ''); }
  else if (a === 'decktests') { closeSkyPanel(); showDeck('tests', code, SKY.info && SKY.info.c ? SKY.info.c.title : ''); }
  else if (a === 'goknob') { closeSkyPanel(); curKnob = ds.k || curKnob; renderKnobs(); const el = $('#knobs'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); flashEl(el); } }
  else if (a === 'script') { closeSkyPanel(); showScript(); }
  else if (a === 'handover') { closeSkyPanel(); showHand(); }
  else if (a === 'book') { closeSkyPanel(); showBook(); }
  else if (a === 'resp') {
    const key = SKY.key;
    const res = run({ op: 'respond', code: ds.code, row: ds.row, item: ds.i, result: ds.r, note: '' });
    ST = res.state; saveS(); refresh();
    SKY.info = skyInfo(); SKY.key = key; SKY.children = nebulaChildren(key); SKY.starIdx = +ds.i; SKY.level = 3; SKY.full = true; renderSkyPanel();
    toast(ds.r === 'abn' ? '记成异常：已写入未闭环，交接会带上' : (ds.r === 'ok' ? '已确认，准星已变绿' : '记成还没确认'));
  }
}
/* 点空白处返回上一级：3 级 → 2 级 → 十字轴主界面；回答页 → 主界面（连续点空白最多回到主界面） */
let blankDown = null;
document.addEventListener('pointerdown', e => { blankDown = { x: e.clientX, y: e.clientY }; }, true);
function isBlankTap(e) {
  if (e && e.detail > 0 && blankDown && (Math.abs(e.clientX - blankDown.x) > 9 || Math.abs(e.clientY - blankDown.y) > 9)) return false; // 拖选/滑动不算点
  try { const s = window.getSelection ? String(window.getSelection()) : ''; if (s && s.length > 0) return false; } catch (err) {}
  return true;
}
const FX_KEEP = '.fxtop,.fxhero,.fxthink,.fxside,.fxbackrow,.fxgroup-h,.fxnow,.fxstat,.kp,.sd,.sd-brief,.mind,.thinkbox,button,a,input,textarea,select,label';
function fxUpOne() {
  const f = $('#focus'); if (!f || !f.classList.contains('open')) return;
  if (SKY.level === 3) {
    SKY.level = 2; SKY.starIdx = -1; SKY.full = false; renderSkyPanel();
    const p = $('#skyPanel'); if (p) p.scrollTop = 0;
    toast('回到上一级 · ' + nebulaMeta(SKY.key).label);
    return;
  }
  if (SKY.key) { closeSkyPanel(); toast('已回到主界面 · 十字轴'); }
}
$('#skyPanel').addEventListener('click', e => {
  const lay = e.target.closest('.fxlay button[data-layout]'); if (lay) { setSkyLayout(lay.dataset.layout); return; }
  const nb = e.target.closest('[data-openneb]'); if (nb) { openNebula(nb.dataset.openneb); return; }
  const b = e.target.closest('[data-sky]');
  if (!b) {
    if (isBlankTap(e) && !(e.target.closest && e.target.closest(FX_KEEP))) fxUpOne();
    return;
  }
  const a = b.dataset.sky;
  if (a === 'close') closeSkyPanel();
  else if (a === 'star') openNebulaStar(+b.dataset.id);
  else if (a === 'full') { SKY.full = !SKY.full; const p = $('#skyPanel'); const top = p ? p.scrollTop : 0; renderSkyPanel(); if (p) p.scrollTop = top; }
  else if (a === 'back') { SKY.level = 2; SKY.starIdx = -1; SKY.full = false; renderSkyPanel(); const p = $('#skyPanel'); if (p) p.scrollTop = 0; }
  else if (a === 'act') skyAct(b.dataset);
});
$('#sky').addEventListener('click', e => {
  const nb = e.target.closest('[data-neb]'); if (nb) { openNebula(nb.dataset.neb); return; }
});
$('#skyRem').addEventListener('click', e => {
  const t = e.target.closest('[data-rem]'); if (t) { remAll = t.dataset.rem === 'more'; renderSky(); return; }
  const b = e.target.closest('[data-openneb]'); if (b) openNebula(b.dataset.openneb);
});

/* ================= 十字双滑轴：横轴大节点 / 竖轴今日时刻，两条轴都能滑 ================= */
const XCLS = { done: 'done', current: 'cur', next: 'next', pending: 'pend', todo: 'todo' };
let AX = { Fx: 0, Fy: 0, geo: null };
let axDrag = null;
function axClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function axIndex(key, list, idf) { const i = list.findIndex(o => (idf ? o.id : o.key) === key); return i < 0 ? 0 : i; }
function axCellAt(xk, yk) { return cross.cells.find(c => c.x === xk && c.y === yk); }
function axStatus(c) {
  if (!c) return { st: 'none', glyph: '·', text: '这一格没有交叉安排' };
  if (c.tier === 1) return { st: 'side', glyph: '○', text: '顺手可做 · ' + c.title };
  const map = { ok: ['ok', '✓', '已确认'], abn: ['abn', '!', '报异常 · 未闭环'], partial: ['part', '·', '确认了一部分'], open: ['open', '●', '待确认'] };
  const m = map[c.state || 'open'] || map.open;
  return { st: m[0], glyph: m[1], text: '主要 · ' + m[2] };
}
function renderAxis() {
  const host = $('#axis3d'); if (!host || !cross) return;
  const nrow0 = cross.y.find(r => r.id === cross.now.y) || {};
  $('#axSub').innerHTML = (MEM.live !== false ? '<i class="lvdot"></i>' : '<em class="fix">固定 </em>') + '<b>' + esc(ST.now.slice(11, 16)) + '</b> ' + esc(rowShort(nrow0.name) || '');
  AX.Fx = axIndex(sel.x, cross.x, false);
  AX.Fy = axIndex(sel.y, cross.y, true);
  host.innerHTML = '<div class="xr-stage" id="xrStage">' +
    '<div class="xr-vig"></div>' +
    '<div class="xr-cap-top"><span class="lbl">横轴 · V1 施工时间轴</span><span class="xr-nav"><button data-step="x-" type="button" aria-label="上一道工序">‹</button><button data-step="x+" type="button" aria-label="下一道工序">›</button></span></div>' +
    '<div class="xr-cap-top right"><span class="xr-nav"><button data-step="y-" type="button" aria-label="上一个时刻">˄</button><button data-step="y+" type="button" aria-label="下一个时刻">˅</button></span><span class="lbl">竖轴 · 时刻</span></div>' +
    '<button class="xr-now" id="xrNow" type="button" style="display:none">回到此刻</button>' +
    '<div class="xr-line xr-h"></div><div class="xr-ticks xr-tx" id="xrTickX"></div><div class="xr-ticks xr-tx low" id="xrTickX2"></div>' +
    '<div class="xr-line xr-v"></div><div class="xr-ticks xr-ty" id="xrTickY"></div><div class="xr-ticks xr-ty right" id="xrTickY2"></div>' +
    '<div class="xr-items-x" id="xrX">' + cross.x.map((p, i) => { const cc = ((KB.v1_cats || {})[p.cat] || {}).color || '#4D9CFF'; return '<button class="xr-it xi ' + (XCLS[p.state] || 'todo') + '" data-ax="x" data-i="' + i + '" type="button" style="--cc:' + cc + '"><b>' + esc(p.short || p.name) + '</b><span>' + esc(p.key || '') + '</span></button>'; }).join('') + '</div>' +
    '<div class="xr-items-y" id="xrY">' + cross.y.map((r, i) => { const nj = cross.y.findIndex(k => k.id === cross.now.y); return '<button class="xr-it yi ' + (i === nj ? 'now ' : (i < nj ? 'past ' : 'future ')) + (r.id === 'noon' ? 'rest' : '') + '" data-ax="y" data-i="' + i + '" type="button"><b>' + esc(r.t) + '</b><span>' + esc(rowShort(r.name)) + '</span></button>'; }).join('') + '</div>' +
    '<div class="xr-cross" id="xrCross" data-st="open"><i class="r1"></i><i class="r2"></i><b id="xrGlyph">●</b></div>' +
    '<div class="xr-cap x" id="xrCapX"></div><div class="xr-cap y" id="xrCapY"></div>' +
    '<div class="xr-state" id="xrState"></div>' +
    '<div class="xr-hint">拖任一条轴 · 点一项直达</div>' +
    '</div>';
  layoutAxis();
}
function layoutAxis() {
  const stage = $('#xrStage'); if (!stage || !cross) return;
  const w = stage.clientWidth || 340, h = stage.clientHeight || 400;
  const cx = w / 2, cy = Math.round(h * 0.47);
  const stepX = Math.min(88, Math.max(70, w / 4.0)), stepY = 60;
  AX.geo = { w: w, h: h, cx: cx, cy: cy, stepX: stepX, stepY: stepY };
  stage.style.setProperty('--cx', cx.toFixed(1) + 'px'); stage.style.setProperty('--cy', cy.toFixed(1) + 'px');
  const nx = axClamp(Math.round(AX.Fx), 0, cross.x.length - 1), ny = axClamp(Math.round(AX.Fy), 0, cross.y.length - 1);
  // 横轴项目沿 cy 左右排开，越靠近中心越淡（中心由读数窗接管）
  $$('#xrX .xi').forEach((el, i) => {
    const d = i - AX.Fx, ad = Math.abs(d);
    el.style.transform = 'translate(-50%,-50%) translate(' + (cx + d * stepX).toFixed(1) + 'px,' + cy + 'px)';
    el.style.opacity = axClamp((ad - 0.42) / 0.48, 0, 1).toFixed(2);
    el.style.pointerEvents = ad < 0.62 ? 'none' : 'auto';
    el.classList.toggle('on', i === nx);
  });
  // 竖轴项目沿 cx 上下排开
  $$('#xrY .yi').forEach((el, j) => {
    const d = j - AX.Fy, ad = Math.abs(d);
    el.style.transform = 'translate(-50%,-50%) translate(' + cx + 'px,' + (cy + d * stepY).toFixed(1) + 'px)';
    el.style.opacity = axClamp((ad - 0.5) / 0.5, 0, 1).toFixed(2);
    el.style.pointerEvents = ad < 0.7 ? 'none' : 'auto';
    el.classList.toggle('on', j === ny);
  });
  // 刻度尺随滑动平移（像卷尺）
  const minorX = stepX / 6, minorY = stepY / 5;
  const tx = ((AX.Fx * stepX) % minorX + minorX) % minorX, ty = ((AX.Fy * stepY) % minorY + minorY) % minorY;
  ['#xrTickX', '#xrTickX2'].forEach(s => { const e = $(s); if (e) { e.style.backgroundSize = minorX.toFixed(2) + 'px 8px'; e.style.backgroundPositionX = (cx - tx).toFixed(2) + 'px'; } });
  ['#xrTickY', '#xrTickY2'].forEach(s => { const e = $(s); if (e) { e.style.backgroundSize = '8px ' + minorY.toFixed(2) + 'px'; e.style.backgroundPositionY = (cy - ty).toFixed(2) + 'px'; } });
  // 读数窗：节点在上、时刻在下
  const p = cross.x[nx], r = cross.y[ny], c = axCellAt(p.key, r.id), st = axStatus(c);
  const capX = $('#xrCapX'), capY = $('#xrCapY');
  if (capX) { capX.style.top = (cy - 72) + 'px'; capX.innerHTML = '<span class="lbl">工序 ' + (nx + 1) + '/' + cross.x.length + '</span><b>' + esc(p.key || '') + ' ' + esc(p.name) + '</b><em>' + esc(p.cat || '') + '</em>'; }
  if (capY) { capY.style.top = (cy + 44) + 'px'; capY.innerHTML = '<span class="lbl">时刻</span><b>' + esc(r.t) + ' · ' + esc(r.name) + '</b><em>' + esc(r.t) + '–' + esc(r.end) + '</em>'; }
  const cr = $('#xrCross'); if (cr) { cr.setAttribute('data-st', st.st); }
  const gl = $('#xrGlyph'); if (gl) gl.textContent = st.glyph;
  const sp = $('#xrState'); if (sp) { sp.style.top = (cy + 78) + 'px'; sp.setAttribute('data-st', st.st); sp.innerHTML = '<i></i>' + esc(st.text); }
  const nw = $('#xrNow'); if (nw) nw.style.display = (p.key === cross.now.x && r.id === cross.now.y) ? 'none' : '';
}
function commitAxisSel() {
  // 拖动时只在跨过最近格时调用；确保 sel / 格卡 / 存储一致
  const nx = axClamp(Math.round(AX.Fx), 0, cross.x.length - 1), ny = axClamp(Math.round(AX.Fy), 0, cross.y.length - 1);
  const xk = cross.x[nx].key, yk = cross.y[ny].id;
  if (sel.x !== xk || sel.y !== yk) { sel = { x: xk, y: yk }; renderCell(); saveS(); }
  const nw = $('#xrNow'); if (nw) nw.style.display = (xk === cross.now.x && yk === cross.now.y) ? 'none' : '';
}
function axisGo(axis, i) {
  const st = $('#xrStage'); if (!st) return;
  if (axis === 'x') AX.Fx = axClamp(i, 0, cross.x.length - 1); else AX.Fy = axClamp(i, 0, cross.y.length - 1);
  st.classList.add('snap'); layoutAxis(); commitAxisSel();
  setTimeout(() => { const s2 = $('#xrStage'); if (s2) s2.classList.remove('snap'); }, 300);
}
function axisStep(axis, dir) { axisGo(axis, Math.round(axis === 'x' ? AX.Fx : AX.Fy) + dir); }
function axisToNow() {
  const xi = axIndex(cross.now.x, cross.x, false), yi = axIndex(cross.now.y, cross.y, true);
  AX.Fx = xi; AX.Fy = yi; const st = $('#xrStage'); if (st) st.classList.add('snap'); layoutAxis(); commitAxisSel();
  setTimeout(() => { const s2 = $('#xrStage'); if (s2) s2.classList.remove('snap'); }, 300);
  toast('回到此刻：' + cross.y[yi].t + ' · ' + cross.x[xi].short);
}
window.addEventListener('resize', () => { if ($('#xrStage')) layoutAxis(); if (cross) renderSky(); });

function deckBar(c) {
  if (!c || !c.code) return '';
  const n = NODE[c.code] || {}; const nt = toolCountOf(c.code); const na = (n.acceptance || []).length;
  if (!nt && !na) return '';
  return '<div class="mini-bar" style="margin-top:9px">' +
    (nt ? '<button class="btn sm" data-act="deck" data-kind="tools">工具卡 · ' + nt + ' 张</button>' : '') +
    (na ? '<button class="btn sm" data-act="deck" data-kind="tests">检测卡 · ' + na + ' 张</button>' : '') +
    '</div>';
}
function renderCell() {
  const p = cross.x.find(p => p.key === sel.x) || cross.x[0];
  const r = cross.y.find(r => r.id === sel.y) || cross.y[0];
  const c = cross.cells.find(c => c.x === p.key && c.y === r.id);
  const el = $('#cellcard');
  if (!c) {
    const why = r.id === 'noon' ? '午休：让班组歇口气，' + r.end + ' 继续。' : (p.state === 'done' ? '这道工序已经完成，这个时间点不用再为它做事。' : '这个时间点不需要为这道工序做什么；滑一滑轴，看看别的交叉格。');
    el.innerHTML = '<div class="cc-main"><div class="cc-kicker">' + esc(r.t) + '–' + esc(r.end) + ' · ' + esc(r.name) + ' × ' + esc(p.name) + '</div><div class="cc-title">这一格没有交叉安排</div><ul class="cc-lines"><li class="none">' + esc(why) + '</li></ul></div>';
    return;
  }
  const rawLines = c.lines || [];
  const lines = rawLines.filter(l => String(l).indexOf('□ ') !== 0 && String(l) !== '□');
  const guide = (c.guide && c.guide.q) ? c.guide : null;
  let body = '';
  if (guide) {
    const cut = (guide.cut || []).filter(Boolean);
    body += '<div class="gc">' +
      '<div class="gc-q"><span class="gc-k"><i>?</i>先问自己</span><p>' + esc(guide.q) + '</p></div>' +
      (guide.act ? '<div class="gc-s"><b>该干的事</b><p>' + esc(guide.act) + '</p></div>' : '') +
      (cut.length ? '<div class="gc-s"><b>知识截取</b><ul>' + cut.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><div class="gc-src">截取自 ' + esc(guide.src || '') + '</div></div>' : '') +
      (guide.ver ? '<div class="gc-s gc-ver"><b>核验口径 · 仅参考</b><p>' + esc(guide.ver) + '</p></div>' : '') +
      '</div>';
    const warns = lines.filter(l => String(l).charAt(0) === '！');
    if (warns.length) body += '<ul class="cc-lines" style="margin-top:6px">' + warns.map(l => '<li class="warn">' + esc(String(l).replace(/^！\s*/, '')) + '</li>').join('') + '</ul>';
  } else {
    let lh = '';
    lines.forEach(l => {
      let t = String(l), cls = '';
      if (t.indexOf('！') === 0) { cls = 'warn'; t = t.replace(/^！\s*/, ''); }
      else if (t.indexOf('· ') === 0) { cls = ''; t = t.slice(2); }
      if (t.indexOf('常见') === 0) cls = 'sub';
      lh += '<li class="' + cls + '">' + esc(t) + '</li>';
    });
    body += '<ul class="cc-lines">' + (lh || '<li class="none">按十字轴安排执行。</li>') + '</ul>';
  }
  const checks = c.checks || [];
  let ch = '';
  if (checks.length) {
    ch += '<div class="checks"><div class="gc-checkh">做完没有？点一下记账（异常会进交接）</div>';
    checks.forEach((ck, i) => {
      ch += '<div class="chk ' + (ck.state === 'abn' ? 'abn' : '') + '"><div class="chk-t">' + esc(ck.text) + '</div><div class="seg">' +
        [['ok', '是'], ['no', '否'], ['abn', '异常']].map(x => '<button data-act="chk" data-i="' + i + '" data-r="' + x[0] + '" class="' + (ck.state === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div></div>';
      if (ck.state === 'abn') {
        if (ck.note) ch += '<div class="note red" style="margin:2px 0 8px">已记异常：' + esc(ck.note) + '</div>';
        else ch += '<div class="note-row"><input data-note="' + i + '" placeholder="一句话异常，便于交接（可不填）" maxlength="60"><button data-act="note" data-i="' + i + '">记下</button></div>';
      }
    });
    ch += '</div>';
  }
  const isCur = c.code && c.code === ST.current;
  el.innerHTML = '<div class="cc-top"><div class="cc-main">' +
    '<div class="cc-kicker">' + esc(r.t) + '–' + esc(r.end) + ' · ' + esc(r.name) + ' × ' + esc(p.name) + '</div>' +
    '<div class="cc-title">' + esc(c.title) + '<span class="cc-tag ' + (c.tier === 2 ? 'main' : 'side') + '">' + (c.tier === 2 ? '主要' : '顺手') + '</span></div>' +
    '</div><div class="mini" id="miniCell">' + millSVG(74, true) + '</div></div>' + body + ch +
    '<div class="cc-actions"><button class="btn soft sm" data-act="askcell">问这条</button>' +
    (isCur ? '<button class="btn pri sm" data-act="complete" id="btnDoneStep">这一步干完了</button>' : '') +
    '</div>' + deckBar(c);
  const map = c.map || { inner: [], sec: -1 };
  lightMill($('#miniCell'), map.inner, map.sec, false);
}
function renderNowStrip() {
  const el = $('#nowStrip'); if (!el || !cross) return;
  const row = cross.y.find(r => r.id === cross.now.y) || {};
  const c = cross.cells.find(k => k.x === cross.now.x && k.y === cross.now.y && k.tier === 2) || cross.cells.find(k => k.x === cross.now.x && k.y === cross.now.y) || currentCell();
  const g = (c && c.guide) || {};
  let qq = g.q ? String(g.q) : '';
  const m = qq.match(/[：:]\s*(.+)$/);
  if (m && /问/.test(qq.slice(0, m.index))) qq = '先问：' + m[1];
  if (!qq) qq = '点开格卡，看这一时段该干什么';
  el.innerHTML = '<span class="ns-k"><i></i>此刻先做</span><span class="ns-t">' + esc(ST.now.slice(11, 16) + ' ' + rowShort(row.name || '')) + '</span><span class="ns-q">' + esc(clipTxt(qq, 26)) + '</span><span class="ns-a">看这条 ›</span>';
}
function goNowCell() {
  if (!cross) return;
  const nx = cross.now.x, ny = cross.now.y;
  const c = cross.cells.find(k => k.x === nx && k.y === ny && k.tier === 2) || cross.cells.find(k => k.y === ny && k.tier === 2) || cross.cells.find(k => k.x === nx && k.tier === 2);
  if (c) { sel = { x: c.x, y: c.y }; renderAxis(); renderCell(); }
  const el = $('#cellcard'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); flashEl(el); }
}
function showHow() {
  closeNav();
  howOpen = true; if (MEM) { MEM.guideSeen = true; saveS(); }
  const h = '<div class="how">' +
    '<div class="how-lead">别急着看完所有东西。这个系统只按三步用：<b>先看此刻 → 不懂再点或问 → 收工交班</b>。第一次进入会按这个顺序把 7 个按钮逐一点亮，跟着点一遍就会了。</div>' +
    '<div class="how-step"><i class="how-n">1</i><div><b>先看“此刻先做”</b><p>最上面那条告诉你现在几点、先问自己什么；往下是格卡：<em>先问 → 该干的事 → 知识截取 → 做完点 是 / 否 / 异常</em>。十字轴只是让你知道“现在在整条施工线的哪一格”。</p><button class="btn sm pri" data-act="howcell" type="button">带我看此刻 →</button></div></div>' +
    '<div class="how-step"><i class="how-n">2</i><div><b>不懂就点四周模块，或直接说</b><p>四周 8 个模块是 8 类知识：工具卡、检测卡、导图、格卡、旋钮、早会、交接、底账。点开是整屏知识视图，先看「我的思考」和「先看重点」，需要再点“展开完整资料”。更省事的是在底部直接说你要什么（如“垫片怎么调”“明天要准备什么”），系统会自己判断、跳过去，把有用的内容排出来。</p><div class="how-btns"><button class="btn sm" data-act="howtools" type="button">打开工具卡看看</button><button class="btn sm" data-act="howask" type="button">直接说一句</button></div></div></div>' +
    '<div class="how-step"><i class="how-n">3</i><div><b>做完记一笔，收工交班</b><p>格卡里点「是 / 否 / 异常」，异常写一句就进未闭环；顶部菜单里的「交接」会自动带出未闭环和明天准备，「早会」一键出宣导稿。</p></div></div>' +
    '<div class="how-tip"><b>只记一句：</b>先看顶部“此刻先做”，做完记账；看不懂就点模块或直接说，不用一次读完。</div>' +
    '<div class="how-foot"><button class="btn sm" data-act="howtour" type="button">看一遍按钮引导</button><button class="btn sm" data-act="howclose" type="button">知道了，开始用</button></div></div>';
  openSheet('怎么用 · 三步上手', '先看此刻 → 不懂再点或说 → 收工交班', h);
}

/* ================= 首次点亮引导：按理想使用顺序逐个点亮按钮（仅项目首次进入） ================= */
const TOUR_STEPS = [
  { sel: '#nowStrip', tag: '先看此刻', title: '先点亮「此刻先做」', text: '现在几点、这一时段先问自己什么，都在这条里。点它会直接跳到下面那张格卡。', pad: 8 },
  { sel: '#xrStage', tag: '十字轴', title: '十字轴：两条轴都能滑', text: '横轴是 30 道工序，竖轴是今天的时刻。左手拖横轴换工序，右手拖竖轴换时刻，交叉的那一格就是现在该管的。', pad: 6 },
  { sel: '#knobs', tag: '现场旋钮', title: '现场旋钮：实际和示例不一样就拨它', text: '风、温度、雨雾、人数、登高证……拨到现场真实值，下面的留意项会立刻跟着变。', pad: 8 },
  { sel: '.nebula[data-neb="tools"]', tag: '工具卡 · 检测卡', title: '点「具 / 检」看工具和验收', text: '点这里整屏展开：先看我的思考和重点，再看配图、规格、验收表，不用一次读完全部。', pad: 14 },
  { sel: '#cellcard', tag: '格卡记账', title: '格卡：先问 → 该干的事 → 记一笔', text: '这一格该问自己什么、该干什么、截取哪段知识都在这。做完点「是 / 否 / 异常」，异常会进交接。', pad: 8 },
  { sel: '#askForm', tag: '直接说', title: '不想找按钮：直接说你要什么', text: '比如“垫片怎么调”“明天要准备什么”。你说一句，系统自己判断你要什么、自动跳过去，把对你有用的内容排出来。', pad: 8 },
  { sel: '#btnNav', tag: '菜单', title: '早会、交接、底账都在这里', text: '收工前点这里：早会脚本、交接棒、项目底账，还有“怎么用”和“改项目”。', pad: 10 }
];
const TOUR = { on: false, i: 0, sus: 0, adv: null };
function tourLayer(show) {
  const t = $('#tour'); if (!t) return;
  t.classList.toggle('on', !!show);
  t.setAttribute('aria-hidden', show ? 'false' : 'true');
}
function tourLit(sel) {
  $$('.tour-lit').forEach(e => { if (!sel || !e.matches(sel)) e.classList.remove('tour-lit'); });
  const el = sel ? $(sel) : null; if (el) el.classList.add('tour-lit'); return el;
}
function tourPlace() {
  if (!TOUR.on) return;
  const st = TOUR_STEPS[TOUR.i]; if (!st) return;
  const el = $(st.sel), ring = $('#tourRing'), tip = $('#tourTip');
  if (!el || !ring || !tip) return;
  const r = el.getBoundingClientRect(), pad = st.pad != null ? st.pad : 8;
  const vw = window.innerWidth || 390, vh = window.innerHeight || 800;
  const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
  const w = Math.max(24, Math.min(vw - 8, r.width + pad * 2)), h = Math.max(24, Math.min(vh - 8, r.height + pad * 2));
  ring.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
  ring.style.width = w.toFixed(1) + 'px'; ring.style.height = h.toFixed(1) + 'px';
  const tw = tip.offsetWidth || Math.min(340, vw - 24), th = tip.offsetHeight || 140;
  let ty = r.bottom + pad + 12;
  if (ty + th > vh - 10) ty = r.top - pad - th - 12;
  if (ty < 10) ty = Math.min(Math.max(10, vh - th - 10), r.bottom + pad + 8);
  const tx = Math.max(12, Math.min(vw - tw - 12, r.left + r.width / 2 - tw / 2));
  tip.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + Math.max(8, ty).toFixed(1) + 'px)';
}
let tourRaf = 0;
function tourPlaceSoon() {
  if (tourRaf) return;
  tourRaf = requestAnimationFrame(() => { tourRaf = 0; if (TOUR.on && !TOUR.sus) tourPlace(); });
}
function tourShow(i) {
  if (!TOUR.on) return;
  TOUR.i = i; const st = TOUR_STEPS[i]; if (!st) { tourEnd(); return; }
  const el = tourLit(st.sel);
  const tip = $('#tourTip');
  if (tip) {
    tip.innerHTML = '<div class="tt-h"><span class="tt-k">第 ' + (i + 1) + ' / ' + TOUR_STEPS.length + ' 步</span><span class="tt-s">' + esc(st.tag) + '</span></div>' +
      '<div class="tt-t">' + esc(st.title) + '</div><div class="tt-d">' + esc(st.text) + '</div>' +
      '<div class="tt-b"><button class="tt-skip" data-tour="skip" type="button">跳过引导</button><button class="tt-next" data-tour="next" type="button">' + (i === TOUR_STEPS.length - 1 ? '开始用' : '下一步 ›') + '</button></div>';
  }
  if (TOUR.sus > 0) { tourLayer(false); return; }
  tourLayer(true);
  if (el && el.scrollIntoView) { try { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); } catch (e) {} }
  tourPlace();
  setTimeout(tourPlaceSoon, 340); setTimeout(tourPlaceSoon, 720);
}
function startTour(force) {
  if (!MEM) return;
  if (!force && MEM.tourSeen) return;
  const t = $('#tour'); if (!t) return;
  MEM.tourSeen = true; saveS();
  TOUR.on = true; TOUR.sus = 0; TOUR.i = 0;
  if (TOUR.adv) { clearTimeout(TOUR.adv); TOUR.adv = null; }
  tourShow(0);
}
function tourNext() {
  if (!TOUR.on) return;
  if (TOUR.i >= TOUR_STEPS.length - 1) { tourEnd(); return; }
  tourShow(TOUR.i + 1);
}
function tourEnd() {
  TOUR.on = false; TOUR.sus = 0;
  if (TOUR.adv) { clearTimeout(TOUR.adv); TOUR.adv = null; }
  tourLit(null); tourLayer(false);
}
function tourBlocked() {
  if (document.body && document.body.classList.contains('sheet-open')) return true;
  const ap = $('#askpage'), f = $('#focus'), ob = $('#onboard');
  if (ap && ap.classList.contains('open')) return true;
  if (f && f.classList.contains('open')) return true;
  if (ob && ob.classList.contains('show')) return true;
  return false;
}
function tourSuspend() { if (!TOUR.on) return; TOUR.sus = 1; tourLayer(false); }
function tourResume() { if (!TOUR.on) return; if (tourBlocked()) { TOUR.sus = 1; tourLayer(false); return; } TOUR.sus = 0; tourShow(TOUR.i); }
$('#tourTip').addEventListener('click', e => {
  const b = e.target.closest('[data-tour]'); if (!b) return;
  e.stopPropagation();
  if (b.dataset.tour === 'skip') tourEnd(); else tourNext();
});
document.addEventListener('click', e => {
  if (!TOUR.on || TOUR.sus > 0) return;
  const st = TOUR_STEPS[TOUR.i]; if (!st || !e.target || !e.target.closest) return;
  if (e.target.closest('#tourTip')) return;
  if (!e.target.closest(st.sel)) return;
  if (e.target.closest('input,textarea,select')) return; // 正在输入就不催着跳下一步
  // 用户照着点亮亲手点了目标按钮：这一拍算学会，自动点亮下一个
  if (TOUR.adv) return;
  TOUR.adv = setTimeout(() => { TOUR.adv = null; if (TOUR.on) tourNext(); }, 620);
}, true);
window.addEventListener('scroll', tourPlaceSoon, { passive: true });
window.addEventListener('resize', tourPlaceSoon);
function renderHints() {
  const curName = (NODE[ST.current] && NODE[ST.current].name) || '这一步';
  const qs = [curName + '要注意什么', '垫片怎么调', '早会说什么', '明天要准备什么'];
  $('#hints').innerHTML = qs.map(q => '<button data-q="' + esc(q) + '">' + esc(q) + '</button>').join('');
}
function syncBookDot() { const bad = (MEM.outOfFrame || []).length > 0; const b = $('#btnBook'); if (b) b.classList.toggle('hasdot', bad); const n = $('#navDot'); if (n) n.classList.toggle('on', bad || openCount() > 0); }

/* ================= 十字双滑轴交互：拖动 / 点选 / 箭头 / 回到此刻 ================= */
$('#axis3d').addEventListener('pointerdown', e => {
  const st = $('#xrStage'); if (!st) return;
  if (e.target.closest('.xr-now,.xr-step,.xr-it')) return;
  axDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, fx: AX.Fx, fy: AX.Fy, axis: '' };
  try { st.setPointerCapture(e.pointerId); } catch (err) {}
  st.classList.add('grab');
});
document.addEventListener('pointermove', e => {
  if (!axDrag || e.pointerId !== axDrag.id) return;
  const g = AX.geo; if (!g) return;
  const dx = e.clientX - axDrag.sx, dy = e.clientY - axDrag.sy;
  if (!axDrag.axis) { if (Math.abs(dx) <= 7 && Math.abs(dy) <= 7) return; axDrag.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'; }
  if (axDrag.axis === 'x') AX.Fx = axClamp(axDrag.fx - dx / g.stepX, 0, cross.x.length - 1);
  else AX.Fy = axClamp(axDrag.fy - dy / g.stepY, 0, cross.y.length - 1);
  layoutAxis(); commitAxisSel();
});
function axPointerEnd(e) {
  if (!axDrag || (e && e.pointerId !== axDrag.id)) return;
  const moved = !!axDrag.axis; axDrag = null;
  const st = $('#xrStage'); if (st) st.classList.remove('grab');
  if (!moved) return;
  AX.Fx = axClamp(Math.round(AX.Fx), 0, cross.x.length - 1); AX.Fy = axClamp(Math.round(AX.Fy), 0, cross.y.length - 1);
  if (st) st.classList.add('snap'); layoutAxis(); commitAxisSel();
  setTimeout(() => { const s2 = $('#xrStage'); if (s2) s2.classList.remove('snap'); }, 320);
}
document.addEventListener('pointerup', axPointerEnd);
document.addEventListener('pointercancel', axPointerEnd);
$('#axis3d').addEventListener('click', e => {
  if (e.target.closest('#xrNow')) { axisToNow(); return; }
  const stp = e.target.closest('[data-step]');
  if (stp) { const a = stp.dataset.step; axisStep(a.charAt(0), a.charAt(1) === '+' ? 1 : -1); return; }
  const it = e.target.closest('.xr-it');
  if (it) { if (it.dataset.ax === 'x') axisGo('x', +it.dataset.i); else axisGo('y', +it.dataset.i); }
});
$('#axis3d').addEventListener('wheel', e => {
  const g = AX.geo; if (!g) return;
  const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0, dy = dx ? 0 : e.deltaY;
  if (!dx && !dy) return;
  e.preventDefault();
  if (dx) AX.Fx = axClamp(AX.Fx + (dx > 0 ? 0.35 : -0.35), 0, cross.x.length - 1);
  else AX.Fy = axClamp(AX.Fy + (dy > 0 ? 0.3 : -0.3), 0, cross.y.length - 1);
  const st = $('#xrStage'); if (st) st.classList.add('snap'); layoutAxis(); commitAxisSel();
}, { passive: false });
$('#cellcard').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const p = cross.x.find(p => p.key === sel.x) || cross.x[0];
  const r = cross.y.find(r => r.id === sel.y) || cross.y[0];
  const c = cross.cells.find(c => c.x === p.key && c.y === r.id); if (!c) return;
  const act = b.dataset.act;
  if (act === 'chk') {
    const res = run({ op: 'respond', code: c.code, row: c.y, item: b.dataset.i, result: b.dataset.r, note: '' });
    ST = res.state; saveS(); refresh();
    if (b.dataset.r === 'abn') toast('记成异常：已写入未闭环，交接棒会带上');
    else toast(b.dataset.r === 'ok' ? '已确认' : '记成还没确认');
  } else if (act === 'note') {
    const i = b.dataset.i; const inp = $('#cellcard input[data-note="' + i + '"]'); const note = inp ? inp.value.trim() : '';
    const res = run({ op: 'respond', code: c.code, row: c.y, item: i, result: 'abn', note });
    ST = res.state; saveS(); refresh(); toast('异常已记下，交接时会带上');
  } else if (act === 'complete') {
    if (Date.now() - doneArm > 2600) { doneArm = Date.now(); b.textContent = '再点一次：确认完成'; setTimeout(() => { const x = $('#btnDoneStep'); if (x) x.textContent = '这一步干完了'; }, 2700); return; }
    doComplete();
  } else if (act === 'deck') {
    showDeck(b.dataset.kind, c.code, c.title);
  } else if (act === 'askcell') {
    const name = (NODE[c.code] || {}).name || c.title;
    let q = name + '要注意什么';
    if (c.y === 'prep') q = '明天要准备什么';
    else if (c.y === 'verify') q = name + '怎么验';
    ask(q);
  }
});
$('#cellcard').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('input[data-note]')) { const i = e.target.dataset.note; const btn = $('#cellcard [data-act="note"][data-i="' + i + '"]'); if (btn) btn.click(); }
});
function doComplete() {
  const res = run({ op: 'complete' });
  ST = res.state; saveS(); sel = { x: null, y: null }; refresh();
  toast((res.say || ['已推进'])[0]);
  const m = $('#btnDoneStep'); if (m) m.textContent = '这一步干完了';
}

/* ================= 回答页 ================= */
const HINT_MIND = {
  prep: ['一线主管辅助系统', '05 辅助工具：七项', '物料供应与准备 · 关键节点'],
  script: ['一线主管辅助系统', '02 早会宣导', '四个宣导主题', '九要素逐项确认'],
  handover: ['一线主管辅助系统', '06 统计与复盘', '统计达成 · 明日安排'],
  today: ['一线主管辅助系统', '01 目标与计划', '锚定日计划 · 层层保证']
};
function cleanMind(t) { return String(t || '').replace(/^0\d\s*/, ''); }
function openAskPage(q, sub) {
  askSeq++;
  $('#askQ').textContent = '“' + q + '”';
  $('#askSub').textContent = sub || '';
  const ap = $('#askpage'); ap.classList.add('open'); ap.setAttribute('aria-hidden', 'false');
  $('#askBody').scrollTop = 0;
  $('#askBody').innerHTML = '';
  tourSuspend();
}
function closeAsk() { askSeq++; document.getElementById('askpage').classList.remove('open'); document.getElementById('askpage').setAttribute('aria-hidden', 'true'); clearTimers(); stopSpeech(); if (cross) renderSky(); tourResume(); }
function clearTimers() { timers.forEach(clearTimeout); timers = []; const mm = $('#millMain'); if (mm && mm._timers) { mm._timers.forEach(clearTimeout); mm._timers = []; } }
function stageThinkingHTML(text) {
  return '<div class="stage thinking"><div class="thinking-box"><span class="thinking-dots"><i></i><i></i><i></i></span><b>' + esc(text) + '</b></div></div>';
}
function card(no, title, body, cls, extra, tag) {
  return '<section class="ans-card ' + (cls || '') + '"' + (tag ? ' data-tag="' + esc(tag) + '"' : '') + '><div class="ac-h"><span class="ac-no">' + esc(no) + '</span><span class="ac-t">' + esc(title) + '</span>' + (extra || '') + '</div><div class="ac-b">' + body + '</div></section>';
}
function stepsHTML(c, focus) {
  const steps = c.steps || [];
  if (!steps.length) return '<p class="muted">这道工序还没拆到步骤级，先按指导书原文执行；验收口径见下一张卡。</p>';
  let h = '';
  steps.forEach((s, i) => {
    const adj = String(s.adjust || '').trim(); const hasAdj = adj && adj !== '—' && adj !== '无' && adj !== '无。';
    const v = s.verify || {}; const hasV = v.std && v.std !== '—';
    h += '<div class="step"><div class="st-n">' + (i + 1) + '</div><div class="st-b"><div class="st-name">' + esc(s.name) + '</div><div class="st-how">' + esc(s.how || '') + '</div>';
    if (hasAdj) h += '<div class="st-adj ' + (focus === 'adjust' ? 'hl' : '') + '"><b>调</b><div>' + esc(adj) + '</div></div>';
    if (hasV) h += '<div class="st-ver ' + (focus === 'verify' ? 'hl' : '') + '"><b>核</b><div>' + esc(v.std) + (v.inst ? ' · ' + esc(v.inst) : '') + '</div></div>';
    h += '</div></div>';
  });
  return h;
}
function prepHTML(say) {
  let out = '';
  (say || []).forEach(line => {
    const t = String(line);
    if (t.indexOf('明天｜') === 0) { out += '<div class="grp-h">' + esc(t.replace(/^明天｜/, '明天 · ')) + '</div>'; return; }
    const m = t.match(/^\s*(备料|确认|留意|人员|养护)｜(.*)$/);
    if (m) { const k = { '备料': '', '确认': 'confirm', '留意': 'warn', '人员': '', '养护': 'green' }[m[1]]; out += '<div class="prep ' + k + '"><span class="pt">' + m[1] + '</span><span>' + esc(m[2]) + '</span></div>'; }
    else out += '<div class="prep"><span>' + esc(t.trim()) + '</span></div>';
  });
  return out || '<p class="muted">明天没有需要特别准备的内容。</p>';
}
function scriptCardsHTML(parts, withBar) {
  const tgt = translateTarget();
  let bar = '';
  if (withBar) bar = '<div class="actbar"><button class="btn dark sm" data-act="speak">朗读</button><button class="btn sm" data-act="stop">停</button>' + ((tgt && MEM.brain.mode === 'api') ? '<button class="btn soft sm" data-act="translate">译成' + esc(tgt.name) + '</button>' : '') + '<button class="btn sm" data-act="copy" data-kind="script">复制</button></div>';
  return bar + '<div class="script">' + parts.map(p => '<h4>' + esc(p.title) + '</h4><ul>' + (p.lines || []).map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>').join('') + '</div>';
}
function adjOf(s) { const a = String((s && s.adjust) || '').trim(); return (a && a !== '—' && a !== '-' && a !== '无' && a !== '无。') ? a : ''; }
function buildChoices(a) {
  if (a.outOfFrame) {
    const tiles = (a.nearest || []).map(n => ({ key: 'ask', label: n + ' · 要注意什么', sub: '点一下，直接去这张工序里找', ghost: true, q: n + '要注意什么' }));
    if (!tiles.length) {
      const cn = NODE[ST.current] ? NODE[ST.current].name : '';
      if (cn) tiles.push({ key: 'ask', label: '先问：' + cn + '要注意什么', sub: '回到今天手上这道工序', ghost: true, q: cn + '要注意什么' });
      tiles.push({ key: 'ask', label: '先问：今天干什么', sub: '回到今天的时间节点', ghost: true, q: '今天干什么' });
    }
    return {
      kind: 'oof', prompt: '这件事不在知识包里。要不要换个相近的问法？',
      tiles: tiles,
      foot: '不想换问法就先关掉；这一问已记进待补清单，不会瞎编。'
    };
  }
  if (a.script) {
    const p = a.script.parts || [];
    const cnt = i => (p[i] && p[i].lines ? p[i].lines.length : 0);
    return { kind: 'script', prompt: '早会时间有限，先讲哪一块？', tiles: [
      { key: 'all', label: '整段通读（六段全稿）', sub: '昨日回顾 · 今日任务 · 天气安全 · 质量 · 物料 · 明日预告', pri: true },
      { key: 'task', label: '只讲今日任务与分工', sub: cnt(1) + ' 条 · 今天干什么、谁去干' },
      { key: 'risk', label: '只讲天气与安全', sub: '今日天况 + 风险与防护' },
      { key: 'rest', label: '质量、物料与明日预告', sub: '交底时顺带带过' }
    ] };
  }
  if (a.handover) {
    const ls = a.handover.lines || [];
    const exN = ls.filter(l => l.indexOf('未闭环') === 0).length;
    const hasPre = ls.some(l => l.indexOf('未闭环') !== 0 && l.indexOf('进行中') !== 0);
    const tiles = [{ key: 'all', label: '按口述顺序念全段', sub: '进行中 → 未闭环异常 → 明日准备', pri: true }];
    if (exN) tiles.push({ key: 'ex', label: '只交代未闭环异常', sub: exN + ' 条 · 处置进度要说清' });
    if (hasPre) tiles.push({ key: 'pre', label: '只交代明天准备', sub: '下一班今晚就要知道的事' });
    return { kind: 'handover', prompt: '交接时间紧，先交代哪一块？', tiles: tiles };
  }
  if (a.today) {
    const tc = a.today;
    return { kind: 'today', prompt: '今天的信息，先看哪一块？', tiles: [
      { key: 'all', label: '今天全部安排', sub: '要盯的事 + 时间节点', pri: true },
      { key: 'time', label: '只看今天的时间节点', sub: (tc.schedule || []).length + ' 个时间点，几点干什么' },
      { key: 'say', label: '只看要盯的事', sub: '前置条件、天气、持证提醒' }
    ] };
  }
  if (a.tomorrow) {
    const ls = a.tomorrow.say || [];
    const ord = ls.filter(l => l.indexOf('备料') >= 0 || l.indexOf('订货') >= 0);
    const tiles = [{ key: 'all', label: '明天全部准备', sub: '备料 · 确认 · 留意 · 养护', pri: true }];
    if (ord.length) tiles.push({ key: 'order', label: '只看要提前备料 / 订货的', sub: ord.length + ' 条 · 今天就要下单或去催' });
    return { kind: 'prep', prompt: '明天的事，先捋哪一块？', tiles: tiles };
  }
  const ch = a.chain || {}, n = ch.node || {}, steps = ch.steps || [], tests = ch.acceptance || [], risks = n.risks || [];
  const canAdj = steps.some(s => adjOf(s));
  const focus = a.focus || 'how';
  const tiles = [];
  const T = (k, label, sub) => tiles.push({ key: k, label: label, sub: sub });
  const tHow = () => T('how', '照着干，一步步怎么做', (steps.length ? steps.length + ' 步做法' : '做法') + ' + 指导书原文');
  const tAdj = () => { if (canAdj) T('adjust', '哪里偏了，怎么调', '调法 + 复测基准 + 常踩的坑'); };
  const tVer = () => T('verify', '干完了，怎么验', (tests.length ? tests.length + ' 张验收表' : '验收口径') + ' · 数值仅参考');
  const tRisk = () => T('risk', '安不安全，要注意什么', (risks.length ? risks.length + ' 条风险' : '安全提醒') + ' · 防护 · 天气与持证');
  if (focus === 'risk') { tRisk(); tHow(); tAdj(); tVer(); }
  else if (focus === 'adjust') { tAdj(); tHow(); tVer(); tRisk(); }
  else if (focus === 'verify') { tVer(); tHow(); tAdj(); tRisk(); }
  else { tHow(); tAdj(); tVer(); tRisk(); }
  tiles.forEach(t => { if (t.key === focus || (focus === 'why' && t.key === 'how')) t.pri = true; });
  T('all', '都想看，全部展开', '链条 · 原文 · 步骤 · 验收 · 坑 · 人机料');
  return { kind: 'node', prompt: '先别急着看一堆字——你现在是哪种情况？', tiles: tiles };
}
function composeAnswer(a, pick) {
  const focus = a.focus || 'how';
  if (a.outOfFrame) return { mind: [], inner: [], sec: -1, stageName: '框架外', stageMap: '', cards: '', n: 0 };
  if (a.script) {
    let parts = a.script.parts || [];
    if (pick === 'task') parts = parts.slice(1, 2);
    else if (pick === 'risk') parts = parts.slice(2, 3);
    else if (pick === 'rest') parts = parts.slice(3);
    const sn = parts.map(p => p.title.replace(/^[一二三四五六]、/, '')).join(' / ');
    return { mind: HINT_MIND.script, inner: ['s2'], sec: 2, stageName: pick === 'all' ? '今日早会宣导 · 六段全稿' : '今日早会宣导 · ' + sn, stageMap: '磨盘落点：<b>早会宣导 · 四主题九要素</b>', cards: '<div class="ans-card accent-violet in" style="opacity:1;transform:none">' + scriptCardsHTML(parts, true) + '</div>', n: parts.length };
  }
  if (a.handover) {
    let ls = a.handover.lines || [];
    if (pick === 'ex') ls = ls.filter(l => l.indexOf('未闭环') === 0);
    else if (pick === 'pre') ls = ls.filter(l => l.indexOf('未闭环') !== 0 && l.indexOf('进行中') !== 0);
    return { mind: HINT_MIND.handover, inner: ['s6', 's8'], sec: 4, stageName: '交接棒', stageMap: '磨盘落点：<b>统计达成 · 明日安排</b>', cards: '<div class="actbar"><button class="btn dark sm" data-act="copy" data-kind="handover">复制交接内容</button></div>' + card('交', '给下一班的话', '<ul class="bl">' + (ls.map(l => '<li>' + esc(l) + '</li>').join('') || '<li>这一块今天没有要交代的。</li>') + '</ul>', 'accent-green'), n: ls.length || 1 };
  }
  if (a.today) {
    const tc = a.today; let cs = '';
    if (pick !== 'time') cs += card('今', '今天要盯的', '<ul class="bl">' + ((tc.say || []).map(l => '<li>' + esc(l) + '</li>').join('') || '<li>今天无排定工序。</li>') + '</ul>', 'accent');
    if (pick !== 'say') { let sch = ''; (tc.schedule || []).forEach(s => { sch += '<div class="sched"><b>' + esc(s.time) + '</b><div><span style="font-weight:700">' + esc(s.name) + '</span><div class="muted">' + esc(s.detail) + '</div></div></div>'; }); cs += card('时', '今天的时间节点', sch, ''); }
    return { mind: HINT_MIND.today, inner: ['s1'], sec: 1, stageName: '今天的安排', stageMap: '磨盘落点：<b>锚定日计划 · 层层保证</b>', cards: cs, n: pick === 'all' ? 2 : 1 };
  }
  if (a.tomorrow) {
    let say = a.tomorrow.say || [];
    if (pick === 'order') say = say.filter(l => l.indexOf('备料') >= 0 || l.indexOf('订货') >= 0);
    return { mind: HINT_MIND.prep, inner: ['s7', 's1'], sec: 5, stageName: '明天要准备的', stageMap: '磨盘落点：<b>物料供应与准备 · 关键节点</b>', cards: card('明', pick === 'order' ? '今天就要下单 / 去催的' : '明天要准备的', prepHTML(say), 'accent'), n: say.length || 1 };
  }
  const ch = a.chain, n = ch.node || {}, steps = ch.steps || [];
  const mind = ch.mindPath || [], stageName = (n.code || '') + ' · ' + (n.name || '');
  const stageMap = a.map && a.map.label ? '磨盘落点：<b>' + esc(a.map.label) + '</b>' : '';
  const eff = pick === 'all' ? focus : pick;
  const stepFocus = (eff === 'adjust' || eff === 'verify') ? eff : '';
  const cards = [];
  if (eff === 'risk') {
    const risks = n.risks || [], ppe = (ch.safety && ch.safety.ppe) || [], cl = n.climate || [], pre = (n.preconditions || []).filter(p => p.status !== 'ok');
    let rb = '';
    if (risks.length) rb += '<ul class="bl warn">' + risks.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>';
    if (ppe.length) rb += '<div class="muted" style="margin-top:6px"><b style="color:#33465A">防护：</b>' + esc(ppe.join('；')) + '</div>';
    cl.forEach(h => { rb += '<div class="note">' + (h.action === 'caution' ? '留意' : '提示') + '：' + esc(h.text) + '（今日 ' + esc(h.current) + '）' + (h.hint ? '<br>' + esc(h.hint) : '') + '</div>'; });
    if (pre.length) rb += '<div class="muted" style="margin-top:6px"><b style="color:#33465A">前置提醒：</b>' + pre.map(p => esc(p.reason || p.text)).join('；') + '</div>';
    if (!rb) rb = '<p class="muted">这道工序暂无额外风险记录，按常规 PPE 与交底执行。</p>';
    cards.push({ no: '安', title: '先看安全与风险 · ' + (n.name || ''), body: rb, cls: 'accent-red', tag: 'risk' });
  }
  const flow = '<div class="flow">' + (ch.prev ? '<b>' + esc(ch.prev) + '</b><i>→</i>' : '') + '<b class="hi">' + esc(n.name || '') + '</b>' + (ch.next ? '<i>→</i><b>' + esc(ch.next) + '</b>' : '') + '</div>' + (n.focus ? '<div class="quote"><b>队长第一问：</b>' + esc(n.focus) + '</div>' : '');
  cards.push({ title: '在链条里的哪一环', body: flow, cls: 'accent', tag: 'chain' });
  const g = ch.guide || {};
  const gh = '<p style="font-weight:800;margin-bottom:4px">' + esc(g.title || '作业指导书') + '</p><ul class="bl">' + ((g.bullets || []).map(b => '<li>' + esc(b) + '</li>').join('') || '<li>这道工序的指导书原文还在整理。</li>') + '</ul>' + (g.crucial ? '<div class="note">' + esc(g.crucial) + '</div>' : '');
  cards.push({ title: '作业指导书原文', body: gh, cls: '', tag: 'guide' });
  const f3 = (eff === 'adjust' || eff === 'verify' || eff === 'how' || eff === 'why') ? eff : '';
  cards.push({ title: eff === 'adjust' ? '怎么调 · 一步步来' : '怎么做 · 一步步来', body: stepsHTML(ch, stepFocus), cls: (f3 === 'adjust' || f3 === 'verify') ? 'accent' : '', tag: 'steps' });
  let ah = '';
  (ch.acceptance || []).forEach(t => { ah += '<div class="acc"><div class="acc-t">' + esc(t.table) + '</div><ul class="bl">' + ((t.std || []).map(s => '<li>' + esc(s) + '</li>').join('')) + '</ul>' + (t.inst ? '<div class="inst">仪器：' + esc(t.inst) + '</div>' : '') + '</div>'; });
  (ch.gbRefs || []).forEach(r => { ah += '<div class="ref"><span class="tag ' + (r.confidence === 'verified' ? 'ok' : 'cf') + '">' + esc(r.std) + '</span>' + esc(r.text) + '<div class="muted" style="margin-top:2px">来源：' + (r.confidence === 'verified' ? '已核对原文' : '网络转述，待核原文') + ' · 仅作参考</div>' + (r.conflict ? '<div class="note">' + esc(r.conflict) + '</div>' : '') + '</div>'; });
  if (!ah) ah = '<p class="muted">' + esc(ch.acceptanceNote || '这道工序暂无验收口径表。') + '</p>';
  else if (ch.acceptanceNote) ah += '<p class="muted" style="margin-top:6px">' + esc(ch.acceptanceNote) + '</p>';
  ah += '<div class="note">数值来自指导书与国标，默认只作参考与考虑项；以现场实测、项目合同和你的判断为准。</div>';
  cards.push({ title: '怎么验 · 数值为参考', body: ah, cls: eff === 'verify' ? 'accent-green' : '', tag: 'accept' });
  if ((ch.issues || []).length) cards.push({ title: '现场常踩的坑', body: (ch.issues || []).map(it => '<div class="issue"><span class="sign">' + esc(it.sign) + '</span><span class="arrow">→</span><span>' + esc(it.fix) + '</span></div>').join(''), cls: '', tag: 'issues' });
  let ph = '';
  const crews = n.crew || [], tools = n.tools || [], mats = n.materials || [], risks = n.risks || [], sites = ch.site || [];
  if (crews.length) ph += '<div class="kv"><b>人员</b><div>' + crews.map(esc).join('；') + '</div></div>';
  if (tools.length) ph += '<div class="kv"><b>机具</b><div>' + tools.map(esc).join('、') + '</div></div>';
  if (mats.length) ph += '<div class="kv"><b>物料</b><div>' + mats.map(m => esc((m.name || '') + ' ' + (m.qty || '') + (m.lead ? '（提前 ' + m.lead + ' 天订货）' : ''))).join('；') + '</div></div>';
  if (risks.length) ph += '<div class="kv"><b>风险</b><div>' + risks.map(esc).join('；') + '</div></div>';
  if (sites.length) ph += '<div class="kv"><b>场地</b><div>' + sites.map(esc).join('；') + '</div></div>';
  cards.push({ title: '相关的人、机具、物料与防护', body: ph || '<p class="muted">这道工序的人机料信息还在补。</p>', cls: '', tag: 'people' });
  const MAP = { how: ['chain', 'guide', 'steps', 'people'], adjust: ['steps', 'issues', 'people'], verify: ['accept', 'people', 'issues'], risk: ['risk', 'people'], all: null };
  let use = cards;
  if (pick !== 'all') { const tags = MAP[pick] || MAP.how; use = cards.filter(c => tags.indexOf(c.tag) >= 0); }
  let k = 0, html = '';
  use.forEach(c => { if (c.no) html += card(c.no, c.title, c.body, c.cls, '', c.tag); else { k++; html += card(pad(k), c.title, c.body, c.cls, '', c.tag); } });
  // 我判断对你有用：按看内容的顺序排好，点一下直达（卡内锚点 / 工具卡检测卡 3 级详情 / 十字轴这一列）
  const SHORT = { chain: '在链条哪一环', guide: '指导书原文', steps: eff === 'adjust' ? '怎么调' : '怎么做', accept: '怎么验', risk: '风险', issues: '常踩的坑', people: '人机料' };
  const rel = use.map(c => ({ k: 'card', tag: c.tag, label: SHORT[c.tag] || c.title }));
  let cd = { tools: [], tests: [] };
  try { cd = run({ op: 'cards', code: n.code }); } catch (e) {}
  if ((cd.tools || []).length) rel.push({ k: 'tools', label: '工具卡 ' + cd.tools.length + ' 张', sub: '配图 · 规格' });
  if ((cd.tests || []).length) rel.push({ k: 'tests', label: '检测卡 ' + cd.tests.length + ' 张', sub: '验收口径（参考）' });
  rel.push({ k: 'axis', label: '十字轴这一列', sub: '回主屏看' });
  return { mind: mind, inner: (a.map && a.map.inner) || [], sec: (a.map && a.map.sec != null) ? a.map.sec : -1, stageName: stageName, stageMap: stageMap, cards: html, n: use.length, rel: rel };
}
function thinkSteps(a, pick, label, built, auto) {
  const qEl = $('#askQ'); const q = clipTxt(String(qEl ? qEl.textContent : '').replace(/^[“”"']+|[“”"']+$/g, ''), 18);
  const tail = auto ? '不对就点“换个情况再看”重选' : '随时可以“换个情况再看”';
  if (a.script) return ['听懂你要的是：早会宣导稿（不是现场做法）', '取今天的数据：当前工序、天气、未闭环异常、明日准备', auto ? ('你直接说了要早会稿 → 直接排出 ' + (built.n || 1) + ' 段，先讲任务、天气与安全') : ('你选「' + label + '」→ 只展开 ' + (built.n || 1) + ' 段，其余先收起'), '落点：磨盘「早会宣导」；' + tail];
  if (a.handover) return ['听懂你要的是：给下一班的交接棒', '按 进行中 → 未闭环异常 → 明日准备 的顺序取数', auto ? ('直接排好 ' + (built.n || 1) + ' 条，按口述顺序念') : ('你选「' + label + '」→ 只念对应的 ' + (built.n || 1) + ' 条'), '落点：磨盘「复检统计 · 明日安排」'];
  if (a.today) return ['听懂你要的是：今天怎么安排', '把“要盯的事”和 8 个时间节点分开取数', auto ? '直接排好：先看要盯的，再看时间节点' : ('你选「' + label + '」→ 只展开这一块'), '落点：磨盘「锚定日计划」'];
  if (a.tomorrow) return ['听懂你要的是：明天要提前准备什么', '从当前工序的物料、前置条件、持证与养护里取数', auto ? ('直接排好 ' + (built.n || 1) + ' 组准备项，先看今天就要下单/去催的') : ('你选「' + label + '」→ 只留对应的 ' + (built.n || 1) + ' 条准备项'), '落点：磨盘「物料准备 · 锚定明日」'];
  const n = (a.chain && a.chain.node) || {};
  const focusName = ({ how: '怎么做', adjust: '怎么调', verify: '怎么验', risk: '安全风险', why: '为什么', all: '全部展开' })[a.focus || 'how'] || '怎么做';
  return [
    '听懂你在问：「' + q + '」→ 归到“' + focusName + '”',
    '在 30 道工序里定位到 ' + (n.code || '') + ' ' + (n.name || ''),
    auto ? ('你直接说了要什么，不再让你点选：直接展开 ' + (built.n || 1) + ' 张相关卡，其余先收起') : ('先不铺全文：你选「' + label + '」→ 只展开 ' + (built.n || 1) + ' 张相关卡，其余先收起'),
    '落点：' + ((a.map && a.map.label) ? '磨盘「' + a.map.label + '」' : '磨盘对应扇区') + (auto ? '；十字轴已自动滑过去，' + tail : '，十字轴同步滑过去；数值只作参考')
  ];
}
function renderAnswer(q, a) {
  curAns = { q: q, a: a, ch: buildChoices(a), rel: [] };
  const ch = curAns.ch;
  const remote = String(a.brain || '').indexOf('remote') === 0;
  const badge = remote ? '<span class="remote">联网大脑听懂 → 规则引擎作答</span>' : '规则引擎作答 · 离线可用';
  $('#askSub').innerHTML = esc(a.intentName || (a.outOfFrame ? '框架外' : '')) + ' · ' + badge;
  const stage = '<section class="stage" id="stage"><div class="millbox" id="millMain">' + millSVG(136, false) + '</div><div class="stage-info"><div class="lbl">落点</div><div class="stage-name" id="stageName">' + esc(a.outOfFrame ? '框架外' : '等你先判断') + '</div><div class="stage-map" id="stageMap">' + (a.outOfFrame ? '现有知识包里没有能直接回答这一问的节点' : '点下面一个情况，再展开链条与卡片') + '</div>' + (a.brainSay ? '<div class="stage-say">大脑听成：' + esc(a.brainSay) + '</div>' : '') + '<button class="dec-back" data-act="repick" id="btnRepick" style="display:none">← 换个情况再看</button></div><button class="skip" data-act="skip" style="display:none">跳过</button></section>';
  const dec = '<section class="decide" id="decide"><div class="dec-h">' + esc(ch.prompt) + '</div><div class="dec-tiles">' + ch.tiles.map((t, i) => '<button class="dec-tile ' + (t.pri ? 'pri ' : '') + (t.ghost ? 'ghost ' : '') + '" data-act="pick" data-i="' + i + '"><span class="dt-i">' + (t.pri ? '?' : (i + 1)) + '</span><span class="dt-b"><span class="dt-t">' + esc(t.label) + '</span><span class="dt-s">' + esc(t.sub || '') + '</span></span><span class="dt-a">›</span></button>').join('') + '</div>' + (ch.foot ? '<div class="muted" style="margin-top:8px">' + esc(ch.foot) + '</div>' : '') + '</section>';
  const rest = a.outOfFrame ? '' : '<div id="relWrap" class="cards-off"></div><div id="mindWrap" class="cards-off"></div><div id="thinkWrap" class="cards-off"></div><div id="cards" class="cards-off"></div>';
  $('#askBody').innerHTML = stage + dec + rest;
  $('#askBody').scrollTop = 0;
  clearTimers();
  pendingLocate = '';
  // 队长直接说了要什么：够明确的直接分析并排出来，不再让人多点一次；不对可点“换个情况再看”回到选择
  const ai = autoPickOf(a, ch);
  if (ai != null) pickChoice(ai, true);
}
function autoPickOf(a, ch) {
  if (!a || a.outOfFrame || !ch || !ch.tiles) return null;
  if (a.script || a.handover || a.today || a.tomorrow) { const i = ch.tiles.findIndex(t => t.key === 'all'); return i >= 0 ? i : null; }
  const focus = a.focus || 'how';
  const want = focus === 'why' ? 'how' : focus;
  let i = ch.tiles.findIndex(t => t.key === want && !t.ghost);
  if (i < 0) i = ch.tiles.findIndex(t => t.pri && !t.ghost);
  if (i < 0) i = ch.tiles.findIndex(t => t.key === 'how');
  return i >= 0 ? i : null;
}
function pickChoice(i, auto) {
  if (!curAns) return;
  const t = curAns.ch.tiles[i]; if (!t) return;
  if (t.key === 'ask') { ask(t.q); return; }
  const a = curAns.a, built = composeAnswer(a, t.key);
  curAns.rel = built.rel || [];
  const dec = $('#decide'); if (dec) dec.style.display = 'none';
  $('#stageName').textContent = built.stageName;
  $('#stageMap').innerHTML = built.stageMap || '';
  const br = $('#btnRepick'); if (br) br.style.display = '';
  const sk = $('#stage .skip'); if (sk) sk.style.display = '';
  const rw = $('#relWrap');
  if (rw) {
    if (curAns.rel.length) {
      rw.className = 'relwrap';
      rw.innerHTML = '<div class="rel-h"><span class="rel-k">我判断对你有用</span><span class="rel-s">按顺序看 · 点一下直达</span></div><div class="rel-list">' +
        curAns.rel.map((x, j) => '<button class="relchip ' + (x.k === 'card' ? 'on' : 'x') + '" data-rel="' + j + '" type="button"><b>' + esc(x.label) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</button>').join('') + '</div>';
    } else { rw.className = 'cards-off'; rw.innerHTML = ''; }
  }
  const mw = $('#mindWrap');
  if (mw) {
    mw.className = '';
    mw.innerHTML = '<section class="mind" id="mind"><div class="mind-h"><span class="lbl">思维导图路径</span><span>阶段一 · 七图串联</span></div><div id="mindNodes">' + (built.mind || []).map((t2, j) => '<div class="mnode-row" style="padding-left:' + (j * 13) + 'px"><div class="mnode' + (j === built.mind.length - 1 ? ' last' : '') + '" style="' + (j ? 'margin-left:10px;border-left:1.5px solid #DCE4EC;border-bottom-left-radius:7px;padding-left:6px' : '') + '"><span class="mnd"></span><span class="mlabel" title="' + esc(t2) + '">' + esc(cleanMind(t2)) + '</span></div></div>').join('') + '</div></section>';
  }
  const tw = $('#thinkWrap');
  if (tw) {
    const steps = thinkSteps(a, t.key, t.label, built, !!auto);
    tw.className = '';
    tw.innerHTML = steps.length ? '<section class="thinkbox anim" id="thinkBox"><div class="tb-h"><span class="tb-k">我的思考</span><span class="tb-s">为什么给你看这些 · ' + steps.length + ' 步</span></div><ol class="tb-list">' + steps.map((x, j) => '<li><i>' + (j + 1) + '</i><span>' + esc(x) + '</span></li>').join('') + '</ol></section>' : '';
  }
  const cw = $('#cards'); if (cw) { cw.className = ''; cw.innerHTML = built.cards; }
  pendingLocate = a.chain && a.chain.node ? a.chain.node.code : '';
  clearTimers();
  const tSec = 140 + (built.inner || []).length * 150 + 70;
  lightMill($('#millMain'), built.inner, built.sec, true);
  $$('#mindNodes .mnode').forEach((el, j) => timers.push(setTimeout(() => el.classList.add('lit'), tSec + j * 120)));
  timers.push(setTimeout(() => { const tb = $('#thinkBox'); if (tb) tb.classList.add('in'); }, Math.max(60, tSec - 70)));
  $$('#cards .ans-card').forEach((el, j) => timers.push(setTimeout(() => el.classList.add('in'), tSec + 130 + j * 65)));
  timers.push(setTimeout(autoLocate, Math.max(650, tSec + 160)));
  $('#askBody').scrollTop = 0;
}
function relAct(j) {
  const it = curAns && curAns.rel ? curAns.rel[j] : null; if (!it) return;
  if (it.k === 'card') {
    const el = $('#cards .ans-card[data-tag="' + it.tag + '"]');
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); flashEl(el); }
  } else if (it.k === 'tools' || it.k === 'tests') {
    if (pendingLocate) autoLocate();
    openNebula(it.k);
    if ((SKY.children || []).length) openNebulaStar(0);
  } else if (it.k === 'axis') {
    closeAsk();
    setTimeout(() => { const el = $('#xrStage') || $('#sky'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); flashEl(el); } }, 300);
  }
}
function repickAnswer() {
  if (!curAns) return;
  const dec = $('#decide'); if (dec) { dec.style.display = ''; }
  const rw = $('#relWrap'); if (rw) { rw.className = 'cards-off'; rw.innerHTML = ''; }
  const mw = $('#mindWrap'); if (mw) { mw.className = 'cards-off'; mw.innerHTML = ''; }
  const tw = $('#thinkWrap'); if (tw) { tw.className = 'cards-off'; tw.innerHTML = ''; }
  const cw = $('#cards'); if (cw) { cw.className = 'cards-off'; cw.innerHTML = ''; }
  $('#stageName').textContent = '等你先判断';
  $('#stageMap').textContent = '点下面一个情况，再展开链条与卡片';
  const br = $('#btnRepick'); if (br) br.style.display = 'none';
  const sk = $('#stage .skip'); if (sk) sk.style.display = 'none';
  clearTimers(); pendingLocate = '';
  const mm = $('#millMain'); if (mm) { if (mm._timers) { mm._timers.forEach(clearTimeout); mm._timers = []; } mm.querySelectorAll('.inn,.arc,.sl').forEach(e => e.classList.remove('lit')); const lk = mm.querySelector('[data-links]'); if (lk) lk.innerHTML = ''; }
  $('#askBody').scrollTop = 0;
}
function autoLocate() {
  if (!pendingLocate) return;
  const code = pendingLocate; pendingLocate = null;
  const ph = cross.x.find(p => (p.codes || []).indexOf(code) >= 0); if (!ph) return;
  const c = cross.cells.find(c => c.x === ph.key && c.y === cross.now.y && c.tier === 2) || cross.cells.find(c => c.x === ph.key && c.tier === 2);
  sel = { x: ph.key, y: c ? c.y : cross.now.y };
  refresh();
  toast('立体十字轴已转到「' + ph.name + '」这一列');
}
function skipAnim() {
  timers.forEach(clearTimeout); timers = [];
  const mm = $('#millMain'); if (mm) { (mm._timers || []).forEach(clearTimeout); mm._timers = []; mm.querySelectorAll('.inn').forEach(e => e.classList.add('lit')); mm.querySelectorAll('.arc').forEach(e => e.classList.add('lit')); mm.querySelectorAll('.sl').forEach(e => e.classList.add('lit')); }
  $$('#mindNodes .mnode').forEach(e => e.classList.add('lit'));
  const tb0 = $('#thinkBox'); if (tb0) tb0.classList.add('in');
  $$('#cards .ans-card').forEach(e => e.classList.add('in'));
  autoLocate();
}

/* ================= 大脑（联网听句员） ================= */
function brainReady() { return MEM.brain && MEM.brain.mode === 'api' && MEM.brain.endpoint && MEM.brain.model; }
async function chatJSON(system, user, timeoutMs) {
  const b = MEM.brain; const url = String(b.endpoint).replace(/\/+$/, '') + '/chat/completions';
  const makeBody = fmt => { const o = { model: b.model, temperature: 0, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }; if (fmt) o.response_format = { type: 'json_object' }; return JSON.stringify(o); };
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeoutMs || 12000);
  try {
    let res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (b.key || '') }, body: makeBody(true), signal: ctl.signal });
    if (!res.ok && (res.status === 400 || res.status === 422)) res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (b.key || '') }, body: makeBody(false), signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const txt = (((data.choices || [])[0] || {}).message || {}).content || '';
    const m = txt.match(/\{[\s\S]*\}/); return JSON.parse(m ? m[0] : txt);
  } finally { clearTimeout(to); }
}
async function brainAsk(q) {
  try {
    const cands = KB.nodes.map(n => ({ code: n.code, name: n.name, kw: (n.askKeywords || []).slice(0, 5).join('/') }));
    const sys = '你是一线安装队长的“听句员”。只做一件事：把队长的问题映射为固定意图和候选工序，绝不回答专业内容、不给数值、不引标准号。' +
      '意图只能是：how(怎么做) verify(怎么验/数值) adjust(怎么调整) prep(要准备什么) when(什么时候) why(为什么/前提) risk(风险与安全) script(早会脚本) handover(交接棒) today(今天的安排) unknown(框架外)。' +
      'code 只能从候选里选，选不到就给空字符串。只输出 JSON：{"intent":"...","code":"...","say":"不超过40字的大白话复述，不含任何数值、标准号或结论"}';
    const user = '候选工序：' + JSON.stringify(cands) + '\n队长的问题：' + q;
    const j = await chatJSON(sys, user, 12000);
    const allowed = ['how','verify','adjust','prep','when','why','risk','script','handover','today','unknown'];
    const intent = allowed.indexOf(j.intent) >= 0 ? j.intent : 'unknown';
    let code = typeof j.code === 'string' ? j.code.trim() : '';
    if (code && !NODE[code]) code = '';
    return { intent, code, say: String(j.say || '').slice(0, 80) };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}
async function translateScript(parts, tgt) {
  const sys = '把下面的早会脚本逐段翻译成' + tgt.name + '，保持 JSON 结构 {"parts":[{"title":"","lines":[]}]}，不增删内容、不加解释。';
  const j = await chatJSON(sys, JSON.stringify({ parts }), 20000);
  if (!j || !Array.isArray(j.parts)) throw new Error('返回格式不对');
  return j.parts;
}
function translateTarget() {
  const loc = LOC[PF.geo.country] || {}; const crew = PF.crew.languages || ['zh'];
  const cand = (loc.langs || []).find(c => crew.indexOf(c) < 0);
  if (!cand) return null; return { code: cand, name: TARGET_LANG[cand] || cand };
}

async function ask(qRaw) {
  const q = String(qRaw || '').trim().replace(/[?？]+$/, ''); if (!q) return;
  openAskPage(q, '正在检索…');
  const seq = askSeq;
  $('#askBody').innerHTML = stageThinkingHTML(brainReady() ? '大脑在听，引擎在取数…' : '规则引擎在取数…');
  let hint = null;
  if (brainReady()) {
    const h = await brainAsk(q);
    if (seq !== askSeq) return;
    if (h && h.intent) hint = { intent: h.intent, code: h.code || '', say: h.say || '' };
    else toast('大脑未接通（' + ((h && h.error) ? h.error.slice(0, 26) : '无响应') + '），已用离线规则');
  }
  let a; try { a = run({ op: 'ask', q, hint }); } catch (e) { toast('引擎出错：' + (e.message || e)); return; }
  if (seq !== askSeq) return;
  const code = a.chain && a.chain.node ? a.chain.node.code : '';
  MEM.asked = (MEM.asked || []).concat([{ q: q, at: ST.now, focus: a.focus || '', code: code }]).slice(-40);
  if (a.outOfFrame) { if (!(MEM.outOfFrame || []).some(o => o.q === q)) MEM.outOfFrame = (MEM.outOfFrame || []).concat([{ q: q, at: nowDate(), near: (a.nearest || []).join('、') }]); }
  saveS();
  renderAnswer(q, a);
}

/* ================= 抽屉：早会 / 交接 / 底账 ================= */
function openSheet(title, sub, html) {
  tourSuspend();
  $('#shTitle').textContent = title; $('#shSub').textContent = sub || '';
  $('#shBody').innerHTML = html; $('#shBody').scrollTop = 0;
  document.body.classList.add('sheet-open');
}
function closeSheet() { const was = document.body.classList.contains('sheet-open'); document.body.classList.remove('sheet-open'); howOpen = false; stopSpeech(); if (was) tourResume(); }
function showScript() {
  const s = run({ op: 'script' }); lastScriptParts = s.parts;
  openSheet('今日早会宣导脚本', nowDate() + ' · 昨日回顾 / 今日任务 / 天气安全 / 质量 / 物料 / 明日预告', scriptCardsHTML(s.parts, true));
}
function showHand() {
  const h = run({ op: 'handover' }); lastHandoverLines = h.lines || [];
  const html = '<div class="actbar"><button class="btn dark sm" data-act="copy" data-kind="handover">复制交接内容</button></div>' +
    '<ul class="bl">' + (lastHandoverLines.map(l => '<li>' + esc(l) + '</li>').join('') || '<li>今日无进行中工序与未闭环异常。</li>') + '</ul>' +
    ((ST.exceptions || []).filter(e => e.open).length ? '<div class="note" style="margin-top:10px">未闭环异常 ' + openCount() + ' 条，交接时请逐条口述处置进度。</div>' : '');
  openSheet('交接棒', '给下一班的一段话 · 今日完成 / 未闭环异常 / 明日前置', html);
}
function effListHTML() {
  return effects.map(e => '<div class="eff ' + (e.tone === 'warn' ? 'warn' : '') + '"><span class="tg">' + esc(e.tag) + '</span><div><b>' + esc(e.label) + '：' + esc(e.value) + '</b><p>' + esc(e.impact) + '</p></div></div>').join('');
}
function showBook() {
  const b = MEM.brain || { mode: 'rule' };
  const oof = MEM.outOfFrame || [];
  let h = '';
  h += '<div class="sh-sec"><div class="sh-sec-h"><span class="lbl">项目底账</span><span class="muted">捏脸时每个选择绑定的规则</span><button class="link" data-act="reedit">重新捏脸</button></div>' + effListHTML() + '</div>';
  h += '<div class="sh-sec"><div class="sh-sec-h"><span class="lbl">大脑 · 听句员</span></div>' +
    '<div class="book-row"><div class="seg3"><button class="' + (b.mode === 'rule' ? 'on' : '') + '" data-act="brainmode" data-v="rule">离线规则</button><button class="' + (b.mode === 'api' ? 'on' : '') + '" data-act="brainmode" data-v="api">联网大模型</button></div></div>' +
    (b.mode === 'api' ?
      '<div class="field"><label>接口地址（OpenAI 兼容，含 /v1）</label><input id="b_ep" value="' + esc(b.endpoint || '') + '" placeholder="https://api.openai.com/v1" autocomplete="off"></div>' +
      '<div class="row2" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="field"><label>模型</label><input id="b_md" value="' + esc(b.model || '') + '" placeholder="gpt-4o-mini / deepseek-chat" autocomplete="off"></div><div class="field"><label>密钥（只存本机）</label><input id="b_key" type="password" value="' + esc(b.key || '') + '" placeholder="sk-…" autocomplete="off"></div></div>' +
      '<div class="book-row"><button class="btn pri sm" data-act="brainsave">保存</button><button class="btn sm" data-act="braintest">测试连通</button></div>' :
      '<p class="muted" style="margin-bottom:6px">当前完全离线：问句由规则理解，引擎作答，零网络依赖。</p>') +
    '<div class="readout">大模型只管“听懂”：把问句翻成意图与工序编号，发给引擎取数；数值、链条、时间点全部由规则引擎给出。答不了就标“框架外”。只发送问句与工序编号候选，不发客户名与合同；断网自动回退离线规则。</div></div>';
  const asked = (MEM.asked || []).slice(-6).reverse();
  h += '<div class="sh-sec"><div class="sh-sec-h"><span class="lbl">最近问过</span><span class="muted">老爷爷记得 · 共 ' + (MEM.asked || []).length + ' 问</span></div>' +
    (asked.length ? asked.map(a => '<div class="prep"><span class="pt">' + esc(a.code || '—') + '</span><span>' + esc(a.q) + '</span></div>').join('') : '<p class="muted">还没问过。问一句试试。</p>') + '</div>';
  h += '<div class="sh-sec"><div class="sh-sec-h"><span class="lbl">待补清单</span><span class="muted">' + oof.length + ' 条 · 框架外的问题</span></div>' +
    (oof.length ? oof.map(o => '<div class="prep"><span class="pt">' + esc(o.at || '') + '</span><span>' + esc(o.q) + (o.near ? ' <span class="muted">· 可能相关：' + esc(o.near) + '</span>' : '') + '</span></div>').join('') : '<p class="muted">还没有框架外的问题。</p>') + '</div>';
  const ridx = Math.max(0, cross.y.findIndex(r => r.id === cross.now.y));
  const live = MEM.live !== false;
  const del = (effects || []).find(e => e.tag === '交付');
  h += '<div class="sh-sec"><div class="sh-sec-h"><span class="lbl">时间 · 演示控制</span><span class="muted">纵轴跟随实际时间自动计算</span></div>' +
    '<div class="live-row"><span class="tag ' + (live ? 'ok' : 'warn') + '" id="liveTag">' + (live ? '跟随真实时间' : '已固定此刻') + '</span><span class="muted">' + (live ? ('现在 ' + ST.now.slice(11, 16) + ' · 到点自动走到下一时段，并在格卡与提醒条里引导该干什么') : ('固定时刻 ' + esc(ST.now.replace('T', ' ')) + ' · 可拖滑块；点“对齐到现在”恢复')) + '</span></div>' +
    (del ? '<div class="prep" style="margin-top:4px"><span class="pt">交付</span><span>' + esc(del.value) + ' · 交付日 ' + esc((PF.schedule || {}).end || '') + '</span></div>' : '') +
    '<div class="demo-row"><button class="btn sm' + (live ? '' : ' pri') + '" data-act="livetoggle">' + (live ? '改为固定此刻（演示）' : '恢复跟随真实时间') + '</button>' + (!live ? '<button class="btn sm pri" data-act="livenow">对齐到现在</button>' : '') + '</div>' +
    '<label class="muted" style="display:block;margin-top:9px">此刻（滑块可拨）：<b id="nowLabel" style="color:var(--ink)">' + esc(ST.now.slice(11, 16)) + '</b> · 当前工序 <b style="color:var(--ink)">' + esc(currentName()) + '</b></label>' +
    '<input type="range" class="range" id="nowRange" min="0" max="' + Math.max(0, cross.y.length - 1) + '" step="1" value="' + ridx + '">' +
    '<div class="demo-row"><button class="btn sm" data-act="wind">' + ((ST.weatherToday.windForce || 0) >= 6 ? '风回到 4 级' : '切到 6 级风') + '</button><button class="btn sm" data-act="advance">完成当前工序 → 下一道</button><button class="btn sm" data-act="copy" data-kind="script">复制早会稿</button><button class="btn sm danger" data-act="resetdemo">重置今天的数据</button></div>' +
    '<p class="muted" style="margin-top:7px">未闭环异常 ' + openCount() + ' 条 · 数据只存在这台设备（本机存储）</p></div>';
  openSheet('项目底账', '这个项目怎么被理解、大脑怎么听、今天到哪了', h);
}
function readBrainInputs() {
  const ep = $('#b_ep'), md = $('#b_md'), key = $('#b_key');
  if (ep) MEM.brain.endpoint = ep.value.trim();
  if (md) MEM.brain.model = md.value.trim();
  if (key) MEM.brain.key = key.value.trim();
}
$('#shBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'howclose') { closeSheet(); return; }
  if (act === 'howtour') { closeSheet(); setTimeout(() => startTour(true), 420); return; }
  if (act === 'howcell') { closeSheet(); goNowCell(); return; }
  if (act === 'howtools') { closeSheet(); openNebula('tools'); return; }
  if (act === 'howask') { closeSheet(); const q = $('#q'); if (q) { q.scrollIntoView({ block: 'center' }); setTimeout(() => q.focus(), 220); } toast('在底部输入框直接说你要什么，例如“垫片怎么调”'); return; }
  if (act === 'speak') { const tgt = (lastScriptParts ? lastScriptParts : []); speak(tgt.map(p => p.title + '。' + (p.lines || []).join('。')).join('。')); }
  else if (act === 'stop') stopSpeech();
  else if (act === 'copy') {
    const kind = b.dataset.kind; let text = '';
    if (kind === 'script' && lastScriptParts) text = lastScriptParts.map(p => p.title + '\n' + (p.lines || []).join('\n')).join('\n\n');
    else if (kind === 'handover') text = (lastHandoverLines || []).join('\n');
    copyText(text);
  }
  else if (act === 'translate') {
    const tgt = translateTarget(); if (!tgt || !lastScriptParts) return;
    b.textContent = '翻译中…'; b.disabled = true;
    try { const parts = await translateScript(lastScriptParts, tgt); $('#shBody').innerHTML = scriptCardsHTML(parts, true).replace('data-act="translate"', 'data-act="translate" hidden'); toast('已译成' + tgt.name); }
    catch (err) { toast('翻译失败：' + ((err && err.message) || err)); b.textContent = '译成' + tgt.name; b.disabled = false; }
  }
  else if (act === 'deck') { showDeck(b.dataset.kind, b.dataset.code, lastDeck ? lastDeck.title : ''); }
  else if (act === 'flip') { const fc = b.closest('.fcard'); if (fc) fc.classList.toggle('flip'); }
  else if (act === 'livetoggle') { MEM.live = !(MEM.live !== false); if (MEM.live) { ST.now = actualNowIso(); sel = { x: null, y: null }; } saveS(); refresh(); showBook(); toast(MEM.live ? '已恢复跟随真实时间：到点自动走并在格卡里引导' : '已固定此刻（演示）：可拖滑块，之后点“对齐到现在”恢复'); }
  else if (act === 'livenow') { MEM.live = true; ST.now = actualNowIso(); sel = { x: null, y: null }; saveS(); refresh(); showBook(); toast('已对齐到现在 ' + ST.now.slice(11, 16)); }
  else if (act === 'reedit') { closeSheet(); startOnboard(true); }
  else if (act === 'brainmode') { readBrainInputs(); MEM.brain.mode = b.dataset.v; saveS(); showBook(); if (MEM.brain.mode === 'api') toast('填接口地址、模型、密钥，保存后测试连通'); }
  else if (act === 'brainsave') { readBrainInputs(); saveS(); showBook(); toast('已保存。问一句试试，会先“听懂”再取数'); }
  else if (act === 'braintest') {
    readBrainInputs(); saveS(); b.textContent = '测试中…';
    const h = await brainAsk('垫片怎么调');
    if (h && h.intent) toast('通了：听懂为 ' + h.intent + (h.code ? ' · ' + h.code : '') + (h.say ? '（' + h.say + '）' : ''));
    else toast('没通：' + ((h && h.error) || '未知错误'));
    b.textContent = '测试连通';
  }
  else if (act === 'wind') { ST.weatherToday.windForce = (ST.weatherToday.windForce || 0) >= 6 ? 4 : 6; saveS(); sel = { x: null, y: null }; refresh(); showBook(); toast((ST.weatherToday.windForce >= 6 ? '切到 6 级风：留意项变多，但不硬拦' : '风回到 4 级')); }
  else if (act === 'advance') { const res = run({ op: 'complete' }); ST = res.state; saveS(); sel = { x: null, y: null }; refresh(); showBook(); toast((res.say || ['已推进'])[0]); }
  else if (act === 'resetdemo') {
    const d = draftFromProfile(PF, ST); d.current = MEM.startCode || d.current;
    const niso = MEM.live !== false ? actualNowIso() : ST.now;
    ST = buildState(PF, d, niso); sel = { x: null, y: null }; saveS(); refresh(); showBook(); toast('今天的数据已重置，回到 ' + currentName());
  }
});
$('#shBody').addEventListener('input', e => {
  if (e.target && e.target.id === 'nowRange') {
    const r = cross.y[+e.target.value]; if (!r) return;
    MEM.live = false;
    const tg = $('#liveTag'); if (tg) { tg.textContent = '已固定此刻'; tg.className = 'tag warn'; }
    ST.now = ST.now.slice(0, 10) + 'T' + r.t; saveS(); sel = { x: null, y: null }; refresh();
    const lb = $('#nowLabel'); if (lb) lb.textContent = r.t;
    const nr = $('#nowRange'); if (nr) nr.value = Math.max(0, cross.y.findIndex(x => x.id === cross.now.y));
  }
});
function copyText(text) {
  if (!text) return;
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('已复制'), () => toast('复制不了，长按文字手动复制'));
  else toast('复制不了，长按文字手动复制');
}
function speak(text) {
  if (!('speechSynthesis' in window)) { toast('这台设备不支持朗读'); return; }
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-CN'; u.rate = 1; speechSynthesis.speak(u); } catch (e) { toast('朗读失败'); }
}
function stopSpeech() { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {} }

/* ================= 捏脸向导 ================= */
function startOnboard(editing) {
  tourEnd();
  OB.editing = !!editing; OB.step = 1;
  D = editing && PF ? draftFromProfile(PF, ST) : defaultDraft();
  const ob = $('#onboard'); ob.classList.add('show'); ob.setAttribute('aria-hidden', 'false');
  ob.scrollTop = 0; renderOnboard();
}
function closeOnboard() { const ob = $('#onboard'); ob.classList.remove('show'); ob.setAttribute('aria-hidden', 'true'); if (!PF) startOnboard(false); }
function localeLangsText(loc) { return (loc.langs || []).map(c => TARGET_LANG[c] || c).join(' / ') || loc.langName || ''; }
function deriveLine(d) {
  const loc = LOC[d.country] || LOC.CN; const diff = (loc.timezone || 8) - 8;
  const tz = diff === 0 ? '与北京同时区' : ('比北京' + (diff > 0 ? '早 ' : '晚 ') + Math.abs(diff) + ' 小时');
  const wk = (loc.weekend || [6, 0]).map(w => WDS[w]).join('、');
  return '选一带出：标准 <b>' + d.standard + '</b> · 当地语言 ' + esc(loc.langName || '') + ' · 电压 ' + esc(loc.voltage || '') + ' · ' + tz + ' · 周末 ' + wk + (loc.plug ? ' · 插头 ' + esc(loc.plug) : '');
}
function certsTotal() { return Object.keys(D.crew.certs).reduce((a, k) => a + (D.crew.certs[k] || 0), 0); }
function previewState(d) {
  const now = d.live ? actualNowIso() : ((d.nowD || todayStr()) + 'T' + (d.nowT || '07:00')); const p = buildProfile(d);
  return { schema: 'captain-copilot/state@0.2', now: now, current: d.current, status: {}, completedAt: {}, exceptions: [], answers: [], weatherToday: weatherOf(d), tuneBase: baseOfDraft(d) };
}
function standardsList(d) {
  const loc = LOC[d.country] || {}; const arr = [loc.standard || 'GB', 'GB', 'EN', 'US']; return arr.filter((v, i) => v && arr.indexOf(v) === i);
}
const OBJ = [
  ['normal', '正常干活', '风≤4 · 无雨雾 · 温度适中'],
  ['wind', '风很大', '吊装、登高要停下来想'],
  ['rain', '在下雨', '露天焊接、化锚、灌浆受影响'],
  ['fog', '有雾', '吊装视线不够'],
  ['cold', '低温 / 寒冷', '化锚固化、灌浆养护会变慢'],
  ['hot', '高温 / 暴晒', '防暑、避开正午']
];
function judgeNow() {
  const w = D.weather;
  if (w.rain) return 'rain';
  if (w.fog) return 'fog';
  if (w.wind >= 6) return 'wind';
  if (w.temp < 5) return 'cold';
  if (w.temp > 30) return 'hot';
  return 'normal';
}
function obJudge(k) {
  if (k === 'normal') { D.weather.wind = 3; D.weather.temp = 20; D.weather.rain = false; D.weather.fog = false; }
  else if (k === 'wind') D.weather.wind = 6;
  else if (k === 'rain') D.weather.rain = true;
  else if (k === 'fog') D.weather.fog = true;
  else if (k === 'cold') D.weather.temp = 2;
  else if (k === 'hot') D.weather.temp = 36;
  renderOnboard();
}
function obRoller(key, label, min, max, step, val, unit, ticks) {
  const pct = Math.max(0, Math.min(100, ((val - min) / Math.max(1, max - min)) * 100));
  let th = '';
  ticks.forEach(t => {
    const p = Math.max(0, Math.min(100, ((t[0] - min) / Math.max(1, max - min)) * 100));
    const st = 'left:' + p.toFixed(0) + '%' + (p === 0 ? '' : (p === 100 ? ';transform:translateX(-100%)' : ''));
    th += '<span class="tk" style="' + st + '">' + esc(t[1]) + '</span>';
  });
  const vhtml = label === '降雨' ? (val ? '有雨' : '无雨') : (label === '雾' ? (val ? '有雾' : '无雾') : val + '<small>' + unit + '</small>');
  return '<div class="ob-roll"><div class="or-t">' + esc(label) + '<span class="or-v" id="obv_' + key + '">' + vhtml + '</span></div>' +
    '<div class="roller"><input type="range" data-obroll="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" style="--p:' + pct.toFixed(1) + '%" aria-label="' + esc(label) + '"></div>' +
    '<div class="kn-ticks">' + th + '</div></div>';
}
function renderOnboard() {
  const ob = $('#onboard'); if (!ob) return;
  const step = OB.step;
  $('#obStep').textContent = step + ' / 4';
  $$('#obProg i').forEach((el, i) => el.classList.toggle('on', i < step));
  let h = '';
  if (step === 1) {
    h = '<h1 class="ob-h">先给这个项目起个名</h1><p class="ob-sub">只问会影响规则的问题，其余靠“选一带出”，不长问卷。</p>' +
      '<div class="fld"><label>项目名称</label><input class="inp" id="f_name" value="' + esc(D.project.name) + '" placeholder="例：湖州某立体库项目" maxlength="24"></div>' +
      '<div class="fld"><label>客户方</label><input class="inp" id="f_client" value="' + esc(D.project.client) + '" placeholder="客户或总包名称" maxlength="20"></div>' +
      '<div class="fld"><span class="fl">项目类型</span><div class="chips" data-k="type">' + TYPES.map(v => '<button class="chip ' + (D.project.type === v ? 'on' : '') + '" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">我方角色</span><div class="chips" data-k="role">' + ROLES.map(v => '<button class="chip ' + (D.project.role === v ? 'on' : '') + '" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">队长状态<span class="hint">决定解释多深</span></span><div class="chips" data-k="captain"><button class="chip ' + (D.captain === 'new' ? 'on' : '') + '" data-v="new">新队长 · 多解释为什么</button><button class="chip ' + (D.captain === 'old' ? 'on' : '') + '" data-v="old">老队长 · 只看异常</button></div></div>';
  } else if (step === 2) {
    const stds = standardsList(D), jn = judgeNow();
    h = '<h1 class="ob-h">在哪儿干、今天天怎么样</h1><p class="ob-sub">选国家自动带出标准与当地规矩；天气先点一个判断，再用滚轴拨到实际数——示例和实际不一样，后面要考虑的事就不一样。</p>' +
      '<div class="fld"><span class="fl">国家 / 地区</span><div class="ctys" data-k="country">' + (KB.locales || []).map(l => '<button class="cty ' + (D.country === l.code ? 'on' : '') + '" data-v="' + l.code + '"><span class="cc">' + l.code + '</span><span><b>' + esc(l.name) + '</b><small>' + esc(l.standard) + ' · ' + esc(l.langName || '') + '</small></span></button>').join('') + '</div><div class="derive" id="deriveBox">' + deriveLine(D) + '</div></div>' +
      '<div class="fld"><span class="fl">标准体系<span class="hint">验收与偏差口径</span></span><div class="chips" data-k="standard">' + stds.map(v => '<button class="chip ' + (D.standard === v ? 'on' : '') + '" data-v="' + esc(v) + '">' + esc(v) + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">场地</span><div class="chips" data-k="site">' + Object.keys(SITE).map(v => '<button class="chip ' + (D.site === v ? 'on' : '') + '" data-v="' + v + '">' + SITE[v] + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">季节</span><div class="chips" data-k="season">' + Object.keys(SEASON).map(v => '<button class="chip ' + (D.season === v ? 'on' : '') + '" data-v="' + v + '">' + SEASON[v] + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">今天的判断<span class="hint">点一个，下面的滚轴跟着动</span></span><div class="ob-jgrid">' +
      OBJ.map(x => '<button class="ob-j ' + (jn === x[0] ? 'on' : '') + '" data-judge="' + x[0] + '"><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></button>').join('') + '</div>' +
      obRoller('wind', '风力', 0, 10, 1, D.weather.wind, '级', [[0, '0 级'], [4, '4 级'], [6, '6 级（参考上限）'], [10, '10 级']]) +
      obRoller('temp', '气温', -10, 45, 1, D.weather.temp, '℃', [[-10, '-10℃'], [5, '5℃'], [30, '30℃'], [45, '45℃']]) +
      obRoller('rain', '降雨', 0, 1, 1, D.weather.rain ? 1 : 0, '', [[0, '无雨'], [1, '有雨']]) +
      obRoller('fog', '雾', 0, 1, 1, D.weather.fog ? 1 : 0, '', [[0, '无雾'], [1, '有雾']]);
  } else if (step === 3) {
    h = '<h1 class="ob-h">现在几点、项目哪天交付</h1><p class="ob-sub">先确认“现在”和“项目交付日”：纵轴时间会跟着真实时间自动走，到了哪个节点就提醒该干什么；再说人和活。</p>' +
      '<div class="ob-now"><div class="ob-now-h"><b>现在</b><span class="hint">默认取这台设备的时间，可改</span><label class="sw"><input type="checkbox" id="f_live" ' + (D.live ? 'checked' : '') + '><span>跟随真实时间</span></label></div>' +
      '<div class="row2"><div class="fld"><label>今天是</label><input class="inp" type="date" id="f_nowd" value="' + esc(D.nowD || todayStr()) + '"></div><div class="fld"><label>现在几点</label><input class="inp" type="time" id="f_nowt" value="' + esc(D.nowT || '07:00') + '"></div></div>' +
      (D.live ? '<div class="ob-live-note"><i></i>已跟随真实时间：纵轴高亮当前时段，到点自动走到下一段并提醒</div>' : '<div class="ob-live-note off"><i></i>固定时刻（演示 / 回放用）；之后可在底账里恢复跟随真实时间</div>') + '</div>' +
      '<div class="ob-roll"><div class="or-t">班组人数<span class="or-v" id="obv_size">' + D.crew.size + '<small>人</small></span></div><div class="roller"><input type="range" data-obroll="size" min="1" max="40" step="1" value="' + D.crew.size + '" style="--p:' + ((D.crew.size - 1) / 39 * 100).toFixed(1) + '%" aria-label="班组人数"></div><div class="kn-ticks"><span class="tk" style="left:0">1 人</span><span class="tk" style="left:50%">20 人</span><span class="tk" style="left:100%;transform:translateX(-100%)">40 人</span></div></div>' +
      '<div class="fld"><span class="fl">班组语言</span><div class="chips" data-k="lang">' + LANGS.map(x => '<button class="chip ' + (D.crew.lang === x[0] ? 'on' : '') + '" data-v="' + x[0] + '">' + x[1] + '</button>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">持证人数<span class="hint">没有就调到 0</span></span><div class="cert-grid">' + Object.keys(D.crew.certs).map(k => '<div class="cert"><span>' + k + '</span><div class="stepper" data-cert="' + k + '"><button data-d="-1">−</button><b>' + D.crew.certs[k] + '</b><button data-d="1">+</button></div></div>').join('') + '</div></div>' +
      '<div class="fld"><span class="fl">班制</span><div class="chips" data-k="shiftKey">' + Object.keys(SHIFT_LABEL).map(k => '<button class="chip ' + (D.shiftKey === k ? 'on' : '') + '" data-v="' + k + '">' + SHIFT_LABEL[k] + '</button>').join('') + '</div></div>' +
      '<div class="fld"><label>现在做到哪道</label><select class="inp" id="f_current">' + ORDER.map(c => '<option value="' + c + '" ' + (D.current === c ? 'selected' : '') + '>' + c + ' ' + esc(NODE[c].name) + '</option>').join('') + '</select></div>' +
      '<div class="fld"><span class="fl">物料来源</span><div class="chips" data-k="sourcing">' +
      [['local', 0, '本地采购 / 租赁'], ['import', 7, '进口 · 清关约 7 天'], ['import', 14, '进口 · 清关约 14 天'], ['import', 30, '进口 · 清关约 30 天']].map(x => '<button class="chip ' + (D.sourcing === x[0] && (x[1] === 0 ? D.customs === 0 : D.customs === x[1]) ? 'on' : '') + '" data-src="' + x[0] + '" data-days="' + x[1] + '">' + x[2] + '</button>').join('') + '</div></div>' +
      '<div class="row2"><div class="fld"><label>项目开工</label><input class="inp" type="date" id="f_start" value="' + esc(D.start) + '"></div><div class="fld"><label>项目交付日</label><input class="inp" type="date" id="f_end" value="' + esc(D.end) + '"></div></div>' +
      '<div class="derive" style="margin-top:-6px">交付日不是摆设：底账会按它算“距交付 N 天 / 还剩几道工序 / 每个工作日要推进几道”，交付临近或偏紧会直接进提醒条。</div>';
  } else {
    const pv = buildProfile(D); const pst = previewState(D); let effs = [];
    try { effs = run({ op: 'effects', profile: pv, state: pst }).items || []; } catch (e) { effs = []; }
    const loc = LOC[D.country] || {};
    const sums = [
      ['项目', D.project.name + (D.project.client ? ' · ' + D.project.client : '')], ['类型 · 角色', D.project.type + ' · ' + D.project.role],
      ['国家 · 标准', (loc.name || D.country) + ' · ' + D.standard], ['班组 · 语言', D.crew.size + ' 人 · ' + (LANGS.find(x => x[0] === D.crew.lang) || ['', ''])[1]],
      ['持证', '登高 ' + D.crew.certs['登高'] + ' · 叉车 ' + D.crew.certs['叉车'] + ' · 指挥 ' + D.crew.certs['吊装指挥'] + ' · 焊工 ' + D.crew.certs['焊工']],
      ['今日天况', '风 ' + D.weather.wind + ' 级' + (D.weather.rain ? ' · 雨' : '') + (D.weather.fog ? ' · 雾' : '') + ' · ' + D.weather.temp + '℃'],
      ['现在做到', D.current + ' ' + NODE[D.current].name], ['项目交付日', D.end], ['作息', SHIFT_LABEL[D.shiftKey]],
      ['现在', (D.live ? '跟随真实时间 · ' : '固定 · ') + (D.nowD || todayStr()) + ' ' + (D.nowT || '07:00')]
    ];
    const groups = [
      ['deliver', '交付与工期', ['交付']],
      ['place', '地方与标准', ['标准', '日历', '法规', '时区', '机具']],
      ['site', '天气与物料', ['气候', '物料']],
      ['people', '人与语言', ['语言', '角色']]
    ];
    let fh = '';
    groups.forEach(g => {
      const arr = effs.filter(e => g[2].indexOf(e.tag) >= 0);
      if (!arr.length) return;
      const warnN = arr.filter(e => e.tone === 'warn').length;
      const open = !!(OB.fold && OB.fold[g[0]]);
      fh += '<button class="ob-fold" data-obfold="' + g[0] + '" aria-expanded="' + open + '"><b>' + esc(g[1]) + '</b><span class="of-c' + (warnN ? '' : ' none') + '">' + (warnN ? warnN + ' 条要留意' : '无特别注意') + '</span><span class="of-a">' + (open ? '收起' : '点开看 ' + arr.length + ' 条') + '</span></button>';
      if (open) fh += '<div class="ob-fdet">' + arr.map(e => '<div class="eff ' + (e.tone === 'warn' ? 'warn' : '') + '"><span class="tg">' + esc(e.tag) + '</span><div><b>' + esc(e.label) + '：' + esc(e.value) + '</b><p>' + esc(e.impact) + '</p></div></div>').join('') + '</div>';
    });
    h = '<h1 class="ob-h">核对一下，就开工</h1><p class="ob-sub">上面八个格子是你的项目画像；底账不一次全倒给你——先看有哪几类要注意，点开哪类再看细节。</p>' +
      '<div class="sum-grid">' + sums.map(s => '<div class="sum"><small>' + esc(s[0]) + '</small><b>' + esc(s[1]) + '</b></div>').join('') + '</div>' +
      '<div class="sh-sec-h" style="margin-bottom:8px"><span class="lbl">项目底账</span><span class="muted">点类别展开规则</span></div>' + fh;
  }
  $('#obBody').innerHTML = h;
  let foot = '';
  if (step === 1) foot = (OB.editing ? '<button class="btn ghost" style="font-size:13px;padding:0 10px" data-ob="cancel">取消</button>' : '') + '<button class="btn pri" data-ob="next">下一步：地方与天气 →</button>';
  else if (step < 4) foot = '<button class="btn" data-ob="prev">← 上一步</button><button class="btn pri" style="flex:1" data-ob="next">' + (step === 2 ? '下一步：人 &amp; 时间 →' : '下一步：核对 →') + '</button>';
  else foot = '<button class="btn" data-ob="prev">← 改一改</button><button class="btn pri" data-ob="finish">' + (OB.editing ? '保存并继续 →' : '开始今天 →') + '</button>';
  $('#obFoot').innerHTML = foot;
  $('#obNote').textContent = step === 4 ? ('点“' + (OB.editing ? '保存并继续' : '开始今天') + '”后，立体十字轴与今日时间节点立刻按这套底账重排。') : '';
}
function obFinish() {
  const p = buildProfile(D);
  normMem();
  MEM.live = !!D.live;
  const nowIso = D.live ? actualNowIso() : ((D.nowD || todayStr()) + 'T' + (D.nowT || '07:00'));
  let st = null;
  const keepProgress = ST && PF && ST.current === D.current && (PF.project && PF.project.name === p.project.name) && shiftKeyOf(PF) === D.shiftKey;
  // 仅“新项目首次进入”才重播点亮引导：换了项目名或开工日视为新项目；同一项目改资料不重播
  const prevKey = PF && PF.project ? (PF.project.name + '|' + ((PF.schedule && PF.schedule.start) || '')) : '';
  const nextKey = p.project.name + '|' + ((p.schedule && p.schedule.start) || '');
  if (!prevKey || prevKey !== nextKey) MEM.tourSeen = false;
  if (keepProgress) { st = deep(ST); st.now = nowIso; st.weatherToday = weatherOf(D); st.tuneBase = baseOfDraft(D); if (!D.live && st.answers) st.answers = st.answers; }
  else st = buildState(p, D, nowIso);
  PF = p; ST = st; MEM.startCode = D.current;
  saveS(); applyTheme();
  $('#onboard').classList.remove('show'); $('#onboard').setAttribute('aria-hidden', 'true');
  sel = { x: null, y: null }; refresh();
  toast('项目已建好：今天按这套规则排');
  if (!MEM.tourSeen) setTimeout(() => { if (!$('#onboard').classList.contains('show')) startTour(); }, 720);
}
$('#onboard').addEventListener('click', e => {
  const ob = e.target.closest('[data-ob]');
  if (ob) {
    const a = ob.dataset.ob;
    if (a === 'next') { syncOnboardInputs(); OB.step = Math.min(4, OB.step + 1); renderOnboard(); $('#onboard').scrollTop = 0; }
    else if (a === 'prev') { syncOnboardInputs(); OB.step = Math.max(1, OB.step - 1); renderOnboard(); $('#onboard').scrollTop = 0; }
    else if (a === 'finish') { syncOnboardInputs(); obFinish(); }
    else if (a === 'cancel') { closeOnboard(); }
    return;
  }
  const jg = e.target.closest('[data-judge]'); if (jg) { obJudge(jg.dataset.judge); return; }
  const fl = e.target.closest('[data-obfold]'); if (fl) { OB.fold = OB.fold || {}; OB.fold[fl.dataset.obfold] = !OB.fold[fl.dataset.obfold]; renderOnboard(); return; }
  const cty = e.target.closest('.cty'); if (cty) { D.country = cty.dataset.v; D.standard = (LOC[D.country] || {}).standard || 'GB'; renderOnboard(); return; }
  const chip = e.target.closest('.chip'); if (chip) {
    if (chip.dataset.toggle) { D.weather[chip.dataset.toggle] = !D.weather[chip.dataset.toggle]; renderOnboard(); return; }
    if (chip.dataset.src) { D.sourcing = chip.dataset.src; D.customs = +chip.dataset.days; renderOnboard(); return; }
    const box = chip.closest('[data-k]'); if (!box) return; const k = box.dataset.k, v = chip.dataset.v;
    if (k === 'type') D.project.type = v; else if (k === 'role') D.project.role = v; else if (k === 'captain') D.captain = v;
    else if (k === 'country') { D.country = v; D.standard = (LOC[v] || {}).standard || 'GB'; }
    else if (k === 'standard') D.standard = v; else if (k === 'site') D.site = v; else if (k === 'season') D.season = v;
    else if (k === 'lang') D.crew.lang = v; else if (k === 'shiftKey') D.shiftKey = v;
    renderOnboard(); return;
  }
  const stb = e.target.closest('.stepper button'); if (stb) {
    const box = stb.closest('.stepper'); const d = +stb.dataset.d;
    if (box.dataset.cert) { const k = box.dataset.cert; D.crew.certs[k] = Math.max(0, Math.min(99, (D.crew.certs[k] || 0) + d)); }
    renderOnboard(); return;
  }
});
$('#onboard').addEventListener('input', e => {
  const t = e.target; if (!t) return;
  if (t.dataset && t.dataset.obroll) {
    const k = t.dataset.obroll, v = +t.value;
    const min = +t.min, max = +t.max;
    t.style.setProperty('--p', Math.max(0, Math.min(100, ((v - min) / Math.max(1, max - min)) * 100)).toFixed(1) + '%');
    const lb = $('#obv_' + k);
    if (k === 'wind') D.weather.wind = v; else if (k === 'temp') D.weather.temp = v; else if (k === 'rain') D.weather.rain = v > 0; else if (k === 'fog') D.weather.fog = v > 0; else if (k === 'size') D.crew.size = v;
    if (lb) lb.innerHTML = k === 'rain' ? (v ? '有雨' : '无雨') : (k === 'fog' ? (v ? '有雾' : '无雾') : v + '<small>' + (k === 'wind' ? '级' : (k === 'temp' ? '℃' : '人')) + '</small>');
    const jgrid = $('#obBody .ob-jgrid');
    if (jgrid && (k === 'wind' || k === 'temp' || k === 'rain' || k === 'fog')) { const jn = judgeNow(); jgrid.querySelectorAll('.ob-j').forEach(b => b.classList.toggle('on', b.dataset.judge === jn)); }
    return;
  }
  if (!t.id) return;
  if (t.id === 'f_name') D.project.name = t.value; else if (t.id === 'f_client') D.project.client = t.value;
  else if (t.id === 'f_start') D.start = t.value; else if (t.id === 'f_end') D.end = t.value;
  else if (t.id === 'f_nowd') { D.nowD = t.value; D.live = false; const cb = $('#f_live'); if (cb) cb.checked = false; }
  else if (t.id === 'f_nowt') { D.nowT = t.value; D.live = false; const cb = $('#f_live'); if (cb) cb.checked = false; }
});
$('#onboard').addEventListener('change', e => {
  const t = e.target; if (!t) return;
  if (t.id === 'f_current') D.current = t.value;
  else if (t.id === 'f_start') D.start = t.value; else if (t.id === 'f_end') D.end = t.value;
  else if (t.id === 'f_live') {
    syncOnboardInputs();
    D.live = !!t.checked;
    if (D.live) { const a = actualNowIso(); D.nowD = a.slice(0, 10); D.nowT = a.slice(11, 16); }
    renderOnboard();
  }
});
function syncOnboardInputs() {
  const n = $('#f_name'); if (n) D.project.name = n.value;
  const c = $('#f_client'); if (c) D.project.client = c.value;
  const s = $('#f_start'); if (s) D.start = s.value;
  const e2 = $('#f_end'); if (e2) D.end = e2.value;
  const cur = $('#f_current'); if (cur) D.current = cur.value;
  const nd = $('#f_nowd'); if (nd) D.nowD = nd.value;
  const nt = $('#f_nowt'); if (nt) D.nowT = nt.value;
  const lv = $('#f_live'); if (lv) D.live = !!lv.checked;
}

/* ================= 首页事件 ================= */
$('#hints').addEventListener('click', e => { const b = e.target.closest('button[data-q]'); if (!b) return; $('#q').value = b.dataset.q; ask(b.dataset.q); });
$('#askForm').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value; if (!v.trim()) { $('#q').focus(); return; } $('#q').value = ''; ask(v); });
let navOpen = false;
function openNav() { navOpen = true; document.body.classList.add('nav-open'); const p = $('#navPop'); if (p) { p.classList.add('open'); p.setAttribute('aria-hidden', 'false'); } const b = $('#btnNav'); if (b) b.setAttribute('aria-expanded', 'true'); }
function closeNav() { navOpen = false; document.body.classList.remove('nav-open'); const p = $('#navPop'); if (p) { p.classList.remove('open'); p.setAttribute('aria-hidden', 'true'); } const b = $('#btnNav'); if (b) b.setAttribute('aria-expanded', 'false'); }
function toggleNav() { if (navOpen) closeNav(); else openNav(); }
$('#btnNav').addEventListener('click', e => { e.stopPropagation(); toggleNav(); });
document.addEventListener('click', e => { if (navOpen && !e.target.closest('#navPop') && !e.target.closest('#btnNav')) closeNav(); });
$('#btnScript').addEventListener('click', () => { closeNav(); showScript(); });
$('#btnHand').addEventListener('click', () => { closeNav(); showHand(); });
$('#btnBook').addEventListener('click', () => { closeNav(); showBook(); });
$('#btnEdit').addEventListener('click', () => { closeNav(); startOnboard(true); });
$('#btnHow').addEventListener('click', () => { closeNav(); showHow(); });
$('#nowStrip').addEventListener('click', goNowCell);
$('#metaLine').addEventListener('click', () => { $('#metaLine').classList.toggle('open'); });
$('#btnTheme').addEventListener('click', toggleTheme);
$('#obTheme').addEventListener('click', e => { e.stopPropagation(); toggleTheme(); });
$('#shClose').addEventListener('click', closeSheet);
$('#mask').addEventListener('click', closeSheet);
$('#askClose').addEventListener('click', closeAsk);
// 回答页：点空白处直接回到十字轴主界面（卡片/思考/落点等正文不算空白，避免误退）
const ASK_KEEP = '.ap-top,.stage,.decide,.mind,.thinkbox,.relwrap,.ans-card,.script,.prep,.actbar,.sched,.acc,.ref,.issue,.kv,.step,button,a,input,textarea,select,label';
$('#askpage').addEventListener('click', e => {
  const ap = $('#askpage'); if (!ap.classList.contains('open')) return;
  if (!isBlankTap(e)) return;
  if (e.target.closest && e.target.closest(ASK_KEEP)) return;
  closeAsk(); toast('已回到主界面 · 十字轴');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (navOpen) closeNav(); else if ($('#askpage').classList.contains('open')) closeAsk(); else if (document.body.classList.contains('sheet-open')) closeSheet(); else if ($('#skyPanel') && $('#skyPanel').classList.contains('open')) closeSkyPanel(); }
});
$('#askBody').addEventListener('click', e => {
  const rb = e.target.closest('[data-rel]'); if (rb) { relAct(+rb.dataset.rel); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'skip') skipAnim();
  else if (act === 'pick') pickChoice(+b.dataset.i);
  else if (act === 'repick') repickAnswer();
  else if (act === 'ask') { const q = b.dataset.q; ask(q); }
  else if (act === 'speak') { const ap = $('#askBody .script'); if (ap) { const parts = Array.prototype.map.call(ap.querySelectorAll('h4'), h4 => { const li = Array.prototype.map.call(h4.nextElementSibling ? h4.nextElementSibling.querySelectorAll('li') : [], x => x.textContent); return { title: h4.textContent, lines: li }; }); lastScriptParts = parts; speak(parts.map(p => p.title + '。' + p.lines.join('。')).join('。')); } }
  else if (act === 'stop') stopSpeech();
  else if (act === 'copy') { const t = $('#askBody .script') ? $('#askBody .script').innerText : ''; copyText(t); }
  else if (act === 'translate') {
    const tgt = translateTarget(); const ap = $('#askBody .script'); if (!tgt || !ap) return;
    const parts = Array.prototype.map.call(ap.querySelectorAll('h4'), h4 => ({ title: h4.textContent, lines: Array.prototype.map.call(h4.nextElementSibling ? h4.nextElementSibling.querySelectorAll('li') : [], x => x.textContent) }));
    b.textContent = '翻译中…'; b.disabled = true;
    translateScript(parts, tgt).then(tp => { const wrap = b.closest('.ans-card'); if (wrap) wrap.innerHTML = scriptCardsHTML(tp, true); toast('已译成' + tgt.name); }).catch(err => { toast('翻译失败：' + ((err && err.message) || err)); b.textContent = '译成' + tgt.name; b.disabled = false; });
  }
});
window.addEventListener('error', e => { try { toast('出错：' + String((e.message || '')).slice(0, 40)); } catch (x) {} });

/* 启动 */
initSpace();
boot().catch(err => {
  document.body.innerHTML = '<div style="padding:40px 20px;font:14px/1.7 system-ui,sans-serif;color:#0F1D2B"><b style="font-size:16px">引擎加载失败</b><br>' + esc(String((err && err.message) || err)) + '</div>';
});
})();
