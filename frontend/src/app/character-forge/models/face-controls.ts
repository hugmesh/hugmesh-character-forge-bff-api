import {
  Char3dRig, RIG_OFFSET_MAX, RIG_SCALE_MAX, RIG_SCALE_MIN, RigJoint, Triple,
} from './char3d-config';

/**
 * The face, in words. Each slider moves one or two joints of the config's `rig`
 * together (both eyes, both brows, both ears), so a face saves with the
 * character without any new field in the contract.
 */
export interface FaceControl {
  id: string;
  label: string;
  low: string;
  high: string;
  joints: readonly RigJoint[];
  kind: 'offset' | 'scale';
  axes: readonly (0 | 1 | 2)[];
  /** Move the right-hand joint the opposite way (spacing). */
  mirror?: boolean;
  min: number;
  max: number;
  step: number;
}

export interface FaceGroup {
  title: string;
  controls: readonly FaceControl[];
}

const EYES = ['eye_l', 'eye_r'] as const;
const BROWS = ['brow_l', 'brow_r'] as const;
const EARS = ['ear_l', 'ear_r'] as const;

type Shape = Pick<FaceControl, 'id' | 'label' | 'low' | 'high' | 'joints' | 'axes'>;

const size = (c: Shape): FaceControl =>
  ({ ...c, kind: 'scale', min: RIG_SCALE_MIN, max: RIG_SCALE_MAX, step: 0.05 });

/** `reach` stays well inside the contract's limit: past it a feature leaves the face. */
const move = (c: Shape & { mirror?: boolean }, reach: number): FaceControl => ({
  ...c, kind: 'offset', min: -Math.min(reach, RIG_OFFSET_MAX), max: Math.min(reach, RIG_OFFSET_MAX),
  step: 0.002,
});

export const FACE_GROUPS: readonly FaceGroup[] = [
  {
    title: 'Eyes',
    controls: [
      size({ id: 'eye-width', label: 'Eye width', low: 'narrow', high: 'wide', joints: EYES, axes: [0] }),
      size({ id: 'eye-height', label: 'Eye height', low: 'short', high: 'tall', joints: EYES, axes: [1] }),
      move({ id: 'eye-position', label: 'Eye position', low: 'low', high: 'high', joints: EYES, axes: [1] }, 0.05),
      move({ id: 'eye-spacing', label: 'Eye spacing', low: 'close', high: 'apart', joints: EYES, axes: [0], mirror: true }, 0.03),
    ],
  },
  {
    title: 'Brows',
    controls: [
      size({ id: 'brow-width', label: 'Brow length', low: 'short', high: 'long', joints: BROWS, axes: [0] }),
      size({ id: 'brow-thickness', label: 'Brow thickness', low: 'thin', high: 'thick', joints: BROWS, axes: [1] }),
      move({ id: 'brow-position', label: 'Brow position', low: 'low', high: 'high', joints: BROWS, axes: [1] }, 0.05),
    ],
  },
  {
    title: 'Mouth',
    controls: [
      size({ id: 'mouth-width', label: 'Mouth width', low: 'small', high: 'wide', joints: ['jaw'], axes: [0] }),
      move({ id: 'mouth-position', label: 'Mouth position', low: 'low', high: 'high', joints: ['jaw'], axes: [1] }, 0.04),
    ],
  },
  {
    title: 'Ears',
    controls: [
      size({ id: 'ear-size', label: 'Ear size', low: 'small', high: 'large', joints: EARS, axes: [0, 1, 2] }),
      move({ id: 'ear-position', label: 'Ear position', low: 'low', high: 'high', joints: EARS, axes: [1] }, 0.06),
      move({ id: 'ear-spacing', label: 'Ear spacing', low: 'close', high: 'apart', joints: EARS, axes: [0], mirror: true }, 0.05),
    ],
  },
];

/** The slider's position for a rig (the first joint speaks for the pair). */
export function readFaceControl(rig: Char3dRig | undefined, control: FaceControl): number {
  const entry = rig?.[control.joints[0]];
  const rest = control.kind === 'scale' ? 1 : 0;
  return entry?.[control.kind]?.[control.axes[0]] ?? rest;
}

/** The rig after moving one slider. Everything the slider does not own is kept. */
export function writeFaceControl(
  rig: Char3dRig | undefined, control: FaceControl, value: number,
): Char3dRig {
  const next: Char3dRig = { ...(rig ?? {}) };
  const clamped = Math.min(control.max, Math.max(control.min, value));
  control.joints.forEach((joint, index) => {
    const entry = next[joint] ?? {};
    const triple = [...(entry[control.kind] ?? (control.kind === 'scale' ? [1, 1, 1] : [0, 0, 0]))] as Triple;
    for (const axis of control.axes) {
      triple[axis] = control.mirror && index === 1 ? -clamped : clamped;
    }
    next[joint] = { ...entry, [control.kind]: triple };
  });
  return next;
}
