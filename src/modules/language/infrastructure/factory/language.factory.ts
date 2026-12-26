import { ParseQueryUseCase } from '../../application/use-cases/parse-query/parse-query.use-case';
import { TokenizeQueryUseCase } from '../../application/use-cases/tokenize-query/tokenize-query.use-case';
import { LanguageLexer } from '../lexer/language.lexer';
import { LanguageParser } from '../parser/language.parser';

export class LanguageFactory {
  static create(): {
    lexer: LanguageLexer;
    parser: LanguageParser;
    tokenizeQuery: TokenizeQueryUseCase;
    parseQuery: ParseQueryUseCase;
  } {
    const lexer = new LanguageLexer();
    const parser = new LanguageParser();

    return {
      lexer,
      parser,
      tokenizeQuery: new TokenizeQueryUseCase(lexer),
      parseQuery: new ParseQueryUseCase(lexer, parser),
    };
  }
}
