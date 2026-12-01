import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMMAND_BACKGROUND,
  COMMAND_SEMANTICS,
  colorDistance,
  contrastRatio,
  semanticColor,
  simulateColorBlind,
  type CommandSemanticId,
} from '../src/modern/kshvi/command/palette';

const COMMAND_ROOT = 'apps/editor/src/modern/kshvi/command';

const ids = Object.keys(COMMAND_SEMANTICS) as CommandSemanticId[];
const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const));

const SEMANTIC_CSS: Record<CommandSemanticId, string> = {
  OWN: '--cmd-own',
  ENEMY: '--cmd-enemy',
  UNCONFIRMED: '--cmd-unconfirmed',
  PLAN_BROKEN: '--cmd-plan-broken',
  DEADLINE: '--cmd-deadline',
};

const COLOR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|(?:rgb|rgba|hsla?)\(\s*[^)]*\)/g;

const ALLOWED_COLOR_FILES = new Set(['palette.ts', 'command-tokens.css']);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
  const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full));
    else if (/\.(css|tsx?|html)$/i.test(entry)) out.push(full);
  }
  return out;
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase();
}

describe('палитра командного пункта', () => {
  it('контраст каждого цвета с фоном не ниже 4,5', () => {
    for (const id of ids) {
      expect(contrastRatio(semanticColor(id), COMMAND_BACKGROUND), id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(['protanopia', 'deuteranopia', 'tritanopia'] as const)(
    'при %s любые два смысла различимы (ΔE ≥ 20)',
    (vision) => {
      for (const [a, b] of pairs) {
        const d = colorDistance(
          simulateColorBlind(semanticColor(a), vision),
          simulateColorBlind(semanticColor(b), vision),
        );
        expect(d, `${a}/${b}`).toBeGreaterThanOrEqual(20);
      }
    },
  );

  it('цвет — не единственный носитель: глифы различны, неподтверждённое — пунктир', () => {
    expect(new Set(ids.map((id) => COMMAND_SEMANTICS[id].glyph)).size).toBe(ids.length);
    expect(COMMAND_SEMANTICS.UNCONFIRMED.dash).toBe('dashed');
  });

  it('токены CSS совпадают с палитрой', () => {
    const css = readFileSync(`${COMMAND_ROOT}/command-tokens.css`, 'utf8');
    for (const id of ids) {
      const varName = SEMANTIC_CSS[id];
      const match = css.match(new RegExp(`${varName}:\\s*([^;\\n]+)`));
      expect(match, varName).toBeTruthy();
      expect(normalizeHex(match![1]!)).toBe(normalizeHex(semanticColor(id)));
    }
    const bg = css.match(/--cmd-bg:\s*([^;\n]+)/);
    expect(bg).toBeTruthy();
    expect(normalizeHex(bg![1]!)).toBe(normalizeHex(COMMAND_BACKGROUND));
  });

  it('литералов цвета (#hex, rgb(, hsl() нет нигде под command/, кроме palette.ts и command-tokens.css', () => {
    expect(existsSync(COMMAND_ROOT)).toBe(true);
    const offenders: string[] = [];
    for (const file of walk(COMMAND_ROOT)) {
      const base = file.split('/').pop() ?? file;
      if (ALLOWED_COLOR_FILES.has(base)) continue;
      const rel = relative(COMMAND_ROOT, file);
      const text = readFileSync(file, 'utf8');
      const hits = text.match(COLOR_LITERAL);
      if (hits?.length) offenders.push(`${rel}: ${[...new Set(hits)].join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });
});