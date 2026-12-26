import { Lexer } from '../../application/interfaces/lexer.interface';
import { Token } from '../../domain/value-objects/token.value-object';
import { TokenScanner } from './token-scanner';

export class LanguageLexer implements Lexer {
  tokenize(source: string): Token[] {
    return new TokenScanner(source).scan();
  }
}
