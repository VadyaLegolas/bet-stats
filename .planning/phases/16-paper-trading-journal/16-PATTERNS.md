# Phase 16: Paper-Trading Journal - Pattern Map

**Mapped:** 2026-11-28
**Files analyzed:** 42 новых и изменяемых
**Analogs found:** 41 / 42 (`kelly.ts` без прямого аналога)

Все пути аналогов указаны на отслеживаемые git исходники. Номера строк действительны на момент составления.

## File Classification

| Новый / изменяемый файл | Role | Data Flow | Ближайший аналог | Match |
|---|---|---|---|---|
| `packages/domain/src/journal/policy.ts` (new) | config | transform | `packages/domain/src/value/scanner.ts` | role-match |
| `packages/domain/src/journal/contract.ts` (new) | model | transform | `packages/domain/src/value/scanner.ts` | exact |
| `packages/domain/src/journal/admission.ts` (new) | utility | transform | `packages/domain/src/evaluation/closing-odds.ts` (только стиль, не импортировать) | exact |
| `packages/domain/src/journal/kelly.ts` (new) | utility | transform | `packages/domain/src/value/extended-decision.ts` (доходности АГ) | partial |
| `packages/domain/src/journal/statistics.ts` (new) | service | batch/transform | `packages/domain/src/evaluation/financial.ts` | exact |
| `packages/domain/src/index.ts` (mod) | config | — | сам файл | exact |
| `packages/database/prisma/schema.prisma` (mod) | model | CRUD | модели `ValueReceipt`, `ClosingOddsObservation` | exact |
| `packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql` (new) | migration | CRUD | `20260908_phase04_value_settlements/migration.sql` | exact |
| `packages/database/src/generated/**` (regen) | generated | — | `prisma generate`, коммитится | — |
| `apps/api/src/modules/journal/journal.module.ts` (new) | config | — | `closing-odds/closing-odds.module.ts` | exact |
| `apps/api/src/modules/journal/journal.controller.ts` (new) | controller | request-response | `closing-odds/closing-odds.controller.ts` | exact |
| `apps/api/src/modules/journal/journal.service.ts` (new) | service | request-response | `closing-odds/closing-odds.service.ts`, `value/scanner.service.ts` | exact |
| `apps/api/src/modules/journal/journal.repository.ts` (new) | service | CRUD | `packages/database/src/closing-odds-repository.ts` (запись), `value/scanner.service.ts` (SQL чтение) | exact |
| `apps/api/src/app.module.ts` (mod) | config | — | строки 20, 28 | exact |
| `infra/operator-gateway/security.mjs` (mod) | middleware | request-response | сам файл | exact |
| `infra/operator-gateway/server.mjs` (mod) | middleware | request-response | строки 19, 213-216 | exact |
| `apps/web/src/security/operator-proxy-authorization.ts` (mod) | middleware | request-response | сам файл | exact |
| `apps/web/app/internal-api/journal/[[...path]]/route.ts` (new) | route | request-response | `internal-api/operations/[[...path]]/route.ts` | exact |
| `apps/web/app/internal-api/journal/[[...path]]/route.test.ts` (new) | test | request-response | `internal-api/operations/[[...path]]/route.test.ts` | exact |
| `apps/web/app/internal/journal/page.tsx` (new) | component | request-response | `app/scanner/page.tsx` (только `metadata`) | role-match |
| `.../journal-client.tsx` (new) | component | request-response | `app/internal/operations/page.tsx` | exact |
| `.../journal-view.tsx`, `journal-series.tsx`, `journal-trades.tsx` (new) | component | transform | `app/scanner/scanner-view.tsx`, `scanner-rows.tsx` | role-match |
| `.../journal-entry-form.tsx` (new) | component | request-response | `internal/operations/backup-status-block.tsx` | role-match |
| `.../journal-charts.tsx` (new) | component | transform | `scanner-rows.tsx` (структура); геометрия по UI-SPEC | partial |
| `.../journal-labels.ts` (new) | utility | transform | `app/scanner/scanner-labels.ts` | exact |
| `.../journal-types.ts` (new) | utility | transform | `app/scanner/scanner-types.ts` | exact |
| `.../journal-view.test.ts` (new) | test | transform | `backup-status-block.test.ts` | exact |
| `apps/web/app/globals.css` (mod) | config | — | блок `.scanner-*`, строки 1770-1850 | exact |
| `apps/web/components/design-tokens.test.ts` (mod) | test | — | `describe` блока сканера, строки ~208-260 | exact |
| `apps/web/app/internal/operations/page.tsx` (mod) | component | — | строка 86 (header) | exact |
| `packages/domain/src/methodology/model-card.ts` (mod) | config | — | блок `clv`, `changeHistory` | exact |
| `apps/web/app/methodology/page.tsx` (mod) | component | — | `section id="clv"`, строки 134-147 | exact |
| `tests/helpers/journal-seed.ts` (new) | test | CRUD | `tests/helpers/scanner-seed.ts` | exact |
| `tests/unit/journal-kelly.test.ts`, `journal-admission.test.ts`, `journal-statistics.test.ts` (new) | test | transform | `tests/unit/scanner-domain.test.ts`, `financial-evaluation.test.ts` | role-match |
| `tests/unit/journal-isolation.test.ts` (new) | test | transform | `clv-evaluation-only.test.ts`, `scanner-guards.test.ts` | exact |
| `tests/integration/journal-schema.test.ts`, `journal-api.test.ts` (new) | test | CRUD | `scanner-api.test.ts`, `extended-settlement-pipeline.test.ts` | exact |
| `tests/unit/operator-gateway.test.ts`, `tests/integration/operator-gateway.test.ts` (mod) | test | request-response | сами файлы | exact |
| `tests/integration/mutation-rejection.test.ts`, `migration-empty.test.ts` (mod) | test | CRUD | сами файлы | exact |
| `tests/unit/responsible-copy.test.ts`, `model-card.test.ts`, `tests/e2e/methodology.spec.ts` (mod) | test | — | сами файлы | exact |

