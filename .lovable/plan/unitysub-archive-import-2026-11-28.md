# UNITYSUB archive import

## User-facing changes
- Replace the placeholder at `/` with the supplied full-screen UNITYSUB customer app and its branded assets.
- Restore the Firebase-backed sign-in/profile integration, Firebase phone/password callable source, Firestore rules, and the existing admin screens.
- Keep Firebase project `gen-lang-client-0044102200`; preserve the source UI and its verified-admin boundaries.

## Technical details
- Keep this project's pinned TanStack packages and file-based route structure; do not copy generated route files or dependency lockfiles from the archive.
- Preserve the source Firestore schema/rules and the narrow Firebase auth proxy, adapting the proxy to the target server route if necessary.
- Add unique metadata for every content route. Run existing security/profile/auth tests and inspect customer and admin pages in the preview.
- The archive contains no user or Firestore-record export. Do not invent records; keep live account, data-import, and Firebase deployment verification pending until the owner supplies the needed export/access.