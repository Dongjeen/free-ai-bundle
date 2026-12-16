# 무료 AI 묶음 Implementation Plan

> Executed natively in-session (user asked to build immediately).

**Goal:** 휴대폰·PC 브라우저에서 쓰는 한국어 채팅 페이지. 무료 API(Groq, Gemini, OpenRouter)의 쓸만하고 효율적인 모델을 자동 선택·자동 전환.
**Architecture:** 정적 사이트(서버 없음). 브라우저가 각 공급자 API를 직접 호출. 키·기록·사용량은 localStorage. Vercel에 정적 배포.
**Tech Stack:** 순수 HTML/CSS/ES modules, 테스트는 `node --test`, UI 확인은 Playwright.
**Spec:** docs/2026-12-16-free-ai-bundle-design.md

## Global Constraints
- 제외 단어: lite, mini, nano, tiny, small / 크기 30b 미만 제외 / 크기 모름은 후순위
- 순서: Groq → Gemini(일반) → OpenRouter(:free) → Gemini Pro
- 키는 해당 공급자 외 어디로도 전송 금지
- UI 문구 한국어

## Review Focus
1. 키 하나도 없음 → 설정 안내 표시, 전송 시 친절한 안내
2. 모든 모델 막힘 → "오늘 무료 한도 소진" 메시지, 앱이 멈추지 않음
3. 잘못된 키(401) → 해당 공급자 경고, 다음 공급자로 계속
4. 모델 목록 조회 실패 → 그 공급자만 건너뜀
5. localStorage 불가 → 메모리로 동작

## Files
- `site/rank.js` — 순수 함수: `rankGroq(models)`, `rankGemini(models) -> {main, pro}`, `rankOpenRouter(models)`, `paramSize(id)`, `isExcluded(id)`
- `site/providers.js` — `listModels(provider, key)`, `chat(provider, key, model, messages) -> text`, `classifyError(status, body) -> 'auth'|'day'|'minute'|'other'`
- `site/router.js` — `buildQueue(ranked, settings, blocked, now)`, `ask(messages, deps) -> {text, provider, model}` (fallback loop, block memory)
- `site/app.js` — UI, storage, settings
- `site/index.html`, `site/style.css`
- `test/*.test.js`

## Task 1: rank.js (+ tests: exclusion words, <30b out, MoE first for Groq, Gemini pro split & version desc, OpenRouter :free only & created desc, unknown size last)
## Task 2: providers.js + router.js (+ tests with fake fetch: fallback on 429, block memory for day, 401 skips provider, all blocked -> error)
## Task 3: UI (index.html/app.js/style.css), Playwright check with mocked API routes on phone + desktop widths
## Task 4: Deploy to Vercel, verify URL loads
