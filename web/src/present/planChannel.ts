// Same-origin messaging between the playlist presenter and its notes window (no server involved).
export type PlanMessage =
  | { type: 'state'; index: number; total: number; startedAt: number }
  | { type: 'hello' }
  | { type: 'goto'; index: number }
  | { type: 'next' }
  | { type: 'prev' };

export const planChannelName = (playlistId: string) => `classdeck-plan-${playlistId}`;

export function openPlanChannel(playlistId: string, onMessage: (m: PlanMessage) => void) {
  if (!('BroadcastChannel' in window)) return { post: () => {}, close: () => {} };
  const ch = new BroadcastChannel(planChannelName(playlistId));
  ch.onmessage = (e) => {
    const m = e.data as PlanMessage;
    if (m && typeof m.type === 'string') onMessage(m);
  };
  return { post: (m: PlanMessage) => ch.postMessage(m), close: () => ch.close() };
}
