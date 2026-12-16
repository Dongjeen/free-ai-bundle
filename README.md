# 무료 AI 묶음 (free-ai-bundle)

간단한 질문은 **무료 AI API**로 해결하는 채팅 페이지예요.
Groq, Google Gemini, OpenRouter의 무료 한도를 묶어서, 쓸만한 모델을 자동으로 고르고, 한도가 막히면 다음 곳으로 자동으로 넘어가요.

**바로 쓰기:** https://free-ai-bundle.vercel.app

## 특징
- **설치 없음**: 휴대폰과 컴퓨터 브라우저에서 링크만 열면 돼요.
- **최신 모델 자동 선택**: 열 때마다 각 회사의 모델 목록을 받아요. 너무 약한 모델(lite/mini/nano, 30B 미만)은 빼고, 빠르고 쓸만한 모델부터 써요.
- **자동 전환**: 한도 초과나 오류가 나면 Groq → Gemini → OpenRouter → Gemini Pro 순으로 넘어가요. 막힌 모델은 그날 건너뛰어요.
- **키는 내 기기에만**: API 키는 브라우저(localStorage)에만 저장돼요. 해당 AI 회사 외에는 어디로도 보내지 않아요. 서버가 없어요.
- 답변마다 답한 모델을 표시하고, 오늘 사용 횟수도 보여줘요.
- **대화 목록**: 컴퓨터에서는 왼쪽에, 휴대폰에서는 ☰ 메뉴에 지난 대화가 오늘/어제/이전으로 정리돼요. 기록은 각 기기에만 저장돼요.

## 무료 키 받기
| 회사 | 발급 주소 | 참고 |
|---|---|---|
| Groq | https://console.groq.com/keys | 키는 만든 직후 한 번만 보여요 |
| Gemini | https://aistudio.google.com/apikey | 결제(Billing)는 켜지 마세요 |
| OpenRouter | https://openrouter.ai/keys | `:free` 모델만 써요 |

키 하나만 있어도 동작해요. 무료 한도와 모델은 각 회사가 수시로 바꿔요.

## 직접 실행 / 배포
빌드 과정 없는 정적 사이트예요. `site/` 폴더를 아무 정적 호스팅(Vercel, GitHub Pages, Netlify 등)에 올리면 돼요.

```bash
python3 -m http.server 8000 -d site
```

## 테스트
```bash
npm test
```

## 구조
- `site/rank.js`: 모델 목록 필터링·정렬
- `site/providers.js`: 각 회사 API 호출, 오류 분류
- `site/router.js`: 시도 순서와 자동 전환
- `site/conversations.js`: 대화 목록 저장·정리
- `site/app.js`: 화면, 설정, 저장

## 주의
- 각 API의 이용약관을 지켜 사용하세요. 키를 공유하거나 판매하지 마세요.
- 무료 모델에 보낸 내용은 회사에 따라 학습에 쓰일 수 있어요. 민감한 정보는 넣지 마세요.

## 라이선스
MIT
