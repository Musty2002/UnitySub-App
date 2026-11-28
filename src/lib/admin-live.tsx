import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { collection, getDocs, onSnapshot, Timestamp, type DocumentData } from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import { auth, db, handleFirestoreError, OperationType, testConnection } from "@/lib/firebase";

export const BOOTSTRAP_ADMIN_EMAIL = "mustaphashehuyana@gmail.com";

export interface LiveUserRecord {
  id: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  state: string;
  dateOfBirth: string;
  gender: string;
  nickname: string;
  loginMethod: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface AdminLiveStats {
  totalUsers: number;
  newToday: number;
  withPhone: number;
  statesCount: number;
}

interface AdminLiveContextValue {
  user: User | null;
  authReady: boolean;
  isVerifiedAdmin: boolean;
  isUnverifiedBootstrapAdmin: boolean;
  users: LiveUserRecord[];
  stats: AdminLiveStats;
  loadingRecords: boolean;
  signingIn: boolean;
  authError: string;
  authNotice: string;
  connectionError: string;
  projectId: string;
  databaseId: string;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  resendAdminVerification: () => Promise<void>;
  signOutAdmin: () => Promise<void>;
  refreshRecords: () => Promise<void>;
}

const AdminLiveContext = createContext<AdminLiveContextValue | null>(null);

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds: unknown }).seconds === "number"
  ) {
    return new Date((value as { seconds: number }).seconds * 1000);
  }
  return null;
}

function mapUserDoc(id: string, data: DocumentData): LiveUserRecord {
  const str = (key: string) => (typeof data[key] === "string" ? data[key] : "");
  return {
    id,
    displayName: str("displayName") || "UNITYSUB User",
    email: str("email"),
    phoneNumber: str("phoneNumber"),
    state: str("state"),
    dateOfBirth: str("dateOfBirth"),
    gender: str("gender"),
    nickname: str("nickname"),
    loginMethod: str("loginMethod") || "email",
    createdAt: toDate(data["createdAt"]),
    updatedAt: toDate(data["updatedAt"]),
  };
}

function sortUsersNewestFirst(records: LiveUserRecord[]): LiveUserRecord[] {
  return [...records].sort((a, b) => {
    const aTime = (a.createdAt ?? a.updatedAt)?.getTime() ?? 0;
    const bTime = (b.createdAt ?? b.updatedAt)?.getTime() ?? 0;
    return bTime - aTime;
  });
}

function formatAuthError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  if (code === "auth/popup-closed-by-user") {
    return "Sign-in window was closed before completing.";
  }
  if (code === "auth/popup-blocked") {
    return "Your browser blocked the Google sign-in popup. Allow popups or sign in with email and password below.";
  }
  if (
    code === "auth/invalid-credential" ||
    code === "auth/user-not-found" ||
    code === "auth/wrong-password"
  ) {
    return "Admin email or password is incorrect.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many sign-in attempts. Wait a moment and try again.";
  }
  if (code === "auth/network-request-failed") {
    return "Firebase could not be reached. Check your connection and try again.";
  }
  if (code === "auth/unauthorized-domain") {
    return `This domain (${typeof window !== "undefined" ? window.location.hostname : ""}) is not authorized for Google Sign-In.`;
  }
  return error instanceof Error ? error.message : "Could not complete admin sign-in.";
}

export function AdminLiveProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [users, setUsers] = useState<LiveUserRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [connectionError, setConnectionError] = useState("");

  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError("");
      setAuthNotice("");
    });
    return () => unsubscribe();
  }, []);

  const userEmailLower = user?.email?.toLowerCase() ?? "";
  const isBootstrapEmail = userEmailLower === BOOTSTRAP_ADMIN_EMAIL;
  const isVerifiedAdmin = Boolean(user && isBootstrapEmail && user.emailVerified);
  const isUnverifiedBootstrapAdmin = Boolean(user && isBootstrapEmail && !user.emailVerified);

  useEffect(() => {
    if (!isVerifiedAdmin) {
      setUsers([]);
      setLoadingRecords(false);
      setConnectionError("");
      return;
    }

    setLoadingRecords(true);
    setConnectionError("");
    const usersCol = collection(db, "users");
    const unsubscribe = onSnapshot(
      usersCol,
      (snapshot) => {
        const mapped = snapshot.docs.map((item) => mapUserDoc(item.id, item.data()));
        setUsers(sortUsersNewestFirst(mapped));
        setLoadingRecords(false);
        setConnectionError("");
      },
      (error) => {
        setLoadingRecords(false);
        try {
          handleFirestoreError(error, OperationType.LIST, "users");
        } catch {
          // Structured error logged via handleFirestoreError.
        }
        setConnectionError(
          error instanceof Error ? error.message : "Could not load live user records.",
        );
      },
    );

    return () => unsubscribe();
  }, [isVerifiedAdmin]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError("");
    setAuthNotice("");
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setSigningIn(true);
    setAuthError("");
    setAuthNotice("");
    try {
      await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSigningIn(false);
    }
  }, []);

  const resendAdminVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError("");
    setAuthNotice("");
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(
        `Verification link sent to ${auth.currentUser.email}. Open it and sign back in, or use Sign in with Google for instant verification.`,
      );
    } catch (error) {
      setAuthError(formatAuthError(error));
    }
  }, []);

  const signOutAdmin = useCallback(async () => {
    setAuthError("");
    setAuthNotice("");
    await signOut(auth);
  }, []);

  const refreshRecords = useCallback(async () => {
    if (!isVerifiedAdmin) return;
    setLoadingRecords(true);
    setConnectionError("");
    try {
      const snapshot = await getDocs(collection(db, "users"));
      const mapped = snapshot.docs.map((item) => mapUserDoc(item.id, item.data()));
      setUsers(sortUsersNewestFirst(mapped));
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, "users");
      } catch {
        // Structured error logged.
      }
      setConnectionError(
        error instanceof Error ? error.message : "Could not refresh live user records.",
      );
    } finally {
      setLoadingRecords(false);
    }
  }, [isVerifiedAdmin]);

  const stats = useMemo<AdminLiveStats>(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const states = new Set<string>();
    let newToday = 0;
    let withPhone = 0;

    for (const record of users) {
      if (record.createdAt && record.createdAt >= startOfToday) newToday += 1;
      if (record.phoneNumber) withPhone += 1;
      if (record.state) states.add(record.state);
    }

    return {
      totalUsers: users.length,
      newToday,
      withPhone,
      statesCount: states.size,
    };
  }, [users]);

  const value = useMemo<AdminLiveContextValue>(
    () => ({
      user,
      authReady,
      isVerifiedAdmin,
      isUnverifiedBootstrapAdmin,
      users,
      stats,
      loadingRecords,
      signingIn,
      authError,
      authNotice,
      connectionError,
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      signInWithGoogle,
      signInWithEmail,
      resendAdminVerification,
      signOutAdmin,
      refreshRecords,
    }),
    [
      user,
      authReady,
      isVerifiedAdmin,
      isUnverifiedBootstrapAdmin,
      users,
      stats,
      loadingRecords,
      signingIn,
      authError,
      authNotice,
      connectionError,
      signInWithGoogle,
      signInWithEmail,
      resendAdminVerification,
      signOutAdmin,
      refreshRecords,
    ],
  );

  return <AdminLiveContext.Provider value={value}>{children}</AdminLiveContext.Provider>;
}

export function useAdminLive(): AdminLiveContextValue {
  const ctx = useContext(AdminLiveContext);
  if (!ctx) {
    throw new Error("useAdminLive must be used inside AdminLiveProvider");
  }
  return ctx;
}
