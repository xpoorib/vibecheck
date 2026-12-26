import { add } from './math';
import { helper } from '@/components/Button';
import { shapeLabel } from './Helpers';
import type { Shape } from './types';
import { cycleA } from './cycle-a';
import leftPad from 'left-pad';

export function main(shape: Shape): string {
  void cycleA();
  void leftPad;
  return `${helper()} ${shapeLabel(shape)} ${add(1, 2)}`;
}

export function alsoBroken(): unknown {
  return import('./missing-module');
}
