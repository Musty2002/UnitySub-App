<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project-specific decisions

- Keep the supplied customer app as standalone public HTML at `/` and administration in separate TanStack routes so the imported customer interface stays intact.
- Wallets, bank accounts, payment PINs, data purchases and admin actions run in app server code (`src/lib/*.server.ts`) against Firestore REST with the `FIREBASE_SERVICE_ACCOUNT` secret so no Cloud Functions deploy is needed and clients can never write balances.
- Customer HTML calls `/api/*` routes with a Firebase ID token; React admin pages call server functions through the `firebaseAdmin` middleware in `src/lib/admin.functions.ts`, so every privileged call verifies the token server-side.
- Customers only see SMEPlug plans an admin saved as active in `dataPlans`, priced at `appPriceMinor`; orders store `costMinor` so profit reports stay correct after price changes.
- Money is stored as integer kobo (`*Minor`) to avoid rounding errors.
- Keep SMEPlug credentials in the workspace connector (gateway) so they never reach the browser or Firebase.
- Strip SMEPlug's price text from plan names (`cleanPlanName`) and derive admin categories from name tags (`planCategory`) because SMEPlug sends no category field and the price in names leaks API cost.
- A StroWallet account request left "pending" for over 2 minutes is re-checked against StroWallet's account list (`get-vaccounts`, matched by verified email or email+phone) before creating again, so a timed-out request never locks a customer out or creates duplicates.
- Show the account name StroWallet returns, never the profile name, on the Add Money card.
- Customer receipts are built from the server transaction record (`showUnitySubReceipt` in `public/unitysub-payments.js`); services with no provider yet show a "not connected" notice instead of a demo receipt.
- Add Money offers Paga and Sterling Bank (`STROWALLET_BANK_LABELS`); PalmPay was dropped because StroWallet returns an empty answer and issues no PalmPay accounts.
- The sign-up PIN is the payment PIN: it is saved server-side at sign-up, on PIN unlock, or on first purchase when no server PIN exists, and is never overwritten, so customers never "activate" a PIN.
- Airtime is bought through SMEPlug `/airtime/purchase` at face value from the wallet (whole naira, ₦50–₦50,000) using the same reserve→vend→settle ledger as data.
- StroWallet deposit alerts are credited only when the webhook URL carries `STROWALLET_WEBHOOK_TOKEN` and StroWallet's `verifysessionid` confirms the session + amount sent, because StroWallet signs nothing and its verification does not bind the account; `depositSessions/{sessionId}` makes each transfer creditable once, by webhook or admin.
- Deposits credit the amount after StroWallet's fee (`depositCreditMinor`), per the owner's choice.
- Missed alerts are credited from admin Users → "Confirm bank transfer" (session ID + amount re-verified with StroWallet), never by trusting customer-entered references.
- Identity services run through IDFixer (`src/lib/idfixer.server.ts`, `IDFIXER_API_KEY`, https://idfixer.com.ng/docs) with the reserve→call→settle wallet ledger; only an answer IDFixer says was not charged is refunded, and a timeout or unreadable answer is held as `review` for the admin, because IDFixer may have charged and delivered.
- Identity prices live in `verificationServices/{id}`: `apiCostMinor` is synced from IDFixer's `/services` price list (admin-entered for CAC registration), `appPriceMinor` and `active` are set by the admin.
- Requests are stored in `users/{uid}/verifications/{reference}` with the slip PDF split into `parts/pdf{n}` and details in `parts/content`, because Firestore documents are capped at 1 MiB; the list record stays light and re-printing never charges again.
- CAC registration is not sent to IDFixer: the form, fee and three photos are saved together in `users/{uid}/cacApplications/{reference}` (+ `documents/{key}`) for the admin to review, per the owner's choice; photos are compressed in the browser to fit Firestore since the project has no file storage.
- NIN/BVN (`idservicesPage`) and CAC (`cacPage`) share one form moved by `placeForm`; slips are download-only; `unitysub-page-back-v1` injects back buttons so new pages get one.
