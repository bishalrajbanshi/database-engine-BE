import { Statement } from '../../infrastructure/parser/ast/base/statement';
import { Token } from '../../domain/value-objects/token.value-object';

export interface Parser {
  parse(tokens: readonly Token[]): Statement;
}
