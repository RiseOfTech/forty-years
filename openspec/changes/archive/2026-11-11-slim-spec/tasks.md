# Tasks

## 1. Подготовка

- [x] 1.1 Ветка `feature/slim-spec` от `develop`; проверка: `git branch --show-current` выводит `feature/slim-spec`.
- [x] 1.2 Прогнать `node tools/balance-sim.js` и `node tools/balance-sim.js --legacy` до правок, вывод сохранить в scratchpad как эталон; проверка: оба кода выхода 0, критерии 1–10 PASS.

## 2. `BALANCE.md`

- [x] 2.1 Создать `BALANCE.md`: дословно строки 432–672 `SPEC.md` (§5.1) и строка 313 (доля лет с подсказкой о детях), заголовки на уровень выше, внутренние «см. 2» / «см. 3.x» — на ссылки на спеки (design, решение 1); проверка: таблица `--legacy` и строка критериев совпадают с эталоном из 1.2.
- [x] 2.2 Шапка `BALANCE.md`: «бывший SPEC.md §5.1», команда и флаги (`--country`, `--start`, `--runs`, `--seed`, `--legacy`), `--legacy` — эталон v1 (страна `classic`), критерии 1–10 по одной строке со ссылкой на `openspec/specs/balance-simulation/spec.md`, правило «каждый change, который меняет числа, дописывает раздел о сдвиге»; проверка: команды из шапки запускаются как написано.

## 3. Сверка §3 и §4 со спеками (design, решение 2)

Для каждого подраздела: утверждения → «есть» / «перенесено» (ADDED или MODIFIED в `openspec/changes/slim-spec/specs/<capability>/spec.md`) / «пробел» (в `design.md`, «Пробелы»). Спорное — сверить с `js/engine.js` и `js/data.js`.

- [x] 3.1 §3.1 «Состояние игрока» против `budget-and-year`, `household`, `health`, `parents`, `countries`, `life-starts`, `difficulty-levels` (поля, стартовые значения, правило «неизвестная страна → `classic`», формулы чистого и реального капитала); проверка: каждое поле таблицы найдено в спеке или записано.
- [x] 3.2 §3.2 «Экономика года» против `macro-economy`, `economic-regimes`, `countries` (формулы `classic`, полумарковская цепь, параметры режима, поля `s.macro`); проверка: как в 3.1.
- [x] 3.3 §3.3 «Расходы года» и §3.5 «Счастье» против `budget-and-year`, `children`, `health`, `parents` (статьи и формулы, таблица уровней жизни, слагаемые счастья); проверка: как в 3.1.
- [x] 3.4 §3.4 «Расчёт года» против `budget-and-year`, `marriage`, `children`, `parents` (шаги 1–10, зарплата, шаг 9 `full`); проверка: как в 3.1.
- [x] 3.5 §3.6 «Действия» и уровни сложности против `player-actions`, `difficulty-levels` (таблица действий, отказы, `ACTION_LEVELS`, порядок проверок в `act()`); проверка: как в 3.1.
- [x] 3.6 §3.7 «События» против `events`, `household`, `marriage`, `health`, `parents`, `children` (порядок отбора, семейный слот и порядок RNG, набор событий по режиму семьи, таблица событий с уроками, таблица сроков); проверка: каждое событие из таблиц найдено в спеке со сроком и условием.
- [x] 3.7 §3.8 «Советник» против `advisor`; §3.9 «Финал» против `final-report`; §3.10 против `life-starts`; проверка: как в 3.1.
- [x] 3.8 §3.11 «Семья» против `household`, `children`, `marriage`, `health`, `parents`; проверка: как в 3.1.
- [x] 3.9 §4 «Интерфейс» против `persistence`, `year-timeline`, `household`, `macro-economy`, `economic-regimes` и delta `game-screen`; проверить `game-screen` по `js/ui.js` (шапка, колонки, Escape, 23 термина словаря, ось графика); проверка: каждый пункт §4 найден в спеке или записан.
- [x] 3.10 Если пробелов больше ~15 — остановиться и спросить автора (design, риски). Иначе `openspec validate slim-spec --strict`; проверка: валидация без ошибок.

## 4. Новый `SPEC.md`

- [x] 4.1 Переписать `SPEC.md` по таблице «Куда» из design: §1 как есть; §2 схема + абзац о ленте со ссылками на `year-timeline` и `events`; страны — одна таблица без параметров; §3 — по абзацу на подраздел со ссылками на спеки (без формул и чисел баланса); §4 коротко со ссылками; §5 принципы (в т.ч. «Правило» со строки 674), дерево файлов с `BALANCE.md` и `ROADMAP.md`; §6 — ссылка на `ROADMAP.md`; §7 — как есть; проверка: 150–250 строк, все ссылки `openspec/specs/<id>/spec.md` указывают на существующие файлы.
- [x] 4.2 Выборочная проверка: 10 утверждений из старого §3 (`git show HEAD:SPEC.md`, по одному из каждого подраздела 3.2–3.11) найти в спеках или в delta; проверка: все 10 найдены или в «Пробелах».

## 5. Ссылки и правила процесса (design, решение 4)

- [x] 5.1 `openspec/config.yaml` `rules.tasks`: запись результатов — в `BALANCE.md`, `SPEC.md` — только при изменении обзора; проверка: `openspec instructions tasks --change slim-spec --json` показывает новые правила.
- [x] 5.2 `CLAUDE.md`, `README.md`: роли `SPEC.md` (обзор) и `BALANCE.md` (баланс), «Проверка» — сдвиги в `BALANCE.md`; проверка: чтение файлов.
- [x] 5.3 `ROADMAP.md`: строки 3, 9, 68, 69 → `BALANCE.md`; «После этапа … обновить BALANCE.md (и SPEC.md, если меняется обзор)»; в «Сейчас» — `slim-spec` в работе; проверка: чтение файла.
- [x] 5.4 `.claude/skills/change-review/SKILL.md`: описание, строки 41, 53, 100 — `BALANCE.md`; проверка: чтение файла.
- [x] 5.5 Проверка ссылок: `grep -rn "5\.1" CLAUDE.md ROADMAP.md README.md SPEC.md BALANCE.md .claude openspec/config.yaml openspec/specs openspec/changes/slim-spec` — пусто или только «бывший §5.1» в `BALANCE.md`; `grep -rn "SPEC.md" .claude openspec/config.yaml openspec/specs` — нет правил «записать числа в SPEC.md».

## 6. Итоговая проверка

- [x] 6.1 `node tools/balance-sim.js` и `--legacy` — вывод совпадает с эталоном 1.2 (код и баланс не менялись), записывать в `BALANCE.md` нечего; проверка: коды выхода 0, сравнение с эталоном.
- [x] 6.2 `git status --short` и `git diff --stat`: изменены только `SPEC.md`, `BALANCE.md`, `CLAUDE.md`, `ROADMAP.md`, `README.md`, `.claude/skills/change-review/SKILL.md`, `openspec/config.yaml`, файлы change; `js/`, `tools/`, `css/`, `index.html` не тронуты, версия сохранения та же.

## Workflow follow-up

- `/change-review slim-spec` в свежей сессии.
- `/opsx:archive slim-spec`: delta `balance-simulation` и новая `game-screen` (и delta из сверки) применяются к `openspec/specs/`.
- `ROADMAP.md`: пункт 2 «Плана» отметить сделанным, «Сейчас» — следующий `fair-card-interest`.
