import type { WebRTCIPHandlingPolicy } from '../config';

// WebRTC IP handling is privacy-sensitive: a policy that is too permissive
// leaks the user's public and/or local IP addresses to every page that can
// create a PeerConnection. All resolution of the effective policy therefore
// goes through these helpers so that unknown values fail closed (most
// restrictive) instead of silently falling back to Chromium's permissive
// default, and so the lifecycle rules can be unit tested without Electron.

export const WEBRTC_IP_HANDLING_POLICIES: readonly WebRTCIPHandlingPolicy[] = [
  'disable_non_proxied_udp',
  'default_public_interface_only',
  'default_public_and_private_interfaces',
  'default',
];

// Used whenever no valid policy is known. This is also the application-wide
// default (see DEFAULT_APP_SETTINGS in config.ts).
export const MOST_RESTRICTIVE_WEBRTC_POLICY: WebRTCIPHandlingPolicy =
  'disable_non_proxied_udp';

// How much address information a policy exposes, from least to most.
// 'default' may use every interface, while
// 'default_public_and_private_interfaces' is limited to the default route.
const EXPOSURE_RANK: Record<WebRTCIPHandlingPolicy, number> = {
  disable_non_proxied_udp: 0,
  default_public_interface_only: 1,
  default_public_and_private_interfaces: 2,
  default: 3,
};

export const isWebRTCIPHandlingPolicy = (
  value: unknown,
): value is WebRTCIPHandlingPolicy =>
  typeof value === 'string' &&
  (WEBRTC_IP_HANDLING_POLICIES as readonly string[]).includes(value);

// A per-service value is either a valid policy (explicit override) or an
// empty string meaning "inherit the global policy". Anything else coming
// from persisted/server data is treated as "inherit" rather than being
// passed to Electron, where it would throw and leave the previous (possibly
// more permissive) policy in place.
export const normalizeServiceWebRTCPolicy = (
  value: unknown,
): WebRTCIPHandlingPolicy | '' =>
  isWebRTCIPHandlingPolicy(value) ? value : '';

// The global policy must always resolve to a concrete policy. Invalid
// values fail closed to the most restrictive policy.
export const normalizeGlobalWebRTCPolicy = (
  value: unknown,
): WebRTCIPHandlingPolicy =>
  isWebRTCIPHandlingPolicy(value) ? value : MOST_RESTRICTIVE_WEBRTC_POLICY;

export const resolveEffectiveWebRTCPolicy = (
  servicePolicy: unknown,
  globalPolicy: unknown,
): WebRTCIPHandlingPolicy =>
  normalizeServiceWebRTCPolicy(servicePolicy) ||
  normalizeGlobalWebRTCPolicy(globalPolicy);

export const isMoreRestrictiveWebRTCPolicy = (
  candidate: WebRTCIPHandlingPolicy,
  current: WebRTCIPHandlingPolicy,
): boolean => EXPOSURE_RANK[candidate] < EXPOSURE_RANK[current];

// When several services share one session (sandbox grouping or the general
// session) the main process cannot tell which service a freshly created
// webview belongs to before its first navigation. Applying the most
// restrictive policy among the services sharing that session guarantees no
// service ever runs under a more permissive policy than configured; the
// renderer then applies the service's exact policy once it attaches.
export const mostRestrictiveWebRTCPolicy = (
  policies: Iterable<unknown>,
): WebRTCIPHandlingPolicy => {
  let result: WebRTCIPHandlingPolicy | null = null;
  for (const policy of policies) {
    if (
      isWebRTCIPHandlingPolicy(policy) &&
      (result === null || isMoreRestrictiveWebRTCPolicy(policy, result))
    ) {
      result = policy;
    }
  }
  return result ?? MOST_RESTRICTIVE_WEBRTC_POLICY;
};

// The subset of Electron's WebContents API used here, so tests can pass
// plain fakes.
export interface WebRTCPolicyTarget {
  setWebRTCIPHandlingPolicy: (policy: WebRTCIPHandlingPolicy) => void;
  getWebRTCIPHandlingPolicy?: () => string;
  isDestroyed?: () => boolean;
  stop?: () => void;
  close?: () => void;
  // Electron's WebContents has heavily overloaded on/once signatures;
  // accept them structurally.
  on?: (event: any, listener: (...args: any[]) => void) => any;
  once?: (event: any, listener: (...args: any[]) => void) => any;
}

