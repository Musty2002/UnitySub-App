# Firebase project configuration

The imported app targets Firebase project `gen-lang-client-0044102200` and its configured Firestore database.

The supplied customer sign-in currently uses Firebase email/password authentication. The phone/password callable function source is preserved under `firebase/functions`, but the current customer sign-in screen does not call it.

From a Firebase-authorized environment, publish the Firestore rules with `firebase deploy --only firestore:rules` and deploy the callable function with `firebase deploy --only functions:signInWithPhoneAndPassword`. The published app domain must be authorized in Firebase Authentication. Do not add service-account private keys to this repository.
