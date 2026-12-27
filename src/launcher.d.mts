export const OFF_FILE: string;
export const TRUST_FILE: string;
export function trustKey(dir: string): string;
export function isTrusted(dir: string, storage: string, home?: string): boolean;
export function projectOf(start: string, storage: string, home?: string): string | null;
