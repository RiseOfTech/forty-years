# Spec Delta

## MODIFIED Requirements

### Requirement: Набор событий v1
Набор событий MUST зависеть от режима семьи страны. В обоих режимах есть принудительные `regimeChange`, `debtCrisis`, `crisis`, `layoff` и случайные `pyramid`, `scam`, `hype`, `lottery`, `car`, `gadget`, `illness`, `repair`, `bonus`, `inheritance`, `friendLoan`, `parents`, `relocation`, `rentHike`, `subsidy`, `taxRefund`, `pensionTalk`. Только в режиме `v1` есть случайные `wedding` и `kid` (всего 23 события, как в v1). Только в режиме `full` есть семейные `birth`, `meet`, `kidTalk`, `kinder`, `uni`, `prenup`, `divorce`, `custody`. Разовые (`once`): `pyramid`, `scam`, `inheritance`, `wedding`, `subsidy`, `pensionTalk`.

#### Scenario: Свадьба один раз
- **WHEN** в стране «Обычная» свадьба уже была
- **THEN** событие `wedding` больше не выпадает

#### Scenario: Смена режима не случайна
- **WHEN** выбирается случайное событие года
- **THEN** `regimeChange` в пул случайных не попадает

#### Scenario: Свадьба v1 вне Обычной
- **WHEN** выбирается случайное событие года в Хронической стране
- **THEN** `wedding` и `kid` в пул не попадают, а встреча партнёра приходит только как семейное событие

#### Scenario: Семейные события вне полной семьи
- **WHEN** выбирается случайное событие года в стране «Обычная»
- **THEN** `birth`, `meet`, `kidTalk`, `kinder`, `uni`, `prenup`, `divorce` и `custody` в пул не попадают и на места 5–6 не ставятся

#### Scenario: Развод не случайное событие
- **WHEN** выбирается случайное событие года в Стабильной стране
- **THEN** `divorce`, `custody` и `prenup` в пул случайных не попадают

## ADDED Requirements

### Requirement: Наследство в браке
В режиме семьи `full`, если наследство пришло, пока есть партнёр, сумма, оставленная себе (всё или две трети), MUST добавляться к личной доле игрока в ценах старта (см. `marriage`). Тексты и суммы события MUST NOT меняться.

#### Scenario: Наследство одинокого игрока
- **WHEN** наследство приходит игроку без партнёра
- **THEN** личной доли нет, деньги просто поступают на счёт, а при будущей свадьбе входят в слепок как часть капитала
