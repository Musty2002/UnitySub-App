# Migration roadmap

- [x] Import the supplied UNITYSUB customer app and its image assets at `/`.
- [x] Restore Firebase Auth, Firestore configuration/rules, and phone/password callable source for the selected project.
- [x] Restore the UNITYSUB admin pages and preserve their verified-admin/data access boundaries.
- [x] Add app-specific page metadata and keep TanStack versions pinned to this project.
- [x] Run focused tests and verify the customer app, admin pages, and Firebase proxy in the preview.
- [x] Record all remaining Firebase deployment, test-account, and data-export blockers in the migration ledger and handoff.
- [x] Implement automatic Paga signup account provisioning and requested PalmPay creation with server-owned account records (requires Firebase deployment and StroWallet approval to run live).
- [x] Reconnect SMEPlug in the new workspace; verify the app can load 166 live wallet-delivery data plans.
- [x] Replace demo data plans and implement authenticated wallet-funded purchase, PIN verification, durable order accounting, and pending/refund handling (paid delivery awaits Firebase activation).
- [x] Replace the Add Money fallback timer with event-driven account details and connect the balance and history screens to Firebase wallet records; verify phone/desktop presentation without making paid requests.
- [ ] Deploy Firebase Functions/rules and verify signed-in signup and data delivery (blocked by missing Firebase deployment authorization and an authorized customer session).
- [ ] Enable automatic deposit credits (blocked until StroWallet supplies independently verifiable session, destination account, and settled amount details; session-only acknowledgements deliberately do not credit wallets).
- [ ] Import existing Firestore profiles/preferences and Firebase users (no export attached; awaiting sanitized CSV/JSON or “Skip for now”).
- [ ] Verify live sign-in, Firestore access, admin access, and the optional phone-password function (requires an authorized Firebase test account and project-owner deployment).