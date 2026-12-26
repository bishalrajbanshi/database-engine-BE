import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class IdentifierExpression extends Expression {
  readonly kind = 'identifier';

  constructor(
    public readonly name: string,
    location: SourceLocation
  ) {
    super(location);
  }
}
