import { describe, expect, it } from 'vitest';

import { SELLER_NAME } from '../src/index.js';

describe('seller', () => {
  it('exports a name', () => {
    expect(SELLER_NAME).toBe('seller');
  });
});
