# Performance measurements

Measured with `npm run build && npm run perf:ui`: headless Chrome, CPU slowed 4x, 390x844 viewport, synthetic data with
40 members, 600 expenses (each shared by all 40) and one full day of programme. Median of 5 runs. No real phone was
available, so these are throttled-desktop figures and not device measurements.

| Screen or action | Before tuning | 2026-12-24 | 2026-12-25 (redesign) |
| --- | --- | --- | --- |
| Home | 360 ms | 357 ms | 445 ms |
| Members | 128 ms | 70 ms | 265 ms |
| Expenses list | 1448 ms | 453 ms | 386 ms |
| Balances | 463 ms | 328 ms | 487 ms |
| Member statement (600 lines) | 1418 ms | 1014 ms | 586 ms |
| Programme | 60 ms | 58 ms | 57 ms |
| Places / Backup | 21-22 ms | 22 ms | 21-26 ms |
| Move an activity down | 80 ms | 77 ms | 84 ms |

## What was changed because of the numbers

- Date formatters are built once per language and reused.
- Rows of long lists (more than 50) are not laid out until scrolled near (`content-visibility: auto`). Short lists are
  left alone, so their text stays in the page for tests and assistive tools.

## Left as it is

- Members, Home and Balances are slower than before the redesign because they now show each member's balance and, on
  Balances, suggested settlements. All stay under half a second at this size, which is several times a normal trip.

## Loading

Screens are loaded on demand. Home still loads the services it summarises (55 script files after a reload);
the expense, programme, places and backup screens are fetched when first opened. All files are precached, so this
does not affect offline use.
