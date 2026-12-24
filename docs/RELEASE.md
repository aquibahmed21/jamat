# Release checklist

## Automated (run all, all must pass)

1. `npm ci`
2. `npm run check`
3. `npm run smoke:ui`
4. `npm run audit:ui`
5. Push to `main`, wait for the Actions run to go green, then `npm run verify:live`.

The browser jobs in CI are advisory (`continue-on-error`) until they have stayed green for several runs, so read their
result instead of relying on the green tick.

## Before upgrading a device that already holds data

This release moves the local database to schema 4. **Download a backup on the device first**, then open the new version
and check members, balances and the programme against what you had.

## Manual (automation cannot do these)

| Check | Who | Date | Result |
| --- | --- | --- | --- |
| Upgrade a device holding data from the previous version; balances unchanged | | | |
| Install on Android, use in airplane mode | | | |
| Install on iPhone/iPad (Add to Home Screen), use in airplane mode | | | |
| Touch drag-and-drop in the programme | | | |
| Blur and scrolling smooth on an ordinary Android phone and in iOS Safari | | | |
| Screen reader pass in English, Roman English and Urdu (TalkBack, VoiceOver or NVDA) | | | |
| Native reader review of the Urdu text | | | |
| Native reader review of the Roman English text | | | |
| Restore a backup on a second real device | | | |
