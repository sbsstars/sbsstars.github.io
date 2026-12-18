import { CONFIG } from './config.js';
import { getApi, isDemo } from './api.js';

/* ================================================================== */
/*  유틸                                                               */
/* ================================================================== */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const DAY = 86400000;
const ymd = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hm = (d) => { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const mdw = (d) => { d = new Date(d); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`; };
const dot = (d) => { d = new Date(d); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; };
const stamp = (d = new Date()) => `${dot(d)} ${hm(d)}`;
const startOfDay = (d) => { d = new Date(d); d.setHours(0, 0, 0, 0); return d; };
const fmtDur = (min) => {
  min = Math.max(0, Math.round(min || 0));
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
};
const durHtml = (min) => {
  min = Math.max(0, Math.round(min || 0));
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}<i>시간</i>${m ? `${m}<i>분</i>` : ''}` : `${m}<i>분</i>`;
};
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
const timeAgo = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return '방금 전';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < DAY / 1000) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 7 * DAY / 1000) return `${Math.floor(s / (DAY / 1000))}일 전`;
  return mdw(d);
};
const PALETTE = ['#F26B1D', '#2B4C7E', '#2F9E6F', '#8E5CD9', '#D99A00', '#D9486B', '#1F8FA8'];
const colorOf = (name) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const avatar = (name, cls = '') => `<div class="avatar ${cls}" style="background:${colorOf(name)}">${esc(String(name || '?').slice(0, 1))}</div>`;
const ICON = {
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/* ================================================================== */
/*  상태                                                               */
/* ================================================================== */
let api;
const S = {
  token: localStorage.getItem('wc_token'),
  code: localStorage.getItem('wc_code'),
  me: null, config: null, sports: [], active: null,
  tab: 'home',
  selSport: Number(localStorage.getItem('wc_sport')) || null,
  mine: null,
  board: { all: null, week: null }, scope: 'all',
  feed: null,
  cal: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  day: ymd(new Date()),
  // 홈 '운동 기록하기' 입력값 (다시 그려져도 유지)
  form: { date: ymd(new Date()), dur: Number(localStorage.getItem('wc_dur')) || 60, start: null, file: null, preview: null, memo: '' },
};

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
function openSheet(html, { onClose } = {}) {
  const root = $('#sheet-root');
  onSheetClose = null;
  root.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-head"><div class="grabber"></div><button class="sheet-x" type="button" aria-label="닫기">${ICON.x}</button></div>
    <div class="sheet-body">${html}</div></div>`;
  root.classList.add('open');
  document.body.classList.add('sheet-open');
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
  document.body.classList.remove('sheet-open');
  if (sheetHist) { sheetHist = false; ignorePop++; history.back(); }
  const f = onSheetClose; onSheetClose = null;
  if (!silent && f) f();
}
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
  if (sheetHist) { sheetHist = false; closeSheet(); }
});
function confirmSheet(title, desc, okText = '확인', danger = false) {
  return new Promise((resolve) => {
    const sh = openSheet(`<h3>${title}</h3><p class="muted">${desc}</p>
      <div class="row"><button class="btn ghost" data-no>취소</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${okText}</button></div>`,
    { onClose: () => resolve(false) });
    sh.querySelector('[data-no]').onclick = () => closeSheet();
    sh.querySelector('[data-yes]').onclick = () => { closeSheet(true); resolve(true); };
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
  el.innerHTML = `<img src="${esc(api.photoUrl(id, 1600))}" alt="인증 사진"><button class="lb-x" aria-label="닫기">${ICON.x}</button>`;
  el.onclick = () => el.remove();
  document.body.appendChild(el);
}
function handleErr(e) {
  console.error(e);
  if (e?.auth) { logout(); toast(e.message); return; }
  toast(e?.message || '문제가 발생했어요');
}

/* ================================================================== */
/*  사진: 촬영 → 리사이즈 + 워터마크                                      */
/* ================================================================== */
// 반드시 클릭 핸들러 안에서 동기적으로 호출해야 iOS에서 카메라가 열린다
function pickPhoto(capture = true) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (capture) input.setAttribute('capture', 'environment');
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
    const max = isDemo ? 720 : 1280;
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * r), h = Math.round(img.naturalHeight * r);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    // 워터마크: 이름 · 종목 · 시각 (사진 재사용 방지)
    const fs = Math.max(13, Math.round(Math.min(w, h) * 0.042));
    const bh = fs * 3.4;
    const g = ctx.createLinearGradient(0, h - bh, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.65)');
    ctx.fillStyle = g; ctx.fillRect(0, h - bh, w, bh);
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 ${Math.round(fs * 0.72)}px "Pretendard Variable", -apple-system, sans-serif`;
    ctx.fillStyle = '#FF8A4C';
    ctx.fillText('WINTER CHALLENGE', fs * 0.8, h - fs * 1.75);
    let fs2 = fs;
    ctx.font = `700 ${fs2}px "Pretendard Variable", -apple-system, sans-serif`;
    while (fs2 > 10 && ctx.measureText(label).width > w - fs * 1.6) {
      fs2 -= 1; ctx.font = `700 ${fs2}px "Pretendard Variable", -apple-system, sans-serif`;
    }
    ctx.fillStyle = '#fff';
    ctx.fillText(label, fs * 0.8, h - fs * 0.6);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 사진 확인 시트 — 다시 찍기 / 확정 */
async function photoConfirm({ file, label, title, desc = '', extra = '', confirmText, capture = true, submit }) {
  let dataUrl;
  try { dataUrl = await processPhoto(file, label); } catch (e) { return handleErr(e); }
  const sh = openSheet(`
    <h3>${title}</h3>${desc ? `<p class="muted">${desc}</p>` : ''}
    <div class="photo-preview"><img src="${dataUrl}" alt=""></div>
    ${extra}
    <div class="row"><button class="btn ghost" data-retake>다시 찍기</button><button class="btn primary" data-ok>${confirmText}</button></div>`);
  sh.querySelector('[data-retake]').onclick = () => {
    pickPhoto(capture).then(async (f) => {
      if (!f) return;
      try { dataUrl = await processPhoto(f, label); sh.querySelector('.photo-preview img').src = dataUrl; } catch (e) { handleErr(e); }
    });
  };
  sh.querySelector('[data-ok]').onclick = async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try { await submit(dataUrl, sh); }
    catch (err) { handleErr(err); busy(btn, false); }
  };
}

const uploadMeta = (kind) => ({ code: S.code, name: S.me.name, kind });

/* ================================================================== */
/*  계산                                                               */
/* ================================================================== */
const inEvent = (d = new Date()) => S.config && d >= new Date(S.config.event_start) && d < new Date(S.config.event_end);
const eventPhase = () => {
  const now = new Date();
  if (now < new Date(S.config.event_start)) return 'before';
  if (now >= new Date(S.config.event_end)) return 'after';
  return 'during';
};
function ddayChip() {
  const c = S.config;
  const ph = eventPhase();
  if (ph === 'before') return `<span class="dday">이벤트 시작 <b>D-${Math.ceil((startOfDay(c.event_start) - startOfDay(new Date())) / DAY)}</b></span>`;
  if (ph === 'during') {
    const lastDay = new Date(new Date(c.event_end).getTime() - 1);
    const left = Math.round((startOfDay(lastDay) - startOfDay(new Date())) / DAY);
    return `<span class="dday">종료까지 <b>${left === 0 ? 'D-DAY' : `D-${left}`}</b></span>`;
  }
  return '<span class="dday">이벤트 종료 · <b>3월 시상</b></span>';
}
function myStats() {
  const list = (S.mine || []).filter((s) => s.ended_at && s.status === 'ok');
  const credited = list.filter((s) => s.credited_minutes > 0);
  return {
    total: credited.reduce((a, s) => a + s.credited_minutes, 0),
    count: credited.length,
    rank: S.board.all?.find((r) => r.id === S.me.id),
    participants: S.board.all?.length || 0,
  };
}
function byDay() {
  const map = {};
  (S.mine || []).forEach((s) => {
    const k = ymd(s.started_at);
    (map[k] ||= { min: 0, list: [] }).list.push(s);
    if (s.status === 'ok') map[k].min += s.minutes;
  });
  return map;
}
function streak(map) {
  let n = 0;
  const d = startOfDay(new Date());
  if (!map[ymd(d)]?.min) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터
  while (map[ymd(d)]?.min > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const level = (m) => (!m ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 90 ? 3 : 4);
const currentSport = () => S.sports.find((s) => s.id === S.selSport) || S.sports[0];

/* ================================================================== */
/*  컴포넌트                                                            */
/* ================================================================== */
const thumb = (id) => (id ? `<img class="thumb" src="${esc(api.photoUrl(id, 200))}" data-action="photo" data-id="${esc(id)}" loading="lazy" alt="">` : '');

function sessionTags(s) {
  const t = [];
  if (s.status === 'void') t.push('<span class="tag red">무효</span>');
  if (s.status === 'ok' && s.ended_at) {
    if (!s.in_period) t.push('<span class="tag gray">연습 · 랭킹 미반영</span>');
    else if (s.credited_minutes === 0) t.push(`<span class="tag gray">${S.config.min_session_minutes}분 미만</span>`);
    else if (s.credited_minutes < s.minutes) t.push(`<span class="tag orange">${fmtDur(s.credited_minutes)} 인정</span>`);
  }
  return t.join('');
}
function sessionItem(s, { owner = true, showDate = false } = {}) {
  const range = s.ended_at
    ? `${hm(s.started_at)} – ${hm(s.ended_at)} · ${fmtDur(s.minutes)}`
    : `${hm(s.started_at)} 시작 · 운동 중`;
  return `<div class="session">
    <div class="s-emoji">${esc(s.sport_emoji)}</div>
    <div class="s-body">
      <div class="s-title"><b>${esc(s.sport_name)}</b>${sessionTags(s)}</div>
      <small>${showDate ? `${mdw(s.started_at)} · ` : ''}${range}</small>
      ${s.memo ? `<small class="memo">${esc(s.memo)}</small>` : ''}
    </div>
    <div class="s-photos">${thumb(s.start_photo)}${thumb(s.end_photo)}</div>
    ${owner && s.ended_at ? `<button class="icon-btn" data-action="del" data-id="${esc(s.id)}" aria-label="삭제">${ICON.trash}</button>` : ''}
  </div>`;
}

/* ================================================================== */
/*  화면: 로그인                                                         */
/* ================================================================== */
function viewLogin() {
  return `<div class="login">
    <div class="login-hero">
      <div class="ball big">🏀</div>
      <p class="eyebrow">Winter Challenge 2027</p>
      <h1>${esc(CONFIG.EVENT_TITLE).replace(' 겨울', '<br>겨울')}</h1>
      <span class="pill">1.1 – 2.28 · 운동 시간 랭킹전</span>
    </div>
    <form id="login-form" class="card stack" autocomplete="off">
      <label class="field">초대코드<input name="code" required placeholder="공지된 코드를 입력하세요" value="${esc(S.code || '')}" autocapitalize="characters"></label>
      <label class="field">이름<input name="name" required maxlength="20" placeholder="실명으로 입력해 주세요" value="${esc(localStorage.getItem('wc_name') || '')}"></label>
      <button class="btn primary big" type="submit">참여하기</button>
      <p class="hint">한 번 들어오면 이 기기에서는 로그인이 유지돼요.<br>같은 이름으로 다시 들어오면 기존 기록이 이어져요.<br>동명이인은 ‘홍길동(개발)’처럼 구분해 주세요.</p>
      ${isDemo ? '<span class="demo-badge">데모 모드 · 초대코드 <b>DEMO</b></span>' : ''}
    </form>
  </div>`;
}

/* ================================================================== */
/*  화면: 홈                                                            */
/* ================================================================== */
function viewHome() {
  const st = myStats();
  const map = byDay();
  const today = map[ymd(new Date())]?.list || [];
  // 이번 주(월~일)
  const mon = startOfDay(new Date()); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon.getTime() + i * DAY); return { d, min: map[ymd(d)]?.min || 0 }; });
  const wMax = Math.max(60, ...week.map((w) => w.min));
  const wTotal = week.reduce((a, w) => a + w.min, 0);
  const todayKey = ymd(new Date());

  return `
  <header class="top">
    <div>
      ${ddayChip()}
      <h1>${esc(S.me.name)}님,<br>${S.active ? '지금 불태우는 중! 🔥' : '오늘도 땀 흘려볼까요?'}</h1>
    </div>
    <button data-action="tab" data-tab="info" aria-label="내 정보">${avatar(S.me.name)}</button>
  </header>
  ${isDemo ? '<div class="demo-strip">🧪 데모 모드 — 기록은 이 브라우저에만 저장돼요. 다른 참가자는 가짜 데이터예요.</div>' : ''}

  ${S.active ? liveCard() : logCard()}

  <section class="stats">
    <div class="stat accent"><small>인정 운동시간</small><b>${durHtml(st.total)}</b></div>
    <div class="stat"><small>운동 횟수</small><b>${st.count}<i>회</i></b></div>
    <div class="stat" data-action="tab" data-tab="rank"><small>내 순위</small><b>${st.rank && st.total ? `${st.rank.rank}<i>위</i>` : '–'}</b>${st.participants ? `<i>/ ${st.participants}명</i>` : ''}</div>
  </section>

  <section class="card">
    <div class="card-head"><h2>이번 주</h2><span class="sub">${fmtDur(wTotal)}</span></div>
    <div class="week">
      ${week.map((w) => `<div class="col ${ymd(w.d) === todayKey ? 'today' : ''}">
        <span class="v">${w.min ? (w.min >= 60 ? `${(w.min / 60).toFixed(1)}h` : `${w.min}m`) : ''}</span>
        <div class="bar ${w.min ? 'on' : ''}" style="height:${Math.max(8, (w.min / wMax) * 82)}px"></div>
        <span class="lbl">${WD[w.d.getDay()]}</span></div>`).join('')}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h2>오늘의 기록</h2><span class="sub">${mdw(new Date())}</span></div>
    ${S.mine === null ? '<div class="skeleton" style="height:60px"></div>'
      : today.length ? `<div class="list">${today.map((s) => sessionItem(s)).join('')}</div>`
      : '<div class="empty"><span class="big-emoji">🌙</span>아직 오늘 기록이 없어요</div>'}
  </section>`;
}

