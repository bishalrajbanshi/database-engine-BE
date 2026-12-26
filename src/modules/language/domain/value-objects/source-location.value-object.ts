import { SourcePosition } from './source-position.value-object';

export class SourceLocation {
  constructor(
    public readonly start: SourcePosition,
    public readonly end: SourcePosition
  ) {}

  static covering(first: SourceLocation, last: SourceLocation): SourceLocation {
    return new SourceLocation(first.start, last.end);
  }
}
