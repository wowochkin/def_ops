import { hashCanonical, sha256Hex, sha256HexFromBytes } from '../scenario/initial-map-hash';

export function sha256File(data: Uint8Array | string): string {
  if (typeof data === 'string') return sha256Hex(data);
  return sha256HexFromBytes(data);
}

export function sha256Canonical(value: unknown): string {
  return hashCanonical(value);
}