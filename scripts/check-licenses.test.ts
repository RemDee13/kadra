import { describe, expect, it } from 'vitest';
import { findViolations, isAllowedLicense } from './check-licenses.ts';

describe('isAllowedLicense', () => {
  it.each([
    'MIT',
    'Apache-2.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    '0BSD',
    'ISC',
    '(MIT OR Apache-2.0)',
    'MIT AND ISC',
    '(GPL-3.0-only OR MIT)',
    '(GPL-2.0-only OR MIT) AND BSD-3-Clause',
  ])('allows %s', (expression) => {
    expect(isAllowedLicense(expression)).toBe(true);
  });

  it.each([
    'GPL-3.0-only',
    'AGPL-3.0-only',
    'MPL-2.0',
    'BlueOak-1.0.0',
    'CC-BY-4.0',
    'Unlicense',
    'Unknown',
    'SEE LICENSE IN LICENSE.md',
    'MIT AND MPL-2.0',
    'GPL-2.0-only AND (MIT OR BSD-3-Clause)',
    'GPL-2.0-only WITH Classpath-exception-2.0',
    '(MIT',
    'MIT)',
    'MIT OR',
    '',
  ])('rejects %s', (expression) => {
    expect(isAllowedLicense(expression)).toBe(false);
  });
});

describe('findViolations', () => {
  it('reports packages outside the policy, sorted by name', () => {
    const violations = findViolations({
      MIT: [{ name: 'zod', versions: ['4.6.7'], license: 'MIT' }],
      'MPL-2.0': [{ name: 'lightningcss', versions: ['1.33.0'], license: 'MPL-2.0' }],
      'SEE LICENSE IN LICENSE.md': [
        { name: 'custom-terms', versions: ['1.0.0'], license: 'SEE LICENSE IN LICENSE.md' },
      ],
    });

    expect(violations).toEqual([
      { name: 'custom-terms', versions: ['1.0.0'], license: 'SEE LICENSE IN LICENSE.md' },
      { name: 'lightningcss', versions: ['1.33.0'], license: 'MPL-2.0' },
    ]);
  });

  it('allows an exception only under the license it was approved with', () => {
    const violations = findViolations({
      'CC-BY-4.0': [{ name: 'caniuse-lite', versions: ['1.0.30001834'], license: 'CC-BY-4.0' }],
      'CC-BY-SA-4.0': [
        { name: 'caniuse-lite', versions: ['2.0.0'], license: 'CC-BY-SA-4.0' },
        { name: 'other-data', versions: ['1.0.0'], license: 'CC-BY-SA-4.0' },
      ],
    });
    expect(violations).toEqual([
      { name: 'caniuse-lite', versions: ['2.0.0'], license: 'CC-BY-SA-4.0' },
      { name: 'other-data', versions: ['1.0.0'], license: 'CC-BY-SA-4.0' },
    ]);
  });

  it('does not inherit exceptions from Object.prototype', () => {
    const violations = findViolations({
      Unknown: [{ name: 'constructor', versions: ['1.0.0'], license: 'Unknown' }],
    });
    expect(violations).toHaveLength(1);
  });

  it('passes a report with allowed licenses only', () => {
    const violations = findViolations({
      MIT: [{ name: 'zod', versions: ['4.6.7'], license: 'MIT' }],
      'Apache-2.0': [{ name: 'typescript', versions: ['6.0.3'], license: 'Apache-2.0' }],
    });
    expect(violations).toEqual([]);
  });
});