## Pattern Assignments

### Домен: `packages/domain/src/journal/*`

**Ограничение гарда CLV.** Путь содержит `journal`, поэтому эти файлы являются корнями `tests/unit/clv-evaluation-only.test.ts`. Импортировать только из конкретных модулей (`../odds/contract.js`, `../evaluation/financial.js`, `../markets/asian-handicap.js`), никогда из `../index.js`. Не достигать `clv.ts`, `no-vig-clv.ts`, `closing-odds.ts`; не писать `closingOddsObservation` даже в комментариях. `closing-odds.ts` ниже это образец стиля, а не зависимость.

**Константы и контракт**, `packages/domain/src/value/scanner.ts` строки 9-11, 62-65:
```typescript
// Pure annotations on the frozen constants: client files import the barrel, and an unannotated call stays in their chunk.
export const SCANNER_FRESHNESS_V1 = /*#__PURE__*/ Object.freeze({ version: "scanner-freshness-v1", freshMaxHours: 6, agingMaxHours: 24 } as const);

export interface ScannerResponse {
  /** UNAVAILABLE is decided by the page, never by the API. */
  readonly state: "AVAILABLE" | "EMPTY";
```
DTO: `readonly`-поля, суммы строками, union-коды (клиент строит `Record` по ним). Для журнала состояния `EMPTY | NOTHING_SETTLED | AVAILABLE`.

**Допуск (`admission.ts`)**, `packages/domain/src/evaluation/closing-odds.ts`: типизированный union отказов, результат `ok/code`, время только через контекст, порядок проверок является частью контракта:
```typescript
export type ClosingOddsValidation =
  | Readonly<{ ok: true; rows: readonly ClosingObservationRow[] }>
  | Readonly<{ ok: false; code: ClosingOddsRejection }>;

function reject(code: ClosingOddsRejection): ClosingOddsValidation { return { ok: false, code }; }

/** Pure: time arrives through `context`. Check order is part of the contract (pinned by tests) ... */
export function validateClosingOddsBook(input, context): ClosingOddsValidation {
  if (!canonicalInstant(context.kickoffUtc) || !canonicalInstant(context.nowUtc)) throw new Error("INVALID_CLOSING_ODDS_CONTEXT");
  ...
  if (nowMs >= kickoffMs) return reject("RECORDED_AFTER_KICKOFF");
  if (context.fixtureSettled) return reject("FIXTURE_ALREADY_SETTLED");
```
Детерминированный id (там же): `createHash("sha256").update(JSON.stringify([...]))` с префиксом (`closing_`); для журнала поля из RESEARCH Pattern 2, ставка в id не входит.

