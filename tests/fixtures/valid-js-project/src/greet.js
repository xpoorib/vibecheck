import { add } from './math.js';

/** Build a greeting that includes a checksum of the message length. */
export function greet(message) {
  const checksum = add(message.length, 1);
  return `Hello! ${message} (checksum ${checksum})`;
}
