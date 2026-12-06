/**
 * Event tallies for the Monitor.
 *
 * Kept out of the app so the counting rules — bounded memory, stable ordering,
 * reset semantics — can be tested without a DOM.
 */
export interface ChannelCount {
  name: string;
  count: number;
  /** Fraction of the total, 0..1. */
  share: number;
}

const MAX_CHANNELS = 64;

export class ChannelTally {
  private readonly counts = new Map<string, number>();
  private recorded = 0;
  private dropped = 0;

  record(name: string): void {
    const current = this.counts.get(name);
    if (current === undefined) {
      if (this.counts.size >= MAX_CHANNELS) {
        // A new channel beyond the cap is counted, not stored: the total stays
        // honest and memory stays bounded.
        this.dropped += 1;
        this.recorded += 1;
        return;
      }
      this.counts.set(name, 1);
    } else {
      this.counts.set(name, current + 1);
    }
    this.recorded += 1;
  }

  get total(): number {
    return this.recorded;
  }

  /** Channels the cap pushed out; they are in the total but not in the list. */
  get hidden(): number {
    return this.counts.size === 0 ? 0 : Math.max(0, this.dropped);
  }

  get size(): number {
    return this.counts.size;
  }

  top(limit = 8): ChannelCount[] {
    const total = Math.max(1, this.recorded);
    return [...this.counts.entries()]
      .map(([name, count]) => ({ name, count, share: count / total }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.name < b.name ? -1 : 1;
      })
      .slice(0, limit);
  }

  reset(): void {
    this.counts.clear();
    this.recorded = 0;
    this.dropped = 0;
  }

  snapshot(): Record<string, number> {
    return Object.fromEntries([...this.counts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
  }
}
