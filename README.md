# 치지직 스트리머 대시보드

[대시보드 열기](https://h000n.github.io/Chzzk_streamers/)

[![가상 채널 18개의 팔로워 순위와 등급 분포](preview.png)](https://h000n.github.io/Chzzk_streamers/)

*가상 채널 18개의 팔로워 순위와 등급 분포입니다.*

채널을 검색하고 팔로워 수와 등급으로 필터링합니다. 표의 행을 누르면 상세 정보가 열리고, ★를 누르면 이 브라우저에 즐겨찾기를 저장합니다. CSV는 현재 필터와 정렬을 따릅니다.

## 데이터 기준

- 원본은 이 저장소의 `result.xlsx` 첫 시트입니다. 실시간 API 조회나 자동 수집은 하지 않습니다.
- 원본 변경일은 엑셀이 마지막으로 바뀐 Git 커밋의 한국 시간입니다. 실제 수집 시각은 알 수 없습니다. 등급이 비어 있는 채널은 분포에서만 제외합니다.
- 이름이 겹칠 수 있어 채널 URL을 기준으로 구분합니다. 원본에는 스트리머 이름, 채널 URL, 팔로워 수, 등급 열이 필요합니다. URL은 중복되지 않아야 하며 팔로워 수는 0 이상의 정수여야 합니다.

## 로컬 실행

Python 3.11 이상에서 아래 순서로 실행한 뒤 http://localhost:8000 을 엽니다. 표와 차트, 스타일은 외부 CDN을 사용합니다.

```sh
python -m pip install -r requirements.txt
python -m unittest -v
python collect_data.py
python -m http.server 8000
```

원본이나 변환기 변경 시 GitHub Actions에서 데이터를 검증하고 변경분이 있을 때만 JSON을 커밋합니다. Actions에서 수동으로도 실행할 수 있습니다. 전체 Git 이력이 없거나 수정 중인 파일은 변경일 미상으로 처리합니다. 필요하면 `--source-date 2026-12-25T22:55:04+09:00`처럼 시간대를 포함한 시각을 직접 지정할 수 있습니다.