**Статистика (`statistics.ts`)**, `packages/domain/src/evaluation/financial.ts`:
```typescript
// строки 71-74 (константы не экспортируются, объявить свои клоны)
const ExactDecimal = Decimal.clone({ precision: 200, rounding: Decimal.ROUND_HALF_EVEN });
const RateDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

// строки 105-111
export type SettlementPolicyVersion = typeof FLAT_ONE_UNIT_POLICY_VERSION | typeof FLAT_ONE_UNIT_V2_POLICY_VERSION;
const POLICY_ORDER: readonly SettlementPolicyVersion[] = [FLAT_ONE_UNIT_POLICY_VERSION, FLAT_ONE_UNIT_V2_POLICY_VERSION];
function unknownPolicy(): never {
  throw Object.assign(new Error("UNKNOWN_SETTLEMENT_POLICY"), { code: "UNKNOWN_SETTLEMENT_POLICY" });
}

// строки 163-176: разрез по политике, без общего итога
for (const row of rows) {
  if (!POLICY_ORDER.includes(row.policyVersion)) unknownPolicy();
  const bucket = totals.get(row.policyVersion) ?? { count: 0, stake: new ExactDecimal(0), profit: new ExactDecimal(0) };
  ...
}
// строка 117: отношение
const rate = totalStake.isZero() ? null : new RateDecimal(totalProfit).div(new RateDecimal(totalStake)).toString();
```
Отличие: UI-SPEC требует всегда два блока (v1, v2), в том числе пустые. Не добавлять банкролл в `financial.ts` (запрещено `financial-evaluation.test.ts`).

**Келли (`kelly.ts`)**: клон `Decimal` обязателен (`forecast/config.ts:70` вызывает `Decimal.set` глобально; образец клона `value/extended-decision.ts:34`). Доходности пяти исходов АГ, `extended-decision.ts` в `priceAsianHandicap`:
```typescript
const returnPerUnit: Readonly<Record<AhResult, Decimal>> = {
  WIN: winReturn, HALF_WIN: winReturn.div(2), PUSH: new ExtDecimal(0),
  HALF_LOSS: new ExtDecimal(-0.5), LOSS: new ExtDecimal(-1),
};
```
Ошибки: `function fail(code: string): never { throw Object.assign(new Error(code), { code }); }`. Алгоритм бисекции берётся из RESEARCH Pattern 3.

**Экспорт:** `packages/domain/src/index.ts` использует `export * from "./value/scanner.js";` (ESM-суффикс `.js`).

---

### `schema.prisma` и миграция `PaperTrade`

**Модель**, образец `ValueReceipt` (`schema.prisma:827-853`):
```prisma
  supersedesValueReceiptId String?            @unique
  receipt                  Json
  createdAt                DateTime           @default(now()) @db.Timestamptz(3)
  fixture                  Fixture            @relation(fields: [fixtureId], references: [id], onDelete: Restrict)
  supersedesValueReceipt   ValueReceipt?      @relation("ValueSupersession", fields: [supersedesValueReceiptId], references: [id], onDelete: Restrict)
  supersededBy             ValueReceipt?      @relation("ValueSupersession")
```
Деньги: `String @db.VarChar(128)`; `id String @id` без default (как `ValueSettlement`). Добавить обратные связи в `ValueReceipt` и `Fixture` (строка ~209), затем `prisma generate` с `DATABASE_URL`.

