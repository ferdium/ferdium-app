import {
  POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS,
  shouldSuppressNotificationsAfterResume,
} from '../../src/helpers/notification-helpers';

describe('shouldSuppressNotificationsAfterResume', () => {
  const resumedAtMs = 1_000;

  it('does not suppress notifications when the setting is disabled', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: false,
        serviceId: 'service-1',
        resumedAtMs,
        nowMs: 1_001,
      }),
    ).toBe(false);
  });

  it('does not suppress internal application notifications', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: null,
        resumedAtMs,
        nowMs: 1_001,
      }),
    ).toBe(false);
  });

  it('does not suppress notifications when no resume has been recorded', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: 'service-1',
        resumedAtMs: null,
        nowMs: 1_001,
      }),
    ).toBe(false);
  });

  it('suppresses service notifications inside the post-resume window', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: 'service-1',
        resumedAtMs,
        nowMs:
          resumedAtMs +
          POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS -
          1,
      }),
    ).toBe(true);
  });

  it('stops suppressing at the exact end of the window', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: 'service-1',
        resumedAtMs,
        nowMs: resumedAtMs + POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS,
      }),
    ).toBe(false);
  });

  it('does not suppress notifications after the window expires', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: 'service-1',
        resumedAtMs,
        nowMs:
          resumedAtMs + POST_RESUME_NOTIFICATION_SUPPRESSION_WINDOW_MS + 1,
      }),
    ).toBe(false);
  });

  it('does not suppress when the system clock moves backwards', () => {
    expect(
      shouldSuppressNotificationsAfterResume({
        enabled: true,
        serviceId: 'service-1',
        resumedAtMs,
        nowMs: resumedAtMs - 1,
      }),
    ).toBe(false);
  });
});
