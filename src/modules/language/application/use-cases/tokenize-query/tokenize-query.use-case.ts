import { TokenizeQueryDto } from '../../dto/tokenize-query.dto';
import { Lexer } from '../../interfaces/lexer.interface';
import { Language } from '../../../domain/entities/language.entity';
import { Token } from '../../../domain/value-objects/token.value-object';

export class TokenizeQueryUseCase {
  constructor(private readonly lexer: Lexer) {}

  execute(dto: TokenizeQueryDto): Token[] {
    const language = Language.fromSource(dto.query);
    return this.lexer.tokenize(language.source);
  }
}
