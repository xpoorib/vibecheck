import { add, multiply } from './src/math.js';
import { greet } from './src/greet.js';

export function run() {
  const total = add(2, 3);
  const product = multiply(total, 4);
  return greet(`total=${total}, product=${product}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(run());
}
