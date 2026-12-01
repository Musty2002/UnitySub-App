# Firebase project configuration

The imported app targets Firebase project `gen-lang-client-0044102200` and its configured Firestore database.

The supplied customer sign-in currently uses Firebase email/password authentication. The phone/password callable function source is preserved under `firebase/functions`, but the current customer sign-in screen does not call it.

From a Firebase-authorized environment, publish the Firestore rules with `firebase deploy --only firestore:rules` and deploy the callable function with `firebase deploy --only functions:signInWithPhoneAndPassword`. The published app domain must be authorized in Firebase Authentication. Do not add service-account private keys to this repository.

## Wallet and data services

`payments.js` adds `provisionSignupAccount`, `ensureVirtualAccount`, `setupUnitySubPaymentPin`, `purchaseUnitySubData`, `refreshUnitySubDataOrder`, and `strowalletDeposit`. All Firestore operations explicitly target the app's named database. Bank accounts, NGN balances in integer kobo, transactions, and hashed payment PINs are stored separately from the unchanged profile schema.

Before deployment:
1. Install the dependencies inside `firebase/functions` with `bun install`.
2. In that directory, configure the non-secret `UNITYSUB_APP_ORIGIN` in `.env.gen-lang-client-0044102200` to the app's published HTTPS origin (no trailing slash). The selected service account must exist and be able to mint its own Google ID token. The callable functions use its signed identity to reach `/api/public/smeplug-service`; SMEPlug credentials remain solely in the Lovable connector, never in Firebase or the browser.
3. Run `firebase deploy --project gen-lang-client-0044102200 --only firestore:rules,functions` from an authorized Firebase environment. Deployment has not been performed from this sandbox because no Firebase deployment credentials are available.
4. StroWallet KYB must be approved. Account provisioning sets the callback to `https://us-central1-gen-lang-client-0044102200.cloudfunctions.net/strowalletDeposit`.

Important: the published StroWallet session verification example only returns a status acknowledgement, not a bank-account binding. Automatic wallet credits therefore fail closed until StroWallet provides independently verifiable session/account/amount details. A valid session alone is never enough to credit a caller-selected account. No real deposit has been tested.

Data purchases recheck the current provider price, atomically debit the customer's wallet once per reference, verify the hashed payment PIN, and refund only a confirmed failed order. Unknown delivery remains pending and is reconciled via the authenticated SMEPlug transaction endpoint; it is never re-sent automatically. Only fixed-price WALLET delivery plans are offered. The provider catalog is live, but the purchase callables require the Firebase deployment above.
