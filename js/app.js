import { CONFIG } from './config.js';
import { getApi, isDemo } from './api.js?v=24';

/* ================================================================== */
/*  유틸                                                               */
/* ================================================================== */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const DAY = 86400000;
const ymd = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseDay = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
const mdw = (d) => { d = typeof d === 'string' ? parseDay(d) : new Date(d); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`; };
const dot = (d) => { d = typeof d === 'string' ? parseDay(d) : new Date(d); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; };
const startOfDay = (d) => { d = new Date(d); d.setHours(0, 0, 0, 0); return d; };
const todayKey = () => ymd(new Date());
const timeAgo = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return '방금 전';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < DAY / 1000) return `${Math.floor(s / 3600)}시간 전`;
  return mdw(d);
};
const PALETTE = ['#F07C00', '#0A2A4D', '#0077BE', '#2F9E6F', '#8E5CD9', '#C9962E', '#D9486B'];
const colorOf = (name) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const avatar = (name, cls = '') => `<div class="avatar ${cls}" style="background:${colorOf(name)}">${esc(String(name || '?').slice(0, 1))}</div>`;
const ICON = {
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
/** 이름 목록을 '김철수, 이영희 외 2명' 처럼 */
const nameList = (names, max = 3) => names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} 외 ${names.length - max}명`;

/* ================================================================== */
/*  상태                                                               */
/* ================================================================== */
let api;
const S = {
  token: localStorage.getItem('wc_token'),
  code: localStorage.getItem('wc_code'),
  me: null, config: null, sports: [],
  tab: 'home',
  selSport: Number(localStorage.getItem('wc_sport')) || null,
  mine: null,
  board: { all: null, week: null }, scope: 'all',
  feed: null,
  people: null,
  cal: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  day: ymd(new Date()),
  // 홈 '운동 기록하기' 입력값 (다시 그려져도 유지)
  form: { date: ymd(new Date()), group: false, members: [], file: null, preview: null, memo: '' },
};
const G = () => ({ min: S.config?.group_min || 4, pts: S.config?.group_points || 3 });

/* ================================================================== */
/*  공통 UI: 토스트, 시트, 라이트박스                                     */
/* ================================================================== */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

// 시트는 ✕ 버튼, 바깥 탭, 아래로 스와이프, 휴대폰 '뒤로가기' 로 닫힌다
let onSheetClose = null;
let sheetHist = false; // 시트용 history 항목을 쌓았는지
let ignorePop = 0;     // 우리가 직접 history.back() 한 횟수
// 시트·확인 창이 열린 동안 뒤 화면이 같이 스크롤되지 않게 고정한다 (iOS는 overflow:hidden 만으로는 안 막힘)
let lockY = null;
function lockScroll() {
  if (lockY !== null) return;
  lockY = window.scrollY;
  Object.assign(document.body.style, { position: 'fixed', top: `-${lockY}px`, left: '0', right: '0', width: '100%' });
}
function unlockScroll() {
  if (lockY === null) return;
  if (document.querySelector('#sheet-root.open') || document.querySelector('.dialog-root')) return;
  const y = lockY; lockY = null;
  Object.assign(document.body.style, { position: '', top: '', left: '', right: '', width: '' });
  window.scrollTo(0, y);
}
// 바탕(어두운 부분)이나 손잡이를 끌어도 뒤 화면이 움직이지 않게
document.addEventListener('touchmove', (e) => {
  if (e.target.closest?.('.backdrop, .dialog-root') && !e.target.closest('.dialog')) e.preventDefault();
}, { passive: false });

function openSheet(html, { onClose, tall } = {}) {
  const root = $('#sheet-root');
  onSheetClose = null;
  root.innerHTML = `<div class="backdrop"></div><div class="sheet${tall ? ' tall' : ''}" role="dialog" aria-modal="true">
    <div class="sheet-head"><div class="grabber"></div><button class="sheet-x" type="button" aria-label="닫기">${ICON.x}</button></div>
    <div class="sheet-body">${html}</div></div>`;
  root.classList.add('open');
  document.body.classList.add('sheet-open');
  lockScroll();
  fitSheet();
  const sheet = root.querySelector('.sheet');
  root.querySelector('.backdrop').onclick = () => closeSheet();
  sheet.querySelector('.sheet-x').onclick = () => closeSheet();
  swipeToClose(sheet);
  onSheetClose = onClose || null;
  if (!sheetHist) { history.pushState({ sheet: 1 }, ''); sheetHist = true; }
  return sheet;
}
function closeSheet(silent) {
  const root = $('#sheet-root');
  if (!root.classList.contains('open')) return;
  root.classList.remove('open');
  root.innerHTML = '';
  root.style.top = ''; root.style.height = '';
  document.body.classList.remove('sheet-open', 'kb-open');
  unlockScroll();
  if (sheetHist) { sheetHist = false; ignorePop++; history.back(); }
  const f = onSheetClose; onSheetClose = null;
  if (!silent && f) f();
}
// iOS는 키보드가 올라와도 화면 크기가 그대로라 시트가 키보드 뒤로 숨는다 → 보이는 영역에 맞춘다
const vv = window.visualViewport;
function fitSheet() {
  const root = $('#sheet-root');
  if (!vv || !root.classList.contains('open')) return;
  const kb = window.innerHeight - vv.height > 120;
  // 키보드가 올라왔을 때만 보이는 영역에 맞춘다. 그 외엔 화면 전체에 고정
  // (iOS는 위로 튕기는 스크롤 중에도 offsetTop 이 바뀌어, 따라가면 어두운 배경이 밀려 내려감)
  root.style.top = kb ? `${Math.max(0, vv.offsetTop)}px` : '';
  root.style.height = kb ? `${vv.height}px` : '';
  document.body.classList.toggle('kb-open', kb);
  if (kb) document.activeElement?.scrollIntoView?.({ block: 'center' });
}
// 확인 창도 키보드를 뺀 보이는 영역 가운데에 놓는다
function fitDialog() {
  const el = document.querySelector('.dialog-root');
  if (!vv || !el) return;
  el.style.top = `${vv.offsetTop}px`; el.style.height = `${vv.height}px`; el.style.bottom = 'auto';
}
vv?.addEventListener('resize', () => { fitSheet(); fitDialog(); });
vv?.addEventListener('scroll', () => { fitSheet(); fitDialog(); });

function swipeToClose(sheet) {
  const body = sheet.querySelector('.sheet-body');
  let y0 = null, dy = 0, t0 = 0, drag = false;
  const reset = () => { sheet.style.transition = 'transform .2s ease'; sheet.style.transform = ''; };
  sheet.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    if (!e.target.closest('.sheet-head') && body.scrollTop > 0) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); drag = false;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (!drag) {
      if (dy < -4) { y0 = null; return; }   // 위로 = 내용 스크롤
      if (dy < 10) return;
      drag = true; sheet.style.transition = 'none';
    }
    e.preventDefault();
    sheet.style.transform = `translate(-50%, ${dy - 10}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    if (!drag) return;
    const fast = dy / Math.max(1, Date.now() - t0) > 0.5;
    if (dy > 120 || (fast && dy > 40)) {
      sheet.style.transition = 'transform .18s ease-in';
      sheet.style.transform = 'translate(-50%, 100%)';
      setTimeout(() => { if (sheet.isConnected) closeSheet(); }, 170);
    } else reset();
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop--; return; }
  const lb = document.querySelector('.lightbox');
  if (lb) { lb.remove(); if (sheetHist) history.pushState({ sheet: 1 }, ''); return; }
  if (closeDialog()) return;
  if (sheetHist) { sheetHist = false; closeSheet(); return; }
  if (S.tab === 'admin') { S.tab = 'info'; window.scrollTo({ top: 0 }); render(); }
});
// 가운데 뜨는 확인 창 (대화상자)
let dialogDone = null;
function openDialog(html) {
  closeDialog();
  const el = document.createElement('div');
  el.className = 'dialog-root';
  el.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(el);
  lockScroll();
  fitDialog();
  requestAnimationFrame(() => el.classList.add('show'));
  el.onclick = (e) => { if (e.target === el) closeDialog(); };
  return el.querySelector('.dialog');
}
function closeDialog(value = false) {
  const el = document.querySelector('.dialog-root');
  if (!el) return false;
  el.remove();
  unlockScroll();
  const f = dialogDone; dialogDone = null;
  if (f) f(value);
  return true;
}
function confirmDialog(title, desc, okText = '확인', danger = false) {
  return new Promise((resolve) => {
    const d = openDialog(`<h3>${esc(title)}</h3>${desc ? `<p>${desc}</p>` : ''}
      <div class="row"><button class="btn ghost" data-no>취소</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okText)}</button></div>`);
    dialogDone = resolve;
    d.querySelector('[data-no]').onclick = () => closeDialog(false);
    d.querySelector('[data-yes]').onclick = () => closeDialog(true);
  });
}
function promptDialog(title, desc, value = '') {
  return new Promise((resolve) => {
    const d = openDialog(`<h3>${esc(title)}</h3>${desc ? `<p>${esc(desc)}</p>` : ''}
      <input class="input" maxlength="20" value="${esc(value)}" autocomplete="off">
      <div class="row"><button class="btn ghost" data-no>취소</button><button class="btn primary" data-yes>확인</button></div>`);
    dialogDone = resolve;
    const inp = d.querySelector('input');
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
    d.querySelector('[data-no]').onclick = () => closeDialog(null);
    d.querySelector('[data-yes]').onclick = () => closeDialog(inp.value.trim() || null);
    inp.onkeydown = (e) => { if (e.key === 'Enter') closeDialog(inp.value.trim() || null); };
  });
}
function busy(btn, on) {
  if (!btn) return;
  if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span>'; btn.disabled = true; }
  else { btn.innerHTML = btn.dataset.html || btn.innerHTML; btn.disabled = false; }
}
function lightbox(id) {
  const el = document.createElement('div');
  el.className = 'lightbox';
  // 이미 받아 둔 피드 크기 사진을 먼저 보여주고, 큰 사진이 받아지면 바꿔 끼운다
  el.innerHTML = `<img src="${esc(api.photoUrl(id, 600))}" alt="인증 사진"><button class="lb-x" aria-label="닫기">${ICON.x}</button>`;
  const big = new Image();
  big.onload = () => { const im = el.querySelector('img'); if (im) im.src = big.src; };
  big.src = api.photoUrl(id, 1200);
  el.onclick = () => el.remove();
  document.body.appendChild(el);
}
function handleErr(e) {
  console.error(e);
  if (e?.auth) { logout(); toast(e.message); return; }
  toast(e?.message || '문제가 발생했어요');
}

/* ================================================================== */
/*  사진: 선택 → 리사이즈 + 워터마크                                      */
/* ================================================================== */
// 반드시 클릭 핸들러 안에서 동기적으로 호출해야 iOS에서 카메라/앨범이 열린다
function pickPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => { resolve(input.files?.[0] || null); input.remove(); });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    input.click();
  });
}

async function processPhoto(file, label) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('사진을 읽을 수 없어요')); i.src = url; });
    const max = isDemo ? 720 : 1080;   // 1080px면 폰 화면에 충분하고 업로드가 가벼움
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * r), h = Math.round(img.naturalHeight * r);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    // 워터마크: 이름 · 종목 · 날짜 (사진 재사용 방지)
    const fs = Math.max(13, Math.round(Math.min(w, h) * 0.042));
    const bh = fs * 3.4;
    const g = ctx.createLinearGradient(0, h - bh, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.65)');
    ctx.fillStyle = g; ctx.fillRect(0, h - bh, w, bh);
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 ${Math.round(fs * 0.72)}px "Pretendard Variable", -apple-system, sans-serif`;
    ctx.fillStyle = '#FF8A4C';
    ctx.fillText('SBS STARS · WINTER CHALLENGE', fs * 0.8, h - fs * 1.75);
    let fs2 = fs;
    ctx.font = `700 ${fs2}px "Pretendard Variable", -apple-system, sans-serif`;
    while (fs2 > 10 && ctx.measureText(label).width > w - fs * 1.6) {
      fs2 -= 1; ctx.font = `700 ${fs2}px "Pretendard Variable", -apple-system, sans-serif`;
    }
    ctx.fillStyle = '#fff';
    ctx.fillText(label, fs * 0.8, h - fs * 0.6);
    return cv.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const uploadMeta = (kind) => ({ code: S.code, name: S.me.name, kind });

