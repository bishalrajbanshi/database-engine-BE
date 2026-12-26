import { TokenLiteral } from '../../../../domain/value-objects/token.value-object';
import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from './expression';

export class LiteralExpression extends Expression {
  readonly kind = 'literal';

  constructor(
    public readonly value: TokenLiteral,
    location: SourceLocation
  ) {
    super(location);
  }
}
