import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/imageCrop.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { cropPixelBounds } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
test('recadrage respecte les bords et refuse les zones vides', () => {
  assert.deepEqual(cropPixelBounds(1000, 2000, { left: 25, right: 75, top: 0, bottom: 90 }), { x: 250, y: 0, width: 500, height: 1800 });
  assert.throws(() => cropPixelBounds(100, 100, { left: 90, right: 91, top: 0, bottom: 100 }));
  assert.throws(() => cropPixelBounds(100, 100, { left: -1, right: 90, top: 0, bottom: 100 }));
});