// 사진은 고르는 즉시 뒤에서 미리 올려 둔다 → '저장'을 누르면 기록만 남기면 돼서 빠름
// 워터마크 문구(종목·날짜·인원)가 바뀌면 그 문구로 다시 올린다.
function photoLabel() {
  const f = S.form, sport = currentSport();
  const size = (f.group ? f.members.length : 0) + 1;
  return `${S.me.name} · ${sport ? `${sport.emoji} ${sport.name}` : ''} · ${dot(f.date)}${size > 1 ? ` · 단체 ${size}명` : ''}`;
}
function prepareUpload() {
  const f = S.form;
  if (!f.file || !currentSport()) return null;
  const label = photoLabel(), kind = f.group && f.members.length ? 'group' : 'solo';
  const key = label;
  if (f.upload?.key === key && f.upload.file === f.file) return f.upload.p;
  const file = f.file;
  const p = processPhoto(file, label).then((dataUrl) => api.uploadPhoto(dataUrl, uploadMeta(kind)));
  p.catch(() => {});                                  // 실패하면 저장할 때 다시 시도
  f.upload = { key, file, p };
  return p;
}

/* ================================================================== */
/*  계산                                                               */
/* ================================================================== */
const evStart = () => ymd(S.config.event_start);
const evEnd = () => ymd(S.config.event_end); // 미포함
const inEvent = (day = todayKey()) => !!S.config && day >= evStart() && day < evEnd();
const eventPhase = () => {
  const t = todayKey();
  if (t < evStart()) return 'before';
  if (t >= evEnd()) return 'after';
  return 'during';
};
function ddayChip() {
  const ph = eventPhase();
  const days = (a, b) => Math.round((parseDay(a) - parseDay(b)) / DAY);
  if (ph === 'before') return `<span class="dday"><span class="dd-l">이벤트 시작 </span><b>D-${days(evStart(), todayKey())}</b></span>`;
  if (ph === 'during') {
    const left = days(evEnd(), todayKey()) - 1;
    return `<span class="dday"><span class="dd-l">종료까지 </span><b>${left === 0 ? 'D-DAY' : `D-${left}`}</b></span>`;
  }
  return '<span class="dday">이벤트 종료 · <b>3월 시상</b></span>';
}
function myStats() {
  const ok = (S.mine || []).filter((r) => r.credited > 0);
  return {
    total: ok.reduce((a, r) => a + r.credited, 0),
    records: ok.length,
    groups: ok.filter((r) => r.group_id).length,
    rank: S.board.all?.find((r) => r.id === S.me.id),
    participants: S.board.all?.length || 0,
  };
}
/** 날짜별: 기록 목록과 횟수(무효 제외, 연습 포함) */
function byDay() {
  const map = {};
  (S.mine || []).forEach((r) => {
    const e = (map[r.day] ||= { pts: 0, list: [] });
    e.list.push(r);
    if (r.status === 'ok') e.pts += r.points;
  });
  return map;
}
function streak(map) {
  let n = 0;
  const d = startOfDay(new Date());
  if (!map[ymd(d)]?.pts) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터
  while (map[ymd(d)]?.pts > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const level = (n) => (!n ? 0 : n < 2 ? 1 : n < 3 ? 2 : n < 5 ? 3 : 4);
const currentSport = () => S.sports.find((s) => s.id === S.selSport) || S.sports[0];

/* ================================================================== */
/*  컴포넌트                                                            */
/* ================================================================== */
const thumb = (id) => (id ? `<img class="thumb" src="${esc(api.photoUrl(id, 200))}" data-action="photo" data-id="${esc(id)}" loading="lazy" alt="">` : '');

function recordTags(r) {
  const t = [];
  if (r.status === 'void') t.push('<span class="tag red">무효</span>');
  if (r.group_id) t.push(`<span class="tag">👥 단체 ${r.group_size}명</span>`);
  if (r.status === 'ok') {
    if (!r.in_period) t.push('<span class="tag gray">연습 · 랭킹 미반영</span>');
    else t.push(`<span class="tag orange">+${r.points}회</span>`);
  }
  return t.join('');
}
function recordItem(r) {
  const sub = r.group_id ? `함께: ${esc(nameList(r.members || []))}${r.mine ? '' : ' (다른 회원이 등록)'}` : '';
  return `<div class="session">
    <div class="s-emoji">${esc(r.sport_emoji)}</div>
    <div class="s-body">
      <div class="s-title"><b>${esc(r.sport_name)}</b>${recordTags(r)}</div>
      ${sub ? `<small>${sub}</small>` : ''}
      ${r.memo ? `<small class="memo">${esc(r.memo)}</small>` : ''}
    </div>
    <div class="s-photos">${thumb(r.photo)}</div>
    <button class="icon-btn" data-action="del" data-id="${esc(r.id)}" aria-label="삭제">${ICON.trash}</button>
  </div>`;
}

/* ================================================================== */
/*  화면: 로그인                                                         */
/* ================================================================== */
function viewLogin() {
  return `<div class="login">
    <div class="login-hero">
      <img class="login-badge" src="img/stars-badge.svg?v=24" alt="SBS STARS">
      <p class="eyebrow">SBS STARS · Winter Challenge 2027</p>
      <h1>${esc(CONFIG.EVENT_TITLE)}</h1>
      <span class="pill">1.1 – 2.28 · 운동 횟수 랭킹전</span>
    </div>
    <form id="login-form" class="card stack" autocomplete="off">
      <label class="field">이름<input name="name" required maxlength="20" placeholder="등록된 이름 (실명)" value="${esc(localStorage.getItem('wc_name') || '')}" autocomplete="off"></label>
      <label class="field">PIN 4자리<input name="pin" required type="text" inputmode="numeric" maxlength="4" placeholder="숫자 4자리" autocomplete="off" autocorrect="off" spellcheck="false" class="pin-input"></label>
      <button class="btn primary big" type="submit">입장하기</button>
      <p class="hint">운영진이 등록한 STARS 회원만 들어올 수 있어요.<br>처음이면 지금 입력한 4자리가 내 PIN이 돼요.<br>한 번 들어오면 이 기기에서는 로그인이 유지돼요.</p>
      ${isDemo ? '<span class="demo-badge">데모 모드 · <b>김도윤</b>·<b>이서연</b> 등 + 아무 PIN</span>' : ''}
    </form>
  </div>`;
}

/* ================================================================== */
/*  화면: 홈                                                            */
/* ================================================================== */
function viewHome() {
  const st = myStats();
  const map = byDay();
  const tk = todayKey();
  const today = map[tk]?.list || [];
  // 이번 주(월~일)
  const mon = startOfDay(new Date()); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon.getTime() + i * DAY); return { d, n: map[ymd(d)]?.pts || 0 }; });
  const wMax = Math.max(3, ...week.map((w) => w.n));
  const wTotal = week.reduce((a, w) => a + w.n, 0);

  return `
  <header class="hero">
    <div class="hero-top">
      <img class="hero-emblem" src="img/stars-badge.svg?v=24" alt="">
      <div class="hero-club"><b>SBS STARS</b><span>Winter Challenge</span></div>
      ${ddayChip()}
      <button class="hero-menu" data-action="menu" aria-label="메뉴">${ICON.menu}</button>
    </div>
    <h1 class="hero-hi">${esc(S.me.name)}님,<br>${today.length ? '오늘 운동 완료! 🔥' : '오늘도 땀 흘려볼까요?'}</h1>
    <div class="hero-stats">
      <div><small>인정 횟수</small><b>${st.total}<i>회</i></b></div>
      <div><small>단체 인증</small><b>${st.groups}<i>번</i></b></div>
      <div data-action="tab" data-tab="rank"><small>내 순위 ›</small><b>${st.rank && st.total ? `${st.rank.rank}<i>위</i>` : '–'}</b>${st.participants ? `<em>/ ${st.participants}명</em>` : ''}</div>
    </div>
  </header>
  ${S.notice ? `<div class="notice-card"><b>📢 공지</b><p>${esc(S.notice)}</p></div>` : ''}
  ${isDemo ? '<div class="demo-strip">🧪 데모 모드 — 기록은 이 브라우저에만 저장돼요. 다른 참가자는 가짜 데이터예요.</div>' : ''}

  <button class="log-cta ${today.length ? 'done' : ''}" data-action="tab" data-tab="log">
    <span class="lc-ico">${today.length ? '🔥' : '📸'}</span>
    <span class="lc-txt"><b>${today.length ? `오늘 ${today.reduce((a, r) => a + (r.credited || r.points || 0), 0) || today.length}회 기록 완료!` : '오늘 운동 기록하기'}</b>
      <small>${today.length ? '하나 더 기록하기 · 하루에 몇 번이든 OK' : '사진 한 장이면 끝 · 4명 이상 단체면 각자 3회'}</small></span>
    <span class="lc-plus">＋</span>
  </button>

  <section class="card">
    <div class="card-head"><h2>이번 주</h2><span class="sub">${wTotal}회</span></div>
    <div class="week">
      ${week.map((w) => `<div class="col ${ymd(w.d) === tk ? 'today' : ''}">
        <span class="v">${w.n || ''}</span>
        <div class="bar ${w.n ? 'on' : ''}" style="height:${Math.max(8, (w.n / wMax) * 82)}px"></div>
        <span class="lbl">${WD[w.d.getDay()]}</span></div>`).join('')}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h2>오늘의 기록</h2><span class="sub">${mdw(tk)}</span></div>
    ${S.mine === null ? '<div class="skeleton" style="height:60px"></div>'
      : today.length ? `<div class="list">${today.map((r) => recordItem(r)).join('')}</div>`
      : '<div class="empty"><span class="big-emoji">🌙</span>아직 오늘 기록이 없어요</div>'}
  </section>

  <button class="guide-link" data-action="menu"><span>📖</span><b>이벤트 안내 · 규칙</b>${ICON.right}</button>`;
}

