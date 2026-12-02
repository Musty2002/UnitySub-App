import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  doc,
  getApps,
  getAuth,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeApp,
  initializeAuth,
  initializeFirestore,
  inMemoryPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "/unitysub-firebase-sdk.js?v=auth-refresh-12";
import {
  createProfileRecord,
  isPhoneAliasEmail,
  normalizePhoneNumber,
  PREFERENCE_STORAGE_FIELDS,
  PROFILE_STORAGE_ENTRIES,
} from "/unitysub-firebase-profile.js?v=wallet-flow-3";

// Synchronized with /firebase-applet-config.json (project: gen-lang-client-0044102200)
const firebaseConfig = {
  apiKey: "AIzaSyAs8lnUinxu7Yp0-nRwQmGLuYKnbl-UZlo",
  authDomain: "gen-lang-client-0044102200.firebaseapp.com",
  projectId: "gen-lang-client-0044102200",
  storageBucket: "gen-lang-client-0044102200.firebasestorage.app",
  messagingSenderId: "363432159101",
  appId: "1:363432159101:web:fe6fe21a9c58627d6d8e14",
  firestoreDatabaseId: "ai-studio-unitysub-c568ff52-8f9c-471f-b919-6b50d674db4b",
};

const firebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
let auth;
try {
  // Avoid indexedDBLocalPersistence which can silently hang in nested iframes.
  auth = initializeAuth(firebaseApp, {
    persistence: [browserLocalPersistence, inMemoryPersistence],
  });
} catch {
  auth = getAuth(firebaseApp);
}

// Guard Firebase Auth's optional heartbeat header (which reads IndexedDB) with a 300ms timeout
// so a stalled IndexedDB inside a nested iframe never blocks signup/login until the 30s NetworkTimeout.
if (typeof auth._getAdditionalHeaders === "function") {
  const rawGetAdditionalHeaders = auth._getAdditionalHeaders.bind(auth);
  auth._getAdditionalHeaders = async function safeGetAdditionalHeaders() {
    let timer;
    const fallbackHeaders = {
      "X-Client-Version": auth.clientVersion || "Chrome/JsCore/13.4.0/FirebaseCore-web",
      ...(firebaseConfig.appId ? { "X-Firebase-gmpid": firebaseConfig.appId } : {}),
    };
    try {
      return await Promise.race([
        rawGetAdditionalHeaders().catch(() => fallbackHeaders),
        new Promise((resolve) => {
          timer = window.setTimeout(() => resolve(fallbackHeaders), 300);
        }),
      ]);
    } finally {
      window.clearTimeout(timer);
    }
  };
}

let db;
try {
  const firestoreSettings = {
    experimentalAutoDetectLongPolling: true,
    useFetchStreams: false,
  };
  db =
    firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== "(default)"
      ? initializeFirestore(firebaseApp, firestoreSettings, firebaseConfig.firestoreDatabaseId)
      : initializeFirestore(firebaseApp, firestoreSettings);
} catch {
  db =
    firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== "(default)"
      ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
      : getFirestore(firebaseApp);
}

const authPersistenceReady = Promise.race([
  setPersistence(auth, browserLocalPersistence)
    .catch(() => setPersistence(auth, inMemoryPersistence))
    .catch(() => undefined),
  new Promise((resolve) => window.setTimeout(resolve, 1500)),
]);

const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
});

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: (auth.currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL,
      })),
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

void testConnection();

const memoryStore = new Map();
let appStorage = null;
let RAW_GET = null;
let RAW_SET = null;
let RAW_REMOVE = null;

try {
  appStorage = window.localStorage;
  RAW_GET = Storage.prototype.getItem;
  RAW_SET = Storage.prototype.setItem;
  RAW_REMOVE = Storage.prototype.removeItem;
  RAW_GET.call(appStorage, "__unitysub_probe__");
} catch {
  appStorage = null;
}

const ACTIVE_UID_KEY = "unitysub-active-user-id";
const PENDING_PROFILE_KEY = "unitysub-profile-sync-pending";
const PIN_HASH_KEY = "unitysub-device-pin-hash";
const LEGACY_ACCOUNT_KEY = "unitysub_local_demo_account";
const LEGACY_REMEMBER_KEY = "unitysub_device_login_enabled";

let activeUid = null;
try {
  activeUid = appStorage ? RAW_GET.call(appStorage, ACTIVE_UID_KEY) : null;
} catch {
  activeUid = null;
}

