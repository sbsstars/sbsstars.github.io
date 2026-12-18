-- =====================================================================
--  겨울 운동 챌린지 — Supabase 스키마 (v4: 횟수 기준 + 운영진 등록 회원 + PIN 로그인)
--  Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--  (여러 번 실행해도 안전하도록 작성됨. 초대코드·관리자 코드·참가자는 유지됨)
--
--  인정 규칙
--   - 기록 1건 = 1회 (하루에 몇 번이든 OK)
--   - 동호회원 4명 이상 단체 운동 인증 = 참여자 각자 3회
--   - 순위 = 이벤트 기간 내 인정 횟수 합계
--
--  보안 구조: 테이블은 전부 잠그고(RLS + revoke), 브라우저는 아래
--  RPC 함수만 호출한다. 함수는 참가자 token 으로 본인을 확인한다.
-- =====================================================================

-- 0) v1(시간 기준) 정리 ---------------------------------------------------
drop view if exists v_sessions cascade;
drop table if exists sessions cascade;
drop function if exists start_session(uuid, bigint, text);
drop function if exists end_session(uuid, uuid, text, timestamptz);
drop function if exists cancel_session(uuid, uuid);
drop function if exists add_manual_session(uuid, bigint, timestamptz, timestamptz, text, text, text);
drop function if exists delete_session(uuid, uuid);
drop function if exists my_sessions(uuid);
drop function if exists admin_sessions(text, int);

-- 1) 이벤트 설정 (1행 고정) --------------------------------------------
create table if not exists app_config (
  id           int primary key default 1 check (id = 1),
  invite_code  text not null,                 -- 직원에게 공지할 초대코드
  admin_code   text not null,                 -- 운영진용 관리자 코드
  event_start  timestamptz not null default '2027-01-01 00:00:00+09',
  event_end    timestamptz not null default '2027-03-01 00:00:00+09'  -- 미포함(2/28 24:00까지)
);
alter table app_config drop column if exists max_session_minutes;
alter table app_config drop column if exists min_session_minutes;
alter table app_config add column if not exists group_min    int not null default 4;  -- 단체 인정 최소 인원
alter table app_config add column if not exists group_points int not null default 3;  -- 단체 인증 시 1인당 인정 횟수
alter table app_config add column if not exists notice text;                           -- 홈 상단 공지 (운영진 메뉴에서 작성)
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

-- 로그인 PIN (4자리, bcrypt 해시로만 저장)
alter table participants add column if not exists pin_hash  text;
alter table participants add column if not exists pin_fail  int not null default 0;
alter table participants add column if not exists pin_lock  timestamptz;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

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
--  단체 인증은 참여자마다 1행씩 만들고 group_id 로 묶는다.
create table if not exists records (
  id             uuid primary key default gen_random_uuid(),
  participant_id uuid not null references participants(id) on delete cascade,
  sport_id       bigint not null references sports(id),
  day            date not null,                       -- 운동한 날 (한국 날짜)
  photo          text not null,                       -- 구글 드라이브 파일 ID
  memo           text check (memo is null or char_length(memo) <= 100),
  group_id       uuid,                                -- 단체 인증 묶음 (개인 기록은 null)
  group_size     int not null default 1,
  points         int not null default 1,              -- 이 기록의 인정 횟수 (개인 1 / 단체 3)
  created_by     uuid references participants(id) on delete set null,  -- 기록을 올린 사람
  status         text not null default 'ok' check (status in ('ok','void')),  -- void = 운영진 무효 처리
  created_at     timestamptz not null default now(),
  unique (group_id, participant_id)
);
create index if not exists records_day_idx   on records (day desc, created_at desc);
create index if not exists records_pid_idx   on records (participant_id);
create index if not exists records_group_idx on records (group_id);

-- 5) 잠금: 테이블 직접 접근 금지 -------------------------------------------
alter table app_config   enable row level security;
alter table participants enable row level security;
alter table sports       enable row level security;
alter table records      enable row level security;
revoke all on app_config, participants, sports, records from anon, authenticated;

