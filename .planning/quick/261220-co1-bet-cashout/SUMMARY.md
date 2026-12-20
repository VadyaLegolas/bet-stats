# 261220-co1: cash out в «Моих ставках» — сделано, не закоммичено

- `BetStatus.CASHOUT`, миграции `20261220_bet_cashout_enum` и `20261220_bet_cashout_payout_check`; клиент Prisma перегенерирован.
- Домен, UI `/internal/bets`, CSV, FAQ, README.
- Проверено: unit 2179, web 640, integration `bets-api` + `migration-empty` 13, typecheck, lint, build.
- Браузер на временной копии базы: запись, изменение, отмена, фильтр, CSV, 375 px; контрольная сумма `Bet` после миграций не изменилась.
- Основная база не мигрирована: миграции применит следующий запуск `scripts/app-lifecycle.ps1`.
