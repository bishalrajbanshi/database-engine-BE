import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class GroupedExpression extends Expression {
  readonly kind = 'grouped';

  constructor(
    public readonly expression: Expression,
    location: SourceLocation
  ) {
    super(location);
  }
}
