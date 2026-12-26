import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class BinaryExpression extends Expression {
  readonly kind = 'binary';

  constructor(
    public readonly left: Expression,
    public readonly operator: string,
    public readonly right: Expression,
    location: SourceLocation
  ) {
    super(location);
  }
}
