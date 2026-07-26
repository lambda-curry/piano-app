// Noise gate.
//
// A robot vacuum measured 0.0015 RMS and still produced confident low-register
// note detections — steady broadband motor noise looks enough like sustained
// piano energy to fool frame-level output. Cheapest robust defence: learn what
// the room sounds like with nobody playing, then refuse to analyse anything that
// isn't clearly louder than that.
//
// Skipping inference below the gate is also the single biggest battery saving
// available, since it avoids a ~180ms model run many times a second.

export interface GateState {
  floor: number;
  threshold: number;
  open: boolean;
  calibrating: boolean;
  progress: number;
}

const MARGIN = 6; // playing must be ~6x the ambient floor
const ABSOLUTE_MIN = 0.004; // never trust anything this quiet, however quiet the room

export class NoiseGate {
  private floor = 0;
  private samples: number[] = [];
  private calibrating = false;
  private target = 0;
  private openUntil = 0;

  /** Listen to the room for `seconds` and set the floor from what it hears. */
  beginCalibration(seconds = 3, rateHz = 8): void {
    this.calibrating = true;
    this.samples = [];
    this.target = Math.max(1, Math.round(seconds * rateHz));
  }

  get threshold(): number {
    return Math.max(ABSOLUTE_MIN, this.floor * MARGIN);
  }

  get state(): GateState {
    return {
      floor: this.floor,
      threshold: this.threshold,
      open: performance.now() < this.openUntil,
      calibrating: this.calibrating,
      progress: this.target ? this.samples.length / this.target : 1,
    };
  }

  /**
   * @returns true when audio is loud enough to be worth analysing.
   */
  update(level: number): boolean {
    if (this.calibrating) {
      this.samples.push(level);
      if (this.samples.length >= this.target) {
        // 90th percentile rather than mean, so an occasional clank during
        // calibration raises the floor instead of being averaged away.
        const sorted = [...this.samples].sort((a, b) => a - b);
        this.floor = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
        this.calibrating = false;
      }
      return false;
    }

    if (level > this.threshold) {
      // Hold briefly so a note's decay doesn't chop the tail off mid-analysis.
      this.openUntil = performance.now() + 400;
      return true;
    }
    return performance.now() < this.openUntil;
  }

  reset(): void {
    this.floor = 0;
    this.samples = [];
    this.calibrating = false;
    this.openUntil = 0;
  }
}
