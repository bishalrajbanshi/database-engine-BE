import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class UnaryExpression extends Expression {
  readonly kind = 'unary';

  constructor(
    public readonly operator: string,
    public readonly operand: Expression,
    location: SourceLocation
  ) {
    super(location);
  }
}
