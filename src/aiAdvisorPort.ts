/**
 * Provider-agnostic AI Advisor port shared across sovereign FOSS workbenches,
 * replacing browser-side @google/genai calls with deterministic or local-router adapters.
 */
export interface AiAdvisorPort<TRequest, TResponse> {
  readonly adapterName: string;
  readonly requiresNetwork: boolean;
  suggest(request: TRequest): Promise<TResponse>;
}

export function isOfflineSovereignMode(): boolean {
  if (typeof globalThis === 'undefined') return true;
  const g = globalThis as Record<string, unknown>;
  return g.__PYCENTRIC_OFFLINE_ONLY__ !== false;
}
