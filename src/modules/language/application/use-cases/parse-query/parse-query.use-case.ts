import { ParseQueryDto } from '../../dto/parse-query.dto';
import { Lexer } from '../../interfaces/lexer.interface';
import { Parser } from '../../interfaces/parser.interface';
import { Language } from '../../../domain/entities/language.entity';
import { Statement } from '../../../infrastructure/parser/ast/base/statement';

export class ParseQueryUseCase {
  constructor(
    private readonly lexer: Lexer,
    private readonly parser: Parser
  ) {}

  execute(dto: ParseQueryDto): Statement {
    const language = Language.fromSource(dto.query);
    return this.parser.parse(this.lexer.tokenize(language.source));
  }
}