/* ---------- 운동 기록하기 (홈 메인) ---------- */
const DUR_QUICK = [30, 60, 90, 120];
const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
function formStart() {
  const f = S.form;
  if (f.start) return f.start;
  if (f.date === ymd(new Date())) {
    // 오늘이면 '방금 끝낸 운동' 기준으로 시작 시각을 잡아준다 (10분 단위 내림)
    const d = new Date(Date.now() - f.dur * 60000);
    if (ymd(d) !== f.date) return '00:00';
    return `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 10) * 10)}`;
  }
  return '19:00';
}
function formTimes() {
  const start = new Date(`${S.form.date}T${formStart()}`);
  return { start, end: new Date(start.getTime() + S.form.dur * 60000) };
}
function dateLabel(k) {
  const today = ymd(new Date()), yest = ymd(new Date(Date.now() - DAY));
  return k === today ? '오늘' : k === yest ? '어제' : `${parseDay(k).getMonth() + 1}/${parseDay(k).getDate()}`;
}
function logCard() {
  const f = S.form;
  const cur = currentSport();
  const { start, end } = formTimes();
  const today = ymd(new Date()), yest = ymd(new Date(Date.now() - DAY));
  const other = f.date !== today && f.date !== yest;
  const off = S.config && !inEvent(start);
  return `<section class="card log" id="log">
    <div class="card-head"><h2>운동 기록하기</h2>
      <button class="btn ghost small" data-action="start">⏱️ 타이머로 재기</button></div>
    <div class="chips">
      ${S.sports.map((s) => `<button class="chip ${cur && s.id === cur.id ? 'on' : ''}" data-action="sport" data-id="${s.id}">${esc(s.emoji)} ${esc(s.name)}</button>`).join('')}
      <button class="chip add" data-action="add-sport">＋ 종목 추가</button>
    </div>
    <div class="f-row"><span class="f-lbl">날짜</span>
      <div class="seg">
        <button class="${f.date === today ? 'on' : ''}" data-action="f-date" data-day="${today}">오늘</button>
        <button class="${f.date === yest ? 'on' : ''}" data-action="f-date" data-day="${yest}">어제</button>
        <label class="seg-date ${other ? 'on' : ''}">📅 ${other ? dateLabel(f.date) : '다른 날'}<input type="date" id="f-date" value="${f.date}" max="${today}"></label>
      </div></div>
    <div class="f-row"><span class="f-lbl">운동 시간</span>
      <div class="stepper">
        <button data-action="f-dur" data-d="-10" aria-label="10분 줄이기">−</button>
        <b>${fmtDur(f.dur)}</b>
        <button data-action="f-dur" data-d="10" aria-label="10분 늘리기">＋</button>
      </div></div>
    <div class="quick">${DUR_QUICK.map((m) => `<button class="${f.dur === m ? 'on' : ''}" data-action="f-dur" data-set="${m}">${fmtDur(m)}</button>`).join('')}</div>
    <div class="f-row"><span class="f-lbl">시작 시각</span>
      <span class="time-wrap"><input type="time" id="f-start" class="time-in" value="${formStart()}"><span class="hint" id="f-end">→ ${hm(end)} 종료</span></span></div>
    <button type="button" class="photo-drop ${f.preview ? 'filled' : ''}" data-action="f-photo">
      ${f.preview ? `<img src="${f.preview}" alt=""><span class="re">다시 선택</span>` : '<span class="ic">📸</span><b>인증 사진 1장</b><small>운동 중이거나 운동한 곳이 보이게 찍어주세요</small>'}
    </button>
    <input class="input" id="f-memo" maxlength="60" placeholder="메모 (선택) 예: 퇴근 후 회사 앞 헬스장" value="${esc(f.memo)}">
    ${off ? '<div class="notice">ℹ️ <span>이벤트 기간이 아닌 날이라 <b>연습 기록</b>으로 저장돼요. (랭킹 미반영)</span></div>' : ''}
    <button class="btn primary big" data-action="f-save">기록 저장하기</button>
  </section>`;
}

