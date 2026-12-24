import type { OfflineStatus, ProjectPlan } from "./types";
import type { T } from "./i18n";

export type OfflinePack = {
  folder: string;
  checks: Record<string, OfflineStatus> | null;
};

export function offlineLabel(t: T, status?: OfflineStatus) {
  switch (status) {
    case "verified":
      return t("offlineVerified");
    case "missing":
      return t("offlineMissing");
    case "damaged":
      return t("offlineDamaged");
    case "unreadable":
      return t("offlineUnreadable");
    default:
      return t("offlineUnchecked");
  }
}

export function missingOfflineTools(
  plan: ProjectPlan,
  pack: OfflinePack | null,
) {
  return plan.requirements.filter(
    (r) =>
      pack &&
      !r.installed &&
      r.artifactId &&
      pack.checks?.[r.artifactId] !== "verified",
  );
}

export function runtimeInstallations(plan: ProjectPlan): string[] {
  const unavailable = plan.requirements.filter((r) => !r.artifactId);
  if (unavailable.length)
    throw new Error(
      `No verified packages available: ${unavailable.map((r) => `${r.component} ${r.version}`).join(", ")}`,
    );
  return [
    ...new Set(
      plan.requirements.filter((r) => !r.installed).map((r) => r.artifactId!),
    ),
  ];
}

export function commandText(tool: string, args: string[]): string {
  return [
    tool,
    ...args.map((arg) =>
      /^[\w./:@${}-]+$/.test(arg) ? arg : JSON.stringify(arg),
    ),
  ].join(" ");
}
