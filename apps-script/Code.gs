/**
 * 겨울 운동 챌린지 — 인증 사진을 구글 드라이브에 저장하는 웹앱
 *
 * 설정 방법 (README 참고)
 *  1. script.google.com > 새 프로젝트 > 이 코드 붙여넣기
 *  2. 프로젝트 설정(톱니) > 스크립트 속성
 *       FOLDER_ID   : 사진을 모을 드라이브 폴더 ID (폴더 URL의 /folders/ 뒤 문자열)
 *       INVITE_CODE : Supabase app_config.invite_code 와 같은 값
 *  3. 배포 > 새 배포 > 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자
 *  4. 발급된 웹 앱 URL 을 js/config.js 의 PHOTO_UPLOAD_URL 에 입력
 *
 * 저장 구조: [FOLDER_ID]/2027-01-03/2027-01-03_홍길동_start_1735900000000.jpg
 */

const MAX_BYTES = 6 * 1024 * 1024;

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();

    if (!body.code || body.code !== props.getProperty('INVITE_CODE')) {
      return json_({ ok: false, error: '초대코드가 올바르지 않아요' });
    }
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(body.image || '');
    if (!m) return json_({ ok: false, error: '이미지 형식이 올바르지 않아요' });

    const bytes = Utilities.base64Decode(m[2]);
    if (bytes.length > MAX_BYTES) return json_({ ok: false, error: '사진 용량이 너무 커요' });

    const day = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
    const folder = dayFolder_(props.getProperty('FOLDER_ID'), day);
    const fileName = [day, safe_(body.name), safe_(body.kind), Date.now()].join('_') + '.jpg';

    const file = folder.createFile(Utilities.newBlob(bytes, m[1], fileName));
    // 앱에서 썸네일로 보여주기 위해 '링크가 있는 사용자 보기' 권한 부여
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return json_({ ok: true, id: file.getId() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/** 배포 확인용: 브라우저로 URL 열면 ok 표시 */
function doGet() {
  return json_({ ok: true, service: 'winter-challenge-photo' });
}

function dayFolder_(rootId, day) {
  const root = DriveApp.getFolderById(rootId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const it = root.getFoldersByName(day);
    return it.hasNext() ? it.next() : root.createFolder(day);
  } finally {
    lock.releaseLock();
  }
}

function safe_(s) {
  return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 20) || 'unknown';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