function liveCard() {
  const a = S.active;
  return `<section class="live-card">
    <div class="live-top"><span class="live-dot">운동 중</span><span style="font-weight:750">${esc(a.sport_emoji)} ${esc(a.sport_name)}</span></div>
    <div class="timer" id="timer">${clock(Date.now() - new Date(a.started_at))}</div>
    <div class="live-meta">${a.start_photo ? `<img src="${esc(api.photoUrl(a.start_photo, 200))}" data-action="photo" data-id="${esc(a.start_photo)}" alt="">` : ''}
      <span>${hm(a.started_at)}에 시작했어요<br><small style="opacity:.8">앱을 닫아도 시간은 계속 기록돼요</small></span></div>
    <button class="btn white big" data-action="end">📸 종료 사진 찍고 끝내기</button>
    <button class="link light" data-action="cancel">이 기록 취소하기</button>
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
  const todayKey = ymd(new Date());
  let monthMin = 0, monthDays = 0, monthCnt = 0;
  for (let d = 1; d <= days; d++) {
    const e = map[ymd(new Date(y, mo, d))];
    if (e?.min) { monthMin += e.min; monthDays++; monthCnt += e.list.filter((s) => s.ended_at && s.status === 'ok').length; }
  }
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="day pad"></div>');
  for (let d = 1; d <= days; d++) {
    const date = new Date(y, mo, d), k = ymd(date), e = map[k];
    const cls = [`l${level(e?.min)}`, k === todayKey ? 'today' : '', k === S.day ? 'sel' : '', inEvent(new Date(y, mo, d, 12)) ? '' : 'off'].join(' ');
    cells.push(`<button class="day ${cls}" data-action="day" data-day="${k}">${d}${e?.min ? `<span class="m">${e.min >= 60 ? `${(e.min / 60).toFixed(1)}h` : `${e.min}m`}</span>` : ''}</button>`);
  }
  const sel = map[S.day]?.list || [];
  const st = streak(map);

  return `
  <div class="page-head"><h1>내 운동 캘린더</h1>${st ? `<span class="streak">🔥 ${st}일 연속</span>` : ''}</div>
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
      <div><small>운동 시간</small><b>${fmtDur(monthMin)}</b></div>
      <div><small>운동 횟수</small><b>${monthCnt}회</b></div>
    </div>
    <div class="cal-grid">
      ${WD.map((w) => `<div class="wd">${w}</div>`).join('')}
      ${cells.join('')}
    </div>
    <div class="legend">적게 <span style="background:#FFE6D6"></span><span style="background:#FFC9A6"></span><span style="background:#FF9C5F"></span><span style="background:#F26B1D"></span> 많이</div>
  </section>
  <section class="card">
    <div class="card-head"><h2>${mdw(S.day)}</h2><span class="sub">${map[S.day]?.min ? fmtDur(map[S.day].min) : ''}</span></div>
    ${S.day <= todayKey ? `<button class="btn ghost small add-day" data-action="log-day" data-day="${S.day}">＋ 이 날 운동 기록하기</button>` : ''}
    ${S.mine === null ? '<div class="skeleton" style="height:60px"></div>'
      : sel.length ? `<div class="list">${sel.map((s) => sessionItem(s)).join('')}</div>`
      : `<div class="empty"><span class="big-emoji">🗓️</span>이 날은 기록이 없어요</div>`}
  </section>`;
}

/* ================================================================== */
/*  화면: 랭킹                                                          */
/* ================================================================== */
function viewRank() {
  const rows = S.board[S.scope];
  const head = `<div class="page-head"><h1>랭킹</h1>
    <div class="seg"><button class="${S.scope === 'all' ? 'on' : ''}" data-action="scope" data-scope="all">전체</button><button class="${S.scope === 'week' ? 'on' : ''}" data-action="scope" data-scope="week">이번 주</button></div></div>`;
  if (!rows) return head + '<div class="skeleton" style="height:230px;border-radius:26px"></div><div class="skeleton" style="height:300px"></div>';

  const ranked = rows.filter((r) => r.total_minutes > 0);
  const top = [ranked[1], ranked[0], ranked[2]];
  const medal = ['🥈', '🥇', '🥉'], cls = ['r2', 'r1', 'r3'];
  const meRow = rows.find((r) => r.id === S.me.id);
  const above = meRow && meRow.total_minutes > 0 ? ranked.filter((r) => r.total_minutes > meRow.total_minutes).pop() : ranked[ranked.length - 1];

  return `${head}
  <section class="podium">
    ${top.map((r, i) => r ? `<div class="p-col ${cls[i]}">
        <span class="medal">${medal[i]}</span>${avatar(r.name, i === 1 ? 'lg' : '')}
        <span class="nm">${esc(r.name)}</span><span class="tm">${fmtDur(r.total_minutes)}</span>
        <div class="stand">${r.rank}</div></div>`
      : `<div class="p-col ${cls[i]} empty-slot"><span class="medal">${medal[i]}</span>${avatar('?', i === 1 ? 'lg' : '')}<span class="nm">도전자 대기</span><span class="tm">&nbsp;</span><div class="stand"></div></div>`).join('')}
  </section>

  ${meRow ? `<section class="card my-rank">
      <div class="big">${meRow.total_minutes ? meRow.rank : '–'}<small>${meRow.total_minutes ? '위' : ''}</small></div>
      <div style="flex:1;min-width:0">
        <b>${meRow.total_minutes ? `${fmtDur(meRow.total_minutes)} · ${meRow.sessions}회` : '아직 랭킹에 반영된 기록이 없어요'}</b>
        <small class="hint" style="display:block">${meRow.total_minutes && meRow.rank === 1 ? '1위를 지키고 있어요! 👑'
          : above ? `${esc(above.name)}님까지 <b style="color:var(--orange)">${fmtDur(above.total_minutes - meRow.total_minutes + 1)}</b> 남았어요` : '첫 운동을 기록해 보세요'}</small>
        ${above && meRow.total_minutes ? `<div class="gap-bar"><div style="width:${Math.min(100, (meRow.total_minutes / above.total_minutes) * 100)}%"></div></div>` : ''}
      </div></section>` : ''}

  <section class="card">
    <div class="card-head"><h2>${S.scope === 'week' ? '이번 주 순위' : '전체 순위'}</h2>
      <button class="icon-btn" data-action="refresh-rank" aria-label="새로고침">${ICON.refresh}</button></div>
    <div class="list">
      ${rows.map((r) => `<div class="rank-row ${r.id === S.me.id ? 'me' : ''}">
        <span class="no">${r.total_minutes ? r.rank : '–'}</span>${avatar(r.name, 'sm')}
        <div class="who"><b>${esc(r.name)}</b>${r.id === S.me.id ? '<span class="me-badge">나</span>' : ''}
          <small>${r.sessions}회 · ${r.days}일 운동${r.last_emoji ? ` · 최근 ${esc(r.last_emoji)}` : ''}</small></div>
        <span class="tm">${fmtDur(r.total_minutes)}</span></div>`).join('') || '<div class="empty">아직 참가자가 없어요</div>'}
    </div>
    <p class="hint" style="margin-top:12px">이벤트 기간 내 · ${S.config.min_session_minutes}분 이상 · 1회 최대 ${fmtDur(S.config.max_session_minutes)}까지 인정된 운동 시간 합계 기준이에요.</p>
  </section>`;
}

/* ================================================================== */
/*  화면: 피드                                                          */
/* ================================================================== */
function viewFeed() {
  const f = S.feed;
  const head = `<div class="page-head"><h1>운동 피드</h1><button class="icon-btn" data-action="refresh-feed" aria-label="새로고침">${ICON.refresh}</button></div>`;
  if (!f) return head + '<div class="skeleton" style="height:320px"></div>';
  return `${head}
  ${f.live.length ? `<div class="hint" style="font-weight:700;color:var(--ink-2)">🔥 지금 운동 중 ${f.live.length}명</div>
    <div class="live-strip">${f.live.map((l) => `<div class="live-pill">${avatar(l.name)}<span>${esc(l.name)} ${esc(l.sport_emoji)} <span class="hint">${timeAgo(l.started_at).replace(' 전', '째')}</span></span></div>`).join('')}</div>` : ''}
  ${f.items.length ? f.items.map((s) => {
    const photos = s.is_manual
      ? [s.start_photo || s.end_photo].filter(Boolean).map((id) => ['인증', id, '', 'end'])
      : [s.start_photo && ['START', s.start_photo, hm(s.started_at), ''], s.end_photo && ['END', s.end_photo, hm(s.ended_at), 'end']].filter(Boolean);
    return `<article class="card feed-card">
      <div class="feed-head">${avatar(s.participant_name)}
        <div class="who"><b>${esc(s.participant_name)}</b><small>${esc(s.sport_emoji)} ${esc(s.sport_name)} · ${s.is_manual ? `${mdw(s.started_at)} ${hm(s.started_at)}` : timeAgo(s.ended_at)}</small></div>
        <span class="feed-dur">${fmtDur(s.minutes)}</span></div>
      ${photos.length ? `<div class="feed-photos ${photos.length === 1 ? 'one' : ''}">${photos.map(([t, id, time, c]) =>
        `<div class="ph"><img src="${esc(api.photoUrl(id, 600))}" data-action="photo" data-id="${esc(id)}" loading="lazy" alt=""><span class="${c}">${t}${time ? ` ${time}` : ''}</span></div>`).join('')}</div>` : ''}
      ${s.memo ? `<p class="muted" style="margin-top:10px">${esc(s.memo)}</p>` : ''}
    </article>`;
  }).join('') : '<section class="card"><div class="empty"><span class="big-emoji">📷</span>아직 올라온 운동 인증이 없어요.<br>첫 번째 주인공이 되어보세요!</div></section>'}`;
}

/* ================================================================== */
/*  화면: 안내                                                          */
/* ================================================================== */
function viewInfo() {
  const c = S.config;
  const start = new Date(c.event_start), endIncl = new Date(new Date(c.event_end).getTime() - 1);
  const total = new Date(c.event_end) - start;
  const pct = Math.max(0, Math.min(100, ((Date.now() - start) / total) * 100));
  return `
  <section class="poster">
    <p class="eyebrow">Winter Challenge 2027</p>
    <h1>${esc(CONFIG.EVENT_TITLE)}</h1>
    <p>추운 겨울에도 멈추지 않는 우리.<br>두 달 동안 가장 오래 땀 흘린 사람은 누구?</p>
    <div class="period">🗓️ ${dot(start)} – ${dot(endIncl)}</div>
    <div class="progress"><div class="track"><div style="width:${pct}%"></div></div>
      <small><span>${eventPhase() === 'before' ? '시작 전' : eventPhase() === 'after' ? '종료' : `${Math.round(pct)}% 진행`}</span><span>3월 시상</span></small></div>
  </section>

  <section class="card">
    <div class="card-head"><h2>이벤트 개요</h2></div>
    <ul class="rules">
      <li><span><b>농구·헬스·러닝 등 모든 운동</b>이 인정돼요. 목록에 없으면 종목을 직접 추가하세요.</span></li>
      <li><span>순위는 <b>운동한 시간의 합계</b>로 정해요. 운동 횟수도 함께 보여드려요.</span></li>
      <li><span>하루에 여러 번 기록해도 되지만, <b>시간이 겹치는 기록은 저장되지 않아요.</b></span></li>
    </ul>
  </section>

  <section class="card">
    <div class="card-head"><h2>🏆 시상 <span class="hint">3월 진행 · 상품권 예정</span></h2></div>
    <div class="prize"><div class="medal g">🥇</div><div class="what"><b>1위</b><small>농구 용품</small></div><div class="amt">30만원 상당</div></div>
    <div class="prize"><div class="medal s">🥈</div><div class="what"><b>2위</b><small>농구 용품</small></div><div class="amt">20만원 상당</div></div>
    <div class="prize"><div class="medal b">🥉</div><div class="what"><b>3위</b><small>농구 용품</small></div><div class="amt">10만원 상당</div></div>
    <div class="prize"><div class="medal all">🧦</div><div class="what"><b>참가자 전원</b><small>기간 내 1회 이상 기록</small></div><div class="amt" style="font-size:15px">브릭 농구양말</div></div>
  </section>

  <section class="card">
    <div class="card-head"><h2>📸 기록 방법</h2></div>
    <ol class="steps" style="margin:0;padding:0">
      <li><span><b>홈에서 ‘운동 기록하기’</b><small>종목·날짜·운동 시간·시작 시각을 고르세요.</small></span></li>
      <li><span><b>인증 사진 1장</b><small>운동 중이거나 운동한 곳이 보이는 사진이면 돼요. 앨범 사진도 OK.</small></span></li>
      <li><span><b>저장하면 랭킹에 바로 반영</b><small>지난 날짜도 캘린더에서 날짜를 눌러 기록할 수 있어요.</small></span></li>
    </ol>
    <p class="hint" style="margin-top:12px">⏱️ 실시간으로 재고 싶다면 ‘타이머로 재기’로 시작·종료 사진을 찍어 기록할 수도 있어요.</p>
  </section>

  <section class="card">
    <div class="card-head"><h2>규칙</h2></div>
    <ul class="rules">
      <li>사진에는 이름·종목·운동 시각이 자동으로 새겨져요. 운동하는 모습이나 장소가 보이게 찍어주세요.</li>
      <li>${c.min_session_minutes}분 미만 기록은 랭킹에 반영되지 않아요.</li>
      <li>1회 기록은 최대 ${fmtDur(c.max_session_minutes)}까지 인정돼요.</li>
      <li>이벤트 기간(${dot(start)}~${dot(endIncl)}) 밖의 기록은 연습 기록으로만 남아요.</li>
      <li>인증이 부적절한 기록은 운영진이 무효 처리할 수 있어요.</li>
    </ul>
  </section>

  <section class="card">
    <div class="profile">${avatar(S.me.name, 'lg')}<div><b>${esc(S.me.name)}</b><p class="hint">참가 중</p></div></div>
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
const VIEWS = { home: viewHome, cal: viewCal, rank: viewRank, feed: viewFeed, info: viewInfo };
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
  try { S.mine = await api.mySessions(S.token); } catch (e) { return handleErr(e); }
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
}

