import { describe, expect, it, vi } from 'vitest';
import {
  COMMAND_AUDIO_OUT_KEY,
  createCommandAudio,
  type AudioContextLike,
} from '../src/modern/kshvi/command/audio/command-audio';
import {
  assignmentFromOrder,
  assignmentProblem,
  monitorOrder,
  popupFeatures,
  readPlacement,
  writePlacement,
  type DisplayInfo,
} from '../src/modern/kshvi/command/screen-setup';

const display = (id: string, left: number): DisplayInfo => ({ id, label: id, left, top: 0, width: 1920, height: 1080, primary: left === 0 });
const displays = [display('a', 0), display('b', 1920), display('c', 3840)];

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe('настройка экранов пульта', () => {
  it('порядок мониторов: назначенные экраны первыми, свободные мониторы заполняют пропуски', () => {
    expect(monitorOrder({ 1: 'c', 2: 'a', 3: 'b' }, displays)).toEqual(['c', 'a', 'b']);
    expect(monitorOrder({ 2: 'a' }, displays)).toEqual(['b', 'a', 'c']);
    expect(assignmentFromOrder(['c', 'нет', 'a'], displays)).toEqual({ 1: 'c', 2: 'a', 3: 'b' });
  });

  it('один монитор на два экрана — раскладка не применяется', () => {
    expect(assignmentProblem({ 1: 'a', 2: 'a' })).toMatch(/Один монитор/);
    expect(assignmentProblem({ 1: 'a', 2: 'b' })).toBeNull();
  });

  it('размещение окон хранится и даёт окно во весь выбранный монитор; испорченная запись не мешает', () => {
    const storage = memoryStorage();
    writePlacement({ 2: displays[1]!, 3: displays[2]! }, storage);
    expect(readPlacement(storage)).toEqual({ 2: displays[1], 3: displays[2] });
    expect(popupFeatures(readPlacement(storage)[2])).toBe('popup=yes,left=1920,top=0,width=1920,height=1080');
    expect(popupFeatures(undefined)).toBe('popup=yes,width=1920,height=1080');
    expect(readPlacement(memoryStorage({ 'def_ops.command.screens': '{не JSON' }))).toEqual({});
  });

  it('звук пульта выводится на выбранное устройство', async () => {
    const setSinkId = vi.fn(async () => undefined);
    const context = {
      currentTime: 0,
      state: 'running',
      createOscillator: vi.fn(),
      createGain: vi.fn(),
      resume: async () => undefined,
      close: async () => undefined,
      setSinkId,
    } as unknown as AudioContextLike;
    const audio = createCommandAudio({
      createContext: () => context,
      storage: memoryStorage({ [COMMAND_AUDIO_OUT_KEY]: 'tv-2' }),
    });
    await audio.unlock();
    audio.setMuted(true);
    audio.setMuted(false);
    // Устройство применяется при первом обращении к звуку.
    try { audio.cue('NEW_EVENT'); } catch { /* заглушка контекста не играет тон */ }
    expect(setSinkId).toHaveBeenCalledWith('tv-2');
    audio.dispose();
  });
});
