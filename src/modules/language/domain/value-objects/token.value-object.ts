import { TokenType } from '../enums/token-type.enum';
import { SourceLocation } from './source-location.value-object';

export type TokenLiteral = string | number | boolean | null;

export class Token {
  constructor(
    public readonly type: TokenType,
    public readonly lexeme: string,
    public readonly literal: TokenLiteral,
    public readonly location: SourceLocation
  ) {}
}
