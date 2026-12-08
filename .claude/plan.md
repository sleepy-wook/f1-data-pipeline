# bronze 백필: 2023~2026 주말 세션 전부

기획서: https://claude.ai/artifact/9MtqQSAP1xof96Dp25DYD4 (만드는 순서 3번의 수집 부분). 1단계(결선 하나 수집, 서킷 확인)는 커밋 92c3cdf에서 끝남.
상태 (2026-12-07): 백필 모드 구현, 기준 1·2 통과. 서버 tmux `f1-backfill`에서 수집 중.

## 범위
- Claude: `f1-collect --year`로 시즌 단위 수집, 서버에서 돌리기
- 사용자: silver·gold 설계와 Spark 작업 (수집이 도는 동안 같이 설계)
- 범위 밖: 시즌 전 테스트(Day 1~3), 증분 자동화

## 백필 (2026-12-07 결정)
- 대상: 끝났고 취소되지 않은 주말 세션(연습 1~3, 스프린트 예선, 스프린트, 예선, 결선) 465개, 최신 순
- 한 세션이 OpenF1 오류나 드라이버 없음으로 실패해도 나머지를 계속 받음. 끝에 실패한 세션 키를 출력하고 exit 1. 같은 명령을 다시 돌리면 빠진 파일만 받음
- 디스크 오류 같은 다른 예외는 바로 멈춤
- 예상: 약 14~17시간, 약 50~60 GB. 로그 `~/f1-data/backfill.log`
- 도는 동안 다른 `f1-collect`를 함께 돌리지 않음(분당 30회 한도를 나눠 쓰게 됨)

## bronze (2026-12-07 확정)
- 원본 JSON 파일 그대로, 테이블로 적재하지 않음. 저장소 밖 `~/f1-data/bronze`, 지우지 않고 보관
- `meetings/meeting_<meeting_key>.json`, `<세션 단위 API>/session_<session_key>.json`, `car_data|location/session_<session_key>/driver_<driver_number>.json`
- 폴더 이름은 `키=값` 형식을 쓰지 않음(응답에 이미 같은 컬럼이 있음)
- 이어받기 = 파일이 있으면 건너뜀. 임시 파일에 쓰고 이름 바꾸기

## 수집 방식 (실제 호출로 확인)
- 세션 단위 API는 세션당 1회, `car_data`·`location`은 드라이버당 1회(세션 전체). 시간 구간으로 나누지 않음
- 결과 없음은 404 `{"detail":"No results found."}` → `[]`로 저장
- 취소된 세션(`is_cancelled`)이 목록에 있음 → 건너뜀
- `car_data`·`location`에 결선 시작 약 50분 전부터의 기록이 섞여 있음(전체 행의 약 1/3) → bronze는 그대로, 걸러내기는 silver
- 2026년은 22대 → 드라이버 수는 `drivers` 응답에서 셈
- 실측: 2026 아부다비 결선(11436) 파일 56개, 216 MB, 요청 57회, 138초

## 수용 기준
1. `uv run pytest -q -m "not live"` 통과: 기존 7개 + 백필 세션 고르기(테스트·취소·안 끝난 세션 제외, 최신 순), 한 세션이 실패해도 나머지 수집 — 통과(9개)
2. 변경된 `.py`에 `uv run ruff check` exit 0 — 통과
3. 백필이 실패 0개로 끝남: `~/f1-data/backfill.log` 마지막 줄 `exit=0`
4. 같은 명령을 다시 돌리면 `0 files written`, 요청은 연도별 세션 목록 4회뿐
5. `ls ~/f1-data/bronze/sessions | wc -l` → 465
