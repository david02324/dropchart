# Dropchart

로컬에 있는 리듬게임 채보 파일을 브라우저에 끌어다 놓고 바로 플레이하는 정적 페이지.
주소: https://dropchart.duckdns.org (아직 배포 전)

## 지켜야 할 선

- 서버가 없다. 유저가 연 파일은 브라우저 밖으로 나가지 않는다. 업로드·공유·계정 기능을 넣지 않는다.
- 맵 다운로드 링크, 미러 연결, 맵 검색 기능을 넣지 않는다.
- 다른 게임의 이름·로고를 제품명이나 홍보 전면에 쓰지 않는다. "osu!mania 채보 지원" 같은 호환성 설명은 된다.
- 다른 게임의 에셋(스킨, 효과음, 폰트)을 가져오지 않는다. 화면과 소리는 전부 자체 제작.
- 오픈소스 코드를 옮겨 올 때는 라이선스를 먼저 확인하고 고지를 남긴다. 비공개 게임을 디컴파일해서 옮기지 않는다.
- 기본 수록 곡은 CC0·CC-BY 음원 + 직접 만든 채보만. NC·ND·SA 조건 곡은 넣지 않는다.

## 코드 규칙

- 주석은 쓰지 않는다. 꼭 필요하면 영어로 한 줄.
- 커밋 메시지에 AI 작성자 표기를 넣지 않는다(Co-Authored-By, "Generated with" 등 전부).
- UI 문구는 영어.
- 이모지를 쓰지 않는다.
- 화면 전환과 상태 변화는 opacity 페이드로. 뚝 끊기는 전환 금지.

## 디자인

White & Black. 밝은 회백 바탕(`#f5f5f5`), 거의 검은 글자(`#111`), 1px 선. 색은 쓰지 않고 회색(`--mute`)은 보조 정보에만.
유저가 넣은 채보의 자켓·영상은 예외로, 필터 없이 원본 그대로 보여 준다.
검게 채운 큰 면은 눈이 피곤하다. 채움은 선택된 항목 정도에만 쓴다.
큰 제목은 굵고 자간을 좁게, 메타 정보는 고정폭 대문자 12px. 값은 `src/style.css` 의 `:root` 변수.

## 스택

- Vite + TypeScript, 프레임워크 없음(DOM 직접)
- 플레이 화면은 Canvas 2D, 시계는 Web Audio(`AudioContext.currentTime`)
- `fflate` 로 압축 풀기
- 보관함은 IndexedDB (아직 없음)

```
npm run dev      # 개발 서버
npm run build    # tsc 검사 + 빌드 (dist/)
```

## 구조

```
index.html
src/main.ts          드롭·파일 선택, 상태 문구
src/select.ts        곡 선택 화면 (왼쪽 호 안 자켓·곡 정보, 오른쪽 곡 휠)
src/demo.ts          개발 서버 전용 가짜 곡 (`?demo`, 클릭 트랙 음원 포함), 빌드에 안 들어감
src/play/play.ts     플레이 화면: 음원 재생, 시계, 키 입력, Canvas 필드, HUD
src/play/scroll.ts   스크롤 위치 계산 (BPM·SV 반영)
src/play/keys.ts     키 수별 기본 키 배치 (1~10K)
src/play/video.ts    배경 영상: mp4·webm 은 <video>, avi·flv 안의 H.264 는 WebCodecs 로 디코딩
src/settings.ts      설정 (localStorage), 지금은 영상 켜기/끄기 하나
src/preview.ts       곡 선택 화면 미리듣기 (<audio>, 미리듣기 지점부터 반복)
src/result.ts        결과 화면
src/rules/ruleset.ts 게임별 규칙 인터페이스 (Ruleset·Session)
src/rules/osu.ts     osu!mania 규칙 (판정 범위·롱노트·점수·랭크)
src/rules/osu-stars.ts osu!mania 별점 계산 (lazer 난이도 계산기, 공식 값과 대조 검증)
src/dom.ts           DOM 헬퍼
src/import.ts        파일 → ChartSet (압축 풀기, 포맷 분기)
src/chart.ts         Chart·Note·ScrollPoint·ChartSet 타입 (시간은 ms, lane 은 0부터)
src/formats/osu.ts   .osu 파서 (Mode 3 만, 나머지는 null; OD·HP·타이밍 포인트 포함)
src/style.css
```

