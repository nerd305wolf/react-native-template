# Decisions

## 1. Root causes found

Search requests had no cancellation or latest-request guard, so a slow earlier query could overwrite a newer result. Resume handling subscribed to the alert feed and AppState repeatedly without retaining cleanup functions, and refresh used the empty initial query rather than current state. Bookmark handlers independently read storage before writing, so rapid taps raced. The provider's one-second clock and all queue state lived in one context, causing every row to render on every tick or bookmark. FlashList cells kept expansion and note drafts in recycled component-local state. Regression tests exercise ordered searches, filter persistence, incident-keyed notes, rapid saves, and acknowledgements.

## 2. State architecture and render isolation

I replaced the broad context value with a Zustand store and selector subscriptions. The screen subscribes only to its displayed queue fields, and each memoized row subscribes to its own bookmark state and actions. The clock updates only the screen's time display. Expansion and note drafts live in the store keyed by incident ID, so a recycled cell cannot carry one incident's state into another.

## 3. Async safety and optimistic updates

Searches abort the prior request and check a monotonically increasing request sequence before committing results. Resume refresh reads the current query and current filters stay in store state. Bookmark changes update the store synchronously and serialize storage writes. Acknowledge applies an immediate row status update, blocks duplicate requests for that ID, and rolls back only that ID on failure while showing a visible error banner.

## 4. AI usage note

An assistant helped map the reported symptoms to shared context subscriptions, request ordering, and FlashList cell reuse, and drafted the initial regression cases. I reviewed the interactions against the actual store lifecycle, corrected the test setup to reset module-level state between mounts, and kept the smoke test unchanged.
