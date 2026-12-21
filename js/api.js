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

/** login 응답의 {error} 를 예외로 바꾼다 (NEED_CODE = 처음 가입이라 초대코드 필요) */
function loginResult(r) {
  if (!r?.error) return r;
  const e = new Error(r.error === 'NEED_CODE' ? '처음 오셨네요! 공지된 초대코드를 입력해 주세요.' : r.error);
  e.needCode = r.error === 'NEED_CODE' || !!r.need_code;
  throw e;
}

function toError(e) {
  if (e?.code === '28000' || e?.message === 'AUTH') return authError();
  if (e?.code === '23505') return new Error('이미 같은 항목이 있어요.');
  if (e?.code === '22P02') return authError();
  if (e?.code === 'PGRST202') return new Error('서버 설정이 아직 새 버전이 아니에요. 운영진에게 알려주세요.');
  return new Error(e?.message || String(e));
}

/* ------------------------------------------------------------------ */
/*  Supabase + Google Drive(Apps Script)                               */
/* ------------------------------------------------------------------ */
async function supabaseApi() {
  // 함수 호출(RPC)만 쓰므로 무거운 supabase-js 라이브러리 없이 바로 호출한다 (첫 실행이 빨라짐)
  const base = CONFIG.SUPABASE_URL.replace(/\/+$/, '').replace(/\/rest\/v1$/, '') + '/rest/v1/rpc/';
  const headers = { apikey: CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
  const rpc = async (fn, args = {}) => {
    let res;
    try {
      res = await fetch(base + fn, { method: 'POST', headers, body: JSON.stringify(args) });
    } catch {
      throw new Error('인터넷 연결을 확인해 주세요.');
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
    if (!res.ok) throw toError(data || { message: `서버 오류 (${res.status})` });
    return data;
  };
  return {
    login: async (name, pin, code) => loginResult(await rpc('login', { p_name: name, p_pin: pin, p_code: code || null })),
    setPin: (t, pin) => rpc('set_pin', { p_token: t, p_pin: pin }),
    adminCheck: (code) => rpc('admin_check', { p_admin: code }),
    adminParticipants: (code) => rpc('admin_participants', { p_admin: code }),
    adminAddParticipants: (code, names) => rpc('admin_add_participants', { p_admin: code, p_names: names }),
    adminRename: (code, id, name) => rpc('admin_rename_participant', { p_admin: code, p_id: id, p_name: name }),
    adminDelete: (code, id) => rpc('admin_delete_participant', { p_admin: code, p_id: id }),
    adminSetNotice: (code, text) => rpc('admin_set_notice', { p_admin: code, p_text: text }),
    adminResetPin: (code, id) => rpc('admin_reset_pin', { p_admin: code, p_id: id }),
    bootstrap: (t) => rpc('get_bootstrap', { p_token: t }),
    people: (t) => rpc('list_participants', { p_token: t }),
    addSport: (t, name, emoji) => rpc('add_sport', { p_token: t, p_name: name, p_emoji: emoji }),
    addRecord: (t, r) => rpc('add_record', {
      p_token: t, p_sport_id: r.sportId, p_day: r.day, p_photo: r.photo, p_memo: r.memo || '', p_members: r.members || [],
    }),
    deleteRecord: (t, id) => rpc('delete_record', { p_token: t, p_id: id }),
    myRecords: (t) => rpc('my_records', { p_token: t }),
    leaderboard: (t, scope) => rpc('leaderboard', { p_token: t, p_scope: scope }),
    feed: (t, limit = 40) => rpc('feed', { p_token: t, p_limit: limit }),
    adminRecords: (code) => rpc('admin_records', { p_admin: code }),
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
    photoUrl: (id, w = 600) => (id ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}` : ''),
  };
}

/* ------------------------------------------------------------------ */
/*  데모 모드 (localStorage)                                            */
/* ------------------------------------------------------------------ */
function demoApi() {
  const KEY = 'wc_demo_v2';
  const DAY = 86400000;
  const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  localStorage.removeItem('wc_demo_v1');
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
    let x = 7;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const records = [];
    const add = (p, sp, day, extra = {}) => records.push({
      id: uid(), participant_id: p.id, sport_id: sp, day, photo: `demo:${sports[sp - 1].emoji}:${records.length % 6}`,
      memo: null, group_id: null, group_size: 1, points: 1, created_by: p.id, status: 'ok',
      created_at: new Date(new Date(day).getTime() + 20 * 3600000).toISOString(), ...extra,
    });
    participants.forEach((p, pi) => {
      const fav = [1, 2, 3, 1, 4, 2, 5, 3][pi];
      for (let d = 18; d >= 1; d--) {
        if (rnd() > 0.55 - pi * 0.03) continue;
        add(p, rnd() > 0.7 ? 1 + Math.floor(rnd() * 6) : fav, ymd(today.getTime() - d * DAY));
      }
    });
    // 단체 농구 2번
    [[3, [0, 2, 3, 5, 6]], [10, [1, 2, 4, 7]]].forEach(([d, idx]) => {
      const gid = uid(), day = ymd(today.getTime() - d * DAY);
      idx.forEach((i) => add(participants[i], 1, day, { group_id: gid, group_size: idx.length, points: 3, created_by: participants[idx[0]].id, memo: '동호회 정기 농구' }));
    });
    return {
      config: {
        invite_code: 'DEMO', admin_code: 'admin',
        // 데모는 '지금'이 이벤트 기간이 되도록 설정
        event_start: new Date(today.getTime() - 20 * DAY).toISOString(),
        event_end: new Date(today.getTime() + 40 * DAY).toISOString(),
        group_min: 4, group_points: 3,
      },
      sports, participants, records, photos: {},
    };
  }

  function me(t) {
    const p = db.participants.find((p) => p.token === t);
    if (!p) throw authError();
    return p;
  }
  const today = () => ymd(new Date());
  const inPeriod = (day) => day >= ymd(db.config.event_start) && day < ymd(db.config.event_end);

  function decorate(r) {
    const sp = db.sports.find((x) => x.id === r.sport_id) || {};
    const p = db.participants.find((x) => x.id === r.participant_id) || {};
    const in_period = inPeriod(r.day);
    return {
      ...r, item_id: r.group_id || r.id, participant_name: p.name, sport_name: sp.name, sport_emoji: sp.emoji,
      in_period, credited: r.status === 'ok' && in_period ? r.points : 0,
    };
  }
  function items() {
    const map = new Map();
    db.records.map(decorate).forEach((v) => {
      const it = map.get(v.item_id) || [];
      it.push(v); map.set(v.item_id, it);
    });
    return [...map.values()].map((list) => {
      list.sort((a, b) => (b.participant_id === b.created_by) - (a.participant_id === a.created_by) || a.participant_name.localeCompare(b.participant_name));
      const f = list[0];
      return {
        item_id: f.item_id, day: f.day, created_at: f.created_at, sport_name: f.sport_name, sport_emoji: f.sport_emoji,
        photo: f.photo, memo: f.memo, group_size: f.group_size, points: f.points, in_period: f.in_period,
        status: list.every((x) => x.status === 'void') ? 'void' : 'ok', creator_name: f.participant_name,
        members: list.map((x) => x.participant_name),
      };
    }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
  function weekStart() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return ymd(d);
  }
  function admin(code) {
    if (code !== db.config.admin_code) throw new Error('관리자 코드가 올바르지 않아요');
  }

  return {
    async login(name, pin) {
      await wait();
      name = String(name).trim(); pin = String(pin).trim();
      if (!name || name.length > 20) return loginResult({ error: '이름은 1~20자로 입력해 주세요' });
      if (!/^\d{4}$/.test(pin)) return loginResult({ error: 'PIN은 숫자 4자리로 입력해 주세요' });
      const p = db.participants.find((x) => x.name === name);
      if (!p) return loginResult({ error: '등록되지 않은 이름이에요. 운영진에게 회원 등록을 요청해 주세요. (데모: 김도윤·이서연 등)' });
      let isNew = false;
      if (p.pin) {
        if (p.pin !== pin) return loginResult({ error: `이미 등록된 이름이에요. 본인이면 PIN을 다시 확인하고, 동명이인이면 운영진에게 알려주세요.` });
      } else { p.pin = pin; isNew = true; save(); }
      return { id: p.id, name: p.name, token: p.token, code: db.config.invite_code, new: isNew };
    },
    async setPin(t, pin) {
      await wait();
      const p = me(t);
      if (!/^\d{4}$/.test(String(pin))) throw new Error('PIN은 숫자 4자리로 입력해 주세요');
      if (p.pin) throw new Error('이미 PIN이 정해져 있어요');
      p.pin = String(pin); save();
    },
    async adminCheck(code) { await wait(); admin(code); return true; },
    async adminParticipants(code) {
      await wait(); admin(code);
      return db.participants.map((p) => {
        const mine = db.records.filter((r) => r.participant_id === p.id).map(decorate);
        const ok = mine.filter((r) => r.status === 'ok');
        return { id: p.id, name: p.name, has_pin: !!p.pin, locked: false, records: mine.length,
          total: mine.reduce((a, r) => a + r.credited, 0), last_day: ok.map((r) => r.day).sort().pop() || null };
      }).sort((a, b) => a.name.localeCompare(b.name));
    },
    async adminAddParticipants(code, names) {
      await wait(); admin(code);
      const added = [], skipped = [];
      [...new Set(names.map((n) => String(n).trim()).filter(Boolean))].forEach((n) => {
        if (n.length > 20) throw new Error(`이름은 20자 이하로 입력해 주세요: ${n}`);
        if (db.participants.some((x) => x.name === n)) skipped.push(n);
        else { db.participants.push({ id: uid(), name: n, token: uid() }); added.push(n); }
      });
      save(); return { added, skipped };
    },
    async adminRename(code, id, name) {
      await wait(); admin(code);
      name = String(name).trim();
      if (!name || name.length > 20) throw new Error('이름은 1~20자로 입력해 주세요');
      if (db.participants.some((x) => x.name === name && x.id !== id)) throw new Error(`이미 있는 이름이에요: ${name}`);
      const p = db.participants.find((x) => x.id === id); if (p) { p.name = name; save(); }
    },
    async adminDelete(code, id) {
      await wait(); admin(code);
      db.participants = db.participants.filter((x) => x.id !== id);
      db.records = db.records.filter((r) => r.participant_id !== id);
      save();
    },
    async adminSetNotice(code, text) {
      await wait(); admin(code);
      if (String(text || '').length > 300) throw new Error('공지는 300자까지 쓸 수 있어요');
      db.config.notice = String(text || '').trim() || null; save();
    },
    async adminResetPin(code, id) {
      await wait(); admin(code);
      const p = db.participants.find((x) => x.id === id);
      if (p) { delete p.pin; save(); }
    },
    async bootstrap(t) {
      await wait();
      const p = me(t);
      const { invite_code, admin_code, notice, ...config } = db.config;
      return {
        me: { id: p.id, name: p.name, has_pin: !!p.pin }, code: invite_code, notice: notice || null, config: { ...config, today: today() },
        sports: db.sports.filter((s) => s.active).map(({ id, name, emoji }) => ({ id, name, emoji })),
      };
    },
    async people(t) {
      await wait();
      const p = me(t);
      return db.participants.filter((x) => x.id !== p.id).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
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
    async addRecord(t, r) {
      await wait();
      const p = me(t);
      const c = db.config;
      if (!db.sports.some((s) => s.id === r.sportId)) throw new Error('종목을 다시 선택해 주세요');
      if (!r.day) throw new Error('날짜를 선택해 주세요');
      if (r.day > today()) throw new Error('아직 오지 않은 날은 기록할 수 없어요');
      if (!r.photo) throw new Error('인증 사진이 필요해요');
      const names = [...new Set((r.members || []).map((n) => String(n).trim()).filter((n) => n && n !== p.name))];
      const unknown = names.filter((n) => !db.participants.some((x) => x.name === n));
      if (unknown.length) throw new Error(`등록되지 않은 회원이에요: ${unknown.join(', ')} (운영진에게 등록을 요청해 주세요)`);
      const size = names.length + 1;
      if (size > 1 && size < c.group_min) throw new Error(`단체 인증은 나 포함 ${c.group_min}명 이상부터예요`);
      const gid = size > 1 ? uid() : null, pts = size > 1 ? c.group_points : 1;
      const now = new Date().toISOString();
      const mk = (pid) => ({ id: uid(), participant_id: pid, sport_id: r.sportId, day: r.day, photo: r.photo, memo: r.memo || null,
        group_id: gid, group_size: size, points: pts, created_by: p.id, status: 'ok', created_at: now });
      const mine = mk(p.id);
      db.records.push(mine);
      names.forEach((n) => {
        const m = db.participants.find((x) => x.name === n);
        db.records.push(mk(m.id));
      });
      save();
      return decorate(mine);
    },
    async deleteRecord(t, id) {
      await wait();
      const p = me(t);
      const r = db.records.find((x) => x.id === id && x.participant_id === p.id);
      if (!r) return;
      const gone = r.group_id && r.created_by === p.id ? db.records.filter((x) => x.group_id === r.group_id) : [r];
      if (!db.records.some((x) => !gone.includes(x) && x.photo === r.photo) && db.photos[r.photo]) delete db.photos[r.photo];
      db.records = db.records.filter((x) => !gone.includes(x));
      save();
    },
    async myRecords(t) {
      await wait();
      const p = me(t);
      return clone(db.records.filter((r) => r.participant_id === p.id).map(decorate)
        .map((v) => ({
          ...v, mine: v.created_by === p.id,
          members: v.group_id ? db.records.filter((o) => o.group_id === v.group_id && o.participant_id !== p.id)
            .map((o) => decorate(o).participant_name).sort() : null,
        }))
        .sort((a, b) => b.day.localeCompare(a.day) || new Date(b.created_at) - new Date(a.created_at)));
    },
    async leaderboard(t, scope = 'all') {
      await wait();
      me(t);
      const from = scope === 'week' ? weekStart() : '';
      const rows = db.participants.map((p) => {
        const rs = db.records.filter((r) => r.participant_id === p.id).map(decorate)
          .filter((r) => r.credited > 0 && r.day >= from)
          .sort((a, b) => b.day.localeCompare(a.day));
        return {
          id: p.id, name: p.name,
          total: rs.reduce((a, r) => a + r.credited, 0),
          records: rs.length,
          groups: rs.filter((r) => r.group_id).length,
          days: new Set(rs.map((r) => r.day)).size,
          last_emoji: rs[0]?.sport_emoji || null,
        };
      });
      rows.sort((a, b) => b.total - a.total || b.records - a.records || a.name.localeCompare(b.name));
      rows.forEach((r, i) => { r.rank = i && r.total === rows[i - 1].total ? rows[i - 1].rank : i + 1; });
      return rows;
    },
    async feed(t, limit = 40) {
      await wait();
      me(t);
      return clone(items().filter((i) => i.status === 'ok').slice(0, limit));
    },
    async adminRecords(code) {
      await wait();
      admin(code);
      return clone(items().slice(0, 300));
    },
    async adminSetStatus(code, id, status) {
      await wait();
      admin(code);
      db.records.forEach((r) => { if (r.id === id || r.group_id === id) r.status = status; });
      save();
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
