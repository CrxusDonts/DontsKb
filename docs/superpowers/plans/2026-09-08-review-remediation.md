# Review remediation and maintainability audit

Baseline: main c80a2820. User authorized fixing three confirmed defects and requested a structural review to keep technical debt low.

- Root: centralize document departure protection for non-durable drafts, keep safe offline navigation, cover page switch/create/router/logout and browser regression.
- Independent implementer: preserve surrounding text when inserting a divider; cover positions and undo, avoid a command-specific ad hoc node replacement.
- Independent implementer: share database-backed asset integrity checks across local and S3 backup/restore; fail before reporting success for missing/corrupt assets.
- Independent reviewer: assess module responsibilities, duplicated rules, dependency boundaries, state ownership and testability; distinguish actionable debt from justified complexity. No large unsolicited rewrite.
- Integrate, review changes, run focused failure-path tests and appropriate fresh check/build/browser verification. Preserve the prior uncommitted review report.

Constraints: no daily DB/reset/deployment; no new dependencies. Keep business changes limited to confirmed fixes and abstractions directly eliminating their duplicated rules. Structural findings are delivered as prioritized recommendations unless small and required by fixes.
