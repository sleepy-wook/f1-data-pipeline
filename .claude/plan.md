# 1단계: 결선 하나 수집 → bronze → 서킷 확인

기획서: https://claude.ai/artifact/9MtqQSAP1xof96Dp25DYD4 (만드는 순서 1번)
상태 (2026-12-07): 구현과 기준 1~5 통과. 남은 것: 서킷 모양 눈 확인(사용자), 첫 커밋.

## 범위
- Claude: uv 뼈대, 수집 `f1-collect`, 서킷 확인 `f1-circuit`(Spark 없이 bronze JSON 직접 읽기), 테스트
- 사용자: 이후 Spark 작업 전부
- 범위 밖: silver·gold, 시간축 맞추기, 누적 거리, Spark 메모리 설정, 전체 백필, 증분, UI

## bronze (2026-12-07 확정)
- 원본 JSON 파일 그대로, 테이블로 적재하지 않음. 저장소 밖 `~/f1-data/bronze`, 지우지 않고 보관
- `meetings/meeting_<meeting_key>.json`, `<세션 단위 API>/session_<session_key>.json`, `car_data|location/session_<session_key>/driver_<driver_number>.json`
- 폴더 이름은 `키=값` 형식을 쓰지 않음(응답에 이미 같은 컬럼이 있음)
- 이어받기 = 파일이 있으면 건너뜀. 임시 파일에 쓰고 이름 바꾸기

## 수집 방식 (실제 호출로 확인)
- 세션 단위 API는 세션당 1회, `car_data`·`location`은 드라이버당 1회(세션 전체). 시간 구간으로 나누지 않음
- 결과 없음은 404 `{"detail":"No results found."}` → `[]`로 저장
- 결선 목록에 취소된 세션(`is_cancelled`)이 있음 → 건너뜀
- `car_data`·`location`에 결선 시작 약 50분 전부터의 기록이 섞여 있음(전체 행의 약 1/3) → bronze는 그대로, 걸러내기는 silver
- 2026년은 22대 → 드라이버 수는 `drivers` 응답에서 셈
- 실측: 2026 아부다비 결선(11436) 파일 56개, 216 MB, 요청 57회, 138초

## 수용 기준
1. `uv run pytest -q -m "not live"` 통과: 호출 한도, 재시도, 404 결과 없음 → `[]`, 다른 4xx 즉시 실패, 최근 결선 선택, 끊긴 수집 이어받기와 두 번째 실행 요청 0회 — 통과(7개)
2. 변경된 `.py`에 `uv run ruff check` exit 0 — 통과
3. `uv run f1-collect` exit 0, 요청 수와 걸린 시간 출력 — 통과
4. `uv run pytest -q -m live` 통과: 계획한 파일이 모두 JSON 리스트로 있음, 출발한 드라이버마다 `car_data`·`location`이 비어 있지 않음, 완주자의 텔레메트리가 마지막 랩 시작까지 이어짐(잘린 응답 없음) — 통과(3개)
5. Spark 기동: `range(10).count()` → 10 — 통과(Spark 4.3.0, 6초)
6. `uv run f1-circuit` → `out/circuit_session_<키>.png`, exit 0 — 통과. 서킷 모양 눈 확인(MANUAL) 대기
