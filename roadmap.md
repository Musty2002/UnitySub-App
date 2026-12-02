# Roadmap

- [x] Run wallet, bank account, PIN and data purchase directly against Firestore from the app server (no Cloud Functions deploy needed).
- [x] Admin Data Pricing: fetch SMEPlug plans, set selling price, activate/deactivate.
- [x] Admin Users: details, wallet balance, transactions, manual credit/debit, block/unblock.
- [x] Admin Transactions, Wallets, Profit & Reports and Top Resellers from live records.
- [x] Customer data screen: network → full list of active plans (no Hot/Daily tabs), contact picker.
- [x] Tests for pricing, manual funding and profit rules; browser check of the data screen and admin gate.
- [ ] Admin activates the first plans in Data Pricing (customers see none until then).
- [ ] Later: admin Notifications, Promo Banners and Referrals (need matching customer-side features).
- [ ] Automatic deposit credits (blocked until StroWallet gives verifiable account + amount confirmation; use admin manual funding meanwhile).
- [ ] StroWallet KYB approval for live Paga/Sterling account issuance (provider-side).
- [ ] Native Android/iOS app wrapper (not available in this project; contact picker uses the Capacitor Contacts plugin when the site runs inside one).
