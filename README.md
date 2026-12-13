# F1 데이터 파이프라인

OpenF1이 공개하는 F1 세션 기록을 받아 PySpark로 bronze → silver → gold 세 단계에 걸쳐 정리하고, 그 결과로 지난 경주를 다시 돌려 보는 대시보드를 만든 프로젝트입니다.

**보기: https://f1.wookie.me**

> **In English.** A data pipeline over the public OpenF1 API: 61 GB of raw JSON (bronze) is cleaned with PySpark into typed parquet tables (silver, 128 M telemetry rows) and shaped into the tables a dashboard reads (gold). A FastAPI server reads those parquet files with DuckDB (mostly gold, plus a few small silver tables and two raw files), and a React dashboard replays past races on a map of the circuit. Spark runs on one machine in local mode; the big tables are built one session at a time and partitioned by session. The rest of this page is in Korean.

## 크기

2026-12-13 기준이고, 대시보드의 [데이터 화면](https://f1.wookie.me/data)이 디스크에서 직접 센 값입니다.

| 단계 | 무엇 | 크기 |
|---|---|---|
| bronze | OpenF1 응답 그대로인 JSON, 자료 14종 | 파일 24,284개, 61.2 GB |
| silver | 타입을 맞추고 정리한 parquet 표 7개 | 2.1 GB. 그중 `telemetry`가 128,288,021줄 |
| gold | 화면이 읽는 모양의 parquet 표 9개 | 1.8 GB. 그중 `replay`가 83,742,746줄 |

2023년부터의 세션 465개를 받았고, 연습을 뺀 234개 세션(예선, 스프린트, 레이스)을 다시 볼 수 있습니다.

## 흐름

![OpenF1 API에서 bronze, silver, gold를 거쳐 화면까지 가는 흐름](docs/pipeline.svg)

단계마다 명령이 하나씩 있습니다: `f1-collect`(받기), `f1-silver`와 `f1-gold`(PySpark), `f1-api`(DuckDB로 읽어 화면에 답하기). 표 하나하나가 어디서 와서 어디에 쓰이는지는 [데이터 화면](https://f1.wookie.me/data)에서 눌러 볼 수 있습니다.

- **bronze**: 요청 하나에 파일 하나. 응답을 고치지 않고 저장해서, 다시 받지 않고도 silver를 몇 번이든 새로 만들 수 있습니다. 세션 단위 자료는 세션마다 파일 하나, `car_data`와 `location`은 세션과 드라이버마다 파일 하나입니다.
- **silver**: 정수와 시각의 타입을 맞추고(시각은 모두 UTC), 다른 날의 기록이 섞인 줄을 버립니다. `telemetry`는 차의 속도·기어(`car_data`)와 좌표(`location`)를 0.25초 간격의 한 표로 합친 것이고 `session_key`로 파티션합니다.
- **gold**: 화면 하나가 조인 없이 바로 읽을 수 있는 모양입니다. API 서버는 Spark 없이 DuckDB로 parquet을 읽습니다. 대부분 gold이고, 이름 같은 작은 표 3개는 silver에서, 주말 이름과 피트 기록은 아직 silver 표가 없어 bronze JSON에서 바로 읽습니다.

## 정한 규칙

| 규칙 | 이유 |
|---|---|
| 예정 시작 6시간 전부터 예정 종료 6시간 후까지의 기록만 씁니다 | bronze에 다른 날의 기록이 조금 섞여 있습니다 |
| `telemetry`는 연습 세션을 뺍니다 | 화면에서 쓰지 않습니다 |
| 늦게 출발한 차의 빈 구간은 채우지 않고 NULL로 둡니다 | 없는 위치를 지어내지 않습니다 |
| `replay`는 실제 출발 10초 전부터 저장하고, 화면은 3초 전부터 보여 줍니다 | 출발 순간이 아니라 그 직전부터 보이게 합니다 |
| `telemetry`와 `replay`는 세션 하나씩 만들고, 이미 만든 세션은 건너뜁니다 | 한 번에 올리기엔 크고, 새 경주만 추가할 수 있어야 합니다. 파티션 덮어쓰기를 dynamic으로 두어 한 세션을 다시 만들어도 다른 세션이 지워지지 않습니다 |
| `lap_positions`는 트랙 위의 순서이고, 공식 결과는 silver `session_result`입니다 | 페널티가 반영된 결과와 실제로 달린 순서는 다릅니다 |

## 걸린 시간

2026-12-13에 집 서버(미니 PC 한 대, 논리 코어 12개, 메모리 약 14 GB)에서 `f1-silver telemetry`로 세션 하나씩 다시 만들어 잰 값입니다. Spark는 `local[8]`, 드라이버 메모리 3 GB입니다.

| 세션 | 원본 JSON | 만든 줄 | 시간 |
|---|---|---|---|
| 레이스 하나 (2026 아부다비) | 213 MB (`car_data` 120 MB + `location` 93 MB) | 788,260줄, parquet 15 MB | 8초 |
| 예선 하나 (같은 주말) | 115 MB | 430,870줄, parquet 5 MB | 6초 |

Spark를 막 띄운 첫 세션은 13초가 걸렸습니다.

**전체.** 같은 날 234개 세션을 빈 폴더에 처음부터 다시 만들었습니다. 128,288,021줄(원래 silver와 같은 줄 수), parquet 2.0 GB를 만드는 데 23분 14초가 걸렸고 실패한 세션은 없었습니다. 세션 하나는 3~14초, 가운데값 5초였습니다. Spark 프로세스가 쓴 메모리는 5초마다 재서 최대 4.2 GB였습니다.

**구간 조인을 어디에 두는가.** 격자 칸을 기록 사이 구간에 넣는 조인은 같다(=)로 쓸 수 없는 구간 조인입니다. 노트북 03에서는 격자를 차 한 대의 구간에 바로 구간 조인했습니다. 모듈은 한 세션의 차들이 같은 기록 시각을 쓴다는 점을 이용해, 격자를 그 공통 시각에 한 번만 구간 조인하고 차는 같다(=) 조인으로 붙입니다. 노트북 방식을 세션의 모든 차에 그대로 적용한 것과 모듈을 같은 레이스(2026 아부다비)로 두 번씩 쟀습니다.

| 방식 | 시간 | 결과 |
|---|---|---|
| 격자를 모든 차의 구간에 구간 조인 | 33.3초, 30.7초 | 788,260줄 |
| 공통 시각에 한 번만 구간 조인 (지금 모듈) | 9.0초, 8.9초 | 788,260줄, NULL이 있는 줄 수도 같음 |

두 방식은 `benchmarks/join_compare.py`로 다시 잴 수 있습니다. 그 안의 옛 방식은 노트북 03의 조인을 세션 전체로 넓혀 비교하려고 쓴 것이고, 실제로 세션 전체를 그렇게 만든 적은 없습니다.

## 코드

| 경로 | 무엇 |
|---|---|
| `src/f1_dashboard/collect.py`, `openf1.py` | OpenF1에서 받아 bronze에 저장 |
| `src/f1_dashboard/silver.py` | bronze → silver (PySpark) |
| `src/f1_dashboard/gold.py` | silver → gold (PySpark) |
| `notebooks/` | silver `drivers`, `position`을 만든 노트북과 `telemetry`를 처음 만들어 본 노트북 (PySpark) |
| `src/f1_dashboard/api.py` | parquet을 읽어 답하는 API 서버 (FastAPI, DuckDB) |
| `web/` | 대시보드 (React, Vite, TypeScript) |
| `tests/` | 수집, 변환 규칙, API의 테스트 |
| `benchmarks/join_compare.py` | 위 조인 비교를 다시 재는 스크립트 |

silver의 `drivers`와 `position`은 모듈이 아니라 노트북 01, 02에서 만듭니다. 노트북 03, 04는 `telemetry`를 모듈로 옮기기 전에 한 세션으로 먼저 만들어 본 과정입니다.

## 실행

Python 3.12와 [uv](https://docs.astral.sh/uv/), Java(Spark용), Node.js가 필요합니다. 데이터는 `~/f1-data` 아래에 쌓이고 `F1_DATA` 환경 변수로 바꿀 수 있습니다.

```bash
uv sync

# 1. 받기: 가장 최근에 끝난 레이스 하나, 또는 시즌 전체
uv run f1-collect
uv run f1-collect --year 2025

# 2. silver: 작은 표는 이름으로, telemetry는 세션마다
uv run f1-silver sessions
uv run f1-silver telemetry

# 3. gold
uv run f1-gold all

# 4. 화면
cd web && npm ci && npm run build && cd ..
uv run f1-api --web web/dist    # http://127.0.0.1:8200
```

Spark는 한 대에서 `local[8]`로 돌립니다.

## 테스트

```bash
uv run pytest -q -m "not live and not spark"
uv run pytest -q -m spark    # telemetry 규칙. Spark를 띄우므로 Java가 필요하고 10초쯤 걸립니다
cd web && npx tsc --noEmit && npx vitest run
```

## 데이터 출처

데이터는 [OpenF1](https://openf1.org)에서 받았고 CC BY-NC-SA 4.0을 따릅니다. 비공식, 비상업 프로젝트이며 Formula 1과 관련이 없습니다. 이 저장소에는 데이터 파일과 F1 소유의 그림이 들어 있지 않습니다.
