-- =====================================================================
--  겨울 운동 챌린지 — Supabase 스키마
--  Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--  (여러 번 실행해도 안전하도록 작성됨)
--
--  보안 구조: 테이블은 전부 잠그고(RLS + revoke), 브라우저는 아래
--  RPC 함수만 호출한다. 함수는 참가자 token 으로 본인을 확인한다.
-- =====================================================================

create extension if not exists btree_gist;

-- 1) 이벤트 설정 (1행 고정) --------------------------------------------
create table if not exists app_config (
  id                  int primary key default 1 check (id = 1),
  invite_code         text not null,                 -- 직원에게 공지할 초대코드
  admin_code          text not null,                 -- 운영진용 관리자 코드
  event_start         timestamptz not null default '2027-01-01 00:00:00+09',
  event_end           timestamptz not null default '2027-03-01 00:00:00+09',  -- 미포함(2/28 24:00까지)
  max_session_minutes int not null default 300,      -- 1회 최대 인정 시간(분)
  min_session_minutes int not null default 10        -- 이보다 짧으면 랭킹 미반영(분)
);
insert into app_config (id, invite_code, admin_code)
values (1, 'WINTER2027', 'change-me-admin')
on conflict (id) do nothing;

-- 2) 참가자 ---------------------------------------------------------------
create table if not exists participants (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(name) between 1 and 20),
  token      uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- 3) 종목 -----------------------------------------------------------------
create table if not exists sports (
  id         bigint generated always as identity primary key,
  name       text not null unique check (char_length(name) between 1 and 20),
  emoji      text not null default '💪',
  sort       int  not null default 100,
  active     boolean not null default true,
  created_by uuid references participants(id) on delete set null,
  created_at timestamptz not null default now()
);
insert into sports (name, emoji, sort) values
  ('농구','🏀',1), ('헬스','🏋️',2), ('러닝','🏃',3), ('축구·풋살','⚽',4),
  ('배드민턴','🏸',5), ('수영','🏊',6), ('자전거','🚴',7), ('요가·필라테스','🧘',8),
  ('테니스','🎾',9), ('골프','⛳',10), ('복싱','🥊',11), ('등산','🥾',12)
on conflict (name) do nothing;

-- 4) 운동 기록 -------------------------------------------------------------
create table if not exists sessions (
  id             uuid primary key default gen_random_uuid(),
  participant_id uuid not null references participants(id) on delete cascade,
  sport_id       bigint not null references sports(id),
  started_at     timestamptz not null,
  ended_at       timestamptz,                         -- null = 운동 중
  start_photo    text,                                -- 구글 드라이브 파일 ID
  end_photo      text,
  memo           text check (memo is null or char_length(memo) <= 100),
  is_manual      boolean not null default false,      -- 직접 입력 기록
  status         text not null default 'ok' check (status in ('ok','void')),  -- void = 운영진 무효 처리
  created_at     timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at),
  -- ★ 같은 사람의 운동 시간이 겹치면 DB가 저장을 거부 (진행 중 기록은 끝이 무한대로 취급)
  constraint sessions_no_overlap exclude using gist (
    participant_id with =,
    tstzrange(started_at, coalesce(ended_at, 'infinity'::timestamptz), '[)') with &&
  ) where (status = 'ok')
);
-- 진행 중인 운동은 1인 1개
create unique index if not exists sessions_one_active
  on sessions (participant_id) where ended_at is null and status = 'ok';
create index if not exists sessions_started_idx on sessions (started_at desc);

-- 5) 잠금: 테이블 직접 접근 금지 -------------------------------------------
alter table app_config   enable row level security;
alter table participants enable row level security;
alter table sports       enable row level security;
alter table sessions     enable row level security;
revoke all on app_config, participants, sports, sessions from anon, authenticated;

-- 6) 계산용 뷰 --------------------------------------------------------------
--   minutes          : 실제 운동 시간(분)
--   in_period        : 이벤트 기간 내 시작 여부
--   credited_minutes : 랭킹에 반영되는 시간(기간 내 + 최소시간 이상 + 최대시간 캡 + 무효 아님)
create or replace view v_sessions as
select s.id, s.participant_id, s.sport_id, s.started_at, s.ended_at,
       s.start_photo, s.end_photo, s.memo, s.is_manual, s.status, s.created_at,
       p.name  as participant_name,
       sp.name as sport_name,
       sp.emoji as sport_emoji,
       case when s.ended_at is null then 0
            else floor(extract(epoch from s.ended_at - s.started_at) / 60)::int end as minutes,
       (s.started_at >= c.event_start and s.started_at < c.event_end) as in_period,
       case when s.ended_at is null or s.status <> 'ok'
              or s.started_at <  c.event_start or s.started_at >= c.event_end then 0
            when floor(extract(epoch from s.ended_at - s.started_at) / 60) < c.min_session_minutes then 0
            else least(floor(extract(epoch from s.ended_at - s.started_at) / 60)::int, c.max_session_minutes)
       end as credited_minutes