**SQL**, `20260908_phase04_value_settlements/migration.sql`:
```sql
CREATE TABLE "ValueSettlement" (
  id TEXT PRIMARY KEY,
  "valueReceiptId" TEXT NOT NULL REFERENCES "ValueReceipt"(id) ON DELETE RESTRICT,
  "supersedesValueSettlementId" TEXT UNIQUE REFERENCES "ValueSettlement"(id) ON DELETE RESTRICT,
  receipt JSONB NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, ...
CREATE OR REPLACE FUNCTION guard_value_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s "SettlementReceipt"%ROWTYPE; ... DECLARE prior "ValueSettlement"%ROWTYPE;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN RAISE EXCEPTION 'ValueSettlement is immutable'; END IF;
  ...
  RETURN NEW;
END; $$;
CREATE TRIGGER "ValueSettlement_guarded_append_only" BEFORE INSERT OR UPDATE OR DELETE ON "ValueSettlement" FOR EACH ROW EXECUTE FUNCTION guard_value_settlement();
```
Advisory lock там же (`persist_value_settlement`): `PERFORM pg_advisory_xact_lock(hashtextextended(p_settlement_id||':'||p_value_id||':flat-one-unit-v1',0));`. Время: `Fixture."kickoffUtc"` без пояса, использовать `AT TIME ZONE 'UTC'`. Скелет `guard_paper_trade` в RESEARCH Pattern 2. Опубликованные миграции не редактировать.

---

### API: `apps/api/src/modules/journal`

**Module** (`closing-odds.module.ts`):
```typescript
@Module({ controllers: [ClosingOddsController], providers: [ClosingOddsService, OperatorGuard] })
export class ClosingOddsModule {}
```
Подключить в `app.module.ts` (строка 28, массив `imports`).

**Controller** (`closing-odds.controller.ts` строки 1-24):
```typescript
import { PRIVATE_NO_STORE } from "../eligibility/eligibility.controller.js";
import { OperatorGuard } from "../reconciliation/operator.guard.js";

type HttpResponse = { status(code: number): HttpResponse; setHeader(name: string, value: string): void; json(value: unknown): unknown };

@Controller("internal/closing-odds")
@UseGuards(OperatorGuard)
export class ClosingOddsController {
  @Post()
  async record(@Body() body: unknown, @Res() response: HttpResponse): Promise<unknown> {
    response.setHeader("Cache-Control", PRIVATE_NO_STORE);
    const result = await this.closingOdds.record(body);
    return response.status(result.created ? 201 : 200).json(result);
  }
}
```
Отличие: `@Query()` вместо `@Body()`, пути `internal/journal` (GET) и `internal/journal/trades` (POST).

**Guard** (`operator.guard.ts` 109-114): 404 без различия причин; менять не нужно. Субъект `x-operator-actor` не сохранять.

**Строгий разбор query** (`evaluation.service.ts:124-126`):
```typescript
const allowed = new Set(["modelVersion", "competitionId", "market", "from", "to"]);
if (Object.keys(query).some((key) => !allowed.has(key)) || Object.values(query).some(Array.isArray)) throw new BadRequestException("INVALID_COHORT_QUERY");
```
Тело ошибки должно нести `{ code }` (`closing-odds.service.ts:46-48`): `new BadRequestException({ code, ...(field ? { field } : {}) })`. Шаблон id: `/^[A-Za-z0-9_-]+$/` (`value.service.ts:118`).

**Service: DI и трансляция ошибок** (`closing-odds.service.ts` 75-95):
```typescript
constructor(@Optional() repository?: ClosingOddsRepository) {
  this.client = repository ? null : process.env.DATABASE_URL ? createPrismaClient(process.env.DATABASE_URL) : null;
  this.repository = repository ?? (this.client ? createPrismaClosingOddsRepository({ database: this.client }) : null);
}
async onModuleDestroy(): Promise<void> { await this.client?.$disconnect(); }
...
if (!this.repository) throw new ServiceUnavailableException({ code: "CLOSING_ODDS_UNAVAILABLE" });
try { return await this.repository.recordClosingOddsBook(input); }
catch (error) {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "CLOSING_OBSERVATION_CONFLICT") throw new ConflictException({ code });
  if (typeof code === "string" && REJECTION_CODES.has(code)) throw new UnprocessableEntityException({ code });
  throw error;
}
```
Коды HTTP: 400 query, 404 не найдено, 409 `SLOT_OCCUPIED`/`TRADE_ALREADY_SUPERSEDED`, 422 правила, 201/200.

