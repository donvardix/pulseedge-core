import { describe, expect, it } from 'vitest';
import { getVisitorAlias } from './analytics';

describe('getVisitorAlias', () => {
  it('generates deterministic human-readable aliases with 4-char suffix', () => {
    const a1 = getVisitorAlias('d14ae86a5a259b5255dcf03f');
    const a2 = getVisitorAlias('d14ae86a5a259b5255dcf03f');
    const b = getVisitorAlias('0ccaeaa93418b13c8f847104');

    expect(a1).toBe(a2);
    expect(a1).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ #f03f$/);
    expect(b).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ #7104$/);
    expect(a1).not.toBe(b);
  });

  it('handles empty visitorId gracefully', () => {
    expect(getVisitorAlias('')).toBe('Unknown Visitor');
  });
});
