import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from '../expressions/expression';
import { Statement } from '../base/statement';

export type SelectItem = {
  expression: Expression;
  alias?: string;
};

export class SelectStatement extends Statement {
  readonly kind = 'select';

  constructor(
    public readonly items: readonly SelectItem[],
    public readonly from: string | null,
    public readonly where: Expression | null,
    location: SourceLocation
  ) {
    super(location);
  }
}
