# 🏀 SBS STARS 겨울 챌린지 — 운동 기록 웹앱

직원들이 운동 인증 사진 1장으로 기록하고, **인증 횟수 합계**로 순위를 겨루는 모바일 웹앱입니다.
(기록 1건 = 1회, 동호회원 4명 이상 단체 운동 인증 = 참여자 각자 3회)
iOS 앱 등록 없이 **링크 + 홈 화면에 추가**만으로 앱처럼 쓸 수 있어요.

```
[직원 폰 브라우저]  ──RPC──▶  Supabase (Postgres: 기록·랭킹·시간중복 차단)
        │
        └──사진──▶  Google Apps Script ──▶  Google Drive 폴더 (날짜별)
```

| 구성 | 역할 | 비용 |
|---|---|---|
| 정적 호스팅 (Netlify/Vercel/GitHub Pages) | 화면(HTML/JS) | 무료 |
| Supabase | 기록 DB, 랭킹 계산 | 무료 플랜 |
| Google Apps Script + Drive | 인증 사진 저장 | 무료 (드라이브 용량 사용) |

## 폴더 구조

```
index.html, css/, js/        앱 화면
js/config.js                 ⚙️ 접속 정보 (여기만 수정)
supabase/schema.sql          DB 테이블 + RPC 함수
apps-script/Code.gs          사진 업로드용 구글 Apps Script
```

`js/config.js` 값을 비워두면 **데모 모드**(이 브라우저에만 저장, 가짜 회원 포함, `김도윤` 등 등록된 이름 + 아무 PIN, 관리자 코드 `admin`)로 동작합니다.

---

## 1. Supabase 설정 (약 10분)

1. https://supabase.com 가입 → **New project** (Region: `Northeast Asia (Seoul)`)
2. 좌측 **SQL Editor** → `supabase/schema.sql` 전체 붙여넣고 **Run**
3. 초대코드·관리자 코드를 변경 (같은 SQL Editor에서)
   ```sql
   update app_config set invite_code = '우리만아는코드', admin_code = '운영진비밀코드';
   ```
4. **Project Settings → API** 에서 `Project URL`, `anon public` 키를 복사 → `js/config.js`
   ```js
   SUPABASE_URL: 'https://xxxx.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi...',
   ```
   > anon 키는 공개돼도 되는 키예요. 테이블은 모두 잠겨 있고 RPC 함수로만 접근됩니다.

## 2. 구글 드라이브 사진 저장 (약 10분)

1. 구글 드라이브에 폴더 생성 (예: `겨울챌린지_인증사진`) → 폴더 URL의 `/folders/` 뒤 문자열이 **폴더 ID**
2. https://script.google.com → **새 프로젝트** → `apps-script/Code.gs` 내용 붙여넣기 → 저장
3. 좌측 ⚙️ **프로젝트 설정 → 스크립트 속성** 추가
   - `FOLDER_ID` = 위 폴더 ID
   - `INVITE_CODE` = Supabase에 설정한 초대코드와 **동일하게** (회원에게 공지할 필요는 없고, 사진 업로드 확인용 내부 코드예요)
4. 우측 상단 **배포 → 새 배포** → 유형 **웹 앱**
   - 실행 계정: **나**
   - 액세스 권한: **모든 사용자**
   - 권한 승인 팝업 → 계정 선택 → (확인되지 않은 앱 경고 시) 고급 → 이동
5. 발급된 **웹 앱 URL**(`https://script.google.com/macros/s/.../exec`) → `js/config.js`의 `PHOTO_UPLOAD_URL`

> ⚠️ 회사 Google Workspace 계정은 관리자 정책상 "링크가 있는 모든 사용자" 공유가 막혀 있을 수 있어요.
> 그러면 앱에서 사진 썸네일이 안 보입니다. 이 경우 개인 구글 계정으로 Apps Script/폴더를 만드세요.
> Code.gs를 수정했다면 **배포 → 배포 관리 → 수정 → 새 버전**으로 다시 배포해야 반영됩니다.

## 3. 호스팅 (약 5분)

카메라 사용을 위해 **HTTPS**가 필요합니다. 셋 중 아무거나:

