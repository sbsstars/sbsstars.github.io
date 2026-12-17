// 데이터 계층: Supabase(실서버) 또는 데모(localStorage) — 두 구현이 같은 인터페이스를 가진다.
import { CONFIG } from './config.js';

export const isDemo = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;

export async function getApi() {
  return isDemo ? demoApi() : supabaseApi();
}

function authError() {
  const e = new Error('참여 정보가 만료됐어요. 다시 참여해 주세요.');
  e.auth = true;
  return e;
}

function toError(e) {
  if (e?.code === '28000' || e?.message === 'AUTH') return authError();
  if (e?.code === '23P01') return new Error('이미 기록된 운동 시간과 겹쳐요. 시간을 확인해 주세요.');
  if (e?.code === '23505') {
    return new Error(String(e.message).includes('one_active') ? '이미 진행 중인 운동이 있어요.' : '이미 같은 항목이 있어요.');
  }
  if (e?.code === '22P02') return authError();
  return new Error(e?.message || String(e));
}

/* ------------------------------------------------------------------ */
/*  Supabase + Google Drive(Apps Script)                               */
/* ------------------------------------------------------------------ */
async function supabaseApi() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const rpc = async (fn, args = {}) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw toError(error);
    return data;
  };
  return {
    join: (code, name) => rpc('join_event', { p_code: code, p_name: name }),
    bootstrap: (t) => rpc('get_bootstrap', { p_token: t }),
    addSport: (t, name, emoji) => rpc('add_sport', { p_token: t, p_name: name, p_emoji: emoji }),
    startSession: (t, sportId, photo) => rpc('start_session', { p_token: t, p_sport_id: sportId, p_photo: photo }),
    endSession: (t, id, photo, endedAt) =>
      rpc('end_session', { p_token: t, p_id: id, p_photo: photo, p_ended_at: endedAt || null }),
    cancelSession: (t, id) => rpc('cancel_session', { p_token: t, p_id: id }),
    addManual: (t, m) =>
      rpc('add_manual_session', {
        p_token: t, p_sport_id: m.sportId, p_started_at: m.start, p_ended_at: m.end,
        p_start_photo: m.startPhoto || '', p_end_photo: m.endPhoto || '', p_memo: m.memo || '',
      }),
    deleteSession: (t, id) => rpc('delete_session', { p_token: t, p_id: id }),
    mySessions: (t) => rpc('my_sessions', { p_token: t }),
    leaderboard: (t, scope) => rpc('leaderboard', { p_token: t, p_scope: scope }),
    feed: (t, limit = 40) => rpc('feed', { p_token: t, p_limit: limit }),
    adminSessions: (code) => rpc('admin_sessions', { p_admin: code }),
    adminSetStatus: (code, id, status) => rpc('admin_set_status', { p_admin: code, p_id: id, p_status: status }),

    async uploadPhoto(dataUrl, meta) {
      if (!CONFIG.PHOTO_UPLOAD_URL) throw new Error('사진 업로드 주소(PHOTO_UPLOAD_URL)가 설정되지 않았어요.');
      // text/plain 으로 보내야 CORS preflight 없이 Apps Script 로 전달된다
      const res = await fetch(CONFIG.PHOTO_UPLOAD_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...meta, image: dataUrl }),
      });
      const json = await res.json().catch(() => null);
      if (!json?.ok) throw new Error('사진 업로드 실패: ' + (json?.error || res.status));
      return json.id;
    },
    photoUrl: (id, w = 800) => (id ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}` : ''),
  };
}

/* ------------------------------------------------------------------ */
/*  데모 모드 (localStorage)                                            */
/* ------------------------------------------------------------------ */
function demoApi() {
  const KEY = 'wc_demo_v1';
  const DAY = 86400000;
  const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const ymd = (d) => { d = new Date(d); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db) db = seed();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch { throw new Error('데모 저장공간이 가득 찼어요. 안내 탭에서 데모 데이터를 초기화해 주세요.'); }
  }

  function seed() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const sports = [
      ['농구', '🏀'], ['헬스', '🏋️'], ['러닝', '🏃'], ['축구·풋살', '⚽'], ['배드민턴', '🏸'], ['수영', '🏊'],
      ['자전거', '🚴'], ['요가·필라테스', '🧘'], ['테니스', '🎾'], ['골프', '⛳'], ['복싱', '🥊'], ['등산', '🥾'],
    ].map(([name, emoji], i) => ({ id: i + 1, name, emoji, active: true }));
    const names = ['김도윤', '이서연', '박지호', '최하은', '정민재', '강예린', '조현우', '윤하준'];
    const participants = names.map((name) => ({ id: uid(), name, token: uid() }));
    // 결정적 난수 — 새로고침해도 같은 데모 데이터
    let x = 7;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const sessions = [];
    participants.forEach((p, pi) => {
      const fav = [1, 2, 3, 1, 4, 2, 5, 3][pi];
      for (let d = 18; d >= 1; d--) {
        if (rnd() > 0.62 - pi * 0.03) continue;
        const sp = rnd() > 0.7 ? 1 + Math.floor(rnd() * 6) : fav;
        const start = new Date(today.getTime() - d * DAY + (rnd() > 0.5 ? 19 : 7) * 3600000 + Math.floor(rnd() * 4) * 900000);
        const mins = 30 + Math.floor(rnd() * 8) * 15;
        const emoji = sports[sp - 1].emoji;
        sessions.push({
          id: uid(), participant_id: p.id, sport_id: sp,
          started_at: start.toISOString(), ended_at: new Date(start.getTime() + mins * 60000).toISOString(),
          start_photo: `demo:${emoji}:${pi}`, end_photo: `demo:${emoji}:${pi + 3}`,
          memo: null, is_manual: false, status: 'ok', created_at: start.toISOString(),
        });
      }
    });
    // 지금 운동 중인 사람 1명
    sessions.push({
      id: uid(), participant_id: participants[1].id, sport_id: 2,
      started_at: new Date(Date.now() - 23 * 60000).toISOString(), ended_at: null,
      start_photo: 'demo:🏋️:1', end_photo: null, memo: null, is_manual: false, status: 'ok',
      created_at: new Date().toISOString(),
    });
    return {
      config: {
        invite_code: 'DEMO', admin_code: 'admin',
        // 데모는 '지금'이 이벤트 기간이 되도록 설정
        event_start: new Date(today.getTime() - 20 * DAY).toISOString(),
        event_end: new Date(today.getTime() + 40 * DAY).toISOString(),
        max_session_minutes: 300, min_session_minutes: 10,
      },
      sports, participants, sessions, photos: {},
    };
  }

  function me(t) {
    const p = db.participants.find((p) => p.token === t);
    if (!p) throw authError();
    return p;
  }

  function decorate(s) {
    const c = db.config;
    const sp = db.sports.find((x) => x.id === s.sport_id) || {};
    const p = db.participants.find((x) => x.id === s.participant_id) || {};
    const st = new Date(s.started_at);
    const minutes = s.ended_at ? Math.floor((new Date(s.ended_at) - st) / 60000) : 0;
    const in_period = st >= new Date(c.event_start) && st < new Date(c.event_end);
    let credited = 0;
    if (s.ended_at && s.status === 'ok' && in_period && minutes >= c.min_session_minutes) {
      credited = Math.min(minutes, c.max_session_minutes);
    }
    return {
      ...s, participant_name: p.name, sport_name: sp.name, sport_emoji: sp.emoji,
      minutes, in_period, credited_minutes: credited,
    };
  }

  function assertNoOverlap(pid, start, end, exceptId) {
    const hit = db.sessions.some((s) =>
      s.participant_id === pid && s.status === 'ok' && s.id !== exceptId &&
      new Date(s.started_at) < end && (s.ended_at ? new Date(s.ended_at) : Infinity) > start);
    if (hit) throw new Error('이미 기록된 운동 시간과 겹쳐요. 시간을 확인해 주세요.');
  }

  function weekStart() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  function admin(code) {
    if (code !== db.config.admin_code) throw new Error('관리자 코드가 올바르지 않아요');
  }

  return {
    async join(code, name) {
      await wait();
      if (String(code).trim().toUpperCase() !== db.config.invite_code) throw new Error('초대코드가 올바르지 않아요 (데모: DEMO)');
      name = String(name).trim();
      if (!name || name.length > 20) throw new Error('이름은 1~20자로 입력해 주세요');
      let p = db.participants.find((p) => p.name === name);
      if (!p) { p = { id: uid(), name, token: uid() }; db.participants.push(p); save(); }
      return { id: p.id, name: p.name, token: p.token };
    },
    async bootstrap(t) {
      await wait();
      const p = me(t);
      const { invite_code, admin_code, ...config } = db.config;
      const active = db.sessions.find((s) => s.participant_id === p.id && !s.ended_at && s.status === 'ok');
      return {
        me: { id: p.id, name: p.name }, config,
        sports: db.sports.filter((s) => s.active).map(({ id, name, emoji }) => ({ id, name, emoji })),
        active: active ? decorate(active) : null,
      };
    },
    async addSport(t, name, emoji) {
      await wait();
      const p = me(t);
      name = String(name).trim();
      if (!name || name.length > 20) throw new Error('종목 이름은 1~20자로 입력해 주세요');
      let s = db.sports.find((s) => s.name === name);
      if (s) s.active = true;
      else { s = { id: Math.max(0, ...db.sports.map((s) => s.id)) + 1, name, emoji: emoji || '💪', active: true, created_by: p.id }; db.sports.push(s); }
      save();
      return { id: s.id, name: s.name, emoji: s.emoji };
    },
    async startSession(t, sportId, photo) {
      await wait();
      const p = me(t);
      if (!photo) throw new Error('시작 인증 사진이 필요해요');
      if (db.sessions.some((s) => s.participant_id === p.id && !s.ended_at && s.status === 'ok')) throw new Error('이미 진행 중인 운동이 있어요.');
      const now = new Date();
      assertNoOverlap(p.id, now, Infinity);
      const s = { id: uid(), participant_id: p.id, sport_id: sportId, started_at: now.toISOString(), ended_at: null,
        start_photo: photo, end_photo: null, memo: null, is_manual: false, status: 'ok', created_at: now.toISOString() };
      db.sessions.push(s); save();
      return decorate(s);
    },
    async endSession(t, id, photo, endedAt) {
      await wait();
      const p = me(t);
      const s = db.sessions.find((s) => s.id === id && s.participant_id === p.id && !s.ended_at && s.status === 'ok');
      if (!s) throw new Error('진행 중인 운동을 찾을 수 없어요');
      if (!photo) throw new Error('종료 인증 사진이 필요해요');
      const end = new Date(Math.min(endedAt ? new Date(endedAt).getTime() : Date.now(), Date.now()));
      if (end <= new Date(s.started_at)) throw new Error('종료 시간이 시작 시간보다 빨라요');
      s.ended_at = end.toISOString(); s.end_photo = photo; save();
      return decorate(s);
    },
    async cancelSession(t, id) {
      await wait();
      const p = me(t);
      db.sessions = db.sessions.filter((s) => !(s.id === id && s.participant_id === p.id && !s.ended_at));
      save();
    },
    async addManual(t, m) {
      await wait();
      const p = me(t);
      const start = new Date(m.start), end = new Date(m.end);
      if (end <= start) throw new Error('종료 시간이 시작 시간보다 빨라요');
      if (end > new Date(Date.now() + 60000)) throw new Error('아직 오지 않은 시간은 기록할 수 없어요');
      if (end - start > 12 * 3600000) throw new Error('한 번에 12시간 이상은 기록할 수 없어요');
      if (!m.startPhoto && !m.endPhoto) throw new Error('인증 사진을 1장 이상 올려 주세요');
      assertNoOverlap(p.id, start, end);
      const s = { id: uid(), participant_id: p.id, sport_id: m.sportId, started_at: start.toISOString(), ended_at: end.toISOString(),
        start_photo: m.startPhoto || null, end_photo: m.endPhoto || null, memo: m.memo || null, is_manual: true, status: 'ok',
        created_at: new Date().toISOString() };
      db.sessions.push(s); save();
      return decorate(s);
    },
    async deleteSession(t, id) {
      await wait();
      const p = me(t);
      const s = db.sessions.find((s) => s.id === id && s.participant_id === p.id);
      if (s) {
        [s.start_photo, s.end_photo].forEach((ph) => { if (ph && db.photos[ph]) delete db.photos[ph]; });
        db.sessions = db.sessions.filter((x) => x !== s);
        save();
      }
    },
    async mySessions(t) {
      await wait();
      const p = me(t);
      return clone(db.sessions.filter((s) => s.participant_id === p.id).map(decorate)
        .sort((a, b) => new Date(b.started_at) - new Date(a.started_at)));
    },
    async leaderboard(t, scope = 'all') {
      await wait();
      me(t);
      const from = scope === 'week' ? weekStart() : new Date(0);
      const rows = db.participants.map((p) => {
        const ss = db.sessions.filter((s) => s.participant_id === p.id).map(decorate)
          .filter((s) => s.credited_minutes > 0 && new Date(s.started_at) >= from)
          .sort((a, b) => new Date(b.started_at) - new Date(a.started_at));
        return {
          id: p.id, name: p.name,
          total_minutes: ss.reduce((a, s) => a + s.credited_minutes, 0),
          sessions: ss.length,
          days: new Set(ss.map((s) => ymd(s.started_at))).size,
          last_emoji: ss[0]?.sport_emoji || null,
        };
      });
      rows.sort((a, b) => b.total_minutes - a.total_minutes || b.sessions - a.sessions || a.name.localeCompare(b.name));
      rows.forEach((r, i) => { r.rank = i && r.total_minutes === rows[i - 1].total_minutes ? rows[i - 1].rank : i + 1; });
      return rows;
    },
    async feed(t, limit = 40) {
      await wait();
      me(t);
      const all = db.sessions.map(decorate);
      return clone({
        items: all.filter((s) => s.ended_at && s.status === 'ok')
          .sort((a, b) => new Date(b.ended_at) - new Date(a.ended_at)).slice(0, limit),
        live: all.filter((s) => !s.ended_at && s.status === 'ok')
          .map((s) => ({ name: s.participant_name, sport_emoji: s.sport_emoji, sport_name: s.sport_name, started_at: s.started_at })),
      });
    },
    async adminSessions(code) {
      await wait();
      admin(code);
      return clone(db.sessions.map(decorate).sort((a, b) => new Date(b.started_at) - new Date(a.started_at)).slice(0, 300));
    },
    async adminSetStatus(code, id, status) {
      await wait();
      admin(code);
      const s = db.sessions.find((s) => s.id === id);
      if (!s) return;
      if (status === 'ok') {
        try { assertNoOverlap(s.participant_id, new Date(s.started_at), s.ended_at ? new Date(s.ended_at) : Infinity, s.id); }
        catch (e) { throw e; }
      }
      s.status = status; save();
    },
    async uploadPhoto(dataUrl) {
      await wait(300);
      const id = 'local:' + uid();
      db.photos[id] = dataUrl;
      save();
      return id;
    },
    photoUrl(id) {
      if (!id) return '';
      if (id.startsWith('demo:')) {
        const [, emoji, n] = id.split(':');
        const hues = ['#F26B1D', '#2B4C7E', '#3AA17E', '#8E5CD9', '#E0A100', '#D9486B'];
        const c = hues[Number(n) % hues.length];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#1E1E24"/></linearGradient></defs><rect width="300" height="400" fill="url(#g)"/><circle cx="150" cy="200" r="120" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="6"/><text x="150" y="235" font-size="110" text-anchor="middle">${emoji}</text></svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      }
      return db.photos[id] || '';
    },
    resetDemo() { localStorage.removeItem(KEY); },
  };
}
