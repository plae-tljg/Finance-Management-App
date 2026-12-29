# Finance Manager · 1.5.0 integration review

Baseline: `96f0f20`. The test cases use synthetic records and disposable databases.

## Accounting decisions

- Payment method, funding account and category are independent. Unknown funding counts in aggregate cash flow and is excluded from account reconciliation. Historical account assignments and timestamps are retained.
- A transfer uses one row. For a ¥500 withdrawal with a ¥2 fee, the bank moves by −¥502 and cash by +¥500. Spending increases by ¥2. The previous running balance field is retained for compatibility only.
- Confirmed monthly measurements are independent of transaction edits. A previous closing figure can suggest an opening balance. Blank stays unconfirmed; zero can be confirmed. Existing recorded values, including zero, migrate as confirmed.
- Existing budgets keep the amount at upgrade as their original baseline. Subsequent revisions are captured by SQLite for both clients. Default amounts affect future creation.

## Upgrade behavior

Install over the existing Android app with the same application ID and signer. Uninstalling or clearing storage deletes the ledger and local recovery copies. On first launch, the native app inspects `schema_version` before creating tables. A missing version on an existing ledger is treated as the first release. A newer incompatible schema is refused.

An existing old ledger gets a verified `VACUUM INTO` snapshot before any schema changes, even with daily backups disabled. Insufficient space or an invalid snapshot blocks the upgrade. v6 schema changes and the version stamp commit together. The migration also handles the original `bank_balances` table, unnamed transactions and older spreadsheet goals. Where the original transaction had no funding field, the account stays unknown. If a legacy bank statement cannot be mapped unambiguously, a separate bank account keeps its measurements distinct.

The next launch skips the upgrade. Web Mode opens the same initialized file and checks the version. Daily backups are opt-in and rotate independently of recovery copies. SQLite backups exclude local preferences, notes, pending drafts, chats and keys. Older backups containing populated, discontinued tag or recurring-transaction tables are refused on restore to prevent silent loss.

Startup and backup verification also check the actual transaction columns and history tables. A ledger with both v5 and v6 markers, the exact 11 legacy transaction fields, all core tables and neither history table is treated as v5. Its original file is snapshotted before rebuilding. The migration compares the projected historical fields against the new table before replacing the old table, then checks the v6 structure before commit. An ambiguous mismatch stops startup. The cause of the incorrect version marker remains unknown.

## Verification and limits

- 152 tests passed across 24 suites. Coverage includes repeated startup and recovery from unversioned and v2–v5 fixtures, the mislabeled v5 ledger, WAL snapshots, failed migration rollback, incompatible databases, confirmation flags, duplicate prevention, import undo, budget history, native transaction isolation, bank defaults, terminal confirmation and companion gestures.
- Android 1.5.0 (version code 8) built successfully. The package name and debug signing certificate matched the prior local 1.4.0 APK. The 80 bundled Web Mode files matched the export. Native and web TypeScript checks and error-level ESLint passed.
- An in-place update on Android 14 produced a new recovery copy and repaired a legacy ledger carrying both version markers. Read-only checks showed 17 transaction columns, 10 triggers, unchanged transaction and monthly balance row counts and `quick_check = ok`. A second cold start succeeded. No test entries were saved to the live ledger.
- Device checks covered the weekly chart labels, right-aligned amounts, Sunday-first date picker, account and payment grids, navigation, SQL schema inspection and the four-GIF dance. Screenshots containing financial data in the [guide](USER_GUIDE.md) use a synthetic Web Mode fixture.
- The synthetic browser fixture exercised transfer entry, filtering, the waitress companion, Chinese bubbles, local secretary, inbox and review. The companion uses a local SVG drawing. The reference widget's [asset terms](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/blob/main/PROVENANCE.md) limit redistribution; its artwork and audio are excluded. Provider protocol tests use simulated responses.
- Before distribution, use a disposable device ledger to compare a rename and a cleared note between phone and browser. Test connection expiry, the Android document picker, SecureStore migration and restore. Check live provider capabilities and cost with non-sensitive samples.
- HTTP is unencrypted. Limit LAN access to trusted clients, close the server after use and refresh before editing across clients. Avoid concurrent edits of the same record.
