/** The parts of a browser deviceorientation event used here. */
export interface OrientationReading {
  type: string;
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute?: boolean;
  /** iOS only: compass heading of the top of the phone. */
  webkitCompassHeading?: number | null;
  /** iOS only: negative when the heading can't be trusted. */
  webkitCompassAccuracy?: number | null;
}

interface Angles {
  alpha: number;
  beta: number;
  gamma: number;
}

/** iOS reports where the TOP of the phone points, so its readings are compared
 * with the top, not the camera. Held almost upright the top points at the sky
 * and the reading is shaky: below this sideways reach (about 15 degrees of
 * lean) it's only used until a better one arrives. */
const MIN_TOP_HORIZONTAL = 0.25;
/** Share of each compass reading blended into the correction (readings come
 * ~60 times a second), so passing cars and railings don't swing the guide. */
const BLEND = 0.03;
/** With no relative reading for this long, the phone only sends absolute ones. */
const RELATIVE_STALE_MS = 500;
/** Sideways reach below which the camera is facing the floor or sky, with no heading. */
const MIN_HORIZONTAL = 0.2;

const rad = (deg: number) => (deg * Math.PI) / 180;
const norm360 = (deg: number) => ((deg % 360) + 360) % 360;
const delta = (from: number, to: number) => ((to - from + 540) % 360) - 180;

/** Heading the back camera points, from all three angles. `360 - alpha` is only
 * right for a phone lying flat: held up, tilting it sideways moves alpha too. */
function cameraHeading({ alpha, beta, gamma }: Angles): { deg: number; horizontal: number } {
  const [a, b, g] = [rad(alpha), rad(beta), rad(gamma)];
  const east = -(Math.cos(a) * Math.sin(g) + Math.cos(g) * Math.sin(a) * Math.sin(b));
  const north = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b));
  return { deg: norm360((Math.atan2(east, north) * 180) / Math.PI), horizontal: Math.hypot(east, north) };
}

/** Heading the top edge of the phone points. */
function topHeading({ alpha, beta }: Angles): { deg: number; horizontal: number } {
  const [a, b] = [rad(alpha), rad(beta)];
  const east = -Math.cos(b) * Math.sin(a);
  const north = Math.cos(a) * Math.cos(b);
  return { deg: norm360((Math.atan2(east, north) * 180) / Math.PI), horizontal: Math.hypot(east, north) };
}

/**
 * Works out which way the phone's camera really points.
 *
 * Phones send two kinds of reading: a smooth "relative" one whose zero is
 * wherever the phone happened to start, and a compass one that knows north.
 * The relative one drives every frame; the compass only sets the correction
 * between the two. Using a relative reading as if it knew north is what sent
 * the ribbon off in a random direction on Android.
 */
export class CameraHeadingTracker {
  /** True once a compass reading has arrived. Until then `heading` means nothing. */
  calibrated = false;
  /** Degrees clockwise from magnetic north. */
  heading = 0;
  /** The reading to pose the 3D camera with, in the same frame as `heading`. */
  angles: Angles = { alpha: 0, beta: 0, gamma: 0 };
  private offset = 0;
  /** The correction came from a reading that could be fully trusted. */
  private trusted = false;
  private lastRelative: Angles | null = null;
  private lastRelativeAt = -Infinity;

  add(e: OrientationReading, nowMs: number): void {
    if (typeof e.alpha !== "number") return;
    const angles: Angles = { alpha: e.alpha, beta: e.beta ?? 0, gamma: e.gamma ?? 0 };
    const camera = cameraHeading(angles);
    const compass = e.webkitCompassHeading;
    const isAbsolute = typeof compass !== "number" && (e.absolute === true || e.type === "deviceorientationabsolute");

    if (isAbsolute) {
      if (this.lastRelative && nowMs - this.lastRelativeAt < RELATIVE_STALE_MS) {
        const relative = cameraHeading(this.lastRelative);
        if (camera.horizontal > MIN_HORIZONTAL && relative.horizontal > MIN_HORIZONTAL) {
          this.correct(delta(relative.deg, camera.deg), true);
        }
        return;
      }
      // Only absolute readings so far: they already know north.
      this.offset = 0;
      this.trusted = false;
      this.calibrated = true;
      this.angles = angles;
      this.heading = camera.deg;
      return;
    }

    if (typeof compass === "number") {
      if (compass >= 0 && (e.webkitCompassAccuracy ?? 0) >= 0) {
        const top = topHeading(angles);
        this.correct(delta(top.deg, compass), top.horizontal >= MIN_TOP_HORIZONTAL);
      }
    } else {
      // A first relative reading after absolute-only ones has its own zero.
      if (!this.lastRelative) this.calibrated = false;
      this.lastRelative = angles;
      this.lastRelativeAt = nowMs;
    }
    this.angles = angles;
    this.heading = norm360(camera.deg + this.offset);
  }

  private correct(offset: number, trusted: boolean): void {
    if (this.trusted && !trusted) return;
    const first = !this.calibrated || (trusted && !this.trusted);
    this.offset = first ? offset : this.offset + delta(this.offset, offset) * BLEND;
    this.calibrated = true;
    this.trusted = trusted;
  }
}
