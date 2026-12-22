/** The JSON object type and its guard, defined once. */
export type J = Record<string, unknown>;

export const isObj = (v: unknown): v is J => typeof v === 'object' && v !== null && !Array.isArray(v);
