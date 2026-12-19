import { describe, expect, it } from 'vitest';
import root from '../../../package.json' with { type: 'json' };
import core from '../package.json' with { type: 'json' };
import { JANUS_VERSION } from '../src/index.js';

describe('workspace metadata', () => {
  it('reports the same build version as both manifests', () => {
    expect(JANUS_VERSION).toBe(root.version);
    expect(JANUS_VERSION).toBe(core.version);
  });

  it('keeps the workspace and its internal library private on npm', () => {
    expect(root.private).toBe(true);
    expect(core.private).toBe(true);
  });
});
