# gondola-tools

곤도라 면수 자동 집계·자동 배치 도구. 사이트: https://gondola-tools.netlify.app

## 구성
- `site/` — 실제로 공개되는 페이지 (Netlify가 이 폴더만 올림)
  - `index.html` 시작 화면, `facecount.html` 면수 집계, `planner.html` 자동 배치
- `src/` — 원본 코드 (공개되지 않음)
  - `plan.js` 자동 배치 엔진, `planner.html` 화면 원본, `template.json` 블록
  - `core.js`, `template.html`, `seed.json` 면수 집계 원본과 기본 매핑표
  - `build_plan.py`, `build.py` 빌드 스크립트
  - `RULES.md` 지금까지 정한 배치·집계 규칙 (수정 전 반드시 읽기)

## 업데이트 방법 (Claude에게)
1. 이 저장소를 세션에 붙인다.
2. `src/RULES.md` 규칙을 지키며 `src/`를 고친다.
3. `src/build_plan.py`, `src/build.py`로 오프라인판(파일 버전)을 만들어 `site/planner.html`, `site/facecount.html`에 덮어쓴다.
4. main에 올리면 Netlify가 1분 안에 자동 반영한다.

도면 파일은 서버로 올라가지 않고 각자 브라우저 안에서만 처리됩니다.
