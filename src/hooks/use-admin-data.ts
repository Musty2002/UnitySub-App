import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAdminCacApplications, getAdminIdentityRequests, getAdminOverview, getAdminPlans, getAdminUser, getAdminVerificationServices } from "@/lib/admin.functions";
import { useAdminLive } from "@/lib/admin-live";

export const adminKeys = {
  overview: ["admin", "overview"] as const,
  plans: ["admin", "plans"] as const,
  verification: ["admin", "verification"] as const,
  identityRequests: ["admin", "identity-requests"] as const,
  cacApplications: ["admin", "cac-applications"] as const,
  user: (uid: string) => ["admin", "user", uid] as const,
};

export function useAdminOverview() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchOverview = useServerFn(getAdminOverview);
  return useQuery({ queryKey: adminKeys.overview, queryFn: () => fetchOverview(), enabled: isVerifiedAdmin, staleTime: 15_000 });
}

export function useAdminPlans() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchPlans = useServerFn(getAdminPlans);
  return useQuery({ queryKey: adminKeys.plans, queryFn: () => fetchPlans(), enabled: isVerifiedAdmin, staleTime: 60_000 });
}

export function useAdminUser(uid: string | null) {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchUser = useServerFn(getAdminUser);
  return useQuery({ queryKey: adminKeys.user(uid ?? ""), queryFn: () => fetchUser({ data: { uid: uid ?? "" } }), enabled: isVerifiedAdmin && Boolean(uid) });
}

export function useAdminVerificationServices() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchServices = useServerFn(getAdminVerificationServices);
  return useQuery({ queryKey: adminKeys.verification, queryFn: () => fetchServices(), enabled: isVerifiedAdmin, staleTime: 30_000 });
}

export function useAdminIdentityRequests() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchRequests = useServerFn(getAdminIdentityRequests);
  return useQuery({ queryKey: adminKeys.identityRequests, queryFn: () => fetchRequests(), enabled: isVerifiedAdmin, staleTime: 15_000 });
}

export function useAdminCacApplications() {
  const { isVerifiedAdmin } = useAdminLive();
  const fetchApplications = useServerFn(getAdminCacApplications);
  return useQuery({ queryKey: adminKeys.cacApplications, queryFn: () => fetchApplications(), enabled: isVerifiedAdmin, staleTime: 15_000 });
}
