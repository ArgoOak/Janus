import { JANUS_ERRORS, JanusError } from '@janus/core';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../../schemas/janus.schema.json' with { type: 'json' };
import { CONFIG_VERSION, type ConfigFile } from './model.js';

const validateV1 = new Ajv2020({ strict: true, ownProperties: true }).compile<ConfigFile>(schema);

// JSON Schema cannot distinguish an absent optional field from an own undefined value.
// Inspect descriptors before validation so inherited settings and getters are never applied.
export function isDataRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every((key) => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === 'string' && field?.enumerable && field.value !== undefined;
  });
}

/** Select the contract before interpreting any version-specific sections. */
export function validateConfigFile(value: unknown): ConfigFile {
  if (!isDataRecord(value) || !Object.hasOwn(value, 'version')) {
    throw new JanusError(
      JANUS_ERRORS.invalidConfigFile,
      'Expected a versioned configuration object.',
    );
  }
  const version = value.version;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw new JanusError(
      JANUS_ERRORS.invalidConfigFile,
      'Expected a positive integer configuration version.',
    );
  }
  if (version !== CONFIG_VERSION) {
    throw new JanusError(
      JANUS_ERRORS.unsupportedConfigVersion,
      'Unsupported configuration version.',
    );
  }
  if (
    Object.values(value).some((section) => typeof section === 'object' && !isDataRecord(section)) ||
    !validateV1(value)
  ) {
    throw new JanusError(
      JANUS_ERRORS.invalidConfigFile,
      'Configuration does not match the schema.',
    );
  }
  return value;
}
