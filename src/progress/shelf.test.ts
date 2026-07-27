import { beforeEach, describe, expect, it } from 'vitest';
import { addToShelf, onShelf, removeFromShelf, shelfItems, shelfProgress } from './shelf';
import { recordSession } from './store';
import type { StepResult } from '../engine/matcher';

const result = (expected: number[], outcome: StepResult['outcome'] = 'correct'): StepResult => ({
  stepIndex: 0,
  outcome,
  expected,
  played: expected,
  hesitationMs: 200,
});

beforeEach(() => {
  const map = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
});

describe('putting things on the shelf', () => {
  it('adds a piece you want to play', () => {
    addToShelf('twinkle', 'wanted');
    expect(onShelf('twinkle')).toBe(true);
    expect(shelfItems()[0].reason).toBe('wanted');
  });

  it('does not duplicate a piece added twice', () => {
    addToShelf('twinkle', 'wanted');
    addToShelf('twinkle', 'wanted');
    expect(shelfItems()).toHaveLength(1);
  });

  it('upgrades wanted to practising once it has been played', () => {
    addToShelf('twinkle', 'wanted');
    addToShelf('twinkle', 'practising');
    expect(shelfItems()[0].reason).toBe('practising');
  });

  it('never downgrades practising back to wanted', () => {
    // Having played something is the more interesting fact, and starring it
    // afterwards shouldn't discard that.
    addToShelf('twinkle', 'practising');
    addToShelf('twinkle', 'wanted');
    expect(shelfItems()[0].reason).toBe('practising');
  });

  it('takes a piece off again', () => {
    addToShelf('twinkle', 'wanted');
    removeFromShelf('twinkle');
    expect(onShelf('twinkle')).toBe(false);
  });
});

describe('the order things are read in', () => {
  it('puts what is underway above what is merely wanted', () => {
    addToShelf('wanted-one', 'wanted');
    addToShelf('underway', 'practising');

    expect(shelfItems().map((i) => i.pieceId)).toEqual(['underway', 'wanted-one']);
  });

  it('settles learned pieces at the bottom', () => {
    addToShelf('learned-one', 'practising');
    addToShelf('underway', 'practising');
    // A full clean run-through is what counts as learned.
    recordSession('learned-one', [result([60]), result([62])], 2);

    const order = shelfItems().map((i) => i.pieceId);
    expect(order[order.length - 1]).toBe('learned-one');
    expect(shelfItems().find((i) => i.pieceId === 'learned-one')?.learned).toBe(true);
  });
});

describe('progress shown on the shelf', () => {
  it('is zero for something never played', () => {
    addToShelf('fresh', 'wanted');
    expect(shelfProgress(shelfItems()[0])).toBe(0);
  });

  it('reflects how far through the piece you got', () => {
    addToShelf('partial', 'practising');
    recordSession('partial', [result([60]), result([62]), result([64])], 12);

    expect(shelfProgress(shelfItems()[0])).toBeCloseTo(0.25);
  });

  it('is full once the piece is learned', () => {
    addToShelf('done', 'practising');
    recordSession('done', [result([60]), result([62])], 2);
    expect(shelfProgress(shelfItems()[0])).toBe(1);
  });
});
