import { describe, expect, it } from 'vitest';

import { BUYER_NAME } from '../src/index.js';

describe('buyer', () => {
  it('exports a name', () => {
    expect(BUYER_NAME).toBe('buyer');
  });
});
