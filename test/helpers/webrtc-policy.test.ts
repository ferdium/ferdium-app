import {
  WebRTCPopupTracker,
  applyWebRTCPolicyToTarget,
  isMoreRestrictiveWebRTCPolicy,
  mostRestrictiveWebRTCPolicy,
  normalizeGlobalWebRTCPolicy,
  normalizeServiceWebRTCPolicy,
  resolveEffectiveWebRTCPolicy,
  resolveServiceWebviewPartition,
} from '../../src/helpers/webrtc-policy';
import { WebRTCPolicyRegistry } from '../../src/helpers/webrtc-policy-registry';

type Listener = (...args: any[]) => void;

class FakeWebContents {
  policy: string;

  destroyed = false;

  failOnSet = false;

  stopped = false;

  closed = false;

  private listeners = new Map<string, Listener[]>();

  constructor(policy = 'default') {
    this.policy = policy;
  }

  setWebRTCIPHandlingPolicy(policy: string): void {
    if (this.destroyed) {
      throw new Error('Object has been destroyed');
    }
    if (this.failOnSet) {
      throw new Error('Unable to set policy');
    }
    this.policy = policy;
  }

  getWebRTCIPHandlingPolicy(): string {
    return this.policy;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  stop(): void {
    this.stopped = true;
  }

  close(): void {
    this.closed = true;
    this.destroyed = true;
  }

  on(event: string, listener: Listener): void {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
  }

  once(event: string, listener: Listener): void {
    const wrapped = (...args: any[]) => {
      this.listeners.set(
        event,
        (this.listeners.get(event) ?? []).filter(l => l !== wrapped),
      );
      listener(...args);
    };
    this.on(event, wrapped);
  }

  emit(event: string, ...args: any[]): void {
    // Snapshot: once-listeners remove themselves during iteration.
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  // Electron emits (window, details) for did-create-window.
  openPopup(child: FakeWebContents): void {
    this.emit('did-create-window', { webContents: child }, {});
  }

  destroy(): void {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

const registryEntries = (globalPolicy: string) => [
  {
    serviceId: 'inheriting',
    partition: 'persist:service-inheriting',
    policy: resolveEffectiveWebRTCPolicy('', globalPolicy),
  },
  {
    serviceId: 'override',
    partition: 'persist:service-override',
    policy: resolveEffectiveWebRTCPolicy(
      'default_public_interface_only',
      globalPolicy,
    ),
  },
];

describe('WebRTC IP handling policy resolution', () => {
  it('inherits the global policy when the service has no override', () => {
    expect(resolveEffectiveWebRTCPolicy('', 'disable_non_proxied_udp')).toBe(
      'disable_non_proxied_udp',
    );
    const missing = undefined;
    expect(
      resolveEffectiveWebRTCPolicy(missing, 'default_public_interface_only'),
    ).toBe('default_public_interface_only');
  });

  it('uses the explicit service override over the global policy', () => {
    expect(
      resolveEffectiveWebRTCPolicy(
        'default_public_and_private_interfaces',
        'disable_non_proxied_udp',
      ),
    ).toBe('default_public_and_private_interfaces');
  });

  it('keeps explicit overrides when the global policy changes', () => {
    const override = 'default_public_interface_only';
    expect(resolveEffectiveWebRTCPolicy(override, 'default')).toBe(override);
    expect(
      resolveEffectiveWebRTCPolicy(override, 'disable_non_proxied_udp'),
    ).toBe(override);
    // ...while inheriting services follow the new global policy.
    expect(resolveEffectiveWebRTCPolicy('', 'default')).toBe('default');
    expect(resolveEffectiveWebRTCPolicy('', 'disable_non_proxied_udp')).toBe(
      'disable_non_proxied_udp',
    );
  });

  it('fails closed for invalid global policies', () => {
    expect(normalizeGlobalWebRTCPolicy('nonsense')).toBe(
      'disable_non_proxied_udp',
    );
    const missing = undefined;
    expect(normalizeGlobalWebRTCPolicy(missing)).toBe(
      'disable_non_proxied_udp',
    );
    expect(resolveEffectiveWebRTCPolicy('', 'nonsense')).toBe(
      'disable_non_proxied_udp',
    );
  });

  it('treats invalid persisted service values as inherit', () => {
    expect(normalizeServiceWebRTCPolicy('nonsense')).toBe('');
    expect(normalizeServiceWebRTCPolicy(null)).toBe('');
    expect(normalizeServiceWebRTCPolicy(42)).toBe('');
  });

  it('persists overrides and inheritance through a JSON round trip', () => {
    const persisted = JSON.parse(
      JSON.stringify({
        webRTCIPHandlingPolicy: 'default_public_interface_only',
      }),
    );
    expect(normalizeServiceWebRTCPolicy(persisted.webRTCIPHandlingPolicy)).toBe(
      'default_public_interface_only',
    );

    const inheriting = JSON.parse(
      JSON.stringify({ webRTCIPHandlingPolicy: '' }),
    );
    expect(
      resolveEffectiveWebRTCPolicy(
        inheriting.webRTCIPHandlingPolicy,
        'disable_non_proxied_udp',
      ),
    ).toBe('disable_non_proxied_udp');

    // Services saved before this setting existed have no value at all.
    const legacy = JSON.parse(JSON.stringify({ name: 'Legacy' }));
    expect(
      resolveEffectiveWebRTCPolicy(
        legacy.webRTCIPHandlingPolicy,
        'disable_non_proxied_udp',
      ),
    ).toBe('disable_non_proxied_udp');
  });

  it('orders policies by exposure', () => {
    expect(
      isMoreRestrictiveWebRTCPolicy(
        'disable_non_proxied_udp',
        'default_public_interface_only',
      ),
    ).toBe(true);
    expect(
      isMoreRestrictiveWebRTCPolicy(
        'default_public_interface_only',
        'default_public_and_private_interfaces',
      ),
    ).toBe(true);
    expect(
      isMoreRestrictiveWebRTCPolicy(
        'default_public_and_private_interfaces',
        'default',
      ),
    ).toBe(true);
    expect(isMoreRestrictiveWebRTCPolicy('default', 'default')).toBe(false);
    expect(
      mostRestrictiveWebRTCPolicy(['default', 'default_public_interface_only']),
    ).toBe('default_public_interface_only');
    expect(mostRestrictiveWebRTCPolicy([])).toBe('disable_non_proxied_udp');
    expect(mostRestrictiveWebRTCPolicy(['nonsense'])).toBe(
      'disable_non_proxied_udp',
    );
  });
});

describe('applyWebRTCPolicyToTarget failure handling', () => {
  it('applies the policy to a live target', () => {
    const target = new FakeWebContents();
    expect(applyWebRTCPolicyToTarget(target, 'disable_non_proxied_udp')).toBe(
      'applied',
    );
    expect(target.policy).toBe('disable_non_proxied_udp');
  });

  it('fails closed when tightening cannot be applied', () => {
    const target = new FakeWebContents('default');
    target.failOnSet = true;
    const onFailure = jest.fn();
    expect(
      applyWebRTCPolicyToTarget(target, 'disable_non_proxied_udp', onFailure),
    ).toBe('failed');
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the current policy is unknown', () => {
    const target = new FakeWebContents('something-else');
    target.failOnSet = true;
    const onFailure = jest.fn();
    expect(
      applyWebRTCPolicyToTarget(
        target,
        'default_public_interface_only',
        onFailure,
      ),
    ).toBe('failed');
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('does not fail closed when loosening cannot be applied', () => {
    const target = new FakeWebContents('disable_non_proxied_udp');
    target.failOnSet = true;
    const onFailure = jest.fn();
    expect(applyWebRTCPolicyToTarget(target, 'default', onFailure)).toBe(
      'failed',
    );
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('treats destroyed targets as neither applied nor failed', () => {
    const target = new FakeWebContents();
    target.destroyed = true;
    const onFailure = jest.fn();
    expect(
      applyWebRTCPolicyToTarget(target, 'disable_non_proxied_udp', onFailure),
    ).toBe('destroyed');
    expect(onFailure).not.toHaveBeenCalled();
  });
});

describe('WebRTCPopupTracker lifecycle', () => {
  it('applies the current policy to new and nested popups', () => {
    const tracker = new WebRTCPopupTracker();
    const popup = new FakeWebContents();
    const nested = new FakeWebContents();
    const applied: string[] = [];

    tracker.track(popup, target => {
      applied.push((target as FakeWebContents).policy);
      target.setWebRTCIPHandlingPolicy('default_public_interface_only');
    });
    popup.openPopup(nested);

    expect(tracker.size).toBe(2);
    expect(popup.policy).toBe('default_public_interface_only');
    expect(nested.policy).toBe('default_public_interface_only');
    expect(applied).toHaveLength(2);
  });

  it('updates popups that are already open when the policy changes', () => {
    const tracker = new WebRTCPopupTracker();
    const popup = new FakeWebContents();
    const nested = new FakeWebContents();
    tracker.track(popup, target => target.setWebRTCIPHandlingPolicy('default'));
    popup.openPopup(nested);

    const result = tracker.apply('disable_non_proxied_udp');
    expect(result).toEqual({ applied: 2, failed: 0 });
    expect(popup.policy).toBe('disable_non_proxied_udp');
    expect(nested.policy).toBe('disable_non_proxied_udp');
  });

  it('prunes destroyed popups and ignores duplicates', () => {
    const tracker = new WebRTCPopupTracker();
    const popup = new FakeWebContents();
    expect(tracker.track(popup)).toBe(true);
    expect(tracker.track(popup)).toBe(false);
    expect(tracker.size).toBe(1);

    popup.destroy();
    expect(tracker.size).toBe(0);
    expect(tracker.apply('default')).toEqual({ applied: 0, failed: 0 });
    expect(tracker.track(popup)).toBe(false);
  });

  it('reports failures while updating open popups', () => {
    const tracker = new WebRTCPopupTracker();
    const popup = new FakeWebContents('default');
    tracker.track(popup);
    popup.failOnSet = true;
    const onFailure = jest.fn();

    expect(tracker.apply('disable_non_proxied_udp', onFailure)).toEqual({
      applied: 0,
      failed: 1,
    });
    expect(onFailure).toHaveBeenCalledTimes(1);
  });
});

describe('WebRTCPolicyRegistry (main process)', () => {
  it('resolves dedicated partitions to the exact service policy', () => {
    const registry = new WebRTCPolicyRegistry();
    registry.setAll(
      [
        {
          serviceId: 'voice',
          partition: 'persist:service-voice',
          policy: 'default_public_and_private_interfaces',
        },
        {
          serviceId: 'chat',
          partition: 'persist:service-chat',
          policy: 'disable_non_proxied_udp',
        },
      ],
      'disable_non_proxied_udp',
    );
    expect(registry.policyForPartition('persist:service-voice')).toBe(
      'default_public_and_private_interfaces',
    );
    expect(registry.policyForService('voice')).toBe(
      'default_public_and_private_interfaces',
    );
  });

  it('uses the most restrictive policy for shared sessions', () => {
    const registry = new WebRTCPolicyRegistry();
    registry.setAll(
      [
        {
          serviceId: 'voice',
          partition: 'persist:general-session',
          policy: 'default',
        },
        {
          serviceId: 'chat',
          partition: 'persist:general-session',
          policy: 'default_public_interface_only',
        },
      ],
      'default',
    );
    // Before the renderer identifies the owning service, no service on the
    // shared session may run under a more permissive policy than its own.
    expect(registry.policyForPartition('persist:general-session')).toBe(
      'default_public_interface_only',
    );
  });

  it('fails closed for unknown services and partitions', () => {
    const registry = new WebRTCPolicyRegistry();
    registry.setAll([], 'default');
    expect(registry.getGlobalPolicy()).toBe('default');
    expect(registry.policyForService('unknown')).toBe(
      'disable_non_proxied_udp',
    );
    expect(registry.policyForPartition('persist:service-unknown')).toBe(
      'disable_non_proxied_udp',
    );
    expect(registry.policyForPartition('')).toBe('disable_non_proxied_udp');
  });

  it('resyncs when the global policy changes without touching overrides', () => {
    const registry = new WebRTCPolicyRegistry();
    registry.setAll(registryEntries('default'), 'default');
    expect(registry.policyForService('inheriting')).toBe('default');

    registry.setAll(
      registryEntries('disable_non_proxied_udp'),
      'disable_non_proxied_udp',
    );
    expect(registry.policyForService('inheriting')).toBe(
      'disable_non_proxied_udp',
    );
    expect(registry.policyForService('override')).toBe(
      'default_public_interface_only',
    );
  });
});

describe('resolveServiceWebviewPartition', () => {
  const sandboxes = [{ id: 'group-1', services: ['a', 'b'] }];

  it('uses the dedicated partition when sandboxed and not grouped', () => {
    expect(
      resolveServiceWebviewPartition({
        serviceId: 'c',
        servicePartition: 'persist:service-c',
        sandboxServicesEnabled: true,
        sandboxes,
      }),
    ).toBe('persist:service-c');
  });

  it('shares a partition within a sandbox group', () => {
    expect(
      resolveServiceWebviewPartition({
        serviceId: 'a',
        servicePartition: 'persist:service-a',
        sandboxServicesEnabled: true,
        sandboxes,
      }),
    ).toBe('persist:sandbox-group-1');
  });

  it('shares the general session when sandboxing is disabled', () => {
    expect(
      resolveServiceWebviewPartition({
        serviceId: 'a',
        servicePartition: 'persist:service-a',
        sandboxServicesEnabled: false,
        sandboxes,
      }),
    ).toBe('persist:general-session');
  });
});
