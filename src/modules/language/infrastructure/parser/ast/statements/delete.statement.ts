import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from '../expressions/expression';
import { Statement } from '../base/statement';

export class DeleteStatement extends Statement {
  readonly kind = 'delete';

  constructor(
    public readonly table: string,
    public readonly where: Expression | null,
    location: SourceLocation
  ) {
    super(location);
  }
}
