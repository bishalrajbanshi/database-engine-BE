import { Keyword } from '../../../domain/enums/keyword.enum';
import { TokenType } from '../../../domain/enums/token-type.enum';
import { Token } from '../../../domain/value-objects/token.value-object';

export const STATEMENT_KEYWORDS = [
  Keyword.Select,
  Keyword.Insert,
  Keyword.Update,
  Keyword.Delete,
] as const;

const OPERATOR_PRECEDENCE: Readonly<Record<string, number>> = {
  OR: 1,
  AND: 2,
  '=': 3,
  '==': 3,
  '!=': 3,
  '<>': 3,
  '<': 3,
  '<=': 3,
  '>': 3,
  '>=': 3,
  '+': 4,
  '-': 4,
  '*': 5,
  '/': 5,
  '%': 5,
};

export function getBinaryOperator(token: Token): { operator: string; precedence: number } | null {
  const operator =
    token.type === TokenType.Operator
      ? token.lexeme
      : token.type === TokenType.Keyword &&
          (token.lexeme.toUpperCase() === Keyword.And || token.lexeme.toUpperCase() === Keyword.Or)
        ? token.lexeme.toUpperCase()
        : null;

  if (!operator) {
    return null;
  }

  const precedence = OPERATOR_PRECEDENCE[operator];
  return precedence === undefined ? null : { operator, precedence };
}
