# DevOps Lead Academy · Portable Web

Самостоятельная статическая версия интерфейса ChatGPT Space. Данные берутся из GitHub; Python-портал, агентские инструменты и настоящие лаборатории остаются отдельными. Без npm, CDN, платных API и внешнего runtime.

## Запуск в WSL

Работай в checkout с нужной версией Academy; не запускай команды на production.

```bash
git status --short
git pull --ff-only origin academy/stable
python3 site/build.py
python3 -m http.server 8090 --bind 127.0.0.1 --directory "site-dist/$(git rev-parse HEAD)"
```

Открой http://127.0.0.1:8090/. Остановка — Ctrl+C. Сборка не запускает исходный Python-портал и не требует Docker. Порт 8090 — отдельный от 8080. Если 8090 занят, выбери другой свободный локальный порт, учитывая, что хранилище браузера зависит от origin.

Для проверки PR до merge используй отдельный checkout ветки `academy/guided-course` и не выполняй pull из stable в feature branch.

## Как проходить курс

Главная страница (index.html) открывает последовательный маршрут, а не каталог. Слева — 10 недель, справа — текущий шаг. Нажми «Начать / продолжить», прочитай введение и пошаговый пример, затем проходи главы уровня Основы → Senior → Lead. В каждой главе три части: механизм, production и пример, диагностика и самопроверка. Только явная отметка ознакомления учитывается в счётчике; переходы и интерактивные упражнения не подтверждают квалификацию.

У каждой технологии есть ситуационная самопроверка с пояснением всех вариантов ответа и практический шаг с ожидаемыми доказательствами. Встроенные модели Kubernetes readiness, Kafka lag, SRE error budget и Terraform plan/apply изменяются от действий ученика; это упрощённые симуляции, не реальные инфраструктурные операции. Все исходные материалы и стенды доступны через «Библиотека и стенды» (library.html). Прежние главы, вопросы, кейсы и runbook не удалены. Активная LAB-001 остаётся отдельной задачей согласно STATE; на Linux-практике есть ссылка на исходную спецификацию и существующий runbook. Не переходи к новой основной лаборатории без решения Orchestrator.

Маршрут, введения, пошаговые примеры, сценарии и связь с runbook описаны в learning/course.json. Чтобы добавить новую технологию, внеси её в knowledge.json, hub.json и соответствующую неделю course.json; схема проверяет, что каждая технология представлена ровно один раз. Главы автоматически появляются в курсе по уровню с сохранением ID.

Позиция шага сохраняется локально в отдельном ключе academy-site-course-position-v1. Отметки чтения используют прежний academy-site-reading-v1 и включаются в существующий экспорт/импорт; позиция шага и ответы ситуационной проверки в экспорт не входят. При запрете localStorage курс работает в текущей сессии. Для переноса между устройствами используй экспорт отметок, а не обещание live sync.

## Содержимое релиза

`site-dist/<commit SHA>/` содержит index.html (пошаговый курс), library.html (полная теория, практики, инциденты, System Design и среды), interview.html (банк вопросов), architecture.html (архитектура и агентский контракт), site.css, progress.js, course.css, course.js, manifest.json. Каждый HTML содержит только необходимый JSON payload и интерфейс, отдельная база данных не нужна.

Сборка использует один immutable commit для шаблонов и всех источников, не обращается к сети. Валидирует обязательные поля, уникальные IDs и соответствие каталога теории, не исполняет содержимое банка вопросов, сравнивает исходные команды с копируемыми. Manifest связывает commit, количество материалов и SHA-256 входов и выходов. При повторной сборке идентичный каталог используется повторно; изменившийся существующий каталог не перезаписывается. Не копируй весь checkout на веб-сервер.

## Обновление и публикация

```text
Content Engineer → feature branch → checks → PR → согласованный merge
                                          ↓
                 academy/stable (один commit SHA)
                                          ↓
              site/build.py → immutable static release
                                          ↓
             private authenticated static host (optional)
                                          ↓
                  browser: reading / interview
```

После merge: останови локальный сервер, обнови stable через fast-forward, пересобери и запусти сервер на прежнем адресе и порту. На отдельном приватном хостинге публикуй только файлы релиза релиза после валидации, сохраняя предыдущий release для rollback. Хостинг, DNS, TLS и доступ не настраиваются автоматически. Не включай публичный GitHub Pages для приватного учебного контента без отдельного согласования. Статический сайт не является системой аутентификации: хост должен проверять доступ **к каждому ресурсу**, включая HTML, manifest, CSS, JS. Содержимое вопросов и ответы находятся в HTML; интерфейс скрывает ответы для самопроверки, а не криптографически.

ChatGPT Space использует отдельный агентский импорт тех же исходных файлов; этот PR не меняет automation и не создаёт второго писателя Space. Публикация сайта в OpenAI Sites/другой сервис в рамках этого PR не выполняется.

## Прогресс

Чтение, выбранная глава по стабильному ID, черновики и самооценки интервью хранятся в двух отдельных ключах localStorage, не зависящих от commit. Обновление на том же origin сохраняет доступ к ним. JSON export/import объединяет отметки и непересекающиеся черновики; при конфликте сохраняет текущий локальный вариант. Храни резервную копию приватно, в ней могут находиться твои ответы. Не коммить её в GitHub. Отметки чтения и самооценка не являются результатами независимого экзамена. Нет live sync между устройствами, SQLite, WSL и Space; при переносе с этих платформ понадобится отдельная миграция.

## Контракт Content Engineer

