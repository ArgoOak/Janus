const header = /^([a-z0-9]+(?:-[a-z0-9]+)*)(?:\(([^()]+)\))?!?: (\S.*)$/u;
const controlOrLineBreak = /[\p{Cc}\p{Zl}\p{Zp}]/u;

function validText(value: string): boolean {
  return value === value.trim() && /[^\s\p{Cf}]/u.test(value);
}

/** Validate one complete header. Only PR titles have a configured length limit. */
export function headerProblem(
  value: unknown,
  types: readonly string[],
  maxLength?: number,
): 'invalid' | 'tooLong' | 'type' | undefined {
  if (typeof value !== 'string' || controlOrLineBreak.test(value)) return 'invalid';
  // Count Unicode code points so a supplementary character occupies one position.
  if (maxLength !== undefined && [...value].length > maxLength) return 'tooLong';

  const [, type, scope, description] = header.exec(value) ?? [];
  if (
    !type ||
    !description ||
    !validText(description) ||
    (scope !== undefined && !validText(scope))
  ) {
    return 'invalid';
  }
  return types.includes(type) ? undefined : 'type';
}