let initialAuthState = true;
let pendingSignup = false;
let suppressPreferenceSync = false;
let preferenceTimer;
let pendingPreferences = {};

function isUnitySubStorageKey(key) {
  return (
    typeof key === "string" &&
    (key.startsWith("unitysub-") || key.startsWith("unitysub_")) &&
    key !== ACTIVE_UID_KEY
  );
}

function resolvedStorageKey(storage, key) {
  if (storage !== appStorage || !activeUid || !isUnitySubStorageKey(key)) return key;
  return `unitysub-user:${activeUid}:${key}`;
}

function safeStorageGet(key) {
  const scopedKey =
    activeUid && isUnitySubStorageKey(key) ? `unitysub-user:${activeUid}:${key}` : key;
  if (appStorage && RAW_GET) {
    try {
      return RAW_GET.call(appStorage, scopedKey);
    } catch {
      // Fall back to in-memory store when storage is restricted in iframe/private mode.
    }
  }
  return memoryStore.has(scopedKey) ? memoryStore.get(scopedKey) : null;
}

function safeStorageSet(key, value) {
  const strValue = String(value);
  const scopedKey =
    activeUid && isUnitySubStorageKey(key) ? `unitysub-user:${activeUid}:${key}` : key;
  memoryStore.set(scopedKey, strValue);
  if (appStorage && RAW_SET) {
    try {
      RAW_SET.call(appStorage, scopedKey, strValue);
    } catch {
      // In-memory store retains state when browser storage is blocked.
    }
  }
}

function safeStorageRemove(key) {
  const scopedKey =
    activeUid && isUnitySubStorageKey(key) ? `unitysub-user:${activeUid}:${key}` : key;
  memoryStore.delete(scopedKey);
  if (appStorage && RAW_REMOVE) {
    try {
      RAW_REMOVE.call(appStorage, scopedKey);
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }
}

if (appStorage && RAW_GET && RAW_SET && RAW_REMOVE) {
  try {
    RAW_REMOVE.call(appStorage, LEGACY_ACCOUNT_KEY);
    RAW_REMOVE.call(appStorage, LEGACY_REMEMBER_KEY);
    Storage.prototype.getItem = function (key) {
      return RAW_GET.call(this, resolvedStorageKey(this, key));
    };
    Storage.prototype.setItem = function (key, value) {
      const result = RAW_SET.call(this, resolvedStorageKey(this, key), value);
      const field = PREFERENCE_STORAGE_FIELDS[key];
      if (this === appStorage && activeUid && field && !suppressPreferenceSync) {
        pendingPreferences[field] = String(value);
        schedulePreferenceSync();
      }
      return result;
    };
    Storage.prototype.removeItem = function (key) {
      return RAW_REMOVE.call(this, resolvedStorageKey(this, key));
    };
  } catch {
    // Authentication still works without Storage.prototype overrides.
  }
}

function setActiveUser(uid) {
  activeUid = uid;
  if (!appStorage || !RAW_SET || !RAW_REMOVE) return;
  try {
    if (uid) RAW_SET.call(appStorage, ACTIVE_UID_KEY, uid);
    else RAW_REMOVE.call(appStorage, ACTIVE_UID_KEY);
  } catch {
    // Authentication still works if browser storage is disabled.
  }
}

function element(id) {
  return document.getElementById(id);
}

function setMessage(id, message) {
  const target = element(id);
  if (target) target.textContent = message;
}

function toast(message) {
  if (typeof window.showToast === "function") window.showToast(message);
}

function authError(error) {
  const code = error?.code;
  if (error) {
    console.error(
      "[UNITYSUB Auth]",
      code || "unknown",
      error?.message || String(error),
      error?.customData || "",
    );
  }
  if (code === "auth/unauthorized-domain") {
    return `This domain (${window.location.hostname}) is not authorized in Firebase project ${firebaseConfig.projectId}.`;
  }
  if (code === "auth/operation-not-allowed") {
    return `Email/Password sign-in is not yet enabled in Firebase project ${firebaseConfig.projectId}.`;
  }
  if (code === "auth/email-already-in-use") {
    return "An account with this email already exists. Please log in.";
  }
  if (
    code === "auth/invalid-credential" ||
    code === "auth/user-not-found" ||
    code === "auth/wrong-password"
  ) {
    return "Email address or password is incorrect.";
  }
  if (code === "auth/weak-password") {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (code === "auth/invalid-email") {
    return "Enter a valid email address.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (code === "auth/network-request-failed" || code === "unavailable") {
    const trace =
      Array.isArray(globalThis.__unitySubAuthTrace) && globalThis.__unitySubAuthTrace.length > 0
        ? globalThis.__unitySubAuthTrace.join(" -> ")
        : "";
    const rawDetail =
      typeof error?.customData?.message === "string" && error.customData.message.trim()
        ? error.customData.message.trim().slice(0, 180)
        : trace
          ? trace.slice(0, 180)
          : typeof error?.message === "string" && error.message.trim()
            ? error.message.trim().slice(0, 140)
            : String(code);
    return `Firebase could not be reached (${rawDetail}). Check your connection and try again.`;
  }
  return "Sign-in could not be completed. Please try again.";
}

function withTimeout(promise, ms = 6000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = window.setTimeout(() => reject(new Error("Request timed out")), ms);
    }),
  ]).finally(() => window.clearTimeout(timer));
}

