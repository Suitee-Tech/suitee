import type { Locator, Page } from '@playwright/test';

/**
 * Waits for CSS animations/transitions and two layout frames on a target locator
 * or the document instead of sleeping with fixed `waitForTimeout` durations.
 */
export async function waitForSettledUi(
  page: Page,
  target?: Locator,
  options: { timeoutMs?: number } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 2000;

  if (target) {
    await target.evaluate(
      (element, ms) =>
        new Promise<void>((resolve) => {
          const finish = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          const timer = window.setTimeout(finish, ms);
          const animations = element.getAnimations({ subtree: true });
          if (animations.length === 0) {
            window.clearTimeout(timer);
            finish();
            return;
          }
          void Promise.allSettled(animations.map((anim) => anim.finished)).then(() => {
            window.clearTimeout(timer);
            finish();
          });
        }),
      timeoutMs,
    );
    return;
  }

  await page.evaluate(
    (ms) =>
      new Promise<void>((resolve) => {
        const finish = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        const timer = window.setTimeout(finish, ms);
        const animations = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
        if (animations.length === 0) {
          window.clearTimeout(timer);
          finish();
          return;
        }
        void Promise.allSettled(animations.map((anim) => anim.finished)).then(() => {
          window.clearTimeout(timer);
          finish();
        });
      }),
    timeoutMs,
  );
}