function applyBoot(b) {
  S.me = b.me; S.config = b.config; S.sports = b.sports; S.active = b.active;
  if (!S.sports.some((s) => s.id === S.selSport)) S.selSport = S.sports[0]?.id ?? null;
}

// 로그인 링크(?k=토큰&c=초대코드) — iOS 홈 화면 앱은 Safari와 저장소가 달라서 이 링크로 로그인을 넘겨준다
function takeLoginLink() {
  const q = new URLSearchParams(location.search);
  const k = q.get('k');
  if (!k) return;
  if (/^[0-9a-f-]{36}$/i.test(k)) {
    S.token = k; localStorage.setItem('wc_token', k);
    if (q.get('c')) { S.code = q.get('c'); localStorage.setItem('wc_code', S.code); }
  }
  history.replaceState(null, '', location.pathname);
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
}

function logout() {
  localStorage.removeItem('wc_token');
  Object.assign(S, { token: null, me: null, mine: null, active: null, board: { all: null, week: null }, feed: null, tab: 'home' });
  closeSheet(true);
  render();
}

/* ================================================================== */
/*  액션                                                               */
/* ================================================================== */
const actions = {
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
  logout() { confirmSheet('로그아웃할까요?', '같은 초대코드와 이름으로 언제든 다시 들어올 수 있어요.', '로그아웃', true).then((ok) => ok && logout()); },
  'reset-demo'() {
    confirmSheet('데모 데이터를 초기화할까요?', '이 브라우저에 저장된 데모 기록이 모두 지워져요.', '초기화', true).then((ok) => {
      if (!ok) return;
      api.resetDemo(); localStorage.removeItem('wc_token'); location.reload();
    });
  },

  /* 운동 시작 */
  start() {
    const sport = currentSport();
    if (!sport) return toast('종목을 먼저 선택해 주세요');
    pickPhoto(true).then((file) => file && photoConfirm({
      file,
      label: `${S.me.name} · ${sport.emoji} ${sport.name} 시작 · ${stamp()}`,
      title: `${sport.emoji} ${sport.name} 시작!`,
      desc: '이 사진으로 운동을 시작할까요?',
      confirmText: '운동 시작',
      submit: async (dataUrl) => {
        const photoId = await api.uploadPhoto(dataUrl, uploadMeta('start'));
        S.active = await api.startSession(S.token, sport.id, photoId);
        closeSheet(true);
        S.tab = 'home'; render(); loadMine();
        toast('타이머 시작! 화이팅 💪');
      },
    }));
  },

  /* 운동 종료 */
  end() {
    const a = S.active;
    if (!a) return;
    pickPhoto(true).then((file) => {
      if (!file) return;
      const elapsedMin = Math.floor((Date.now() - new Date(a.started_at)) / 60000);
      const long = elapsedMin > S.config.max_session_minutes;
      photoConfirm({
        file,
        label: `${S.me.name} · ${a.sport_emoji} ${a.sport_name} 종료 · ${stamp()}`,
        title: '운동 끝! 수고했어요 👏',
        desc: `${hm(a.started_at)}부터 <b>${fmtDur(elapsedMin)}</b> 운동했어요.`,
        extra: long ? `<div class="notice">⏰ <span>${fmtDur(S.config.max_session_minutes)} 넘게 기록됐어요. 종료를 깜빡했다면 실제 종료 시각을 입력해 주세요.</span></div>
          <label class="field">실제 종료 시각<input type="datetime-local" id="end-at" value="${ymd(new Date())}T${hm(new Date())}" min="${ymd(a.started_at)}T${hm(a.started_at)}" max="${ymd(new Date())}T${hm(new Date())}"></label>` : '',
        confirmText: '저장하기',
        submit: async (dataUrl, sh) => {
          let endedAt = null;
          const inp = sh.querySelector('#end-at');
          if (inp?.value) {
            const d = new Date(inp.value);
            if (!(d > new Date(a.started_at))) throw new Error('종료 시각이 시작 시각보다 빨라요');
            endedAt = d.toISOString();
          }
          const photoId = await api.uploadPhoto(dataUrl, uploadMeta('end'));
          const done = await api.endSession(S.token, a.id, photoId, endedAt);
          S.active = null;
          render(); refreshAll();
          showDone(done);
        },
      });
    });
  },

  async cancel() {
    if (!(await confirmSheet('진행 중인 기록을 취소할까요?', '지금까지의 운동 시간은 저장되지 않아요.', '기록 취소', true))) return;
    try { await api.cancelSession(S.token, S.active.id); S.active = null; render(); loadMine(); toast('기록을 취소했어요'); }
    catch (e) { handleErr(e); }
  },

  async del(el) {
    const id = el.dataset.id;
    if (!(await confirmSheet('이 기록을 삭제할까요?', '삭제하면 랭킹에서도 빠지고 되돌릴 수 없어요.', '삭제', true))) return;
    try { await api.deleteSession(S.token, id); toast('삭제했어요'); refreshAll(); }
    catch (e) { handleErr(e); }
  },

  'add-sport'() {
    const EMOJIS = ['🏀', '🏋️', '🏃', '⚽', '🏸', '🏊', '🚴', '🧘', '🎾', '⛳', '🥊', '🧗', '🥾', '🏓', '🏐', '⛸️', '🛹', '🏂', '🤸', '🚣', '🏒', '🥋', '🚶', '💪'];
    let pick = '💪';
    const sh = openSheet(`<h3>종목 추가</h3><p class="muted">추가한 종목은 모든 참가자가 함께 쓸 수 있어요.</p>
      <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="${e === pick ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
      <input class="input" id="sport-name" maxlength="20" placeholder="예: 클라이밍, 스쿼시">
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
  'f-date'(el) { S.form.date = el.dataset.day; S.form.start = null; render(); },
  'f-dur'(el) {
    const f = S.form;
    f.dur = el.dataset.set ? Number(el.dataset.set) : Math.min(S.config.max_session_minutes, Math.max(10, f.dur + Number(el.dataset.d)));
    localStorage.setItem('wc_dur', f.dur);
    render();
  },
  'f-photo'() {
    pickPhoto(false).then((file) => {
      if (!file) return;
      if (S.form.preview) URL.revokeObjectURL(S.form.preview);
      S.form.file = file; S.form.preview = URL.createObjectURL(file);
      render();
    });
  },
  async 'f-save'(el) {
    const f = S.form;
    const sport = currentSport();
    if (!sport) return toast('종목을 선택해 주세요');
    const { start, end } = formTimes();
    if (isNaN(start)) return toast('시작 시각을 확인해 주세요');
    if (end > new Date(Date.now() + 60000)) return toast('아직 끝나지 않은 시간이에요. 시작 시각이나 운동 시간을 확인해 주세요.');
    if (!f.file) return toast('인증 사진을 1장 추가해 주세요');
    const clash = (S.mine || []).find((x) => x.status === 'ok' && new Date(x.started_at) < end && (x.ended_at ? new Date(x.ended_at) : Infinity) > start);
    if (clash) return toast(`${hm(clash.started_at)}${clash.ended_at ? `–${hm(clash.ended_at)}` : ''} ${clash.sport_name} 기록과 시간이 겹쳐요`);
    busy(el, true);
    try {
      const dataUrl = await processPhoto(f.file, `${S.me.name} · ${sport.emoji} ${sport.name} · ${dot(start)} ${hm(start)}–${hm(end)}`);
      const photoId = await api.uploadPhoto(dataUrl, uploadMeta('log'));
      const saved = await api.addManual(S.token, {
        sportId: sport.id, start: start.toISOString(), end: end.toISOString(), startPhoto: photoId, endPhoto: '', memo: f.memo.trim(),
      });
      if (f.preview) URL.revokeObjectURL(f.preview);
      Object.assign(f, { date: ymd(new Date()), start: null, file: null, preview: null, memo: '' });
      S.day = ymd(start);
      render(); refreshAll();
      showDone(saved);
    } catch (err) { handleErr(err); busy(el, false); }
  },
  'log-day'(el) {
    S.form.date = el.dataset.day; S.form.start = null;
    actions.tab({ dataset: { tab: 'home' } });
    requestAnimationFrame(() => $('#log')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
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

  admin() { adminSheet(); },
};

function showDone(s) {
  const st = myStats();
  const sh = openSheet(`<div class="done-hero">
      <span class="big-emoji">🎉</span>
      <h3>${esc(s.sport_emoji)} ${esc(s.sport_name)} 완료!</h3>
      <div class="num">${fmtDur(s.minutes)}</div>
      <p class="muted">${s.in_period
        ? (s.credited_minutes ? `랭킹에 <b>${fmtDur(s.credited_minutes)}</b> 반영돼요` : `${S.config.min_session_minutes}분 미만이라 랭킹에는 반영되지 않아요`)
        : '연습 기록으로 저장됐어요 (이벤트 기간 외)'}</p>
      ${st.total ? `<p class="hint" style="margin-top:4px">지금까지 누적 ${fmtDur(st.total + (s.credited_minutes || 0))}</p>` : ''}
    </div>
    <div class="row"><button class="btn ghost" data-rank>랭킹 보기</button><button class="btn primary" data-close>좋아요</button></div>`);
  sh.querySelector('[data-close]').onclick = () => closeSheet();
  sh.querySelector('[data-rank]').onclick = () => { closeSheet(); actions.tab({ dataset: { tab: 'rank' } }); };
}

function adminSheet() {
  let code = '';
  let rows = [];
  const sh = openSheet(`<h3>운영진 메뉴</h3>
    <p class="muted">부적절한 인증 기록을 무효 처리하고, 최종 순위를 내려받을 수 있어요.</p>
    <div class="row"><input class="input" id="a-code" type="password" placeholder="관리자 코드" style="flex:2"><button class="btn dark" data-go>확인</button></div>
    <div id="a-body"></div>`);
  const body = sh.querySelector('#a-body');
  const draw = () => {
    body.innerHTML = `<div class="row" style="margin-bottom:8px"><button class="btn ghost small" data-csv>📥 순위 CSV 다운로드</button><button class="btn ghost small" data-reload>새로고침</button></div>
      <p class="hint">최근 기록 ${rows.length}건</p>
      ${rows.map((s) => `<div class="admin-row ${s.status === 'void' ? 'void' : ''}">
        <div class="s-body"><div class="s-title"><b>${esc(s.participant_name)}</b> <span>${esc(s.sport_emoji)} ${esc(s.sport_name)}</span>${sessionTags(s)}</div>
          <small>${mdw(s.started_at)} ${hm(s.started_at)}${s.ended_at ? ` – ${hm(s.ended_at)} · ${fmtDur(s.minutes)}` : ' · 운동 중'}</small></div>
        <div class="s-photos">${thumb(s.start_photo)}${thumb(s.end_photo)}</div>
        <button class="btn small ${s.status === 'void' ? 'ghost' : 'danger'}" data-toggle="${esc(s.id)}" data-status="${s.status === 'void' ? 'ok' : 'void'}">${s.status === 'void' ? '복구' : '무효'}</button>
      </div>`).join('')}`;
  };
  const load = async () => { rows = await api.adminSessions(code); draw(); };
  sh.querySelector('[data-go]').onclick = async (e) => {
    code = sh.querySelector('#a-code').value.trim();
    const btn = e.currentTarget; busy(btn, true);
    try { await load(); } catch (err) { handleErr(err); } finally { busy(btn, false); }
  };
  body.onclick = async (e) => {
    const t = e.target.closest('[data-toggle]');
    if (t) {
      busy(t, true);
      try { await api.adminSetStatus(code, t.dataset.toggle, t.dataset.status); await load(); refreshAll(); toast('처리했어요'); }
      catch (err) { handleErr(err); busy(t, false); }
      return;
    }
    if (e.target.closest('[data-reload]')) { try { await load(); } catch (err) { handleErr(err); } return; }
    if (e.target.closest('[data-csv]')) {
      try {
        const board = await api.leaderboard(S.token, 'all');
        const lines = [['순위', '이름', '인정시간(분)', '인정시간', '운동횟수', '운동일수']]
          .concat(board.map((r) => [r.total_minutes ? r.rank : '', r.name, r.total_minutes, fmtDur(r.total_minutes), r.sessions, r.days]));
        const csv = '﻿' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `겨울챌린지_순위_${ymd(new Date())}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } catch (err) { handleErr(err); }
    }
  };
}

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
  const code = String(f.get('code')).trim(), name = String(f.get('name')).trim();
  const btn = e.target.querySelector('button[type=submit]');
  busy(btn, true);
  try {
    const r = await api.join(code, name);
    S.token = r.token; S.code = code;
    localStorage.setItem('wc_token', r.token);
    localStorage.setItem('wc_code', code);
    localStorage.setItem('wc_name', r.name);
    navigator.storage?.persist?.().catch(() => {});
    applyBoot(await api.bootstrap(S.token));
    S.tab = 'home';
    render(); refreshAll();
    toast(`환영해요, ${r.name}님! 🏀`);
  } catch (err) { handleErr(err); busy(btn, false); }
});

// 운동 기록하기 입력값
document.addEventListener('change', (e) => {
  if (e.target.id === 'f-date' && e.target.value) {
    S.form.date = e.target.value > ymd(new Date()) ? ymd(new Date()) : e.target.value;
    S.form.start = null; render();
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'f-memo') S.form.memo = e.target.value;
  if (e.target.id === 'f-start' && e.target.value) {
    S.form.start = e.target.value;
    const el = $('#f-end'); if (el) el.textContent = `→ ${hm(formTimes().end)} 종료`;
  }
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
document.addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=date]), textarea')) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => document.body.classList.remove('typing'));

// 운동 중 타이머
setInterval(() => {
  if (!S.active) return;
  const t = document.getElementById('timer');
  if (t) t.textContent = clock(Date.now() - new Date(S.active.started_at));
}, 1000);

// 앱으로 돌아오면 최신 상태로 (다른 기기에서 종료했을 수도 있음)
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !S.me || $('#sheet-root').classList.contains('open')) return;
  try { applyBoot(await api.bootstrap(S.token)); render(); refreshAll(); } catch (e) { if (e.auth) logout(); }
});

boot();