from sessions s
join participants p on p.id = s.participant_id
join sports sp      on sp.id = s.sport_id
cross join app_config c;
revoke all on v_sessions from anon, authenticated;

-- 7) 내부 헬퍼 --------------------------------------------------------------
create or replace function _pid(p_token uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from participants where token = p_token;
  if v is null then raise exception 'AUTH' using errcode = '28000'; end if;
  return v;
end $$;

create or replace function _admin(p_admin text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from app_config where id = 1 and admin_code = p_admin) then
    raise exception '관리자 코드가 올바르지 않아요';
  end if;
end $$;

revoke execute on function _pid(uuid), _admin(text) from public, anon, authenticated;

-- 8) 공개 RPC ---------------------------------------------------------------

-- 참여 / 재로그인 (초대코드 + 이름). 같은 이름이면 기존 참가자로 로그인.
create or replace function join_event(p_code text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_p participants;
begin
  if not exists (select 1 from app_config where id = 1 and invite_code = btrim(coalesce(p_code, ''))) then
    raise exception '초대코드가 올바르지 않아요';
  end if;
  if v_name = '' or char_length(v_name) > 20 then
    raise exception '이름은 1~20자로 입력해 주세요';
  end if;
  insert into participants (name) values (v_name) on conflict (name) do nothing;
  select * into v_p from participants where name = v_name;
  return json_build_object('id', v_p.id, 'name', v_p.name, 'token', v_p.token);
end $$;

-- 앱 시작 시 필요한 정보 한 번에
create or replace function get_bootstrap(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return json_build_object(
    'me',     (select json_build_object('id', p.id, 'name', p.name) from participants p where p.id = v_pid),
    'config', (select json_build_object('event_start', c.event_start, 'event_end', c.event_end,
                                        'max_session_minutes', c.max_session_minutes,
                                        'min_session_minutes', c.min_session_minutes)
                 from app_config c where c.id = 1),
    'sports', (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'emoji', s.emoji)
                                        order by s.sort, s.id), '[]'::json)
                 from sports s where s.active),
    'active', (select row_to_json(v) from v_sessions v
                where v.participant_id = v_pid and v.ended_at is null and v.status = 'ok' limit 1)
  );
end $$;

-- 종목 추가 (누구나)
create or replace function add_sport(p_token uuid, p_name text, p_emoji text) returns json
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token); v_name text := btrim(coalesce(p_name, '')); r sports;
begin
  if v_name = '' or char_length(v_name) > 20 then
    raise exception '종목 이름은 1~20자로 입력해 주세요';
  end if;
  insert into sports (name, emoji, created_by)
  values (v_name, coalesce(nullif(btrim(p_emoji), ''), '💪'), v_pid)
  on conflict (name) do update set active = true
  returning * into r;
  return json_build_object('id', r.id, 'name', r.name, 'emoji', r.emoji);
end $$;

-- 운동 시작 (시작 시간 = 서버 시간)
create or replace function start_session(p_token uuid, p_sport_id bigint, p_photo text) returns json
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token); v_id uuid;
begin
  if coalesce(p_photo, '') = '' then raise exception '시작 인증 사진이 필요해요'; end if;
  if not exists (select 1 from sports where id = p_sport_id) then raise exception '종목을 다시 선택해 주세요'; end if;
  insert into sessions (participant_id, sport_id, started_at, start_photo)
  values (v_pid, p_sport_id, now(), p_photo)
  returning id into v_id;
  return (select row_to_json(v) from v_sessions v where v.id = v_id);
end $$;

-- 운동 종료 (p_ended_at 을 주면 '종료를 깜빡한 경우' 실제 종료 시각으로 보정)
create or replace function end_session(p_token uuid, p_id uuid, p_photo text, p_ended_at timestamptz default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token); v_s sessions; v_end timestamptz := least(coalesce(p_ended_at, now()), now());
begin
  select * into v_s from sessions
   where id = p_id and participant_id = v_pid and ended_at is null and status = 'ok' for update;
  if not found then raise exception '진행 중인 운동을 찾을 수 없어요'; end if;
  if coalesce(p_photo, '') = '' then raise exception '종료 인증 사진이 필요해요'; end if;
  if v_end <= v_s.started_at then raise exception '종료 시간이 시작 시간보다 빨라요'; end if;
  update sessions set ended_at = v_end, end_photo = p_photo where id = p_id;
  return (select row_to_json(v) from v_sessions v where v.id = p_id);
end $$;

