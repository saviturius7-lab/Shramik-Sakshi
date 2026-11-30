export type EnvironmentEventKind = 'verification' | 'inspection' | 'milestone';

export function triggerEnvironmentCelebration(kind: EnvironmentEventKind = 'verification'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('shramik-env-celebration', {
      detail: { kind },
    })
  );
}