/* ---------- 운동 기록하기 (홈 메인) ---------- */
function dateLabel(k) {
  const tk = todayKey(), yest = ymd(new Date(Date.now() - DAY));
  return k === tk ? '오늘' : k === yest ? '어제' : `${parseDay(k).getMonth() + 1}/${parseDay(k).getDate()}`;
}
/* ---------- 기록 화면 (하단 가운데 ＋) ---------- */
function viewLog() {
  return `<div class="page-head"><div><h1>운동 기록하기</h1><span class="sub">1건 = 1회 · 단체 ${G().min}명↑ 각자 ${G().pts}회</span></div>${menuBtn()}</div>
  ${isDemo ? '<div class="demo-strip">🧪 데모 모드 — 기록은 이 브라우저에만 저장돼요.</div>' : ''}
  ${logCard()}`;
}

/* ---------- 종목: 자주 쓰는 순서 + 똑똑한 검색 ---------- */
// 내가 많이 기록한 종목 → 최근에 쓴 종목 → 기본 순서
function sportsByUse() {
  const use = {};
  (S.mine || []).forEach((r) => {
    const u = (use[r.sport_id] ||= { n: 0, last: '' });
    u.n++; if (r.day > u.last) u.last = r.day;
  });
  return S.sports.map((s, i) => ({ s, i, u: use[s.id] || { n: 0, last: '' } }))
    .sort((a, b) => b.u.n - a.u.n || b.u.last.localeCompare(a.u.last) || a.i - b.i)
    .map((x) => x.s);
}
const SPORT_ALIAS = {
  '농구': '바스켓 농구공 슛 basketball',
  '헬스': '웨이트 짐 gym pt 피티 근력 근육 크로스핏 헬스장 fitness',
  '러닝': '달리기 조깅 마라톤 런닝 뛰기 run running',
  '축구·풋살': '축구 풋살 공차기 soccer football',
  '배드민턴': '민턴 badminton',
  '수영': '수영장 swim swimming',
  '자전거': '사이클 라이딩 따릉이 bike cycling',
  '요가·필라테스': '요가 필라테스 스트레칭 yoga pilates',
  '테니스': 'tennis',
  '골프': '스크린골프 라운딩 golf',
  '복싱': '권투 킥복싱 boxing',
  '등산': '산책 걷기 하이킹 트레킹 hiking',
};
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const choseong = (t) => [...t].map((c) => {
  const k = c.charCodeAt(0) - 0xAC00;
  return k >= 0 && k < 11172 ? CHO[Math.floor(k / 588)] : c;
}).join('');
const norm = (t) => String(t).toLowerCase().replace(/[\s·.,-]/g, '');
/** 검색어에 맞는 종목 (이름 > 초성 > 비슷한 말 순으로 점수) */
function searchSports(q) {
  const n = norm(q);
  if (!n) return sportsByUse();
  const onlyCho = /^[ㄱ-ㅎ]+$/.test(n);
  return sportsByUse().map((s) => {
    const name = norm(s.name), alias = norm(SPORT_ALIAS[s.name] || '');
    let score = 0;
    if (name.startsWith(n)) score = 4;
    else if (name.includes(n)) score = 3;
    else if (onlyCho && choseong(name).includes(n)) score = 2;
    else if (alias.includes(n) || (onlyCho && choseong(alias).includes(n))) score = 1;
    return { s, score };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).map((x) => x.s);
}
// 이름 검색: 글자 일부 또는 초성(ㄱㄴ)으로
function nameMatch(name, term) {
  return name.includes(term) || (/^[ㄱ-ㅎ]+$/.test(term) && choseong(name).includes(term));
}
function sportSheet() {
  const cur = currentSport();
  const used = new Set((S.mine || []).map((r) => r.sport_id));
  const sh = openSheet(`<h3>종목 찾기</h3>
    <div class="p-search"><input class="input" id="sp-q" type="search" placeholder="🔍 종목 검색 (예: 웨이트, ㅂㄷ)"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></div>
    <div id="sp-list"></div>`, { tall: true });
  const q = sh.querySelector('#sp-q'), list = sh.querySelector('#sp-list');
  const tile = (s) => `<button class="sp-tile ${cur && s.id === cur.id ? 'on' : ''}" data-id="${s.id}"><span>${esc(s.emoji)}</span><b>${esc(s.name)}</b></button>`;
  const draw = () => {
    const term = q.value.trim();
    const found = searchSports(term);
    const recent = term ? [] : sportsByUse().filter((s) => used.has(s.id)).slice(0, 4);
    const exact = S.sports.some((s) => norm(s.name) === norm(term));
    list.innerHTML = `
      ${recent.length ? `<p class="sp-lbl">자주 쓴 종목</p><div class="sp-grid">${recent.map(tile).join('')}</div><p class="sp-lbl">전체 종목</p>` : ''}
      ${found.length ? `<div class="sp-grid">${found.map(tile).join('')}</div>` : `<div class="empty">‘${esc(term)}’ 종목이 없어요.</div>`}
      ${term && !found.length && !exact && term.length <= 20 && !/^[ㄱ-ㅎ]+$/.test(term)
        ? `<button class="btn ghost sp-add" data-add="${esc(term)}">＋ ‘${esc(term)}’ 새 종목으로 추가</button>`
        : !term ? '<button class="btn ghost sp-add" data-add="">＋ 찾는 종목이 없어요 · 새 종목 추가</button>' : ''}`;
  };
  q.oninput = draw;
  q.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = list.querySelector('.sp-tile, .sp-add');
    if (q.value.trim() && first) first.click(); else q.blur();
  };
  list.onclick = (e) => {
    const t = e.target.closest('.sp-tile');
    if (t) {
      S.selSport = Number(t.dataset.id); localStorage.setItem('wc_sport', S.selSport);
      closeSheet(); render();
      const on = $('.log .chips .on'); on?.scrollIntoView({ inline: 'center', block: 'nearest' });
      return;
    }
    const a = e.target.closest('.sp-add');
    if (a) actions['add-sport']({ dataset: { name: a.dataset.add } });  // 시트를 닫지 않고 내용만 바꿈 (뒤로가기 기록이 꼬이지 않게)
  };
  draw();
}

