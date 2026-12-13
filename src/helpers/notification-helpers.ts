export const POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS = 10_000;

interface ShouldSuppressNotificationsAfterResumeOptions {
  enabled: boolean;
  serviceId: string | null | undefined;
  resumedAtMs: number | null;
  nowMs?: number;
}

/**
 * Returns true only for service notifications received during the configured
 * catch-up window immediately after the operating system resumes.
 *
 * Internal application notifications are intentionally never suppressed.
 */
export function shouldSuppressNotificationsAfterResume({
  enabled,
  serviceId,
  resumedAtMs,
  nowMs = Date.now(),
}: ShouldSuppressNotificationsAfterResumeOptions): boolean {
  if (!enabled || !serviceId || resumedAtMs === null) {
    return false;
  }

  const elapsedMs = nowMs - resumedAtMs;

  return (
    elapsedMs >= 0 &&
    elapsedMs < POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS
  );
}