-- 6) 계산용 뷰 --------------------------------------------------------------
--   in_period : 이벤트 기간 내 운동인지
--   credited  : 랭킹에 반영되는 횟수 (기간 내 + 무효 아님)
create or replace view v_records as
select r.id, r.participant_id, r.sport_id, r.day, r.photo, r.memo,
       r.group_id, r.group_size, r.points, r.created_by, r.status, r.created_at,
       coalesce(r.group_id, r.id) as item_id,
       p.name   as participant_name,
       sp.name  as sport_name,
       sp.emoji as sport_emoji,
       (r.day >= (c.event_start at time zone 'Asia/Seoul')::date
        and r.day < (c.event_end at time zone 'Asia/Seoul')::date) as in_period,
       case when r.status = 'ok'
             and r.day >= (c.event_start at time zone 'Asia/Seoul')::date
             and r.day <  (c.event_end   at time zone 'Asia/Seoul')::date
            then r.points else 0 end as credited
from records r
join participants p on p.id = r.participant_id
join sports sp      on sp.id = r.sport_id
cross join app_config c;
revoke all on v_records from anon, authenticated;

-- 피드/관리자용: 단체 기록을 한 건으로 묶은 뷰
create or replace view v_items as
select v.item_id,
       min(v.day)                                   as day,
       min(v.created_at)                            as created_at,
       (array_agg(v.sport_name  order by (v.participant_id = v.created_by) desc))[1] as sport_name,
       (array_agg(v.sport_emoji order by (v.participant_id = v.created_by) desc))[1] as sport_emoji,
       (array_agg(v.photo       order by (v.participant_id = v.created_by) desc))[1] as photo,
       (array_agg(v.memo        order by (v.participant_id = v.created_by) desc))[1] as memo,
       max(v.group_size)                            as group_size,
       max(v.points)                                as points,
       bool_or(v.in_period)                         as in_period,
       case when bool_and(v.status = 'void') then 'void' else 'ok' end as status,
       (array_agg(v.participant_name order by (v.participant_id = v.created_by) desc))[1] as creator_name,
       array_agg(v.participant_name order by (v.participant_id = v.created_by) desc, v.participant_name) as members
from v_records v
group by v.item_id;
revoke all on v_items from anon, authenticated;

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

create or replace function _today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Seoul')::date $$;

revoke execute on function _pid(uuid), _admin(text) from public, anon, authenticated;

-- 8) 공개 RPC ---------------------------------------------------------------

