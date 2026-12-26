import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class WildcardExpression extends Expression {
  readonly kind = 'wildcard';

  constructor(location: SourceLocation) {
    super(location);
  }
}
