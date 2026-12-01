# Migration roadmap

- [x] Import the supplied UNITYSUB customer app and its image assets at `/`.
- [x] Restore Firebase Auth, Firestore configuration/rules, and phone/password callable source for the selected project.
- [x] Restore the UNITYSUB admin pages and preserve their verified-admin/data access boundaries.
- [x] Add app-specific page metadata and keep TanStack versions pinned to this project.
- [x] Run focused tests and verify the customer app, admin pages, and Firebase proxy in the preview.
- [x] Record all remaining Firebase deployment, test-account, and data-export blockers in the migration ledger and handoff.
- [ ] Automatically provision and securely save a Paga account after signup; create PalmPay on request, and credit deposits through a verified StroWallet webhook.
- [ ] Reconnect SMEPlug in the new workspace so live data plans and purchases work again.
- [ ] Replace demo data plans with current SMEPlug plans and add authenticated wallet-funded purchases with safe pending/refund handling.
- [ ] Replace the Add Money fallback timer with event-driven account details and show the actual Firebase wallet balance.
- [ ] Deploy the Firebase Functions and rules updates and verify account creation, deposit crediting, and data purchase against the selected project.
- [ ] Import existing Firestore profiles/preferences and Firebase users (no export attached; awaiting sanitized CSV/JSON or “Skip for now”).
- [ ] Verify live sign-in, Firestore access, admin access, and the optional phone-password function (requires an authorized Firebase test account and project-owner deployment).