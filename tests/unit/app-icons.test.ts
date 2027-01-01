import sharp from 'sharp';
import { expect, it } from 'vitest';

const OLIVE = [0x19, 0x3f, 0x33];

it.each([192, 512])('the %ipx app icon is olive to its edges and keeps the sprig inside the area phones never crop', async (size) => {
  const { data, info } = await sharp(`public/icon-${size}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([size, size]);
  expect([...data.subarray(0, 3)]).toEqual(OLIVE);

  // Android may crop an icon to a circle whose radius is 40% of the icon width.
  let furthest = 0;
  for (let index = 0; index < size * size; index += 1) {
    if (Math.abs(data[index * 3]! - OLIVE[0]!) < 40) continue;
    furthest = Math.max(furthest, Math.hypot((index % size) - size / 2, Math.floor(index / size) - size / 2));
  }
  expect(furthest).toBeGreaterThan(size * 0.25);
  expect(furthest).toBeLessThanOrEqual(size * 0.4);
});