function firestoreProfileRef(uid) {
  return doc(db, "users", uid);
}

function firestorePreferencesRef(uid) {
  return doc(db, "users", uid, "preferences", "app");
}

function resolveProfileEmail(user, profile) {
  const authEmail = user?.email || "";
  if (authEmail && !isPhoneAliasEmail(authEmail)) {
    return authEmail;
  }
  const candidate = (profile?.email || "").trim().toLowerCase();
  if (!candidate || isPhoneAliasEmail(candidate)) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate.slice(0, 254) : "";
}

async function saveProfileDocument(user, profile, options = {}) {
  const isNew = typeof options === "boolean" ? options : Boolean(options.isNew);
  const resolvedEmail = resolveProfileEmail(user, profile);
  const resolvedPhone = profile.phoneNumber || "";

  const record = {
    ...profile,
    displayName: (profile.displayName || user?.displayName || "UNITYSUB User").slice(0, 100),
    email: resolvedEmail,
    phoneNumber: resolvedPhone,
    phoneVerified: false,
    loginMethod: "email",
    updatedAt: serverTimestamp(),
  };
  if (isNew) {
    record.createdAt = serverTimestamp();
  }
  try {
    return await setDoc(firestoreProfileRef(user.uid), record, { merge: true });
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `users/${user.uid}`,
    );
  }
}

function setLocalProfile(profile) {
  window.unitySubProfile = profile;
  suppressPreferenceSync = true;
  for (const [storageKey, field] of PROFILE_STORAGE_ENTRIES) {
    const val = typeof profile[field] === "string" ? profile[field] : "";
    safeStorageSet(storageKey, val);
  }
  const displayName = profile.displayName || "UNITYSUB User";
  const preferredName = profile.nickname || displayName;
  const firstName = preferredName.trim().split(/\s+/)[0] || "";
  const greeting = element("dashboardGreeting");
  if (greeting) greeting.textContent = `Hi, ${preferredName}`;
  const lockTitle = element("lockScreenTitle");
  if (lockTitle) {
    lockTitle.textContent = firstName ? `Welcome back, ${firstName}` : "Welcome back";
  }
  const heroName = element("profileHeroName");
  if (heroName) heroName.textContent = displayName;
  const heroEmail = element("profileHeroEmail");
  if (heroEmail) heroEmail.textContent = profile.email || "Signed-in member";
  const heroInitials = element("profileHeroInitials");
  if (heroInitials) {
    const parts = displayName.trim().split(/\s+/).filter(Boolean);
    const initials =
      parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : displayName.slice(0, 2);
    heroInitials.textContent = initials.toUpperCase();
  }
  suppressPreferenceSync = false;
  document.dispatchEvent(new Event('unitysub-profile-ready'));
}