-- 진행 중 운동 취소
create or replace function cancel_session(p_token uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  delete from sessions where id = p_id and participant_id = v_pid and ended_at is null;
end $$;

-- 직접 입력 (시작/종료 버튼을 깜빡한 경우)
create or replace function add_manual_session(
  p_token uuid, p_sport_id bigint, p_started_at timestamptz, p_ended_at timestamptz,
  p_start_photo text, p_end_photo text, p_memo text default null
) returns json language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token); v_id uuid;
begin
  if not exists (select 1 from sports where id = p_sport_id) then raise exception '종목을 다시 선택해 주세요'; end if;
  if p_ended_at <= p_started_at then raise exception '종료 시간이 시작 시간보다 빨라요'; end if;
  if p_ended_at > now() + interval '1 minute' then raise exception '아직 오지 않은 시간은 기록할 수 없어요'; end if;
  if p_ended_at - p_started_at > interval '12 hours' then raise exception '한 번에 12시간 이상은 기록할 수 없어요'; end if;
  if coalesce(p_start_photo, '') = '' and coalesce(p_end_photo, '') = '' then
    raise exception '인증 사진을 1장 이상 올려 주세요';
  end if;
  insert into sessions (participant_id, sport_id, started_at, ended_at, start_photo, end_photo, memo, is_manual)
  values (v_pid, p_sport_id, p_started_at, p_ended_at,
          nullif(p_start_photo, ''), nullif(p_end_photo, ''), nullif(btrim(coalesce(p_memo, '')), ''), true)
  returning id into v_id;
  return (select row_to_json(v) from v_sessions v where v.id = v_id);
end $$;

-- 내 기록 삭제
create or replace function delete_session(p_token uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  delete from sessions where id = p_id and participant_id = v_pid;
end $$;

-- 내 기록 전체
create or replace function my_sessions(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return (select coalesce(json_agg(row_to_json(v) order by v.started_at desc), '[]'::json)
            from v_sessions v where v.participant_id = v_pid);
end $$;

-- 랭킹 (p_scope: 'all' | 'week')  — 인정 시간 합계 기준
create or replace function leaderboard(p_token uuid, p_scope text default 'all') returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_pid  uuid := _pid(p_token);
  v_from timestamptz := case when p_scope = 'week'
                             then date_trunc('week', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
                             else '-infinity'::timestamptz end;
begin
  return (
    select coalesce(json_agg(t order by t.rank, t.sessions desc, t.name), '[]'::json)
    from (
      select p.id, p.name,
             coalesce(sum(v.credited_minutes), 0)::int                              as total_minutes,
             count(v.id)::int                                                       as sessions,
             count(distinct (v.started_at at time zone 'Asia/Seoul')::date)::int    as days,
             (array_agg(v.sport_emoji order by v.started_at desc))[1]               as last_emoji,
             rank() over (order by coalesce(sum(v.credited_minutes), 0) desc)::int  as rank
      from participants p
      left join v_sessions v
        on v.participant_id = p.id and v.credited_minutes > 0 and v.started_at >= v_from
      group by p.id, p.name
    ) t
  );
end $$;

-- 피드 (최근 완료 기록 + 지금 운동 중인 사람)
create or replace function feed(p_token uuid, p_limit int default 40) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return json_build_object(
    'items', (select coalesce(json_agg(row_to_json(x) order by x.ended_at desc), '[]'::json)
                from (select v.* from v_sessions v
                       where v.ended_at is not null and v.status = 'ok'
                       order by v.ended_at desc limit least(greatest(p_limit, 1), 100)) x),
    'live',  (select coalesce(json_agg(json_build_object('name', v.participant_name, 'sport_emoji', v.sport_emoji,
                                                         'sport_name', v.sport_name, 'started_at', v.started_at)
                                       order by v.started_at), '[]'::json)
                from v_sessions v where v.ended_at is null and v.status = 'ok')
  );
end $$;

-- 관리자: 전체 기록 조회
create or replace function admin_sessions(p_admin text, p_limit int default 300) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  return (select coalesce(json_agg(row_to_json(x) order by x.started_at desc), '[]'::json)
            from (select v.* from v_sessions v order by v.started_at desc limit least(p_limit, 1000)) x);
end $$;

-- 관리자: 기록 무효/복구
create or replace function admin_set_status(p_admin text, p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  update sessions set status = p_status where id = p_id;
end $$;

grant execute on function
  join_event(text, text), get_bootstrap(uuid), add_sport(uuid, text, text),
  start_session(uuid, bigint, text), end_session(uuid, uuid, text, timestamptz),
  cancel_session(uuid, uuid),
  add_manual_session(uuid, bigint, timestamptz, timestamptz, text, text, text),
  delete_session(uuid, uuid), my_sessions(uuid), leaderboard(uuid, text), feed(uuid, int),
  admin_sessions(text, int), admin_set_status(text, uuid, text)
to anon, authenticated;

-- =====================================================================
--  ✅ 실행 후 꼭 바꾸세요
--  update app_config set invite_code = '우리만아는코드', admin_code = '운영진비밀코드';
--
--  📌 테스트 기간(이벤트 시작 전)에 랭킹을 보고 싶다면 잠시 시작일을 당겼다가 되돌리세요
--  update app_config set event_start = now() - interval '7 days';
--  update app_config set event_start = '2027-01-01 00:00:00+09';
-- =====================================================================
