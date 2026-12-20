import { Buffer } from 'node:buffer';
import { JANUS_ERRORS, JanusError, type JanusEvent } from '@janus/core';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { isAlias, isScalar, parseDocument, visit } from 'yaml';
import schema from '../../../schemas/janus.schema.json' with { type: 'json' };
import type { ConfigFile } from './model.js';

const path = '.github/janus.yml';
const validate = new Ajv2020({ strict: true, ownProperties: true }).compile<ConfigFile>(schema);

/** Only a confirmed missing file may be reported as absent. Reject all other read failures. */
export type ConfigReader = (request: {
  readonly repositoryId: string;
  readonly sha: string;
  readonly path: typeof path;
}) => Promise<{ readonly kind: 'missing' } | { readonly kind: 'found'; readonly text: string }>;

function decode(source: string): unknown {
  const doc = parseDocument(source, {
    version: '1.2',
    schema: 'core',
    strict: true,
    uniqueKeys: true,
    merge: false,
    resolveKnownTags: false,
    prettyErrors: false,
    logLevel: 'error',
  });
  if (doc.errors.length || doc.warnings.length || doc.directives.yaml.version !== '1.2') {
    throw new Error('Invalid document');
  }

  // Reject references before converting the tree. Paths also count mapping pairs.
  visit(doc, {
    Node(key, node, ancestors) {
      if (ancestors.length > 8 || isAlias(node) || node.anchor || node.tag) {
        throw new Error('Unsupported YAML node');
      }
      if (isScalar(node) && typeof node.value === 'string' && node.value.includes('\0')) {
        throw new Error('Null character in YAML scalar');
      }
      if (
        key === 'key' &&
        (!isScalar(node) || typeof node.value !== 'string' || node.value === '<<')
      ) {
        throw new Error('Unsupported mapping key');
      }
    },
  });
  return doc.toJS({ maxAliasCount: 0 });
}

/** Parse one trusted target file without reading the environment or filling in defaults. */
export function parseConfigYaml(source: string): ConfigFile {
  if (typeof source !== 'string' || source.includes('\0')) {
    throw new JanusError(JANUS_ERRORS.invalidYaml, 'Expected YAML text without null characters.');
  }
  if (Buffer.byteLength(source, 'utf8') > 64 * 1024) {
    throw new JanusError(JANUS_ERRORS.configTooLarge, 'Configuration exceeds 64 KiB.');
  }
  let value: unknown;
  try {
    value = decode(source);
  } catch {
    // Parser exceptions may contain the original document or private values.
    throw new JanusError(JANUS_ERRORS.invalidYaml, 'Invalid or unsupported YAML.');
  }
  return validateConfigFile(value);
}

/** Reuse the same schema for YAML and programmatic configuration. */
export function validateConfigFile(value: unknown): ConfigFile {
  if (!validate(value)) {
    throw new JanusError(
      JANUS_ERRORS.invalidConfigFile,
      'Configuration does not match the schema.',
    );
  }
  return value;
}

/** Pin the read to the trusted target, including for same-repository pull requests. */
export async function loadTargetConfig(
  event: Pick<JanusEvent, 'target'>,
  read: ConfigReader,
): Promise<ConfigFile | undefined> {
  const repositoryId = event?.target?.repository?.id;
  const sha = event?.target?.sha;
  if (
    typeof repositoryId !== 'string' ||
    !/^[1-9][0-9]*$/.test(repositoryId) ||
    typeof sha !== 'string' ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(sha)
  ) {
    throw new JanusError(JANUS_ERRORS.configReadFailed, 'Invalid target identity.');
  }
  let text: string;
  try {
    const result = await read({ repositoryId, sha, path });
    if (result.kind === 'missing') return undefined;
    if (result.kind !== 'found' || typeof result.text !== 'string')
      throw new Error('Invalid reader result');
    text = result.text;
  } catch {
    throw new JanusError(JANUS_ERRORS.configReadFailed, 'Could not read target configuration.');
  }
  return parseConfigYaml(text);
}