function logCard() {
  const f = S.form;
  const g = G();
  const cur = currentSport();
  const tk = todayKey(), yest = ymd(new Date(Date.now() - DAY));
  const other = f.date !== tk && f.date !== yest;
  const size = f.members.length + 1;
  const off = S.config && !inEvent(f.date);
  return `<section class="card log" id="log">
    <div class="chips">
      <button class="chip search" data-action="sport-search" aria-label="종목 찾기">🔍</button>
      ${sportsByUse().map((s) => `<button class="chip ${cur && s.id === cur.id ? 'on' : ''}" data-action="sport" data-id="${s.id}">${esc(s.emoji)} ${esc(s.name)}</button>`).join('')}
    </div>
    <div class="f-row"><span class="f-lbl">날짜</span>
      <div class="seg">
        <button class="${f.date === tk ? 'on' : ''}" data-action="f-date" data-day="${tk}">오늘</button>
        <button class="${f.date === yest ? 'on' : ''}" data-action="f-date" data-day="${yest}">어제</button>
        <label class="seg-date ${other ? 'on' : ''}">📅 ${other ? dateLabel(f.date) : '다른 날'}<input type="date" id="f-date" value="${f.date}" max="${tk}"></label>
      </div></div>
    <div class="f-row"><span class="f-lbl">누구와</span>
      <div class="seg">
        <button class="${f.group ? '' : 'on'}" data-action="f-mode" data-group="0">혼자</button>
        <button class="${f.group ? 'on' : ''}" data-action="f-mode" data-group="1">👥 STARS 단체</button>
      </div></div>
    ${f.group ? `<div class="group-box">
      <div class="members">
        <span class="m-chip me">${esc(S.me.name)} (나)</span>
        ${f.members.map((n, i) => `<span class="m-chip">${esc(n)}<button data-action="f-unmember" data-i="${i}" aria-label="${esc(n)} 빼기">×</button></span>`).join('')}
        <button class="m-add" data-action="f-people">＋ 함께한 사람</button>
      </div>
      <p class="g-hint ${size >= g.min ? 'ok' : ''}">${size >= g.min
        ? `✅ 나 포함 <b>${size}명</b> — 모두 각자 <b>${g.pts}회</b>씩 인정돼요`
        : `나 포함 <b>${size}명</b> · <b>${g.min - size}명</b> 더 추가하면 각자 ${g.pts}회씩 인정돼요`}</p>
    </div>` : ''}
    <button type="button" class="photo-drop ${f.preview ? 'filled' : ''}" data-action="f-photo">
      ${f.preview ? `<img src="${f.preview}" alt=""><span class="re">다시 선택</span>`
        : `<span class="ic">📸</span><b>인증 사진 1장</b><small>${f.group ? '함께한 사람들이 나오게 찍어주세요' : '운동 중이거나 운동한 곳이 보이게 찍어주세요'}</small>`}
    </button>
    <input class="input" id="f-memo" maxlength="60" placeholder="메모 (선택) 예: 퇴근 후 회사 앞 헬스장" value="${esc(f.memo)}">
    ${off ? '<div class="notice">ℹ️ <span>이벤트 기간이 아닌 날이라 <b>연습 기록</b>으로 저장돼요. (랭킹 미반영)</span></div>' : ''}
    <button class="btn primary big" data-action="f-save">${f.group && size >= g.min ? `단체 기록 저장 · 각자 +${g.pts}회` : '기록 저장 · +1회'}</button>
  </section>`;
}

/* ================================================================== */
/*  화면: 캘린더                                                         */
/* ================================================================== */
function viewCal() {
  const m = S.cal, y = m.getFullYear(), mo = m.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const lead = new Date(y, mo, 1).getDay();
  const map = byDay();
  const tk = todayKey();
  let monthPts = 0, monthDays = 0, monthGroups = 0;
  for (let d = 1; d <= days; d++) {
    const e = map[ymd(new Date(y, mo, d))];
    if (e?.pts) { monthPts += e.pts; monthDays++; monthGroups += e.list.filter((r) => r.status === 'ok' && r.group_id).length; }
  }
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="day pad"></div>');
  for (let d = 1; d <= days; d++) {
    const k = ymd(new Date(y, mo, d)), e = map[k];
    const cls = [`l${level(e?.pts)}`, k === tk ? 'today' : '', k === S.day ? 'sel' : '', inEvent(k) ? '' : 'off'].join(' ');
    cells.push(`<button class="day ${cls}" data-action="day" data-day="${k}">${d}${e?.pts ? `<span class="m">${e.pts}회</span>` : ''}</button>`);
  }
  const sel = map[S.day]?.list || [];
  const st = streak(map);

  return `
  <div class="page-head"><h1>내 운동 캘린더</h1><div class="ph-r">${st ? `<span class="streak">🔥 ${st}일 연속</span>` : ''}${menuBtn()}</div></div>
  <section class="card">
    <div class="card-head">
      <div class="cal-nav">
        <button class="icon-btn" data-action="month" data-d="-1" aria-label="이전 달">${ICON.left}</button>
        <b>${y}년 ${mo + 1}월</b>
        <button class="icon-btn" data-action="month" data-d="1" aria-label="다음 달">${ICON.right}</button>
      </div>
    </div>
    <div class="summary">
      <div><small>운동한 날</small><b>${monthDays}일</b></div>
      <div><small>횟수</small><b>${monthPts}회</b></div>
      <div><small>단체 인증</small><b>${monthGroups}번</b></div>
    </div>
    <div class="cal-grid">
      ${WD.map((w) => `<div class="wd">${w}</div>`).join('')}
      ${cells.join('')}
    </div>
    <div class="legend">적게 <span style="background:#FFEBCC"></span><span style="background:#FFD08A"></span><span style="background:#FFAA33"></span><span style="background:#F07C00"></span> 많이</div>
  </section>
  <section class="card">
    <div class="card-head"><h2>${mdw(S.day)}</h2><span class="sub">${map[S.day]?.pts ? `${map[S.day].pts}회` : ''}</span></div>
    ${S.day <= tk ? `<button class="btn ghost small add-day" data-action="log-day" data-day="${S.day}">＋ 이 날 운동 기록하기</button>` : ''}
    ${S.mine === null ? '<div class="skeleton" style="height:60px"></div>'
      : sel.length ? `<div class="list">${sel.map((r) => recordItem(r)).join('')}</div>`
      : '<div class="empty"><span class="big-emoji">🗓️</span>이 날은 기록이 없어요</div>'}
  </section>`;
}

/* ================================================================== */
/*  화면: 랭킹                                                          */
/* ================================================================== */
function viewRank() {
  const rows = S.board[S.scope];
  const g = G();
  const head = `<div class="page-head"><h1>랭킹</h1>
    <div class="ph-r"><div class="seg"><button class="${S.scope === 'all' ? 'on' : ''}" data-action="scope" data-scope="all">전체</button><button class="${S.scope === 'week' ? 'on' : ''}" data-action="scope" data-scope="week">이번 주</button></div>${menuBtn()}</div></div>`;
  if (!rows) return head + '<div class="skeleton" style="height:230px;border-radius:26px"></div><div class="skeleton" style="height:300px"></div>';

  const ranked = rows.filter((r) => r.total > 0);
  const top = [ranked[1], ranked[0], ranked[2]];
  const medal = ['🥈', '🥇', '🥉'], cls = ['r2', 'r1', 'r3'];
  const meRow = rows.find((r) => r.id === S.me.id);
  const above = meRow && meRow.total > 0 ? ranked.filter((r) => r.total > meRow.total).pop() : ranked[ranked.length - 1];

  return `${head}
  <section class="podium">
    ${top.map((r, i) => r ? `<div class="p-col ${cls[i]}">
        <span class="medal">${medal[i]}</span>${avatar(r.name, i === 1 ? 'lg' : '')}
        <span class="nm">${esc(r.name)}</span><span class="tm">${r.total}회</span>
        <div class="stand">${r.rank}</div></div>`
      : `<div class="p-col ${cls[i]} empty-slot"><span class="medal">${medal[i]}</span>${avatar('?', i === 1 ? 'lg' : '')}<span class="nm">도전자 대기</span><span class="tm">&nbsp;</span><div class="stand"></div></div>`).join('')}
  </section>

  ${meRow ? `<section class="card my-rank">
      <div class="big">${meRow.total ? meRow.rank : '–'}<small>${meRow.total ? '위' : ''}</small></div>
      <div style="flex:1;min-width:0">
        <b>${meRow.total ? `${meRow.total}회 · 단체 ${meRow.groups}번` : '아직 랭킹에 반영된 기록이 없어요'}</b>
        <small class="hint" style="display:block">${meRow.total && meRow.rank === 1 ? '1위를 지키고 있어요! 👑'
          : above ? `${esc(above.name)}님까지 <b style="color:var(--orange)">${above.total - meRow.total + 1}회</b> 남았어요` : '첫 운동을 기록해 보세요'}</small>
        ${above && meRow.total ? `<div class="gap-bar"><div style="width:${Math.min(100, (meRow.total / above.total) * 100)}%"></div></div>` : ''}
      </div></section>` : ''}

  <section class="card">
    <div class="card-head"><h2>${S.scope === 'week' ? '이번 주 순위' : '전체 순위'}</h2>
      <button class="icon-btn" data-action="refresh-rank" aria-label="새로고침">${ICON.refresh}</button></div>
    <div class="list">
      ${rows.map((r) => `<div class="rank-row ${r.id === S.me.id ? 'me' : ''}">
        <span class="no">${r.total ? r.rank : '–'}</span>${avatar(r.name, 'sm')}
        <div class="who"><b>${esc(r.name)}</b>${r.id === S.me.id ? '<span class="me-badge">나</span>' : ''}
          <small>${r.days}일 운동${r.groups ? ` · 단체 ${r.groups}번` : ''}${r.last_emoji ? ` · 최근 ${esc(r.last_emoji)}` : ''}</small></div>
        <span class="tm">${r.total}회</span></div>`).join('') || '<div class="empty">아직 참가자가 없어요</div>'}
    </div>
    <p class="hint" style="margin-top:12px">이벤트 기간 내 인정 횟수 합계 기준이에요. 기록 1건 = 1회, STARS 회원 ${g.min}명 이상 단체 인증 = 각자 ${g.pts}회.</p>
  </section>`;
}

