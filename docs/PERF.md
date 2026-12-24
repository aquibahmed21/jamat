# Performance measurements

Measured with `npm run build && npm run perf:ui`: headless Chrome, CPU slowed 4x, 390x844 viewport, synthetic data with
40 members, 600 expenses (each shared by all 40) and one full day of programme. Median of 5 runs. No real phone was
available, so these are throttled-desktop figures and not device measurements.

| Screen or action | Before tuning | 2026-12-24 |
| --- | --- | --- |
| Home | 360 ms | 357 ms |
| Members | 128 ms | 70 ms |
| Expenses list | 1448 ms | 453 ms |
| Balances | 463 ms | 328 ms |
| Member statement (600 lines) | 1418 ms | 1014 ms |
| Programme | 60 ms | 58 ms |
| Places / Backup | 21-22 ms | 22 ms |
| Move an activity down | 80 ms | 77 ms |

## What was changed because of the numbers

- Date formatters are built once per language and reused.
- Off-screen cards are not laid out until scrolled near (`content-visibility: auto`).

## Left as it is

- The member statement takes about 1 s at this size. It is one table, so off-screen rows cannot be skipped the same
  way. 600 expenses is several times the volume of a normal trip, so paging it was not added.

## Loading

Screens are loaded on demand. Home still loads the services it summarises (52 of 67 script files after a reload);
the expense, programme, places and backup screens are fetched when first opened. All files are precached, so this
does not affect offline use.
