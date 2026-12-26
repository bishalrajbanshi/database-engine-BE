import { Keyword } from '../../domain/enums/keyword.enum';
import { TokenType } from '../../domain/enums/token-type.enum';
import { LexicalError } from '../../domain/errors/lexical.error';
import { SourceLocation } from '../../domain/value-objects/source-location.value-object';
import { Token, TokenLiteral } from '../../domain/value-objects/token.value-object';
import { SourcePosition } from '../../domain/value-objects/source-position.value-object';
import { CharacterReader } from './character-reader';

const KEYWORDS = new Set<string>(Object.values(Keyword));
const OPERATORS = new Set(['+', '-', '*', '/', '%', '=', '!', '<', '>']);
const DOUBLE_OPERATORS = new Set(['!=', '<>', '<=', '>=', '==']);
const PUNCTUATION = new Set(['(', ')', ',', '.', ';']);

export class TokenScanner {
  private readonly reader: CharacterReader;
  private readonly tokens: Token[] = [];
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
    this.reader = new CharacterReader(source);
  }

  scan(): Token[] {
    while (!this.reader.isAtEnd) {
      const character = this.reader.peek();
      if (/\s/.test(character)) {
        this.reader.advance();
      } else if (character === '-' && this.reader.peek(1) === '-') {
        this.scanLineComment();
      } else if (character === '/' && this.reader.peek(1) === '*') {
        this.scanBlockComment();
      } else {
        this.scanToken();
      }
    }

    const position = this.reader.position;
    this.tokens.push(
      new Token(TokenType.EndOfFile, '', null, new SourceLocation(position, position))
    );
    return this.tokens;
  }

  private scanToken(): void {
    const start = this.reader.position;
    const character = this.reader.advance();

    if (this.isIdentifierStart(character)) {
      this.scanIdentifier(start);
      return;
    }

    if (this.isDigit(character)) {
      this.scanNumber(start);
      return;
    }

    if (character === "'") {
      this.scanString(start);
      return;
    }

    if (character === '"') {
      this.scanQuotedIdentifier(start);
      return;
    }

    if (OPERATORS.has(character)) {
      this.scanOperator(start, character);
      return;
    }

    if (PUNCTUATION.has(character)) {
      this.addToken(TokenType.Punctuation, character, null, start);
      return;
    }

    throw new LexicalError(
      `Unexpected character '${character}'`,
      new SourceLocation(start, this.reader.position)
    );
  }

  private scanIdentifier(start: SourcePosition): void {
    while (this.isIdentifierPart(this.reader.peek())) {
      this.reader.advance();
    }

    const lexeme = this.sourceText(start);
    const normalized = lexeme.toUpperCase();
    this.addToken(
      KEYWORDS.has(normalized) ? TokenType.Keyword : TokenType.Identifier,
      lexeme,
      null,
      start
    );
  }

  private scanNumber(start: SourcePosition): void {
    while (this.isDigit(this.reader.peek())) {
      this.reader.advance();
    }

    if (this.reader.peek() === '.' && this.isDigit(this.reader.peek(1))) {
      this.reader.advance();
      while (this.isDigit(this.reader.peek())) {
        this.reader.advance();
      }
    }

    if (this.reader.peek().toLowerCase() === 'e') {
      const exponentOffset = this.reader.peek(1) === '+' || this.reader.peek(1) === '-' ? 2 : 1;
      if (this.isDigit(this.reader.peek(exponentOffset))) {
        this.reader.advance();
        if (this.reader.peek() === '+' || this.reader.peek() === '-') {
          this.reader.advance();
        }
        while (this.isDigit(this.reader.peek())) {
          this.reader.advance();
        }
      }
    }

    const lexeme = this.sourceText(start);
    const value = Number(lexeme);
    if (!Number.isFinite(value)) {
      throw new LexicalError('Numeric literal is out of range', this.locationFrom(start));
    }
    this.addToken(TokenType.Number, lexeme, value, start);
  }

  private scanString(start: SourcePosition): void {
    let value = '';
    while (!this.reader.isAtEnd) {
      const character = this.reader.advance();
      if (character !== "'") {
        value += character;
      } else if (this.reader.peek() === "'") {
        this.reader.advance();
        value += "'";
      } else {
        this.addToken(TokenType.String, this.sourceText(start), value, start);
        return;
      }
    }

    throw new LexicalError('Unterminated string literal', this.locationFrom(start));
  }

  private scanQuotedIdentifier(start: SourcePosition): void {
    let name = '';
    while (!this.reader.isAtEnd) {
      const character = this.reader.advance();
      if (character !== '"') {
        name += character;
      } else if (this.reader.peek() === '"') {
        this.reader.advance();
        name += '"';
      } else {
        this.addToken(TokenType.Identifier, name, null, start);
        return;
      }
    }

    throw new LexicalError('Unterminated quoted identifier', this.locationFrom(start));
  }

  private scanOperator(start: SourcePosition, first: string): void {
    let operator = first;
    if (['!', '<', '>'].includes(first) && this.reader.peek() === '=') {
      operator += this.reader.advance();
    } else if (first === '<' && this.reader.peek() === '>') {
      operator += this.reader.advance();
    }

    if (first === '!' && operator === '!') {
      throw new LexicalError("Expected '=' after '!'", this.locationFrom(start));
    }

    if (operator.length === 2 && !DOUBLE_OPERATORS.has(operator)) {
      throw new LexicalError(`Unsupported operator '${operator}'`, this.locationFrom(start));
    }

    this.addToken(TokenType.Operator, operator, null, start);
  }

  private scanLineComment(): void {
    while (!this.reader.isAtEnd && this.reader.peek() !== '\n' && this.reader.peek() !== '\r') {
      this.reader.advance();
    }
  }

  private scanBlockComment(): void {
    const start = this.reader.position;
    this.reader.advance();
    this.reader.advance();
    while (!this.reader.isAtEnd) {
      if (this.reader.peek() === '*' && this.reader.peek(1) === '/') {
        this.reader.advance();
        this.reader.advance();
        return;
      }
      this.reader.advance();
    }
    throw new LexicalError('Unterminated block comment', this.locationFrom(start));
  }

  private addToken(
    type: TokenType,
    lexeme: string,
    literal: TokenLiteral,
    start: SourcePosition
  ): void {
    this.tokens.push(new Token(type, lexeme, literal, this.locationFrom(start)));
  }

  private locationFrom(start: SourcePosition): SourceLocation {
    return new SourceLocation(start, this.reader.position);
  }

  private sourceText(start: SourcePosition): string {
    return this.source.slice(start.offset, this.reader.position.offset);
  }

  private isDigit(character: string): boolean {
    return character >= '0' && character <= '9';
  }

  private isIdentifierStart(character: string): boolean {
    return /^[A-Za-z_$]$/.test(character);
  }

  private isIdentifierPart(character: string): boolean {
    return /^[A-Za-z0-9_$]$/.test(character);
  }
}