- **Netlify Drop**: https://app.netlify.com/drop 에 `winter-challenge` 폴더를 드래그 → 바로 URL 발급 (가장 쉬움)
- **Vercel**: `npx vercel` (폴더에서 실행)
- **GitHub Pages**: 저장소에 올리고 Settings → Pages

`.claude`, `supabase/`, `apps-script/`, `README.md`는 올라가도 무해하지만 빼고 올려도 됩니다.

## 4. 직원 공지 예시

> 🏀 겨울 운동 챌린지 오픈! (1/1 ~ 2/28)
> 👉 접속: https://jehun8433.github.io/winter-challenge/
> 🔑 등록된 이름(실명) + PIN 4자리 (처음 입력한 번호가 내 PIN)
> 📱 아이폰: Safari 공유 버튼 → 홈 화면에 추가 / 안드로이드: ⋮ → 홈 화면에 추가

## 5. 운영 팁

- **시상 정리**: 안내 탭 → 운영진 메뉴 → 관리자 코드 → `순위 CSV 다운로드` (엑셀에서 바로 열림)
- **부정 기록**: 운영진 메뉴에서 사진 확인 후 `무효` → 즉시 랭킹에서 빠짐 (`복구` 가능)
- **규칙 숫자 변경** (SQL Editor): 단체 인정 최소 인원·1인당 인정 횟수
  ```sql
  update app_config set group_min = 4, group_points = 3;
  ```
- **schema.sql 을 다시 실행해도 안전**합니다 (초대코드·관리자 코드·참가자·기록 유지). v1(시간 기준)에서 넘어올 때는 예전 기록 테이블이 삭제됩니다.
- **오픈 전 리허설**: 12월에 남긴 기록은 '연습'으로 표시되고 랭킹엔 안 들어갑니다. 테스트 기록은 1월 전에 지워주세요.
  ```sql
  delete from records where day < '2027-01-01';
  ```
- **Supabase 무료 플랜은 7일간 요청이 없으면 일시정지**됩니다. 오픈 직전 대시보드에서 상태를 확인하세요. (이벤트 중엔 매일 쓰므로 문제 없음)
- 사진은 장당 약 150~300KB로 줄여서 올라갑니다. 50명 × 2장 × 60일 ≈ 최대 2GB 내외.

## 기능 요약

- **운영진이 등록한 회원만** 참여 (안내 탭 → 운영진 메뉴 → 👥 회원에서 이름을 여러 명 한 번에 등록)
- 이름 + PIN 4자리로 로그인 (첫 로그인 때 입력한 번호가 PIN), 로그인 유지
- PIN 5번 틀리면 15분 잠금, 운영진 메뉴에서 PIN 초기화·이름 변경·회원 삭제
- 운영진 메뉴 → 📢 공지: 홈 화면 맨 위에 공지 표시
- 서비스 워커(`sw.js`): 화면 파일을 폰에 저장해 빠르게 실행, 안드로이드 '앱 설치' 지원. 배포 때 `index.html`·`js/app.js`·`sw.js`의 `?v=` 숫자를 함께 올린다
- 홈에서 바로 **운동 기록하기**: 종목 → 날짜(오늘/어제/다른 날) → 혼자/동호회 단체 → 인증 사진 1장 → 저장
- **단체 인증**: 함께한 사람을 골라(목록에 없으면 이름으로 추가) 나 포함 4명 이상이면, 한 명만 올려도 전원에게 3회씩 기록
- 사진에 이름·종목·날짜 워터마크 자동 삽입 (사진 재사용 방지)
- 하루에 몇 번이든 기록 가능, 이벤트 기간 밖 기록은 '연습'(랭킹 미반영)
- 홈: 인정 횟수/단체 인증/순위, 이번 주 그래프, 오늘 기록
- 캘린더: 월별 히트맵, 연속 운동일, 날짜별 기록·사진, 지난 날짜 기록 추가
- 랭킹: 전체/이번 주, 시상대, 바로 윗사람과의 횟수 차이
- 피드: 모두의 인증 사진 (단체는 참여자 명단 표시)
- 안내: 이벤트 개요·시상·기록 방법·규칙, 홈 화면 추가 안내, 운영진 메뉴(무효/복구, 순위 CSV)
