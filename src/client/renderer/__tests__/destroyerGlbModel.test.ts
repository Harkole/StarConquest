import { describe, expect, it } from 'vitest';
import {
  DESTROYER_CANONICAL_LENGTH,
  DESTROYER_GLB_FILENAME,
  DESTROYER_GLB_YAW_OFFSET,
  resolvePublicModelUrl,
} from '../destroyerGlbModel.ts';

describe('destroyerGlbModel', () => {
  it('resolves model URLs for both dev root and GitHub Pages base paths', () => {
    expect(resolvePublicModelUrl(DESTROYER_GLB_FILENAME, '/')).toBe(
      '/models/destroyer.glb',
    );
    expect(resolvePublicModelUrl(DESTROYER_GLB_FILENAME, '/StarConquest/')).toBe(
      '/StarConquest/models/destroyer.glb',
    );
    expect(resolvePublicModelUrl(DESTROYER_GLB_FILENAME, '/StarConquest')).toBe(
      '/StarConquest/models/destroyer.glb',
    );
  });

  it('uses canonical Destroyer length and +90deg yaw alignment', () => {
    expect(DESTROYER_CANONICAL_LENGTH).toBe(4.8);
    expect(DESTROYER_GLB_YAW_OFFSET).toBeCloseTo(Math.PI / 2, 5);
  });
});