## 지금 상태

- `.osz`/`.osu` 를 끌어다 놓으면 마니아 난이도만 골라 곡 선택 화면으로 넘어간다.
- 곡 선택: 위/아래·휠·클릭으로 곡, 좌/우·칩 클릭으로 난이도. 자켓은 채보의 배경 이미지를 원본 색 그대로.
- 난이도 칩에 별점을 붙이고 별점 순으로 늘어놓는다. 곡 정보(노트 수·롱노트 수·길이·별점·BPM·OD·HP)는 lazer 곡 선택 화면과 같은 기준으로 적는다: 길이는 첫 노트부터 마지막 노트까지, 변속곡 BPM 은 `최소-최대 (mostly 주된 값)`. 별점은 불러올 때 `Ruleset.stars` 로 계산한다.
- 곡 선택 화면 하단 122px(`--ad`)는 광고 자리로 비워 둔다. 지금은 아무것도 그리지 않는다.
- 곡을 고르면 0.3초 뒤 미리듣기가 페이드인된다. 시작 지점은 채보의 `PreviewTime`, 없으면 곡 길이의 40%.
- Enter(또는 선택된 곡 클릭)로 플레이, 끝나면 결과 화면, Esc 로 중단.
- 개발 서버에서 `?demo&auto` 는 자동 재생(규칙 검증용).
- 채보에 영상이 있으면 플레이 화면 필드 양옆에 원본 색 그대로 깐다. 점수·곡 정보 글자 뒤에는 밝은 판을 댄다. 곡 선택 화면 오른쪽 위에서 켜고 끈다.
- 영상은 브라우저 내장 디코더가 푸는 코덱만 된다(H.264 등). Xvid·DivX·VP6·WMV 는 안 나오고 화면에 사유를 적는다.
  wasm 디코더는 넣지 않기로 했다(2026-12-12): 영상 있는 랭크 마니아 맵 48개 표본에서 H.264 가 92%, 나머지 8%는 2015~2016년 맵의 MPEG-4.
- 체력 게이지·실패, 일시정지, 설정(스크롤 속도·오프셋·키 바인딩)은 아직 없다. 스크롤 속도는 lazer 기본값 8 고정.
- 좁은 화면(모바일) 배치는 없다.
- 새로 고치면 목록이 사라진다.

## 다음 할 일

1. osu!mania 마무리: 체력 게이지·실패, 실제 `.osz` 로 검증
2. 설정(스크롤 속도, 오프셋, 키 바인딩), 일시정지
3. 보관함을 IndexedDB 에 저장
4. 포맷 추가: `.sm`/`.ssc`, `.qua`
5. 기본 수록 곡
6. 배포

## 게임별 규칙

채보 포맷마다 원 게임의 판정·점수를 그대로 따른다. 규칙은 `src/rules/` 에 게임당 파일 하나, 엔진은 `Ruleset` 인터페이스만 본다.

- osu!mania: 기준은 osu!lazer (ppy/osu, MIT). stable 은 비공개라 기준으로 삼지 않는다. 옮긴 내용은 `THIRD_PARTY_NOTICES.md` 에 고지.

## 미정

- 저장소 라이선스
- 배포처
- 파일 이름 대소문자: 압축 안 파일은 소문자 키로 보관한다(`ChartSet.files`). 음원·배경을 찾을 때 이름을 소문자로 바꿔 찾는다.
- 플레이 화면 바탕: 지금은 곡 선택과 같은 밝은 바탕. 검은 바탕 반전 여부 미정.