-- 로그인 (이름 + PIN 4자리). 운영진이 등록한 회원만 들어올 수 있고, 첫 로그인 때 PIN을 정한다.
--  p_code 는 예전 앱 호환용으로만 남겨둠 (사용 안 함).
--  실패 시 예외 대신 {error} 를 돌려준다 (예외는 실패 횟수 기록까지 되돌리므로).
drop function if exists join_event(text, text);
create or replace function login(p_name text, p_pin text, p_code text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_pin  text := btrim(coalesce(p_pin, ''));
  v_cfg  app_config;
  v_p    participants;
  v_new  boolean := false;
  v_left int;
begin
  select * into v_cfg from app_config where id = 1;
  if v_name = '' or char_length(v_name) > 20 then
    return json_build_object('error', '이름은 1~20자로 입력해 주세요');
  end if;
  if v_pin !~ '^[0-9]{4}$' then
    return json_build_object('error', 'PIN은 숫자 4자리로 입력해 주세요');
  end if;
  select * into v_p from participants where name = v_name for update;

  if v_p.id is not null and v_p.pin_hash is not null then
    -- 기존 회원: PIN 확인
    if v_p.pin_lock is not null and v_p.pin_lock > now() then
      return json_build_object('error', format('PIN을 여러 번 틀려서 잠겼어요. %s분 뒤에 다시 시도해 주세요.',
        greatest(1, ceil(extract(epoch from v_p.pin_lock - now()) / 60)::int)));
    end if;
    if extensions.crypt(v_pin, v_p.pin_hash) <> v_p.pin_hash then
      update participants
         set pin_fail = case when pin_fail + 1 >= 5 then 0 else pin_fail + 1 end,
             pin_lock = case when pin_fail + 1 >= 5 then now() + interval '15 minutes' end
       where id = v_p.id;
      v_left := 4 - v_p.pin_fail;
      if v_left <= 0 then
        return json_build_object('error', 'PIN을 5번 틀려서 15분 동안 잠겼어요. 잊었다면 운영진에게 초기화를 부탁하세요.');
      end if;
      return json_build_object('error', format('이미 등록된 이름이에요. 본인이면 PIN을 다시 확인하고(남은 기회 %s번), 동명이인이면 ‘%sB’처럼 구분해 주세요.', v_left, v_name));
    end if;
    update participants set pin_fail = 0, pin_lock = null where id = v_p.id;
  elsif v_p.id is null then
    return json_build_object('error', '등록되지 않은 이름이에요. 운영진에게 회원 등록을 요청해 주세요.');
  else
    -- 운영진이 등록한 회원의 첫 로그인: 지금 입력한 번호가 PIN이 된다
    update participants set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')), pin_fail = 0, pin_lock = null
     where id = v_p.id returning * into v_p;
    v_new := true;
  end if;
  return json_build_object('id', v_p.id, 'name', v_p.name, 'token', v_p.token,
                           'code', v_cfg.invite_code, 'new', v_new);
end $$;

-- PIN 없이 가입했던 기존 참가자가 PIN을 정할 때 (한 번만)
create or replace function set_pin(p_token uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  if btrim(coalesce(p_pin, '')) !~ '^[0-9]{4}$' then raise exception 'PIN은 숫자 4자리로 입력해 주세요'; end if;
  update participants set pin_hash = extensions.crypt(btrim(p_pin), extensions.gen_salt('bf'))
   where id = v_pid and pin_hash is null;
  if not found then raise exception '이미 PIN이 정해져 있어요'; end if;
end $$;

-- 앱 시작 시 필요한 정보 한 번에
create or replace function get_bootstrap(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return json_build_object(
    'me',     (select json_build_object('id', p.id, 'name', p.name, 'has_pin', p.pin_hash is not null) from participants p where p.id = v_pid),
    'code',   (select invite_code from app_config where id = 1),
    'notice', (select nullif(btrim(notice), '') from app_config where id = 1),
    'config', (select json_build_object('event_start', c.event_start, 'event_end', c.event_end,
                                        'group_min', c.group_min, 'group_points', c.group_points,
                                        'today', _today())
                 from app_config c where c.id = 1),
    'sports', (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'emoji', s.emoji)
                                        order by s.sort, s.id), '[]'::json)
                 from sports s where s.active)
  );
end $$;