**Ошибка чтения** (`scanner.service.ts` 178-185): клиенту только типизированный код, причина в `new Logger(...).warn(JSON.stringify({...}))`, ответ 503.

**Repository: запись** (`closing-odds-repository.ts` 22-24, 93-100, 150-154):
```typescript
function repositoryError(code) { return Object.assign(new Error(code), { code, name: "..." }); }

export function createPrisma...(options: { database: PrismaClient; clock?: () => Date }) {
  const clock = options.clock ?? (() => new Date());
  async function record(transaction: Prisma.TransactionClient, input) {
    await transaction.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `${input.fixtureId}:closing-odds`);
    const fixture = await transaction.fixture.findUnique({ where: { id: input.fixtureId }, select: { kickoffUtc: true } });
    ...
  return database.$transaction((transaction) => record(transaction, input), { maxWait: 5_000, timeout: 10_000 });
```
Уровень изоляции по умолчанию (READ COMMITTED). Ключ lock совпадает с триггерным (`...:paper-trade`).

**Восстановление после гонки** (`value.service.ts` 109-114): не разбирать текст ошибки, перечитать:
```typescript
try { return await repository.insertReceipt(value); }
catch (error) {
  const collision = await repository.findReceipt(...);
  if (collision?.id === value.id) return collision;
  throw error;
}
```

**Repository: чтение кандидатов** (`scanner.service.ts` 58-70), единый `client.$queryRaw` (tagged):
```sql
SELECT DISTINCT ON (vr."fixtureId", vr.market, vr.selection) vr.id, ...
FROM "ValueReceipt" vr
JOIN "Fixture" fx ON fx.id = vr."fixtureId"
JOIN "ForecastSnapshot" fs ON fs.id = vr."forecastSnapshotId"
WHERE fx.status = 'SCHEDULED' AND fs.state = 'ISSUED' AND fs.origin = 'PRODUCTION'
  AND NOT EXISTS (SELECT 1 FROM "ValueReceipt" sup WHERE sup."supersedesValueReceiptId" = vr.id)
ORDER BY vr."fixtureId", vr.market, vr.selection, vr."createdAt" DESC, vr.id DESC
```
Фильтр `outcome = 'VALUE_CANDIDATE'` только после выбора последней (строки 81-84). Дополнительно `kind IN ('PRE_MATCH','LINEUP_CONFIRMED')` как отказ допуска. Коэффициент: join `ManualOddsSelection` (строка 126); АГ-разбивка `vr.receipt #> '{receipt,extended,breakdown}'` (путь как в строках 108-110); `timestamptz` читать `AT TIME ZONE 'UTC'`. Статус сделки: SQL из RESEARCH Pattern 4; `ValueSettlement` только явными колонками.

---

### Шлюз

`security.mjs` строки 3-9, 36-40:
```javascript
const protectedPrefixes = [
  "/internal/pipeline/replay", "/internal-api/pipeline/replay",
  "/internal/operations", "/internal-api/operations",
];                       // + "/internal/journal", "/internal-api/journal"
const operatorHeaders = new Set(["x-operator-subject", "x-operator-timestamp", "x-operator-signature"]);  // + "x-operator-gateway-host"
```
`server.mjs` строка 19 (свой набор, добавить имя и туда) и 213-216:
```javascript
const headers = forwardHeaders(incoming.headers, ["host", "authorization"]);
// forwardHeaders already dropped any client-supplied value (the name is in
// operatorHeaders), so this assignment can never produce a duplicate header.
if (config.homeOrigin) headers["x-operator-gateway-origin"] = config.homeOrigin;
```
Так же ставить `x-operator-gateway-host = incoming.headers.host` на защищённых путях. Формулу подписи (строки 42-50) не менять. Учесть WebSocket upgrade-ветку (ниже в файле) не требуется для журнала.