window.unitySubApi = async function (path, body) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to your UNITYSUB account first.');
  const token = await user.getIdToken();
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'We could not confirm the request. Check your transaction history before trying again.');
    error.safeToRetry = result?.safeToRetry === true;
    throw error;
  }
  return result;
};
window.unitySubReadDocument = async function (collection, id) {
  const user = auth.currentUser;
  if (!user || !['virtualAccounts', 'wallets'].includes(collection)) throw new Error('Sign in first.');
  const snap = await getDocFromServer(doc(db, 'users', user.uid, collection, id));
  return snap.exists() ? snap.data() : null;
};
window.unitySubListTransactions = async function () {
  const user = auth.currentUser;
  if (!user) return [];
  const token = await user.getIdToken();
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/users/${encodeURIComponent(user.uid)}/transactions?pageSize=20&orderBy=createdAt%20desc`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const payload = await response.json();
  if (!response.ok) throw new Error('Wallet history is unavailable.');
  return (payload.documents || []).map(document => Object.fromEntries(Object.entries(document.fields || {}).map(([key, field]) => [key, field.stringValue ?? (field.integerValue !== undefined ? Number(field.integerValue) : field.doubleValue ?? field.timestampValue ?? null)])));
};
window.saveUnitySubPhone = async function () {
  const phone = normalizePhoneNumber(element('unitysubPhoneInput')?.value || '');
  if (!/^\+234[789][01]\d{8}$/.test(phone)) { toast('Enter a valid Nigerian phone number.'); return; }
  const user = auth.currentUser;
  if (!user) { toast('Sign in first.'); return; }
  try {
    await setDoc(firestoreProfileRef(user.uid), { phoneNumber: phone, phoneVerified: false, updatedAt: serverTimestamp() }, { merge: true });
    setLocalProfile({ ...window.unitySubProfile, phoneNumber: phone });
    toast('Phone number saved.');
    await window.generateStrowalletAccount?.();
  } catch { toast('Your phone number could not be saved. Please try again.'); }
};
window.activateUnitySubPaymentPin = async function () {
  const pin = element('unitysubPaymentPinInput')?.value || '';
  if (!/^\d{4}$/.test(pin)) { toast('Enter your four-digit UNITYSUB PIN.'); return; }
  try { await window.unitySubApi('/api/unitysub-payment-pin', { pin }); toast('Payment PIN activated.'); }
  catch (error) { toast(error.message); }
  finally { if (element('unitysubPaymentPinInput')) element('unitysubPaymentPinInput').value = ''; }
};

function parsePendingProfile(user) {
  try {
    const raw = safeStorageGet(PENDING_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const uidMatches = parsed.uid && parsed.uid === user.uid;
    const emailMatches = parsed.email && user.email && parsed.email === user.email;
    if (!uidMatches && !emailMatches) return null;
    return {
      profile: createProfileRecord(parsed),
    };
  } catch {
    return null;
  }
}

function defaultProfileForUser(user) {
  const email = user.email && !isPhoneAliasEmail(user.email) ? user.email : "";
  return createProfileRecord({
    displayName: user.displayName || "UNITYSUB User",
    email,
    phoneNumber: "",
  });
}

async function loadProfile(user) {
  const pending = parsePendingProfile(user);
  if (pending) {
    try {
      const existingSnap = await getDoc(firestoreProfileRef(user.uid));
      await saveProfileDocument(user, pending.profile, {
        isNew: !existingSnap.exists(),
      });
      safeStorageRemove(PENDING_PROFILE_KEY);
      return { profile: pending.profile, syncError: null };
    } catch (error) {
      return { profile: pending.profile, syncError: error };
    }
  }

  try {
    const snapshot = await withTimeout(getDoc(firestoreProfileRef(user.uid)));
    if (snapshot.exists()) {
      return { profile: createProfileRecord(snapshot.data()), syncError: null };
    }
    const profile = defaultProfileForUser(user);
    await withTimeout(saveProfileDocument(user, profile, { isNew: true }));
    return { profile, syncError: null };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    } catch {
      // Structured Firestore error already logged.
    }
    return {
      profile: defaultProfileForUser(user),
      syncError: error,
    };
  }
}

async function loadPreferences(uid) {
  let snapshot;
  try {
    snapshot = await getDoc(firestorePreferencesRef(uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/preferences/app`);
  }
  if (!snapshot.exists()) return;
  const preferences = snapshot.data();
  suppressPreferenceSync = true;
  for (const [storageKey, field] of Object.entries(PREFERENCE_STORAGE_FIELDS)) {
    if (typeof preferences[field] === "string") {
      safeStorageSet(storageKey, preferences[field]);
    }
  }
  suppressPreferenceSync = false;
}

function sanitizePreferenceUpdates(updates) {
  const sanitized = {};
  for (const [key, value] of Object.entries(updates)) {
    if (
      key === "darkMode" ||
      key === "loginFingerprint" ||
      key === "loginAlerts" ||
      key === "transactionAlerts"
    ) {
      if (value === "on" || value === "off") sanitized[key] = value;
    } else if (key === "autoLogout" && typeof value === "string") {
      sanitized[key] = value.trim().slice(0, 32);
    }
  }
  return sanitized;
}

