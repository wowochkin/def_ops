import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('размещает шесть этапов и четыре вкладки в одной строке', () => {
  const css = readFileSync('apps/editor/src/modern/kshvi/preparation/preparation.css', 'utf8');
  expect(css).toContain('.preparation-steps {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));');
  expect(css).toContain('.force-step-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));');
  expect(css).toContain('.preparation-steps { display: flex; overflow-x: auto; }');
  expect(css).toContain('.equipment-table-wrap table { width: max-content; min-width: 100%; }');
  expect(css).toContain('.equipment-table-wrap th, .equipment-table-wrap td { white-space: nowrap; }');
  expect(css.lastIndexOf('.equipment-table-wrap table { width: max-content; min-width: 100%; }'))
    .toBeGreaterThan(css.indexOf('.preparation-step-content table { width: 100%;'));
});
