import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';
import { Expression } from '../expressions/expression';
import { Statement } from '../base/statement';

export type UpdateAssignment = {
  column: string;
  value: Expression;
};

export class UpdateStatement extends Statement {
  readonly kind = 'update';

  constructor(
    public readonly table: string,
    public readonly assignments: readonly UpdateAssignment[],
    public readonly where: Expression | null,
    location: SourceLocation
  ) {
    super(location);
  }
}