-- 참가자 이름 목록 (단체 인증 때 함께한 사람 고르기)
create or replace function list_participants(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return (select coalesce(json_agg(json_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::json)
            from participants p where p.id <> v_pid);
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

-- 운동 기록 (p_members: 함께한 사람 이름들, 비우면 개인 기록)
--  나 포함 group_min 명 이상이면 단체 인증 → 참여자 각자 group_points 회
--  아직 앱에 들어온 적 없는 이름은 참가자로 새로 등록된다 (나중에 그 이름으로 들어오면 기록이 이어짐)
create or replace function add_record(
  p_token uuid, p_sport_id bigint, p_day date, p_photo text, p_memo text default null, p_members text[] default '{}'
) returns json language plpgsql security definer set search_path = public as $$
declare
  v_pid   uuid := _pid(p_token);
  c       app_config;
  v_names text[];
  v_size  int;
  v_gid   uuid;
  v_pts   int;
  v_my    uuid;
  n       text;
  v_mid   uuid;
begin
  select * into c from app_config where id = 1;
  if not exists (select 1 from sports where id = p_sport_id) then raise exception '종목을 다시 선택해 주세요'; end if;
  if p_day is null then raise exception '날짜를 선택해 주세요'; end if;
  if p_day > _today() then raise exception '아직 오지 않은 날은 기록할 수 없어요'; end if;
  if coalesce(p_photo, '') = '' then raise exception '인증 사진이 필요해요'; end if;

  -- 이름 정리: 공백 제거, 중복·빈값·본인 제외
  select coalesce(array_agg(distinct x), '{}') into v_names
    from (select btrim(u) as x from unnest(coalesce(p_members, '{}')) u) t
   where x <> '' and x <> (select name from participants where id = v_pid);
  select string_agg(x, ', ') into n from unnest(v_names) x
   where not exists (select 1 from participants p where p.name = x);
  if n is not null then
    raise exception '등록되지 않은 회원이에요: % (운영진에게 등록을 요청해 주세요)', n;
  end if;
  v_size := cardinality(v_names) + 1;
  if v_size > 1 and v_size < c.group_min then
    raise exception '단체 인증은 나 포함 %명 이상부터예요', c.group_min;
  end if;
  if v_size > 50 then raise exception '한 번에 50명까지만 기록할 수 있어요'; end if;

  v_gid := case when v_size > 1 then gen_random_uuid() end;
  v_pts := case when v_size > 1 then c.group_points else 1 end;

  insert into records (participant_id, sport_id, day, photo, memo, group_id, group_size, points, created_by)
  values (v_pid, p_sport_id, p_day, p_photo, nullif(btrim(coalesce(p_memo, '')), ''), v_gid, v_size, v_pts, v_pid)
  returning id into v_my;

  foreach n in array v_names loop
    select id into v_mid from participants where name = n;
    insert into records (participant_id, sport_id, day, photo, memo, group_id, group_size, points, created_by)
    values (v_mid, p_sport_id, p_day, p_photo, nullif(btrim(coalesce(p_memo, '')), ''), v_gid, v_size, v_pts, v_pid);
  end loop;

  return (select row_to_json(v) from v_records v where v.id = v_my);
end $$;

-- 기록 삭제: 올린 사람이 단체 기록을 지우면 전원 기록이 함께 삭제, 함께한 사람은 본인 것만 삭제
create or replace function delete_record(p_token uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token); r records;
begin
  select * into r from records where id = p_id and participant_id = v_pid;
  if not found then return; end if;
  if r.group_id is not null and r.created_by = v_pid then
    delete from records where group_id = r.group_id;
  else
    delete from records where id = p_id;
  end if;
end $$;

-- 내 기록 전체 (단체 기록은 함께한 사람 이름 포함)
create or replace function my_records(p_token uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return (select coalesce(json_agg(x order by x.day desc, x.created_at desc), '[]'::json)
            from (select v.*, (v.created_by = v_pid) as mine,
                         case when v.group_id is null then null
                              else (select array_agg(o.participant_name order by o.participant_name)
                                      from v_records o where o.group_id = v.group_id and o.participant_id <> v_pid) end as members
                    from v_records v where v.participant_id = v_pid) x);
end $$;

-- 랭킹 (p_scope: 'all' | 'week')  — 인정 횟수 합계 기준
create or replace function leaderboard(p_token uuid, p_scope text default 'all') returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_pid  uuid := _pid(p_token);
  v_from date := case when p_scope = 'week' then date_trunc('week', _today())::date else '-infinity'::date end;
begin
  return (
    select coalesce(json_agg(t order by t.rank, t.records desc, t.name), '[]'::json)
    from (
      select p.id, p.name,
             coalesce(sum(v.credited), 0)::int                                  as total,
             count(v.id)::int                                                   as records,
             count(v.group_id)::int                                             as groups,
             count(distinct v.day)::int                                         as days,
             (array_agg(v.sport_emoji order by v.day desc, v.created_at desc))[1] as last_emoji,
             rank() over (order by coalesce(sum(v.credited), 0) desc)::int      as rank
      from participants p
      left join v_records v
        on v.participant_id = p.id and v.credited > 0 and v.day >= v_from
      group by p.id, p.name
    ) t
  );
end $$;

-- 피드 (최근 기록, 단체 기록은 한 건으로)
create or replace function feed(p_token uuid, p_limit int default 40) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_pid uuid := _pid(p_token);
begin
  return (select coalesce(json_agg(row_to_json(x) order by x.created_at desc), '[]'::json)
            from (select i.* from v_items i where i.status = 'ok'
                   order by i.created_at desc limit least(greatest(p_limit, 1), 100)) x);
end $$;

-- 관리자: 전체 기록 조회 (단체 기록은 한 건으로)
create or replace function admin_records(p_admin text, p_limit int default 300) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  return (select coalesce(json_agg(row_to_json(x) order by x.created_at desc), '[]'::json)
            from (select i.* from v_items i order by i.created_at desc limit least(p_limit, 1000)) x);
end $$;

-- 관리자: 기록 무효/복구 (단체 기록은 전원 함께)
create or replace function admin_set_status(p_admin text, p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  update records set status = p_status where id = p_id or group_id = p_id;
end $$;

-- 관리자: 코드 확인
create or replace function admin_check(p_admin text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin perform _admin(p_admin); return true; end $$;

-- 관리자: 회원 목록
create or replace function admin_participants(p_admin text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  return (select coalesce(json_agg(json_build_object(
            'id', p.id, 'name', p.name, 'has_pin', p.pin_hash is not null,
            'locked', p.pin_lock is not null and p.pin_lock > now(),
            'records', (select count(*) from records r where r.participant_id = p.id),
            'total', (select coalesce(sum(v.credited), 0) from v_records v where v.participant_id = p.id),
            'last_day', (select max(r.day) from records r where r.participant_id = p.id and r.status = 'ok'))
            order by p.name), '[]'::json)
            from participants p);
end $$;

-- 관리자: 회원 등록 (여러 명 한 번에)
drop function if exists admin_add_participants(text, text[]);
create or replace function admin_add_participants(p_admin text, p_names text[]) returns json
language plpgsql security definer set search_path = public as $$
declare v_added text[] := '{}'; v_skip text[] := '{}'; n text;
begin
  perform _admin(p_admin);
  for n in select distinct btrim(u) from unnest(coalesce(p_names, '{}')) u where btrim(u) <> '' loop
    if char_length(n) > 20 then raise exception '이름은 20자 이하로 입력해 주세요: %', n; end if;
    if exists (select 1 from participants where name = n) then v_skip := v_skip || n;
    else insert into participants (name) values (n); v_added := v_added || n; end if;
  end loop;
  return json_build_object('added', v_added, 'skipped', v_skip);
end $$;

-- 관리자: 이름 변경 (기록은 그대로 따라감)
create or replace function admin_rename_participant(p_admin text, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_name, ''));
begin
  perform _admin(p_admin);
  if v = '' or char_length(v) > 20 then raise exception '이름은 1~20자로 입력해 주세요'; end if;
  if exists (select 1 from participants where name = v and id <> p_id) then raise exception '이미 있는 이름이에요: %', v; end if;
  update participants set name = v where id = p_id;
end $$;

-- 관리자: 회원 삭제 (그 회원의 기록도 함께 삭제)
create or replace function admin_delete_participant(p_admin text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  delete from participants where id = p_id;
end $$;

-- 관리자: PIN 초기화 (다음 로그인 때 새로 정함)
create or replace function admin_reset_pin(p_admin text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  update participants set pin_hash = null, pin_fail = 0, pin_lock = null where id = p_id;
end $$;

-- 관리자: 홈 공지 (빈 문자열이면 공지 내림)
create or replace function admin_set_notice(p_admin text, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_admin);
  if char_length(coalesce(p_text, '')) > 300 then raise exception '공지는 300자까지 쓸 수 있어요'; end if;
  update app_config set notice = nullif(btrim(coalesce(p_text, '')), '') where id = 1;
end $$;

grant execute on function
  login(text, text, text), set_pin(uuid, text), admin_check(text), admin_participants(text), admin_reset_pin(text, uuid),
  admin_add_participants(text, text[]), admin_rename_participant(text, uuid, text), admin_delete_participant(text, uuid),
  admin_set_notice(text, text),
  get_bootstrap(uuid), list_participants(uuid), add_sport(uuid, text, text),
  add_record(uuid, bigint, date, text, text, text[]), delete_record(uuid, uuid), my_records(uuid),
  leaderboard(uuid, text), feed(uuid, int), admin_records(text, int), admin_set_status(text, uuid, text)
to anon, authenticated;

-- =====================================================================
--  ✅ 처음 실행했다면 꼭 바꾸세요
--  update app_config set invite_code = '우리만아는코드', admin_code = '운영진비밀코드';
--
--  📌 테스트 기간(이벤트 시작 전)에 랭킹을 보고 싶다면 잠시 시작일을 당겼다가 되돌리세요
--  update app_config set event_start = now() - interval '7 days';
--  update app_config set event_start = '2027-01-01 00:00:00+09';
-- =====================================================================