/* ================================================================== */
/*  화면: 피드                                                          */
/* ================================================================== */
function viewFeed() {
  const f = S.feed;
  const head = `<div class="page-head"><h1>운동 피드</h1><div class="ph-r"><button class="icon-btn" data-action="refresh-feed" aria-label="새로고침">${ICON.refresh}</button>${menuBtn()}</div></div>`;
  if (!f) return head + '<div class="skeleton" style="height:320px"></div>';
  return `${head}
  ${f.length ? f.map((s) => `<article class="card feed-card">
      <div class="feed-head">${avatar(s.creator_name)}
        <div class="who"><b>${esc(s.creator_name)}</b><small>${esc(s.sport_emoji)} ${esc(s.sport_name)} · ${mdw(s.day)}</small></div>
        <span class="feed-dur">${s.group_size > 1 ? `👥 ${s.group_size}명` : ''}</span></div>
      ${s.photo ? `<div class="feed-photos one"><div class="ph"><img src="${esc(api.photoUrl(s.photo, 600))}" data-action="photo" data-id="${esc(s.photo)}" loading="lazy" alt="">
        <span class="end">${s.group_size > 1 ? `단체 · 각자 +${s.points}회` : `+${s.points}회`}</span></div></div>` : ''}
      ${s.group_size > 1 ? `<p class="muted" style="margin-top:10px">👥 ${esc(s.members.join(', '))}</p>` : ''}
      ${s.memo ? `<p class="muted" style="margin-top:6px">${esc(s.memo)}</p>` : ''}
      <p class="hint" style="margin-top:6px">${timeAgo(s.created_at)} 등록</p>
    </article>`).join('') : '<section class="card"><div class="empty"><span class="big-emoji">📷</span>아직 올라온 운동 인증이 없어요.<br>첫 번째 주인공이 되어보세요!</div></section>'}`;
}

/* ================================================================== */
/*  화면: 안내                                                          */
/* ================================================================== */
function viewInfo() {
  const g = G();
  const start = parseDay(evStart()), endIncl = new Date(parseDay(evEnd()).getTime() - DAY);
  const total = parseDay(evEnd()) - start;
  const pct = Math.max(0, Math.min(100, ((Date.now() - start) / total) * 100));
  return `
  <div class="admin-head"><button class="icon-btn" data-action="menu-back" aria-label="뒤로">${ICON.left}</button><h1>내 정보 · 안내</h1></div>
  <section class="poster">
    <img class="badge" src="img/stars-badge.svg?v=24" alt="SBS STARS">
    <p class="eyebrow">SBS STARS · 농구 동호회</p>
    <h1>${esc(CONFIG.EVENT_TITLE)}</h1>
    <p>추운 겨울에도 멈추지 않는 STARS.<br>두 달 동안 가장 많이 운동한 사람은 누구?</p>
    <div class="period">🗓️ ${dot(start)} – ${dot(endIncl)}</div>
    <div class="progress"><div class="track"><div style="width:${pct}%"></div></div>
      <small><span>${eventPhase() === 'before' ? '시작 전' : eventPhase() === 'after' ? '종료' : `${Math.round(pct)}% 진행`}</span><span>3월 시상</span></small></div>
  </section>

  <section class="card">
    <div class="card-head"><h2>이벤트 개요</h2></div>
    <ul class="rules">
      <li><span><b>농구·헬스·러닝 등 모든 운동</b>이 인정돼요. 목록에 없으면 종목을 직접 추가하세요.</span></li>
      <li><span>순위는 <b>운동 인증 횟수의 합계</b>로 정해요. 운동 시간은 상관없어요.</span></li>
      <li><span>운동하고 <b>사진 1장</b>으로 인증하면 <b>1회</b>. 하루에 여러 번 해도 모두 인정돼요.</span></li>
      <li><span>👥 <b>STARS 회원 ${g.min}명 이상 단체 운동</b>을 인증하면 <b>참여자 각자 ${g.pts}회</b>로 인정돼요.</span></li>
    </ul>
  </section>

  <section class="card">
    <div class="card-head"><h2>🏆 시상 <span class="hint">3월 진행</span></h2></div>
    <div class="prize"><div class="medal g">🥇</div><div class="what"><b>1위</b><small>농구 용품</small></div><div class="amt">30만원 상당</div></div>
    <div class="prize"><div class="medal s">🥈</div><div class="what"><b>2위</b><small>농구 용품</small></div><div class="amt">20만원 상당</div></div>
    <div class="prize"><div class="medal b">🥉</div><div class="what"><b>3위</b><small>농구 용품</small></div><div class="amt">10만원 상당</div></div>
    <div class="prize"><div class="medal all">🧦</div><div class="what"><b>참가자 전원</b><small>기간 내 1회 이상 기록</small></div><div class="amt" style="font-size:15px">브릭 농구양말</div></div>
  </section>

  <section class="card">
    <div class="card-head"><h2>📸 기록 방법</h2></div>
    <ol class="steps" style="margin:0;padding:0">
      <li><span><b>하단 가운데 ＋ 버튼</b><small>종목과 날짜를 고르세요. 지난 날짜도 캘린더에서 기록할 수 있어요.</small></span></li>
      <li><span><b>인증 사진 1장</b><small>운동 중이거나 운동한 곳이 보이는 사진이면 돼요. 앨범 사진도 OK.</small></span></li>
      <li><span><b>단체 운동이면 ‘STARS 단체’</b><small>함께한 사람을 나 포함 ${g.min}명 이상 고르면, 한 명만 올려도 모두에게 ${g.pts}회씩 기록돼요.</small></span></li>
    </ol>
  </section>

  <section class="card">
    <div class="card-head"><h2>규칙</h2></div>
    <ul class="rules">
      <li>사진에는 이름·종목·날짜가 자동으로 새겨져요. 운동하는 모습이나 장소가 보이게 찍어주세요.</li>
      <li>단체 인증 사진에는 함께한 사람들이 나오게 찍어주세요. 단체 기록은 한 명만 올리면 돼요. (같은 운동을 여러 명이 중복으로 올리지 마세요)</li>
      <li>참여는 운영진이 등록한 STARS 회원만 할 수 있어요. 함께한 사람 목록에 이름이 없으면 운영진에게 등록을 요청하세요.</li>
      <li>로그인은 이름 + PIN 4자리예요. 처음 들어올 때 입력한 번호가 내 PIN이 돼요. PIN을 잊었다면 운영진에게 초기화를 부탁하세요.</li>
      <li>이벤트 기간(${dot(start)}~${dot(endIncl)}) 밖의 기록은 연습 기록으로만 남아요.</li>
      <li>인증이 부적절하거나 중복된 기록은 운영진이 무효 처리할 수 있어요.</li>
    </ul>
  </section>

  <section class="card">
    <div class="profile">${avatar(S.me.name, 'lg')}<div><b>${esc(S.me.name)}</b><p class="hint">SBS STARS · 챌린지 참가 중</p></div></div>
    <div class="menu">
      <button data-action="a2hs">홈 화면에 앱 추가하기</button>
      <button data-action="admin">운영진 메뉴</button>
      ${isDemo ? '<button data-action="reset-demo">데모 데이터 초기화</button>' : ''}
      <button class="danger" data-action="logout">로그아웃</button>
    </div>
  </section>`;
}

/* ================================================================== */
/*  렌더 & 데이터 로딩                                                   */
/* ================================================================== */
const VIEWS = { log: viewLog, home: viewHome, cal: viewCal, rank: viewRank, feed: viewFeed, info: viewInfo, admin: viewAdmin };
function render() {
  const view = $('#view');
  const bar = $('#tabbar');
  if (!S.me) { bar.hidden = true; view.innerHTML = viewLogin(); return; }
  bar.hidden = false;
  bar.classList.remove('away');
  const chipX = $('.log .chips')?.scrollLeft;
  view.innerHTML = VIEWS[S.tab]();
  const chips = $('.log .chips');
  if (chips) {
    if (chipX != null) chips.scrollLeft = chipX;
    else { const on = chips.querySelector('.on'); if (on && on.offsetLeft > chips.clientWidth - 60) chips.scrollLeft = on.offsetLeft - 18; }
  }
  bar.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
}
const rerender = (...tabs) => { if (S.me && tabs.includes(S.tab)) render(); };

async function loadMine() {
  try { S.mine = await api.myRecords(S.token); } catch (e) { return handleErr(e); }
  rerender('home', 'cal');
}
async function loadBoard(scope = S.scope) {
  try { S.board[scope] = await api.leaderboard(S.token, scope); } catch (e) { return handleErr(e); }
  rerender('home', 'rank');
}
async function loadFeed() {
  try { S.feed = await api.feed(S.token, 40); } catch (e) { return handleErr(e); }
  rerender('feed');
}
function refreshAll() {
  loadMine();
  loadBoard('all');
  if (S.board.week) loadBoard('week');
  if (S.feed) loadFeed();
  S.people = null;
}

function applyBoot(b) {
  S.me = b.me; S.config = b.config; S.sports = b.sports;
  if (b.code) { S.code = b.code; localStorage.setItem('wc_code', b.code); }
  S.notice = b.notice || null;
  if (!S.sports.some((s) => s.id === S.selSport)) S.selSport = S.sports[0]?.id ?? null;
}

// 공지 링크(?c=초대코드) — 처음 가입할 때 초대코드를 대신 넣어준다
// 로그인 링크(?k=토큰&c=초대코드) — iOS 홈 화면 앱은 Safari와 저장소가 달라서 이 링크로 로그인을 넘겨준다
function takeLoginLink() {
  const q = new URLSearchParams(location.search);
  const k = q.get('k'), c = q.get('c');
  if (!k && !c) return;
  if (c) { S.code = c.trim(); localStorage.setItem('wc_code', S.code); }
  if (k && /^[0-9a-f-]{36}$/i.test(k)) { S.token = k; localStorage.setItem('wc_token', k); }
  history.replaceState(null, '', location.pathname);
}

// 서비스 워커 등록 (화면 파일 저장 → 빠른 실행, 안드로이드 '앱 설치' 지원)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

