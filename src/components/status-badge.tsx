import type { IdentityStatus } from "@/types/database";

const STATUS_META: Record<IdentityStatus, { label: string; tone: string }> = {
  not_started: {
    label: "Not Started",
    tone: "bg-slate-100 text-slate-700 border-slate-200",
  },
  pending_review: {
    label: "Pending Review",
    tone: "bg-amber-50 text-amber-800 border-amber-200",
  },
  under_review: {
    label: "Under Review",
    tone: "bg-blue-50 text-blue-800 border-blue-200",
  },
  needs_resubmission: {
    label: "Needs Resubmission",
    tone: "bg-orange-50 text-orange-800 border-orange-200",
  },
  verified: {
    label: "Verified",
    tone: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  rejected: {
    label: "Rejected",
    tone: "bg-red-50 text-red-800 border-red-200",
  },
  escalated: {
    label: "Escalated",
    tone: "bg-purple-50 text-purple-800 border-purple-200",
  },
};

export function IdentityStatusBadge({ status }: { status: IdentityStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.tone}`}
    >
      {meta.label}
    </span>
  );
}
