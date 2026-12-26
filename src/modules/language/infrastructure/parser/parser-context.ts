import { Keyword } from '../../domain/enums/keyword.enum';
import { TokenType } from '../../domain/enums/token-type.enum';
import { LanguageSyntaxError } from '../../domain/errors/syntax.error';
import { SourceLocation } from '../../domain/value-objects/source-location.value-object';
import { SourcePosition } from '../../domain/value-objects/source-position.value-object';
import { Token } from '../../domain/value-objects/token.value-object';

export class ParserContext {
  private readonly tokens: readonly Token[];
  private index = 0;

  constructor(tokens: readonly Token[]) {
    if (tokens.length === 0) {
      const position = new SourcePosition(0, 1, 1);
      const location = new SourceLocation(position, position);
      throw new LanguageSyntaxError('No tokens to parse', location);
    }

    this.tokens = tokens;
  }

  get current(): Token {
    return this.tokens[Math.min(this.index, this.tokens.length - 1)];
  }

  get previous(): Token {
    return this.tokens[Math.max(0, this.index - 1)];
  }

  get isAtEnd(): boolean {
    return this.current.type === TokenType.EndOfFile;
  }

  advance(): Token {
    if (!this.isAtEnd) {
      this.index += 1;
    }
    return this.previous;
  }

  matchKeyword(...keywords: Keyword[]): boolean {
    if (this.current.type !== TokenType.Keyword) {
      return false;
    }
    if (!keywords.includes(this.current.lexeme.toUpperCase() as Keyword)) {
      return false;
    }
    this.advance();
    return true;
  }

  matchType(type: TokenType, lexeme?: string): boolean {
    if (this.current.type !== type || (lexeme !== undefined && this.current.lexeme !== lexeme)) {
      return false;
    }
    this.advance();
    return true;
  }

  expectKeyword(keyword: Keyword): Token {
    if (this.current.type === TokenType.Keyword && this.current.lexeme.toUpperCase() === keyword) {
      return this.advance();
    }
    throw new LanguageSyntaxError(`Expected '${keyword}'`, this.current.location);
  }

  expectType(type: TokenType, description: string, lexeme?: string): Token {
    if (this.current.type === type && (lexeme === undefined || this.current.lexeme === lexeme)) {
      return this.advance();
    }
    throw new LanguageSyntaxError(`Expected ${description}`, this.current.location);
  }

  expectIdentifier(): Token {
    return this.expectType(TokenType.Identifier, 'an identifier');
  }
}