export type ApplyWebRTCPolicyResult = 'applied' | 'destroyed' | 'failed';

// Applies a policy to a single target. A destroyed target is not a failure
// (popups routinely close while a change is being propagated). Any other
// failure while tightening the policy is reported through onFailure so the
// caller can fail closed (stop/close the target) instead of leaving it
// running under the previous, more permissive policy. When the current
// policy cannot be read, a failure is treated as tightening: unknown must
// not mean permissive.
export const applyWebRTCPolicyToTarget = (
  target: WebRTCPolicyTarget,
  policy: WebRTCIPHandlingPolicy,
  onFailure?: (target: WebRTCPolicyTarget, error: unknown) => void,
): ApplyWebRTCPolicyResult => {
  if (target.isDestroyed?.()) {
    return 'destroyed';
  }

  try {
    target.setWebRTCIPHandlingPolicy(policy);
    return 'applied';
  } catch (error) {
    if (target.isDestroyed?.()) {
      return 'destroyed';
    }

    let currentPolicy: unknown;
    try {
      currentPolicy = target.getWebRTCIPHandlingPolicy?.();
    } catch {
      currentPolicy = undefined;
    }

    if (
      !isWebRTCIPHandlingPolicy(currentPolicy) ||
      isMoreRestrictiveWebRTCPolicy(policy, currentPolicy)
    ) {
      onFailure?.(target, error);
    }
    return 'failed';
  }
};

// Tracks the popup windows belonging to one service so policy changes reach
// windows that are already open, including nested popups opened from other
// popups. New popups are reported through onTrack so the caller can apply
// the current policy to them immediately, before their page scripts run.
export class WebRTCPopupTracker {
  private targets = new Set<WebRTCPolicyTarget>();

  get size(): number {
    return this.targets.size;
  }

  track(
    target: WebRTCPolicyTarget,
    onTrack?: (target: WebRTCPolicyTarget) => void,
  ): boolean {
    if (!target || target.isDestroyed?.() || this.targets.has(target)) {
      return false;
    }
    this.targets.add(target);

    target.once?.('destroyed', () => {
      this.targets.delete(target);
    });

    // Electron emits (window, details) for did-create-window.
    target.on?.('did-create-window', childWindow => {
      const childContents = childWindow?.webContents ?? childWindow;
      if (childContents) {
        this.track(childContents, onTrack);
      }
    });

    onTrack?.(target);
    return true;
  }

  apply(
    policy: WebRTCIPHandlingPolicy,
    onFailure?: (target: WebRTCPolicyTarget, error: unknown) => void,
  ): { applied: number; failed: number } {
    let applied = 0;
    let failed = 0;
    // Snapshot: destroyed targets are pruned during iteration.
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const target of [...this.targets]) {
      const result = applyWebRTCPolicyToTarget(target, policy, onFailure);
      if (result === 'applied') {
        applied += 1;
      } else if (result === 'destroyed') {
        this.targets.delete(target);
      } else {
        failed += 1;
      }
    }
    return { applied, failed };
  }

  clear(): void {
    this.targets.clear();
  }
}

// The partition a service webview actually runs on, mirroring
// ServiceWebview's rendering. The registry must use the same partition or
// the main process cannot match a freshly created webview to its service.
// Services sharing a sandbox, or every service when sandboxing is disabled,
// share one session and therefore one partition.
export const resolveServiceWebviewPartition = ({
  serviceId,
  servicePartition,
  sandboxServicesEnabled,
  sandboxes,
}: {
  serviceId: string;
  servicePartition: string;
  sandboxServicesEnabled: boolean;
  sandboxes: readonly { id: string; services: readonly string[] }[];
}): string => {
  if (!sandboxServicesEnabled) {
    return 'persist:general-session';
  }
  const sandbox = sandboxes.find(s => s.services.includes(serviceId));
  return sandbox ? `persist:sandbox-${sandbox.id}` : servicePartition;
};
