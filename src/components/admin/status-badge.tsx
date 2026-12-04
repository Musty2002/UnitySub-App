import { cn } from "@/lib/utils";

const tones: Record<string, string> = {
  success: "bg-admin-green-soft text-primary",
  pending: "bg-admin-gold-soft text-admin-warning",
  failed: "bg-destructive/10 text-destructive",
  approved: "bg-admin-green-soft text-primary",
  processing: "bg-admin-gold-soft text-admin-warning",
  review: "bg-admin-gold-soft text-admin-warning",
  rejected: "bg-destructive/10 text-destructive",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize", tones[status] ?? "bg-muted text-muted-foreground")}>
      {status || "unknown"}
    </span>
  );
}