async function boot() {
  takeLoginLink();
  try {
    api = await getApi();
  } catch (e) {
    $('#view').innerHTML = `<div class="card empty">서버 연결에 실패했어요.<br>${esc(e.message)}</div>`;
    return;
  }
  if (!S.token) return render();
  try {
    applyBoot(await api.bootstrap(S.token));
  } catch (e) {
    if (e.auth) { logout(); return; }
    $('#view').innerHTML = `<div class="card empty"><span class="big-emoji">📡</span>연결에 실패했어요<br><small>${esc(e.message)}</small><br><br><button class="btn primary" onclick="location.reload()">다시 시도</button></div>`;
    return;
  }
  render();
  refreshAll();
  navigator.storage?.persist?.().catch(() => {});
  if (S.me && !S.me.has_pin) setTimeout(pinSheet, 600);
}

// PIN 없이 가입했던 참가자에게 PIN 정하기
function pinSheet() {
  const sh = openSheet(`<h3>🔒 PIN 4자리를 정해 주세요</h3>
    <p class="muted">다른 기기에서 다시 들어올 때 <b>이름 + PIN</b>으로 로그인해요. 다른 사람이 내 이름으로 들어오는 것도 막아줘요.</p>
    <input class="input pin-input" id="pin-new" type="text" inputmode="numeric" maxlength="4" placeholder="숫자 4자리" autocomplete="off">
    <button class="btn primary big" data-save>PIN 저장</button>`);
  sh.querySelector('[data-save]').onclick = async (e) => {
    const pin = sh.querySelector('#pin-new').value.trim();
    if (!/^\d{4}$/.test(pin)) return toast('숫자 4자리로 입력해 주세요');
    const btn = e.currentTarget; busy(btn, true);
    try { await api.setPin(S.token, pin); S.me.has_pin = true; closeSheet(); toast('PIN을 저장했어요. 꼭 기억해 두세요!'); }
    catch (err) { handleErr(err); busy(btn, false); }
  };
}

function logout() {
  localStorage.removeItem('wc_token');
  Object.assign(S, { token: null, me: null, mine: null, board: { all: null, week: null }, feed: null, people: null, tab: 'home' });
  closeSheet(true);
  render();
}

/* ================================================================== */
/*  액션                                                               */
/* ================================================================== */
function menuBtn() { return `<button class="icon-btn menu-btn" data-action="menu" aria-label="메뉴">${ICON.menu}</button>`; }

const actions = {
  menu() {
    if (S.tab !== 'info') S.infoFrom = S.tab;
    S.tab = 'info'; window.scrollTo({ top: 0 }); render();
  },
  'menu-back'() {
    actions.tab({ dataset: { tab: S.infoFrom && S.infoFrom !== 'info' ? S.infoFrom : 'home' } });
  },

  tab(el) {
    S.tab = el.dataset.tab;
    window.scrollTo({ top: 0 });
    render();
    if (S.tab === 'rank') loadBoard(S.scope);
    if (S.tab === 'feed') loadFeed();
  },
  sport(el) {
    S.selSport = Number(el.dataset.id);
    localStorage.setItem('wc_sport', S.selSport);
    render();
  },
  photo(el) { lightbox(el.dataset.id); },
  day(el) { S.day = el.dataset.day; render(); },
  month(el) {
    S.cal = new Date(S.cal.getFullYear(), S.cal.getMonth() + Number(el.dataset.d), 1);
    render();
  },
  scope(el) { S.scope = el.dataset.scope; render(); loadBoard(S.scope); },
  'refresh-rank'() { loadBoard(S.scope); toast('랭킹을 새로고침했어요'); },
  'refresh-feed'() { loadFeed(); },
  logout() { confirmDialog('로그아웃할까요?', '이름과 PIN으로 언제든 다시 들어올 수 있어요.', '로그아웃', true).then((ok) => ok && logout()); },
  'reset-demo'() {
    confirmDialog('데모 데이터를 초기화할까요?', '이 브라우저에 저장된 데모 기록이 모두 지워져요.', '초기화', true).then((ok) => {
      if (!ok) return;
      api.resetDemo(); localStorage.removeItem('wc_token'); location.reload();
    });
  },

  async del(el) {
    const r = (S.mine || []).find((x) => x.id === el.dataset.id);
    if (!r) return;
    const desc = r.group_id && r.mine
      ? `내가 올린 단체 기록이라 <b>함께한 ${r.group_size - 1}명의 기록도 함께 삭제</b>돼요.`
      : r.group_id ? '단체 기록에서 내 기록만 빠지고, 다른 사람 기록은 그대로예요.' : '삭제하면 랭킹에서도 빠지고 되돌릴 수 없어요.';
    if (!(await confirmDialog('이 기록을 삭제할까요?', desc, '삭제', true))) return;
    try { await api.deleteRecord(S.token, r.id); toast('삭제했어요'); refreshAll(); }
    catch (e) { handleErr(e); }
  },

  'sport-search'() { sportSheet(); },
  'add-sport'(el) {
    const preset = el?.dataset?.name || '';
    const EMOJIS = ['🏀', '🏋️', '🏃', '⚽', '🏸', '🏊', '🚴', '🧘', '🎾', '⛳', '🥊', '🧗', '🥾', '🏓', '🏐', '⛸️', '🛹', '🏂', '🤸', '🚣', '🏒', '🥋', '🚶', '💪'];
    let pick = '💪';
    const sh = openSheet(`<h3>종목 추가</h3><p class="muted">추가한 종목은 모든 참가자가 함께 쓸 수 있어요.</p>
      <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="${e === pick ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      <input class="input" id="sport-name" maxlength="20" placeholder="예: 클라이밍, 스쿼시" value="${esc(preset)}">
      <button class="btn primary big" data-ok>추가하기</button>`);
    sh.querySelector('.emoji-grid').onclick = (e) => {
      const b = e.target.closest('[data-e]'); if (!b) return;
      pick = b.dataset.e;
      sh.querySelectorAll('.emoji-grid button').forEach((x) => x.classList.toggle('on', x === b));
    };
    sh.querySelector('[data-ok]').onclick = async (e) => {
      const name = sh.querySelector('#sport-name').value.trim();
      if (!name) return toast('종목 이름을 입력해 주세요');
      const btn = e.currentTarget; busy(btn, true);
      try {
        const s = await api.addSport(S.token, name, pick);
        S.sports = [...S.sports.filter((x) => x.id !== s.id), s];
        S.selSport = s.id; localStorage.setItem('wc_sport', s.id);
        closeSheet(true); render(); toast(`${s.emoji} ${s.name} 추가 완료`);
      } catch (err) { handleErr(err); busy(btn, false); }
    };
  },

  /* 운동 기록하기 폼 */
  'f-date'(el) { S.form.date = el.dataset.day; render(); },
  'f-mode'(el) { S.form.group = el.dataset.group === '1'; render(); },
  'f-unmember'(el) { S.form.members.splice(Number(el.dataset.i), 1); render(); },
  'f-people'() { peopleSheet(); },
  'f-photo'() {
    pickPhoto().then((file) => {
      if (!file) return;
      if (S.form.preview) URL.revokeObjectURL(S.form.preview);
      S.form.file = file; S.form.preview = URL.createObjectURL(file);
      render();
      prepareUpload();
    });
  },
  async 'f-save'(el) {
    const f = S.form;
    const g = G();
    const sport = currentSport();
    if (!sport) return toast('종목을 선택해 주세요');
    if (f.date > todayKey()) return toast('아직 오지 않은 날은 기록할 수 없어요');
    const members = f.group ? f.members : [];
    if (f.group && members.length + 1 < g.min) return toast(`단체 인증은 나 포함 ${g.min}명 이상부터예요. 함께한 사람을 추가해 주세요.`);
    if (!f.file) return toast('인증 사진을 1장 추가해 주세요');
    busy(el, true);
    try {
      let photo;
      try { photo = await prepareUpload(); }
      catch { f.upload = null; photo = await prepareUpload(); }   // 미리 올리기가 실패했으면 한 번 더
      const saved = await api.addRecord(S.token, { sportId: sport.id, day: f.date, photo, memo: f.memo.trim(), members });
      if (f.preview) URL.revokeObjectURL(f.preview);
      Object.assign(f, { date: todayKey(), file: null, preview: null, memo: '', members: [], upload: null });
      S.day = saved.day;
      S.tab = 'home'; window.scrollTo({ top: 0 });
      render(); refreshAll();
      showDone(saved, members);
    } catch (err) { handleErr(err); busy(el, false); }
  },
  'log-day'(el) {
    S.form.date = el.dataset.day;
    actions.tab({ dataset: { tab: 'log' } });
  },

  a2hs() {
    if (isStandalone()) {
      openSheet(`<h3>이미 앱으로 쓰고 있어요 👍</h3><p class="muted">홈 화면 아이콘으로 열면 로그인이 계속 유지돼요.</p>
        <button class="btn ghost big" data-close>확인</button>`).querySelector('[data-close]').onclick = () => closeSheet();
      return;
    }
    const sh = openSheet(`<h3>홈 화면에 앱 추가하기</h3>
      <p class="muted">아이콘을 눌러 앱처럼 바로 열 수 있고, <b>로그인도 유지</b>돼요.</p>
      ${isIOS ? `<div class="card" style="box-shadow:none;background:#F7F4EF"><b>🍎 iPhone (Safari)</b>
        <p class="muted" style="margin-top:6px"><b>이 창을 띄운 채로</b> 하단 <b>공유 버튼(□↑)</b> → <b>홈 화면에 추가</b> → 추가</p>
        <p class="hint" style="margin-top:6px">지금 주소에 내 로그인 정보가 담겨 있어서, 추가한 앱에서 다시 로그인할 필요가 없어요. 이 주소는 다른 사람에게 공유하지 마세요.</p></div>`
      : `<div class="card" style="box-shadow:none;background:#F7F4EF"><b>🤖 Android (Chrome)</b>
        <p class="muted" style="margin-top:6px">우측 상단 <b>⋮ 메뉴</b> → <b>홈 화면에 추가</b> 또는 <b>앱 설치</b></p></div>
        <div class="card" style="box-shadow:none;background:#F7F4EF"><b>🍎 iPhone</b>
        <p class="muted" style="margin-top:6px">Safari로 열고 이 메뉴를 다시 눌러주세요.</p></div>`}
      <button class="btn ghost big" data-close>확인</button>`);
    sh.querySelector('[data-close]').onclick = () => closeSheet();
    // 시트가 열린 동안만 주소에 로그인 정보를 넣는다 (닫으면 뒤로가기로 원래 주소로 돌아감)
    if (isIOS) history.replaceState({ sheet: 1 }, '', `${location.pathname}?k=${S.token}${S.code ? `&c=${encodeURIComponent(S.code)}` : ''}`);
  },

  admin() { openAdmin(); },
  'admin-back'() { history.back(); },
};

