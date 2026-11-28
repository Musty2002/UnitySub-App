# Migration roadmap

- [x] Import the supplied UNITYSUB customer app and its image assets at `/`.
- [x] Restore Firebase Auth, Firestore configuration/rules, and phone/password callable source for the selected project.
- [x] Restore the UNITYSUB admin pages and preserve their verified-admin/data access boundaries.
- [x] Add app-specific page metadata and keep TanStack versions pinned to this project.
- [x] Run focused tests and verify the customer app, admin pages, and Firebase proxy in the preview.
- [x] Record all remaining Firebase deployment, test-account, and data-export blockers in the migration ledger and handoff.
- [ ] Import existing Firestore profiles/preferences and Firebase users (no export attached; awaiting sanitized CSV/JSON or “Skip for now”).
- [ ] Verify live sign-in, Firestore access, admin access, and the optional phone-password function (requires an authorized Firebase test account and project-owner deployment).