import { SourcePosition } from '../../domain/value-objects/source-position.value-object';

export class CharacterReader {
  private offset = 0;
  private line = 1;
  private column = 1;
  private previousWasCarriageReturn = false;

  constructor(private readonly source: string) {}

  get isAtEnd(): boolean {
    return this.offset >= this.source.length;
  }

  get position(): SourcePosition {
    return new SourcePosition(this.offset, this.line, this.column);
  }

  peek(distance = 0): string {
    return this.source[this.offset + distance] ?? '';
  }

  advance(): string {
    if (this.isAtEnd) {
      return '';
    }

    const character = this.source[this.offset++];
    if (character === '\r') {
      this.line += 1;
      this.column = 1;
      this.previousWasCarriageReturn = true;
    } else if (character === '\n') {
      if (!this.previousWasCarriageReturn) {
        this.line += 1;
      }
      this.column = 1;
      this.previousWasCarriageReturn = false;
    } else {
      this.column += 1;
      this.previousWasCarriageReturn = false;
    }

    return character;
  }
}
