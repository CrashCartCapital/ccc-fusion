# Native custody fixture clock rescue

Canonical Pueue1395 finished on clean97f with51 groups,1,408 passed/2 failed/0 skipped, network0 and PostgreSQL stopError null. Both failures were the fixture's October19 expiry being evaluated against the real clock. Full failing evidence is retained beside this note. Production expiry correctly refused.

Quarantine checkpoint `fd1b5cdad` paired the file exclusion and ledger entry. Rescue freezes only Date to October16 inside each test and restores real timers afterward. The original positive, changed-identity/bytes and provider-drift assertions remain. An explicit advance past expiry now also asserts the exact production EXPIRED refusal. No real receipt window, production module, call cap, timeout or closed test name changes.

GREEN: all4 owning files /20 tests pass, zero skips. Engine typecheck Pueue1399 passes. Quarantine ledger/exclusion are removed together; canonical inventory remains51 groups/1,410 names and cannot pass by skipping this file. Original source97f runtime is preserved and its owned PG79017/56926 is stopped with data/evidence retained. Reinstall/requalify the new exact candidate in a fresh root before issuing any live authority draft.
