import type { WebRTCIPHandlingPolicy } from '../config';
import {
  MOST_RESTRICTIVE_WEBRTC_POLICY,
  mostRestrictiveWebRTCPolicy,
  normalizeGlobalWebRTCPolicy,
} from './webrtc-policy';

export interface WebRTCServicePolicyEntry {
  serviceId: string;
  partition: string;
  policy: WebRTCIPHandlingPolicy;
}

// Registry shared with the main process: the renderer knows each service's
// effective policy, the main process creates the windows. The registry lets
// the main process apply the right policy at webContents creation time
// (before page scripts can initialise WebRTC), keep explicit service
// overrides when the global policy changes, and update windows it created
// itself (e.g. open-browser-window) when a policy changes.
export class WebRTCPolicyRegistry {
  private entries = new Map<string, WebRTCServicePolicyEntry>();

  private globalPolicy: WebRTCIPHandlingPolicy = MOST_RESTRICTIVE_WEBRTC_POLICY;

  setAll(
    entries: Iterable<WebRTCServicePolicyEntry>,
    globalPolicy: unknown,
  ): void {
    this.globalPolicy = normalizeGlobalWebRTCPolicy(globalPolicy);
    this.entries = new Map(
      [...entries]
        .filter(entry => entry?.serviceId)
        .map(entry => [
          entry.serviceId,
          {
            serviceId: entry.serviceId,
            partition: entry.partition ?? '',
            policy: normalizeGlobalWebRTCPolicy(entry.policy),
          },
        ]),
    );
  }

  getGlobalPolicy(): WebRTCIPHandlingPolicy {
    return this.globalPolicy;
  }

  policyForService(serviceId: string): WebRTCIPHandlingPolicy {
    // Unknown service (registry not synced yet, or service deleted while a
    // window was opening): fail closed instead of using the possibly more
    // permissive global policy.
    return (
      this.entries.get(serviceId)?.policy ?? MOST_RESTRICTIVE_WEBRTC_POLICY
    );
  }

  // Policy to apply to a freshly created webview on the given partition.
  // A dedicated partition maps to exactly one service. A shared partition
  // (sandbox group / general session) resolves to the most restrictive
  // policy among its services until the renderer attaches and applies the
  // owning service's exact policy. Unknown partitions (registry not synced
  // yet) fail closed to the most restrictive policy; the renderer applies
  // the exact policy on attach.
  policyForPartition(partition: string): WebRTCIPHandlingPolicy {
    const policies = [...this.entries.values()]
      .filter(entry => entry.partition === partition)
      .map(entry => entry.policy);
    return policies.length > 0
      ? mostRestrictiveWebRTCPolicy(policies)
      : MOST_RESTRICTIVE_WEBRTC_POLICY;
  }

  partitions(): string[] {
    return [...new Set([...this.entries.values()].map(e => e.partition))];
  }
}
