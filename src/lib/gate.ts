type Waiting = { go: () => void };

/**
 * A line at the door. When thousands press Start together, taking them all at once makes every request
 * slow until none finishes in time. This lets a few in, and the rest wait their turn.
 * Someone who has already given up is skipped, so no work is done for them.
 */
export class Gate {
  private inside = 0;
  private line: Waiting[] = [];
  constructor(private places: number, private longestWaitMs: number) {}

  /** The result of `run`, or undefined when the wait was too long or the caller left. */
  async pass<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T | undefined> {
    if (!(await this.enter(signal))) return undefined;
    try {
      return await run();
    } finally {
      const next = this.line.shift();
      // The place goes straight to the next in line, so nobody can slip in between.
      if (next) next.go(); else this.inside--;
    }
  }

  private enter(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    if (this.inside < this.places) { this.inside++; return Promise.resolve(true); }
    return new Promise((done) => {
      const finish = (entered: boolean) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", leave);
        done(entered);
      };
      const waiting = { go: () => finish(true) };
      const leave = () => { this.line = this.line.filter((w) => w !== waiting); finish(false); };
      const timer = setTimeout(leave, this.longestWaitMs);
      signal.addEventListener("abort", leave);
      this.line.push(waiting);
    });
  }
}
