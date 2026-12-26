import { createHash } from 'node:crypto';

export function fingerprint(value) {
  return createHash('md5').update(value).digest('hex');
}
