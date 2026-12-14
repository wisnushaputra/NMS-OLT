export type QueuePriority = 'HIGH' | 'LOW';

interface QueuedTask<T> {
  priority: QueuePriority;
  fn: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

interface OltLaneState {
  running: boolean;
  high: Array<QueuedTask<unknown>>;
  low: Array<QueuedTask<unknown>>;
}

/**
 * Serializes OLT access per oltId (max 1 active Telnet/driver session per OLT)
 * and guarantees HIGH-priority Live Refresh tasks preempt LOW-priority background batches.
 */
export class OltPriorityQueue {
  private readonly lanes = new Map<number, OltLaneState>();

  private getLane(oltId: number): OltLaneState {
    let lane = this.lanes.get(oltId);
    if (!lane) {
      lane = { running: false, high: [], low: [] };
      this.lanes.set(oltId, lane);
    }
    return lane;
  }

  enqueue<T>(oltId: number, priority: QueuePriority, fn: () => Promise<T>): Promise<T> {
    const lane = this.getLane(oltId);
    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask<unknown> = {
        priority,
        fn,
        resolve: resolve as (v: unknown) => void,
        reject
      };
      if (priority === 'HIGH') {
        lane.high.push(task);
      } else {
        lane.low.push(task);
      }
      this.drain(oltId);
    });
  }

  private drain(oltId: number): void {
    const lane = this.getLane(oltId);
    if (lane.running) return;

    const next = lane.high.shift() ?? lane.low.shift();
    if (!next) return;

    lane.running = true;
    void next
      .fn()
      .then(
        (res) => next.resolve(res),
        (err) => next.reject(err)
      )
      .finally(() => {
        lane.running = false;
        this.drain(oltId);
      });
  }

  pendingCount(oltId: number): number {
    const lane = this.lanes.get(oltId);
    if (!lane) return 0;
    return lane.high.length + lane.low.length + (lane.running ? 1 : 0);
  }
}
