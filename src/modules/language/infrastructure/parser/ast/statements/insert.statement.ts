import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from '../expressions/expression';
import { Statement } from '../base/statement';

export class InsertStatement extends Statement {
  readonly kind = 'insert';

  constructor(
    public readonly table: string,
    public readonly columns: readonly string[],
    public readonly values: readonly Expression[],
    location: SourceLocation
  ) {
    super(location);
  }
}
