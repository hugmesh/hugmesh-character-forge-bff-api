import { ForgeExpression } from '../models/char3d-config';

/**
 * A face pose: the numbers the engine moves the eyes, lids, brows and mouth by.
 * TWIN of `POSE_RANGES` and `EXPRESSION_PRESETS` in the engine's
 * character_assembler.gd (hugmesh-games, games/character-forge). The engine
 * clamps every value again and drops keys it does not know.
 */
export interface ExpressionPose {
  brow_tilt?: number;
  brow_raise?: number;
  eye_open?: number;
  eye_l?: number;
  eye_r?: number;
  lid_delta?: number;
  lid_tilt?: number;
  mouth?: number;
  mouth_w?: number;
  mouth_skew?: number;
  mouth_wave?: number;
  jaw_base?: number;
  head_tilt?: number;
  ear_pitch?: number;
  blush?: boolean;
  brow_asym?: boolean;
  closed?: 'smile' | 'rest';
}

type NumericKey = Exclude<keyof ExpressionPose, 'blush' | 'brow_asym' | 'closed'>;

export const POSE_RANGES: Readonly<Record<NumericKey, readonly [number, number]>> = {
  brow_tilt: [-35, 35],
  brow_raise: [-0.03, 0.04],
  eye_open: [0, 1.5],
  eye_l: [0, 1.5],
  eye_r: [0, 1.5],
  lid_delta: [-20, 40],
  lid_tilt: [-25, 25],
  mouth: [-1, 1],
  mouth_w: [0.4, 1.5],
  mouth_skew: [-1, 1],
  mouth_wave: [0, 1],
  jaw_base: [0, 1],
  head_tilt: [-15, 15],
  ear_pitch: [-25, 30],
};

export const EXPRESSION_PRESETS: Readonly<Record<ForgeExpression, ExpressionPose>> = {
  neutral: { mouth: 0.3 },
  happy: { jaw_base: 0.6, brow_raise: 0.012, ear_pitch: -14, lid_delta: -4, mouth: 1, mouth_w: 1.25 },
  sad: {
    brow_tilt: 20, brow_raise: 0.006, ear_pitch: 24, eye_open: 0.85, head_tilt: -4,
    lid_delta: 14, lid_tilt: 16, mouth: -1, mouth_w: 0.9,
  },
  angry: {
    brow_tilt: -26, brow_raise: -0.012, eye_open: 0.9, jaw_base: 0.2, ear_pitch: 12,
    lid_delta: 20, lid_tilt: -20, mouth: -0.9,
  },
  surprised: {
    brow_raise: 0.03, eye_open: 1.3, jaw_base: 1, ear_pitch: -20, lid_delta: -14,
    mouth: 0, mouth_w: 0.55,
  },
  embarrassed: {
    blush: true, eye_open: 0.9, head_tilt: 6, brow_tilt: 16, lid_delta: 10, lid_tilt: 8,
    mouth: 0, mouth_w: 0.8, mouth_wave: 1,
  },
  thinking: {
    brow_asym: true, eye_open: 0.95, head_tilt: 8, lid_delta: 9, mouth: -0.3,
    mouth_w: 0.6, mouth_skew: 0.35,
  },
  wink: {
    eye_l: 0.08, closed: 'smile', jaw_base: 0.45, ear_pitch: -10, lid_delta: 0, mouth: 1,
    mouth_w: 1.1,
  },
  sleepy: {
    eye_open: 0.1, closed: 'rest', head_tilt: -6, jaw_base: 0.25, ear_pitch: 20,
    lid_delta: 26, mouth: 0, mouth_w: 0.5,
  },
  smug: { brow_asym: true, eye_open: 0.9, head_tilt: -5, lid_delta: 24, mouth: 0.7, mouth_skew: 0.6 },
};

/** One slider of the expression maker. */
export interface PoseControl {
  key: NumericKey;
  label: string;
  /** What the two ends of the slider mean. */
  low: string;
  high: string;
  step: number;
  /** The value of a pose that does not mention the key. */
  rest: number;
}

export const POSE_GROUPS: readonly { title: string; controls: readonly PoseControl[] }[] = [
  {
    title: 'Eyes',
    controls: [
      // eye_l is the character's own left eye, which is on the right of the screen.
      { key: 'eye_r', label: 'Eye on the left', low: 'shut', high: 'wide', step: 0.05, rest: 1 },
      { key: 'eye_l', label: 'Eye on the right', low: 'shut', high: 'wide', step: 0.05, rest: 1 },
      { key: 'lid_delta', label: 'Eyelids', low: 'lifted', high: 'heavy', step: 1, rest: 0 },
      { key: 'lid_tilt', label: 'Eyelid slant', low: 'fierce', high: 'gentle', step: 1, rest: 0 },
    ],
  },
  {
    title: 'Brows',
    controls: [
      { key: 'brow_tilt', label: 'Brow slant', low: 'angry', high: 'worried', step: 1, rest: 0 },
      { key: 'brow_raise', label: 'Brow height', low: 'low', high: 'raised', step: 0.002, rest: 0 },
    ],
  },
  {
    title: 'Mouth',
    controls: [
      { key: 'mouth', label: 'Mouth curve', low: 'frown', high: 'smile', step: 0.05, rest: 0 },
      { key: 'jaw_base', label: 'Mouth open', low: 'closed', high: 'open', step: 0.05, rest: 0 },
      { key: 'mouth_w', label: 'Mouth width', low: 'small', high: 'wide', step: 0.05, rest: 1 },
      { key: 'mouth_skew', label: 'Smirk', low: 'left', high: 'right', step: 0.05, rest: 0 },
      { key: 'mouth_wave', label: 'Wobble', low: 'steady', high: 'wobbly', step: 0.05, rest: 0 },
    ],
  },
  {
    title: 'Head',
    controls: [
      { key: 'head_tilt', label: 'Head tilt', low: 'one side', high: 'the other', step: 1, rest: 0 },
      { key: 'ear_pitch', label: 'Ears', low: 'perked', high: 'drooped', step: 1, rest: 0 },
    ],
  },
];

/**
 * A pose with `eye_open` spread onto the two eyes, so the maker always edits
 * one number per eye.
 */
export function editablePose(pose: ExpressionPose): ExpressionPose {
  const { eye_open, ...rest } = pose;
  const both = eye_open ?? 1;
  return { ...rest, eye_l: pose.eye_l ?? both, eye_r: pose.eye_r ?? both };
}

/** Clamp and whitelist a pose that came out of storage. */
export function normalizePose(raw: unknown): ExpressionPose {
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: ExpressionPose = {};
  for (const key of Object.keys(POSE_RANGES) as NumericKey[]) {
    const v = source[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      const [lo, hi] = POSE_RANGES[key];
      out[key] = Math.min(hi, Math.max(lo, v));
    }
  }
  for (const key of ['blush', 'brow_asym'] as const) {
    if (typeof source[key] === 'boolean') {
      out[key] = source[key];
    }
  }
  if (source['closed'] === 'smile' || source['closed'] === 'rest') {
    out.closed = source['closed'];
  }
  return out;
}