---

### `operator-proxy-authorization.ts` и прокси-маршрут

**Обобщить** функцию строк 32-50: параметр префикса вместо `REPLAY_PATH_PREFIX`, `verifyIngressReplayRequest` остаётся обёрткой (его импортирует `internal-api/pipeline/replay/[[...path]]/route.ts:3`):
```typescript
const pathname = request.nextUrl.pathname;
if (!pathname.startsWith(`${REPLAY_PATH_PREFIX}/`) && pathname !== REPLAY_PATH_PREFIX) return privateDisabledResponse();
const payload = `${subject}\n${timestamp}\n${request.method.toUpperCase()}\n${pathname}\n${canonicalQueryDigest(request.nextUrl.search)}`;
```
Там же добавить `isSameOriginMutation` (код в RESEARCH Pattern 5). Третью копию verifier из operations-маршрута не создавать; проверку origin к существующим POST не добавлять.

**Прокси** (`internal-api/operations/[[...path]]/route.ts` 41-57):
```typescript
const authorization = verifyIngressOperationsRequest(request);
const credential = process.env.OPERATOR_CREDENTIAL;
if (!authorization || !credential) return NextResponse.json({ message: "Not found" }, { status: 404, headers: privateHeaders });
const { path = [] } = await context.params;
...
const upstream = new URL(`/internal/operations/...`, process.env.API_ORIGIN ?? "http://127.0.0.1:3001");
upstream.search = request.nextUrl.search;
const response = await fetch(upstream, { method: request.method.toUpperCase(), headers: { "x-operator-credential": credential, "x-operator-actor": authorization.subject }, cache: "no-store" });
return new NextResponse(response.body, { status: response.status, headers: { "content-type": ..., ...privateHeaders } });
export const GET = proxy;
export const POST = proxy;
```
Отличия: закрытый список путей (`[]` для GET, `["trades"]` для POST), 403 `{ code: "SAME_ORIGIN_REQUIRED" }` для POST, тело не читать (не копировать replay-маршрут, строка 18). Перед кодом читать `apps/web/node_modules/next/dist/docs/`.

**Тест маршрута** (`operations/[[...path]]/route.test.ts` 12-47): помощники `sign` и `signedRequest`, `vi.stubGlobal("fetch", fetchMock)`, очистка env в `afterEach`. Добавить `origin` и `x-operator-gateway-host` и подписывать непустой `search`.

---

### Web-страница `apps/web/app/internal/journal`

**`page.tsx`**: из `scanner/page.tsx` брать только `export const metadata: Metadata = { title: "..." }`. Серверного чтения данных (`scanner-data.ts`) не повторять.

**`journal-client.tsx`** (`operations/page.tsx` 55-83):
```typescript
const load = async () => {
  setLoading(true); setError("");
  try {
    const response = await fetch(`/internal-api/operations/overview...`, { cache: "no-store" });
    if (!response.ok) throw new Error("OPERATIONS_UNAVAILABLE");
    setOverview(await response.json() as Overview);
  } catch { ... setError("...") } finally { setLoading(false); }
};
const trigger = async (kind) => { ...fetch(url, { method: "POST", cache: "no-store" }) ... await load(); };
// eslint-disable-next-line react-hooks/set-state-in-effect -- deliberate fetch-on-mount: ...
useEffect(() => { void load(); }, []);
```
Не копировать редирект на `:3000` (строки 62-65): UI-SPEC запрещает. Строить query через чистую функцию, как `overview-request.ts`, если она нужна тестам. Управление фокусом через `useRef` + `queueMicrotask`: `internal/pipeline/replay/page.tsx` (`closeConfirmation`, `dialogHeading.current?.focus()`).

**`journal-entry-form.tsx` / панели** (`backup-status-block.tsx`): чистый блок с пропсами `pending`, `notice`, `noticeFailed`, колбэками; `<p role={noticeFailed ? "alert" : "status"}>`; `disabled={pending !== null}`. Не копировать подстановку сырого кода (`?? overall`).

