import { Token } from '../../domain/value-objects/token.value-object';

export interface Lexer {
  tokenize(source: string): Token[];
}
