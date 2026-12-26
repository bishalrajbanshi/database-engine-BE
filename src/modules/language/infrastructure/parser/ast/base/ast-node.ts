import { SourceLocation } from '../../../../domain/value-objects/source-location.value-object';

export abstract class AstNode {
  abstract readonly kind: string;

  protected constructor(public readonly location: SourceLocation) {}
}
