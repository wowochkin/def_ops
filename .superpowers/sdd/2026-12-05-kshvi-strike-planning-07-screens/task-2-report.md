# Задача 2 — отчёт
Статус: выполнено. Режим окон `mode: 'strike'` (`kshviScreenMode=strike`), сообщения шины `strikeHello/strikeState/strikeDraw/strikeSelect/strikeBreakdown`, `strike/strike-sync.ts`, каркас `StrikeScreenWindow`, маршрутизация в `main.tsx`.
Тесты: `kshvi-strike-sync.test.ts` — 4/4. Typecheck чистый.
Замечание: в `kshvi-command-screen-window.test.tsx` 2 теста падают и без правок задачи (проверено откатом): «перезагрузка окна…» и «заглушка экрана 2…».
`VariantProgress` берётся из `@def-ops/kshvi/command`; `view` — клиентский `PlanningView | null`.