function schedulePreferenceSync() {
  window.clearTimeout(preferenceTimer);
  preferenceTimer = window.setTimeout(async () => {
    const uid = activeUid;
    const rawUpdates = pendingPreferences;
    pendingPreferences = {};
    const updates = sanitizePreferenceUpdates(rawUpdates);
    if (!uid || Object.keys(updates).length === 0) return;
    try {
      await setDoc(
        firestorePreferencesRef(uid),
        {
          ...updates,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}/preferences/app`);
      } catch {
        // Keep preferences locally if Firestore is temporarily unreachable.
      }
    }
  }, 350);
}

function showLogin() {
  const authScreen = element("authScreen");
  const app = element("mainApp");
  const lock = element("pinLockScreen");
  if (app) app.style.display = "none";
  if (lock) {
    lock.style.display = "none";
    lock.classList.remove("visible");
  }
  if (authScreen) {
    authScreen.style.display = "";
    authScreen.classList.add("visible");
    authScreen.setAttribute("aria-hidden", "false");
  }
  if (typeof window.showAuth === "function") window.showAuth("login");
}

function showPinLock() {
  const authScreen = element("authScreen");
  const app = element("mainApp");
  const lock = element("pinLockScreen");
  if (authScreen) {
    authScreen.style.display = "none";
    authScreen.classList.remove("visible");
  }
  if (app) app.style.display = "none";
  if (lock) {
    lock.style.display = "flex";
    lock.classList.add("visible");
    lock.setAttribute("aria-hidden", "false");
  }
}

function showApp(user, profile) {
  const authScreen = element("authScreen");
  const app = element("mainApp");
  const lock = element("pinLockScreen");
  if (authScreen) {
    authScreen.style.display = "none";
    authScreen.classList.remove("visible");
    authScreen.setAttribute("aria-hidden", "true");
  }
  if (lock) {
    lock.style.display = "none";
    lock.classList.remove("visible");
    lock.setAttribute("aria-hidden", "true");
  }
  if (app) app.style.display = "";
  const name = profile.nickname || profile.displayName || user.displayName || "UNITYSUB User";
  const greeting = element("dashboardGreeting");
  if (greeting) greeting.textContent = `Hi, ${name}`;
  if (typeof window.go === "function") window.go("home");
}

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function derivePinHash(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 120000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function saveDevicePin(pin) {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derivePinHash(pin, salt);
    safeStorageSet(PIN_HASH_KEY, `${toHex(salt)}:${toHex(hash)}`);
  } catch {
    // The account remains usable without an optional local PIN lock.
  }
}

async function verifyDevicePin(pin) {
  const stored = safeStorageGet(PIN_HASH_KEY) || "";
  const [saltHex, expected] = stored.split(":");
  if (!saltHex || !expected) return false;
  const salt = new Uint8Array(
    saltHex.match(/.{2}/g)?.map((part) => Number.parseInt(part, 16)) || [],
  );
  if (salt.length !== 16) return false;
  return toHex(await derivePinHash(pin, salt)) === expected;
}

function clearSignupSecrets() {
  for (const id of ["createPassword", "createConfirm", "createPin", "createPinConfirm"]) {
    const field = element(id);
    if (field) field.value = "";
  }
}

function showSignupStep(stepNumber) {
  const stages = ["createStepOne", "createStepTwo", "createStepThree"];
  stages.forEach((id, index) => {
    const node = element(id);
    if (node) node.hidden = index !== stepNumber - 1;
  });
  if (stepNumber === 1) setMessage("createStepOneError", "");
  if (stepNumber === 2) setMessage("createIdentityStepError", "");
  if (stepNumber === 3) setMessage("createError", "");
  const form = element("createForm");
  if (form) form.scrollIntoView({ behavior: "auto", block: "start" });
}

function validateSignupStepOne() {
  setMessage("createStepOneError", "");
  const name = (element("createName")?.value || "").trim().replace(/\s+/g, " ");
  const email = (element("createIdentity")?.value || "").trim().toLowerCase();
  const rawPhone = (element("createPhone")?.value || "").trim();
  const phoneNumber = rawPhone ? normalizePhoneNumber(rawPhone) : "";
  const password = element("createPassword")?.value || "";
  const confirm = element("createConfirm")?.value || "";

  if (name.length < 2) {
    setMessage("createStepOneError", "Enter your full name.");
    return false;
  }
  if (element("createName")) element("createName").value = name;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setMessage("createStepOneError", "Enter a valid email address.");
    return false;
  }
  if (element("createIdentity")) element("createIdentity").value = email;

  if (!/^\+234[789][01]\d{8}$/.test(phoneNumber)) {
    setMessage(
      "createStepOneError",
      "Enter a valid Nigerian phone number (e.g. 08012345678 or +2348012345678).",
    );
    return false;
  }

  if (password.length < 8) {
    setMessage("createStepOneError", "Password must be at least 8 characters.");
    return false;
  }
  if (password !== confirm) {
    setMessage("createStepOneError", "Passwords do not match.");
    return false;
  }
  return true;
}

window.handleUnitySubSignup = function (event) {
  if (event) event.preventDefault();
  if (!validateSignupStepOne()) return false;
  showSignupStep(2);
  return false;
};

window.handleUnitySubLogin = async function (event) {
  if (event) event.preventDefault();
  setMessage("loginError", "");
  const email = (element("loginIdentity")?.value || "").trim().toLowerCase();
  const password = element("loginPassword")?.value || "";
  if (!email || !password) {
    return setMessage("loginError", "Enter your email address and password.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return setMessage("loginError", "Enter a valid email address.");
  }
  const submitButton = element("loginForm")?.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    await authPersistenceReady;
    await signInWithEmailAndPassword(auth, email, password);
    if (element("loginPassword")) element("loginPassword").value = "";
  } catch (error) {
    setMessage("loginError", authError(error));
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
};

window.finishLocalDemoSignup = async function (event) {
  if (event) event.preventDefault();
  setMessage("createError", "");
  const value = (id) => (element(id)?.value || "").trim();
  const name = value("createName").replace(/\s+/g, " ");
  const email = value("createIdentity").toLowerCase();
  const rawPhone = value("createPhone");
  const phoneNumber = rawPhone ? normalizePhoneNumber(rawPhone) : "";
  const password = element("createPassword")?.value || "";
  const confirm = element("createConfirm")?.value || "";
  const pin = element("createPin")?.value || "";
  const pinConfirm = element("createPinConfirm")?.value || "";

  if (name.length < 2) return setMessage("createError", "Enter your full name in Step 1.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return setMessage("createError", "Enter a valid email address in Step 1.");
  }
  if (!/^\+234[789][01]\d{8}$/.test(phoneNumber)) {
    return setMessage("createError", "Enter a valid Nigerian phone number in Step 1.");
  }
  if (password.length < 8 || password !== confirm) {
    return setMessage(
      "createError",
      "Check that your password is at least 8 characters and both entries match.",
    );
  }
  if (!["createState", "createDob", "createGender"].every((id) => value(id))) {
    return setMessage("createError", "Complete your state, date of birth and gender in Step 2.");
  }
  if (!/^\d{4}$/.test(pin) || pin !== pinConfirm) {
    return setMessage("createError", "Enter the same valid 4-digit PIN in both fields.");
  }

  const submitButton = document.querySelector(
    '#createForm button[onclick="finishLocalDemoSignup(event)"]',
  );
  if (submitButton) submitButton.disabled = true;
  pendingSignup = true;
  try {
    await authPersistenceReady;
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const user = credential.user;

    const profile = createProfileRecord({
      displayName: name,
      email,
      phoneNumber,
      state: value("createState"),
      dateOfBirth: value("createDob"),
      gender: value("createGender"),
    });
    setActiveUser(user.uid);
    safeStorageSet(PENDING_PROFILE_KEY, JSON.stringify({ ...profile, uid: user.uid }));
    await saveDevicePin(pin);
    try {
      await withTimeout(updateProfile(user, { displayName: profile.displayName }));
    } catch {
      // Firestore retains the profile name if the Auth display-name update is unavailable.
    }
    let profileSyncError = null;
    try {
      await withTimeout(saveProfileDocument(user, profile, { isNew: true }));
      safeStorageRemove(PENDING_PROFILE_KEY);
    } catch (error) {
      profileSyncError = error;
    }
    pendingSignup = false;
    clearSignupSecrets();
    setLocalProfile(profile);
    window.unitySubUser = user;
    try {
      await withTimeout(loadPreferences(user.uid));
    } catch {
      // Cloud preferences are optional until first preference change.
    }
    showApp(user, profile);
    // Never save plaintext PINs for a deferred retry. Activation can be retried in Profile.
    // Save the sign-up PIN as the payment PIN; if this fails, the first purchase saves it instead.
    void window.unitySubApi('/api/unitysub-payment-pin', { pin }).catch(() => {});
    void window.generateStrowalletAccount?.();
    toast(
      profileSyncError
        ? "Account created. Profile sync will retry once Firestore is reachable."
        : "UNITYSUB account created! Welcome to UNITYSUB.",
    );
  } catch (error) {
    pendingSignup = false;
    setMessage("createError", authError(error));
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
};

window.handleUnitySubForgot = async function (event) {
  if (event) event.preventDefault();
  setMessage("forgotError", "");
  const email = (element("forgotIdentity")?.value || "").trim().toLowerCase();
  if (!email) return setMessage("forgotError", "Enter your email address.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return setMessage("forgotError", "Enter a valid email address.");
  }
  try {
    await sendPasswordResetEmail(auth, email, { url: window.location.origin });
    setMessage(
      "forgotError",
      "If an account uses this email, a password reset link will arrive shortly.",
    );
  } catch (error) {
    setMessage("forgotError", authError(error));
  }
};

window.unlockDemoApp = async function (event) {
  if (event) event.preventDefault();
  const pin = element("unlockPinInput")?.value || "";
  const error = element("unlockPinError");
  try {
    if (!/^\d{4}$/.test(pin) || !(await verifyDevicePin(pin))) {
      if (error) error.textContent = "Incorrect PIN. Try again.";
      if (element("unlockPinInput")) element("unlockPinInput").value = "";
      return;
    }
    if (error) error.textContent = "";
    const user = auth.currentUser;
    if (!user) return showLogin();
    // Existing accounts: the unlock PIN (set at sign-up) becomes the payment PIN if none is saved yet.
    void window.unitySubApi?.('/api/unitysub-payment-pin', { pin }).catch(() => {});
    const result = await loadProfile(user);
    setLocalProfile(result.profile);
    showApp(user, result.profile);
  } catch {
    if (error) error.textContent = "PIN unlock is unavailable. Sign in with your password.";
  }
};

window.demoLogout = async function () {
  try {
    await signOut(auth);
  } catch {
    toast("Could not sign out. Please try again.");
  }
};
window.lockScreenLogout = window.demoLogout;
window.demoFingerprintUnlock = function () {
  const error = element("unlockPinError");
  if (error) error.textContent = "Fingerprint unlock is not connected. Enter your 4-digit PIN.";
};

const originalSaveNickname = window.saveUnitySubNickname;
if (typeof originalSaveNickname === "function") {
  window.saveUnitySubNickname = function () {
    originalSaveNickname.apply(this, arguments);
    const nickname = (element("unitysubNicknameInput")?.value || "").trim().replace(/\s+/g, " ");
    const user = auth.currentUser;
    if (!user || nickname.length < 2) return;
    void setDoc(
      firestoreProfileRef(user.uid),
      {
        nickname: nickname.slice(0, 24),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    ).catch((error) => {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      } catch {
        // Structured error logged.
      }
      toast("Nickname saved on this device; Firebase sync needs Firestore access.");
    });
  };
}

window.__unitySubFirebaseReady = true;

onAuthStateChanged(auth, async (user) => {
  const isInitialState = initialAuthState;
  initialAuthState = false;
  if (!user) {
    window.unitySubUser = null;
    window.unitySubProfile = null;
    document.dispatchEvent(new Event('unitysub-signed-out'));
    setActiveUser(null);
    showLogin();
    return;
  }
  window.unitySubUser = user;
  setActiveUser(user.uid);
  if (pendingSignup) return;

  const hadDevicePin = isInitialState && Boolean(safeStorageGet(PIN_HASH_KEY));
  const result = await loadProfile(user);
  setLocalProfile(result.profile);
  try {
    await loadPreferences(user.uid);
  } catch {
    // The account remains available if the optional preferences document is absent.
  }
  if (hadDevicePin) showPinLock();
  else showApp(user, result.profile);
  if (result.syncError) {
    toast("Your account is signed in. Profile sync will retry when Firestore is ready.");
  }
});
