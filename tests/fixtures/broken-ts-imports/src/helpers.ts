import type { Shape } from './types';

export function shapeLabel(shape: Shape): string {
  return shape.kind;
}
