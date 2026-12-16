import type { VelaPlaybackItem, VelaPlaybackQueue } from "./types";

/** Queue stays flat; episode progression is represented by adjacent items. */
export function createPlaybackQueue(
  items: VelaPlaybackItem[],
  autoplay = true,
  currentIndex = 0,
): VelaPlaybackQueue {
  const safeIndex = items.length === 0
    ? 0
    : Math.min(Math.max(0, currentIndex), items.length - 1);

  return {
    id: createQueueId(),
    items: [...items],
    currentIndex: safeIndex,
    autoplay,
  };
}

export function getCurrentQueueItem(
  queue: VelaPlaybackQueue,
): VelaPlaybackItem | undefined {
  return queue.items[queue.currentIndex];
}

export function getNextQueueItem(
  queue: VelaPlaybackQueue,
): VelaPlaybackItem | undefined {
  return queue.items[queue.currentIndex + 1];
}

export function moveQueueTo(
  queue: VelaPlaybackQueue,
  index: number,
): VelaPlaybackQueue {
  if (index < 0 || index >= queue.items.length) return queue;
  return { ...queue, currentIndex: index };
}

function createQueueId(): string {
  return `vela-queue-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