/** 함께한 사람 고르기 */
async function peopleSheet() {
  const f = S.form;
  const sel = new Set(f.members);
  const apply = () => { f.members = [...sel]; render(); };
  const sh = openSheet(`<h3>함께한 사람</h3>
    <div class="p-search"><input class="input" id="p-q" type="search" name="wc-member-search" placeholder="🔍 이름 검색"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      <p class="hint">같이 운동한 STARS 회원을 골라주세요. 나 포함 ${G().min}명 이상이면 단체 인증!</p></div>
    <div id="p-list" class="p-list"><div class="skeleton" style="height:120px"></div></div>
    <button class="btn primary big p-ok" data-ok>선택 완료</button>`, { onClose: apply, tall: true });
  const q = sh.querySelector('#p-q'), list = sh.querySelector('#p-list'), ok = sh.querySelector('[data-ok]');
  const draw = () => {
    const term = q.value.trim();
    const all = [...new Set([...(S.people || []).map((p) => p.name), ...sel])].sort((a, b) => a.localeCompare(b));
    const shown = term ? all.filter((n) => nameMatch(n, term)) : all;
    list.innerHTML = `${shown.map((n) => `<button class="p-row ${sel.has(n) ? 'on' : ''}" data-n="${esc(n)}">${avatar(n, 'sm')}<span><b>${esc(n)}</b></span><span class="p-ck">${sel.has(n) ? '✓' : ''}</span></button>`).join('')
        || (term ? `<div class="empty">‘${esc(term)}’ 회원을 찾을 수 없어요.<br><small>등록된 STARS 회원만 고를 수 있어요. 운영진에게 등록을 요청하세요.</small></div>`
                 : '<div class="empty">아직 다른 회원이 없어요.</div>')}`;
    ok.textContent = `선택 완료 · 나 포함 ${sel.size + 1}명`;
  };
  list.onclick = (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    if (sel.has(b.dataset.n)) sel.delete(b.dataset.n);
    else sel.add(b.dataset.n);
    draw();
  };
  q.oninput = draw;
  q.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (q.value.trim()) { list.querySelector('[data-n]:not(.on)')?.click(); q.value = ''; draw(); }
    else q.blur();
  };
  ok.onclick = () => { closeSheet(true); apply(); };
  draw();
  if (!S.people) {
    try { S.people = await api.people(S.token); } catch (e) { handleErr(e); S.people = []; }
    if (sh.isConnected) draw();
  }
}

function showDone(r, members) {
  const st = myStats();
  const sh = openSheet(`<div class="done-hero">
      <span class="big-emoji">🎉</span>
      <h3>${esc(r.sport_emoji)} ${esc(r.sport_name)} 기록 완료!</h3>
      <div class="num">+${r.points}회</div>
      <p class="muted">${!r.in_period ? '연습 기록으로 저장됐어요 (이벤트 기간 외)'
        : members.length ? `함께한 <b>${esc(nameList(members))}</b>님도 각자 +${r.points}회 받았어요`
        : '랭킹에 반영됐어요'}</p>
      ${r.in_period ? `<p class="hint" style="margin-top:4px">지금까지 누적 ${st.total + r.points}회</p>` : ''}
    </div>
    <div class="row"><button class="btn ghost" data-rank>랭킹 보기</button><button class="btn primary" data-close>좋아요</button></div>`);
  sh.querySelector('[data-close]').onclick = () => closeSheet();
  sh.querySelector('[data-rank]').onclick = () => { closeSheet(); actions.tab({ dataset: { tab: 'rank' } }); };
}

/* ---------- 운영진 페이지 ---------- */
const A = { code: sessionStorage.getItem('wc_admin') || '', mode: 'people', rows: null, people: null, open: null, term: '' };