**Представление** (`scanner-rows.tsx`):
```tsx
export function StateChip({ tone, children }) {
  return (<span className={`state-chip state-chip--md tone-${tone}`}><span className="state-dot" />{children}</span>);
}
const fixtureHref = `/fixtures/${encodeURIComponent(item.fixtureId)}`;
const marketLabel = oddsMarketLabel(item.market);
const selectionLabel = selectionLabelFor(item.market, item.selection);
```
Импортировать из `app/scanner` нельзя (`scanner-guards.test.ts`, проверка 3): `StateChip` и `Fact` переписать локально. Пометка (`scanner-view.tsx`, `PolicyPlaque`): `aside.state-notice.tone-info` > `div.state-notice-head` > `span.state-dot.state-dot--lg` + `strong.state-notice-title`, затем `p.state-notice-text`. Плитки счётчиков: `dl` > `div` > `dt`+`dd` (`ScannerEmpty`). Общие: `components/risk-disclosure.tsx`, `enum-labels.ts` (`selectionLabelFor`, `oddsMarketLabel`, `financialOutcomeLabel`, `forecastKindLabel`), `time-format.ts` (`formatKickoffWarsaw`, `formatCapturedWarsaw`), `fixtures/status-labels.ts` (`STATUS_LABELS`, не `statusLabel`).

**`journal-labels.ts`** (`scanner-labels.ts` 1-20): док-комментарий о правилах словаря, чистые строки и малые функции-построители, без runtime-импорта домена. Словари кодов: `Record<UnionИзДомена, string>`.

**`journal-types.ts`** (`scanner-types.ts` 1, 14, 58-67, 101-108):
```typescript
import type { ScannerResponse as DomainScannerResponse } from "@bet-stats/domain";
const RESPONSE_SCHEMA: Record<keyof DomainScannerResponse, ...> = { ... };   // новое поле контракта ломает сборку
function hasExactKeys(value, keys) { const own = Object.keys(value); return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key)); }
export function parseScannerResponse(input: unknown): ScannerPayload | null {
  if (!isPlainObject(input) || !hasExactKeys(input, Object.keys(RESPONSE_SCHEMA))) return null;
  ...
```
`null` означает «Недоступно», не пустой журнал.

**`journal-view.test.ts`** (`backup-status-block.test.ts` 1-24): `createElement` + `renderToStaticMarkup`, фабрика фактов с `overrides`. Только `.test.ts` (web `vitest.config.ts` не подхватывает `.tsx`).

---

### CSS, центр операций, методология

**`globals.css`**: блок `.journal` в самом конце, по рецепту строк 1770-1850: заголовочный комментарий на русском; `.scanner-facts` (grid `repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))`, `dt { overflow-wrap: normal }`, `dd { overflow-wrap: anywhere; font-variant-numeric: tabular-nums }`), `.scanner-counts`, `.scanner-links a { min-height: 44px }`, `@media (forced-colors: active) { ... CanvasText }`.

**`design-tokens.test.ts`** (~208-260): новый `describe` с `css.indexOf(".journal h2")`, проверки: нет hex, нет custom properties/анимаций, только 14/16/20/24px, 44px.

**`operations/page.tsx`** строка 86: в `<header>` после описания `<p className="journal-ops-link"><a href="/internal/journal">...</a></p>`.

**`model-card.ts`**: `"journal"` в `MODEL_CARD_SECTION_IDS` между `"clv"` и `"responsible-use"` (строки 27-38); `version` (строка 41) на `model-card-v1.5.0`; блок `journal` по образцу `clv` (комментарий, `Object.freeze`, массивы строк, версии из констант `../journal/policy.js`); запись в начало `changeHistory`:
```typescript
Object.freeze({ version: "model-card-v1.4.0", effectiveDate: "2026-11-25", summary: "...", affected: [...].join(", "), interpretation: "..." }),
```
**`methodology/page.tsx`** строки 134-147: `<section id="clv" className="panel">` + `h2`, абзацы, `ul`, `<TechnicalDetails id="clv-technical">`; строка 155 содержит фразу о банке, подлежащую замене.

