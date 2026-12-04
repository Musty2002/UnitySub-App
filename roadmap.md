# Roadmap

- [x] Run wallet, bank account, PIN and data purchase directly against Firestore from the app server (no Cloud Functions deploy needed).
- [x] Admin Data Pricing: fetch SMEPlug plans, set selling price, activate/deactivate.
- [x] Admin Users: details, wallet balance, transactions, manual credit/debit, block/unblock.
- [x] Admin Transactions, Wallets, Profit & Reports and Top Resellers from live records.
- [x] Customer data screen: network → full list of active plans (no Hot/Daily tabs), contact picker.
- [x] Tests for pricing, manual funding and profit rules; browser check of the data screen and admin gate.
- [ ] Admin activates the first plans in Data Pricing (customers see none until then).
- [ ] Later: admin Notifications, Promo Banners and Referrals (need matching customer-side features).
- [x] Admin "Confirm bank transfer": credit a deposit after StroWallet confirms its session ID and amount.
- [ ] Credit the owner's ₦100 test deposit (waits on the session ID from the bank receipt, or a manual admin credit).
- [ ] Automatic deposit credits: publish the app, then set the deposit alert URL from Admin → Settings in StroWallet (preview is closed to StroWallet).
- [ ] StroWallet KYB approval for live Paga/Sterling account issuance (provider-side).
- [ ] Native Android/iOS app wrapper (not available in this project; contact picker uses the Capacitor Contacts plugin when the site runs inside one).
- [x] ID services switched to IDFixer: NIN/BVN slips, NIN by phone, BVN retrieval, CAC retrieval, live API prices, admin request list with refunds.
- [x] CAC registration form (Business Name, Company, NGO) with documents; admin CAC Applications page to review, decide and refund.
- [x] IDFixer API key added and live API prices synced.
- [ ] Owner sets selling prices and activates services in Admin → ID Services (customers see "Not available yet" until then).
- [ ] One real paid NIN or BVN slip to confirm the official PDF displays (needs a funded IDFixer wallet).
