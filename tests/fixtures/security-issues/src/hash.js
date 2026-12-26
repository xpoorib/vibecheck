import { createHash } from 'node:crypto';
import { exec } from 'node:child_process';

export function weak(value) {
  return createHash('md5').update(value).digest('hex');
}

export function runCommand(directory) {
  return exec(`ls ${directory}`, () => undefined);
}