function viewAdmin() {
  const head = `<div class="admin-head"><button class="icon-btn" data-action="admin-back" aria-label="뒤로">${ICON.left}</button><h1>운영진 메뉴</h1></div>`;
  if (!A.code) {
    return `${head}<section class="card stack" id="admin">
      <p class="muted">회원 등록·관리, 기록 무효 처리, 공지, 최종 순위 다운로드를 할 수 있어요.</p>
      <input class="input" id="a-code" type="password" placeholder="관리자 코드" autocomplete="off">
      <button class="btn dark big" data-a="go">확인</button></section>`;
  }
  const tabs = `<div class="seg admin-tabs">${[['people', '👥 회원'], ['records', '📋 기록'], ['notice', '📢 공지']]
    .map(([k, l]) => `<button class="${A.mode === k ? 'on' : ''}" data-a="mode" data-mode="${k}">${l}</button>`).join('')}</div>`;
  return `${head}<div id="admin" class="stack">${tabs}${A.mode === 'people' ? adminPeople() : A.mode === 'notice' ? adminNotice() : adminRecords()}</div>`;
}
function adminPeople() {
  if (!A.people) return '<div class="skeleton" style="height:200px"></div>';
  const people = A.people;
  const pins = people.filter((p) => p.has_pin).length, idle = people.filter((p) => !p.records).length;
  const shown = A.term ? people.filter((p) => nameMatch(p.name, A.term)) : people;
  return `<div class="a-stats"><div><b>${people.length}<i>명</i></b><small>전체 회원</small></div><div><b>${pins}<i>명</i></b><small>로그인 완료</small></div><div><b>${idle}<i>명</i></b><small>아직 기록 없는 회원</small></div></div>
    <section class="card stack">
      <div class="card-head"><h2>회원 등록</h2></div>
      <textarea class="input a-names" id="a-names" rows="3" placeholder="이름을 입력하세요. 여러 명은 줄바꿈이나 쉼표로 구분해요."></textarea>
      <button class="btn primary" data-a="add">등록하기</button>
      <p class="hint">처음 들어올 때 입력한 4자리가 그 회원의 PIN이 돼요.</p>
    </section>
    <section class="card">
      <div class="card-head"><h2>회원 목록</h2><span class="sub" id="a-count">${shown.length}명</span></div>
      <input class="input" id="a-q" type="search" placeholder="🔍 회원 검색 (이름·초성)" value="${esc(A.term)}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
      <div class="p-admin-list" id="a-list">${adminPeopleRows(shown)}</div>
      <p class="hint" style="margin-top:10px">이름을 누르면 이름 변경·PIN 초기화·삭제를 할 수 있어요.</p>
    </section>`;
}
function adminPeopleRows(shown) {
  const row = (p) => `<div class="p-admin ${A.open === p.id ? 'open' : ''}">
      <div class="p-admin-main" data-a="open" data-id="${esc(p.id)}">${avatar(p.name, 'sm')}<div><b>${esc(p.name)}</b>
        <small>${p.total}회 인정 · 기록 ${p.records}건${p.last_day ? ` · 최근 ${mdw(p.last_day)}` : ''}</small></div>
        <span class="tag ${p.locked ? 'red' : p.has_pin ? '' : 'gray'}">${p.locked ? '🔒 잠김' : p.has_pin ? 'PIN 설정' : '첫 로그인 전'}</span></div>
      ${A.open === p.id ? `<div class="p-admin-act">
        <button class="btn small ghost" data-a="rename" data-id="${esc(p.id)}" data-name="${esc(p.name)}">이름 변경</button>
        ${p.has_pin || p.locked ? `<button class="btn small ghost" data-a="reset" data-id="${esc(p.id)}" data-name="${esc(p.name)}">PIN 초기화</button>` : ''}
        <button class="btn small danger" data-a="del" data-id="${esc(p.id)}" data-name="${esc(p.name)}" data-n="${p.records}">삭제</button></div>` : ''}
    </div>`;
  return shown.map(row).join('') || '<div class="empty">회원이 없어요.</div>';
}
function adminNotice() {
  return `<section class="card stack">
    <div class="card-head"><h2>홈 공지</h2></div>
    <p class="hint">홈 화면 맨 위에 모든 회원에게 보여요. 비우고 저장하면 공지가 내려가요.</p>
    <textarea class="input a-names" id="a-notice" rows="5" maxlength="300" placeholder="예) 이번 주 금요일 19시 정기 농구! 단체 인증 잊지 마세요 🏀">${esc(S.notice || '')}</textarea>
    <div class="row"><button class="btn ghost" data-a="notice" data-clear="1">공지 내리기</button><button class="btn primary" data-a="notice">공지 저장</button></div>
  </section>`;
}
function adminRecords() {
  if (!A.rows) return '<div class="skeleton" style="height:200px"></div>';
  return `<div class="row"><button class="btn ghost small" data-a="csv">📥 순위 CSV 다운로드</button><button class="btn ghost small" data-a="reload">새로고침</button></div>
    <section class="card">
      <div class="card-head"><h2>최근 기록</h2><span class="sub">${A.rows.length}건</span></div>
      <p class="hint" style="margin-bottom:6px">부적절하거나 중복된 인증은 무효 처리하세요. 단체 기록은 전원이 함께 처리돼요.</p>
      ${A.rows.map((s) => `<div class="admin-row ${s.status === 'void' ? 'void' : ''}">
        <div class="s-body"><div class="s-title"><b>${esc(s.creator_name)}</b> <span>${esc(s.sport_emoji)} ${esc(s.sport_name)}</span>
          ${s.status === 'void' ? '<span class="tag red">무효</span>' : ''}${s.group_size > 1 ? `<span class="tag">👥 ${s.group_size}명</span>` : ''}${s.in_period ? '' : '<span class="tag gray">연습</span>'}</div>
          <small>${mdw(s.day)} · ${timeAgo(s.created_at)} 등록</small>
          ${s.group_size > 1 ? `<small>${esc(s.members.join(', '))}</small>` : ''}</div>
        <div class="s-photos">${thumb(s.photo)}</div>
        <button class="btn small ${s.status === 'void' ? 'ghost' : 'danger'}" data-a="toggle" data-id="${esc(s.item_id)}" data-status="${s.status === 'void' ? 'ok' : 'void'}">${s.status === 'void' ? '복구' : '무효'}</button>
      </div>`).join('') || '<div class="empty">아직 기록이 없어요.</div>'}
    </section>`;
}
const adminDraw = () => { if (S.tab === 'admin') render(); };
async function adminLoad() {
  if (!A.code) return;
  try {
    if (A.mode === 'people') A.people = await api.adminParticipants(A.code);
    else if (A.mode === 'records') A.rows = await api.adminRecords(A.code);
  } catch (err) {
    if (/관리자 코드/.test(err.message)) { A.code = ''; sessionStorage.removeItem('wc_admin'); }
    handleErr(err);
  }
  adminDraw();
}
function openAdmin() {
  S.tab = 'admin';
  history.pushState({ admin: 1 }, '');
  window.scrollTo({ top: 0 });
  render();
  if (A.code) adminLoad();
  else setTimeout(() => $('#a-code')?.focus(), 50);
}
async function adminAction(el) {
  const d = el.dataset;
  const run = async (fn) => { busy(el, true); try { await fn(); } catch (err) { handleErr(err); } finally { if (el.isConnected) busy(el, false); } };
  switch (d.a) {
    case 'go': return run(async () => {
      const c = $('#a-code').value.trim();
      await api.adminCheck(c);
      A.code = c; sessionStorage.setItem('wc_admin', c); A.people = A.rows = null;
      adminDraw(); await adminLoad();
    });
    case 'mode': A.mode = d.mode; A.open = null; adminDraw(); return adminLoad();
    case 'open': A.open = A.open === d.id ? null : d.id; return adminDraw();
    case 'add': {
      const names = $('#a-names').value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
      if (!names.length) return toast('등록할 이름을 입력해 주세요');
      return run(async () => {
        const r = await api.adminAddParticipants(A.code, names);
        S.people = null; await adminLoad();
        toast(`${r.added.length}명 등록했어요${r.skipped.length ? ` · 이미 있음: ${r.skipped.join(', ')}` : ''}`);
      });
    }
    case 'rename': {
      const name = await promptDialog('이름 변경', '기록은 그대로 유지돼요.', d.name);
      if (!name || name === d.name) return;
      return run(async () => { await api.adminRename(A.code, d.id, name); S.people = null; await adminLoad(); refreshAll(); toast('이름을 바꿨어요'); });
    }
    case 'reset':
      if (!await confirmDialog(`${d.name}님의 PIN을 초기화할까요?`, '다음 로그인 때 새로 입력한 번호가 PIN이 돼요.', '초기화')) return;
      return run(async () => { await api.adminResetPin(A.code, d.id); await adminLoad(); toast('PIN을 초기화했어요'); });
    case 'del':
      if (!await confirmDialog(`${d.name}님을 삭제할까요?`, Number(d.n) ? `이 회원의 기록 ${d.n}건도 함께 삭제돼요.` : '아직 기록이 없는 회원이에요.', '삭제', true)) return;
      return run(async () => { await api.adminDelete(A.code, d.id); A.open = null; S.people = null; await adminLoad(); refreshAll(); toast('삭제했어요'); });
    case 'notice': {
      const text = d.clear ? '' : $('#a-notice').value;
      return run(async () => { await api.adminSetNotice(A.code, text); S.notice = text.trim() || null; adminDraw(); toast(text.trim() ? '공지를 올렸어요' : '공지를 내렸어요'); });
    }
    case 'toggle': return run(async () => { await api.adminSetStatus(A.code, d.id, d.status); await adminLoad(); refreshAll(); toast('처리했어요'); });
    case 'reload': return run(adminLoad);
    case 'csv': return run(async () => {
      const board = await api.leaderboard(S.token, 'all');
      const lines = [['순위', '이름', '인정횟수', '기록 수', '단체 인증', '운동일수']]
        .concat(board.map((r) => [r.total ? r.rank : '', r.name, r.total, r.records, r.groups, r.days]));
      const csv = '\ufeff' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `겨울챌린지_순위_${todayKey()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('#admin [data-a]');
  if (el && S.tab === 'admin') adminAction(el);
});
// 입력칸을 누르면 키보드가 다 올라온 뒤 그 칸이 보이는 영역 가운데로 오게 한다 (iOS는 키보드·도구막대가 칸을 덮기 쉬움)
function revealInput(el) {
  if (!el?.isConnected || document.activeElement !== el) return;
  if (el.closest('.dialog')) return;               // 확인 창은 fitDialog 가 위치를 잡는다
  if (el.closest('.login')) return;                // 로그인 화면은 칸이 위쪽에 있어 iOS 기본 동작에 맡김 (겹치면 화면이 흔들림)
  if (el.closest('.sheet')) { el.scrollIntoView({ block: 'center' }); return; }  // 시트 안에서만 스크롤
  const r = el.getBoundingClientRect();
  const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
  const want = top + h / 2 - r.height / 2;          // 보이는 영역의 가운데
  if (r.top < top + 60 || r.bottom > top + h - 70) window.scrollBy({ top: r.top - want, behavior: 'smooth' });
}
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el.matches?.('input:not([type=date]):not([type=file]), textarea')) return;
  setTimeout(() => revealInput(el), 120);
  setTimeout(() => revealInput(el), 450);           // 키보드 애니메이션이 끝난 뒤 한 번 더
});
// PIN 칸은 숫자만, 4자리 넘으면 자르기
document.addEventListener('input', (e) => {
  if (!e.target.classList?.contains('pin-input')) return;
  const v = e.target.value.replace(/\D/g, '').slice(0, 4);
  if (v !== e.target.value) e.target.value = v;
});
// 검색하는 동안 목록 높이를 유지 → 결과가 줄어도 화면 길이가 그대로라 스크롤이 튀지 않음
document.addEventListener('focusin', (e) => {
  if (e.target.id !== 'a-q') return;
  const l = $('#a-list'); if (l && !l.style.minHeight) l.style.minHeight = `${l.offsetHeight}px`;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'a-q') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Enter' && e.target.id === 'a-code') $('[data-a="go"]')?.click();
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'a-q') return;
  // 목록만 바꿔 끼운다: 화면 전체를 다시 그리면 입력칸이 새로 만들어져 한글 조합이 깨지고 화면이 튐
  A.term = e.target.value.trim();
  const shown = A.term ? A.people.filter((p) => nameMatch(p.name, A.term)) : A.people;
  $('#a-list').innerHTML = adminPeopleRows(shown);
  $('#a-count').textContent = `${shown.length}명`;
});

/* ================================================================== */
/*  이벤트 바인딩                                                        */
/* ================================================================== */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el, e);
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'login-form') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const name = String(f.get('name') || '').trim(), pin = String(f.get('pin') || '').trim();
  if (!/^\d{4}$/.test(pin)) return toast('PIN은 숫자 4자리로 입력해 주세요');
  const btn = e.target.querySelector('button[type=submit]');
  busy(btn, true);
  try {
    const r = await api.login(name, pin);
    S.token = r.token; S.code = r.code || S.code;
    localStorage.setItem('wc_token', r.token);
    if (S.code) localStorage.setItem('wc_code', S.code);
    localStorage.setItem('wc_name', r.name);
    navigator.storage?.persist?.().catch(() => {});
    applyBoot(await api.bootstrap(S.token));
    S.tab = 'home';
    render(); refreshAll();
    toast(r.new ? `환영해요, ${r.name}님! PIN 4자리를 꼭 기억해 두세요 🔒` : `환영해요, ${r.name}님! 🏀`);
  } catch (err) {
    handleErr(err); busy(btn, false);
  }
});

// 운동 기록하기 입력값
document.addEventListener('change', (e) => {
  if (e.target.id === 'f-date' && e.target.value) {
    S.form.date = e.target.value > todayKey() ? todayKey() : e.target.value;
    render();
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'f-memo') S.form.memo = e.target.value;
});

// 탭바: 아래로 스크롤하면 숨고, 위로 올리면 나타남. 입력 중에도 숨김.
let lastY = 0;
window.addEventListener('scroll', () => {
  const y = window.scrollY, bar = $('#tabbar');
  const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 8;
  if (y < 60 || atBottom) bar.classList.remove('away');
  else if (y > lastY + 6) bar.classList.add('away');
  else if (y < lastY - 6) bar.classList.remove('away');
  else return;
  lastY = y;
}, { passive: true });
// 입력 중 표시: 키보드를 내리며 버튼을 누를 때 화면이 바로 줄어들면 버튼이 손가락 밑에서 움직이므로, 빼는 건 잠깐 늦춘다
let typingTimer;
document.addEventListener('focusin', (e) => {
  if (!e.target.matches('input:not([type=date]):not([type=file]), textarea')) return;
  clearTimeout(typingTimer);
  document.body.classList.add('typing');
});
document.addEventListener('focusout', () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    if (!document.activeElement?.matches?.('input, textarea')) document.body.classList.remove('typing');
  }, 600);
});

// 앱으로 돌아오면 최신 상태로
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !S.me || $('#sheet-root').classList.contains('open')) return;
  try { applyBoot(await api.bootstrap(S.token)); render(); refreshAll(); } catch (e) { if (e.auth) logout(); }
});

boot();