| Файл | Назначение |
|---|---|
| learning/knowledge.json | guides и главы |
| learning/hub.json | каталог и связи профилей |
| web/interview-bank.js | строго JSON-совместимый массив INTERVIEW_PRO_BANK |
| practice/catalog.json | задания, команды и evidence |
| learning/incidents.json | симптомы, факты, подсказки и debrief |
| learning/design.json | требования, deliverables, rubric |
| learning/course.json | Маршрут: недели, темы, introduction, walkthrough, scenario и practice |
| web/index.html | runbook: deploy-card / deploy-command / h4 / pre / data-prompt / deploy-result |

Перед изменением: AGENTS.md, canonical STATE на academy/orchestration-v1, ROADMAP, SKILL_MATRIX, задачи/PR. Добавляй материалы в соответствующий файл, сохраняй уникальные стабильные IDs, не дублируй главы и вопросы, проверяй технические утверждения по официальной документации. Новая глава: id, title, level (foundation/senior/lead), explanation, production, example, commands, question, source (HTTPS), optional snippet {language, code, notes}. Не включай токены, персональные данные, боевые логи или решение активной LAB-001. Не меняй canonical STATE. Дизайн меняется в site/templates, а не копированием базы знаний в HTML.

## Проверки

```bash
python3 -m unittest -v test_static_site
node test_static_site_progress.mjs
node test_guided_course.mjs
python3 site/build.py
python3 release/gate.py
```

Сборка читает committed HEAD, не uncommitted файлы. Для browser acceptance открой главную, проверь каталог и смену главы, отметку чтения, переход в Interview Arena, непустой ответ → эталон, фильтры, копирование команд, переход в архитектуру, светлую/тёмную тему, экспорт и импорт прогресса, reload после обновления. Проверь viewport 390 и 1280 px. До прохождения браузерной проверки не считать готовым к боевой публикации.

Handoff: ACADEMY-SITE-01, Frontend / Release Engineer → Code Reviewer. Не изменяет STATE, оценки или контракты лабораторий.
## Practice First — ACADEMY-UX-01

Reference (public pages, not private account): https://prostodevops.ru/ and https://prostodevops.ru/courses/intro-to-devops. Adapted learning pattern (quick action, feedback, purposeful route), not copied content/design. The course first screen now offers three original browser simulations (registry access, artifact integrity, PostgreSQL blocking). Inspect at least two relevant pieces of synthetic evidence, choose a response, receive immediate feedback and open related theory. No shell is executed; outcomes are deterministic and not independent exams. Completion counter lasts only in the current page/tab instance, separate from reading marks, server progress and LAB-001. Existing curriculum, stable IDs, bookmarks, backup format, auth gateway, CI pins and deployment allowlist are unchanged. No new dependencies. 

Validation: `node test_practice_first.mjs`, existing guided course tests and Chromium acceptance. Actual retention/engagement improvement requires user feedback; not yet measured.
## Learning Experience v2 — ACADEMY-UX-02

Separate overview, learning reader and practice modes; default overview on a URL without hash. Deep links remain compatible. The new Linux virtual terminal validates permission mode, service status and a fresh HTTP probe, supports an explicit allowlist of simulated commands, and never invokes real shell/network/host filesystem. The first successful explicit check stores one local browser marker (not server sync or qualification). Existing three incident simulations remain in practice mode; existing learning data, backups, SQLite, authentication and deploy pins unchanged. Design reference: public https://prostodevops.ru/ and https://prostodevops.ru/courses/devops-bootcamp; actual private UI was not accessed. Distinguish simulated environment from real WSL labs. Acceptance: first-time user can start one exercise without opening the whole curriculum; check result; switch back to reading and resume. Measure engagement with consenting user feedback, not fabricated retention data.

## Spectrum visual system — ACADEMY-UX-03

Violet primary actions, cyan platform/navigation accents, green successful criteria, amber incident accents and rose interview accents. Shared light/dark semantic tokens apply to all four static pages. Overview contains four actionable paths, data-derived counts, searchable technology cards with group filtering and per-topic reading marks, honest progress cards and live virtual-terminal criterion indicators. No new dependency, storage schema, lab, answer key or external asset. Existing authentication gateway, CI pins and deployment contract unchanged. Validate desktop/tablet/mobile, both themes, keyboard focus, reduced motion and existing learning actions through Chromium gate. New topic filtering and criteria indicators are covered by guided-course regression tests. No claim of verified retention or qualification.

## Первый практикум — ACADEMY-UX-04

«Решить первую задачу» сразу открывает симуляцию восстановления Linux-сервиса. Проверка перечисляет незакрытые критерии без готового решения; после зачёта можно открыть вводный урок Linux. В том же браузере и на том же origin переживают обновление состояние симуляции, подсказка и результат явной проверки. История введённых команд не сохраняется. «Начать заново» сбрасывает только первую попытку. Данные не синхронизируются между устройствами и не входят в экспорт курса.

Playwright проверяет весь путь на 390 и 1280 px. Мобильное устройство: открой практикум в Safari или Chrome, тапни по полю, выполни команду через клавиатуру и кнопку «Выполнить». Убедись, что фокус возвращается в поле, до вывода и кнопки «Проверить результат» можно доскроллить с открытой клавиатурой, а после её закрытия страница не увеличена и не прокручивается по горизонтали. Эмуляция Chromium не заменяет проверку системной клавиатуры на телефоне. Скриншоты контрольных точек доступны в артефакте `first-practice-mobile` прогона GitHub Actions для PR.