---

### Тесты

**Интеграционные** (`scanner-api.test.ts` 1-70): одноразовый контейнер PostgreSQL через `execFileSync("docker", ...)`, имя с `process.pid`, `waitFor`, Prisma CLI миграции, `NestFactory` на модуле, импорт из `../../apps/api/src/modules/...js`. Расчёт настоящим `createSettlementPipelineService({ database: prisma })` (`extended-settlement-pipeline.test.ts:44`).

**Seed** (`scanner-seed.ts`): только INSERT, префикс id; переиспользовать `seedScannerFixture` (строка 112), `seedScannerForecast` (84), `seedScannerOdds` (135), `insertScannerReceipt` (162).

**Неизменяемость** (`mutation-rejection.test.ts` 126-130):
```typescript
await expect(prisma.$executeRawUnsafe(`UPDATE "ValueSettlement" SET "profitUnits"='99' WHERE id=$1`, id("mut-value-settlement"))).rejects.toThrow(/immutable/i);
await expectRowExists("ValueSettlement", id("mut-value-settlement"));
```
**`migration-empty.test.ts` ~248**: `expect(migrations.at(-1)).toBe(...)` обновить на новую миграцию.

**Изоляция** (`clv-evaluation-only.test.ts` 161-189): `walk` по `packages|apps|workers` / `src|app|lib|components`, пропуск `generated`; функция-детектор тестируется на синтетической карте файлов (красный случай). Регулярка регистрозависимая с границами. Удаление комментариев: `stripComments` из `scanner-guards.test.ts:18`.

**Копирайт** (`responsible-copy.test.ts` 23-52): `ruPattern`, категории `PROHIBITED_RU`, `APPROVED_RU`, `scannerSurfaceSources()`. Для журнала отдельные `journalSurfaceSources()` (два каталога + строки `MODEL_CARD.journal`) и новая категория денежных операций, применяемая только к этой поверхности; `it.each` с положительными и отрицательными примерами.

**Шлюз** (`unit/operator-gateway.test.ts` 14-34): добавить пути в `it.each` защищённых и похожие пути в публичные.

## Shared Patterns

| Паттерн | Источник | Применять к |
|---|---|---|
| Fail-closed 404 для оператора | `operator.guard.ts` 109-114; прокси строки 42-44 | контроллер, прокси |
| `Cache-Control` private no-store | `PRIVATE_NO_STORE` (`eligibility.controller.ts`); `privateHeaders` в прокси | все ответы журнала |
| Типизированные ошибки `{ code }` | `Object.assign(new Error(code), { code })`; Nest `new XException({ code })` | домен, репозиторий, сервис |
| Серверное время через инъекцию `clock` | `closing-odds-repository.ts:95` | репозиторий и сервис журнала |
| Append-only + `supersedes*Id @unique` + триггер | миграция value settlements | `PaperTrade` |
| Деньги строками, `Decimal.clone` | `financial.ts:71-74` | домен |
| ESM-суффикс `.js`, `import type` в web | `scanner-types.ts:1` | все новые файлы |
| Русский текст и комментарии в пользовательских компонентах, без сырых кодов | `AGENTS.md`, `scanner-labels.ts` | web |

## No Analog Found

| Файл / часть | Role | Data Flow | Причина |
|---|---|---|---|
| `packages/domain/src/journal/kelly.ts` (бисекция) | utility | transform | Оптимизации Келли в коде нет: RESEARCH Pattern 3 |

Частично без аналога: SVG-кривые в `journal-charts.tsx` (графиков в `apps/web` по этой выборке не использовать как образец; геометрия задана в UI-SPEC, Section B) и `isSameOriginMutation` (RESEARCH Pattern 5).

## Metadata

**Analog search scope:** `apps/api/src`, `apps/web/{app,components,src}`, `packages/domain/src`, `packages/database`, `infra/operator-gateway`, `tests`
**Pattern extraction date:** 2026-11-28
