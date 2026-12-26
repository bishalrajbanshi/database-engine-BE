import { Parser } from '../../application/interfaces/parser.interface';
import { Keyword } from '../../domain/enums/keyword.enum';
import { TokenType } from '../../domain/enums/token-type.enum';
import { LanguageSyntaxError } from '../../domain/errors/syntax.error';
import { SourceLocation } from '../../domain/value-objects/source-location.value-object';
import { Token } from '../../domain/value-objects/token.value-object';
import { BinaryExpression } from './ast/expressions/binary.expression';
import { Expression } from './ast/expressions/expression';
import { GroupedExpression } from './ast/expressions/grouped.expression';
import { IdentifierExpression } from './ast/expressions/identifier.expression';
import { LiteralExpression } from './ast/expressions/literal.expression';
import { UnaryExpression } from './ast/expressions/unary.expression';
import { WildcardExpression } from './ast/expressions/wildcard.expression';
import { Statement } from './ast/base/statement';
import { DeleteStatement } from './ast/statements/delete.statement';
import { InsertStatement } from './ast/statements/insert.statement';
import { SelectItem, SelectStatement } from './ast/statements/select.statement';
import { UpdateAssignment, UpdateStatement } from './ast/statements/update.statement';
import { getBinaryOperator, STATEMENT_KEYWORDS } from './grammar/grammar-rules';
import { ParserContext } from './parser-context';

export class LanguageParser implements Parser {
  private context!: ParserContext;

  parse(tokens: readonly Token[]): Statement {
    this.context = new ParserContext(tokens);
    if (this.context.isAtEnd) {
      throw new LanguageSyntaxError('Expected a query statement', this.context.current.location);
    }

    const statement = this.parseStatement();
    this.context.matchType(TokenType.Punctuation, ';');
    if (!this.context.isAtEnd) {
      throw new LanguageSyntaxError(
        `Unexpected token '${this.context.current.lexeme}' after statement`,
        this.context.current.location
      );
    }
    return statement;
  }

  private parseStatement(): Statement {
    if (this.context.current.type !== TokenType.Keyword) {
      throw new LanguageSyntaxError(
        `Expected one of ${STATEMENT_KEYWORDS.join(', ')}`,
        this.context.current.location
      );
    }

    switch (this.context.current.lexeme.toUpperCase()) {
      case Keyword.Select:
        return this.parseSelect();
      case Keyword.Insert:
        return this.parseInsert();
      case Keyword.Update:
        return this.parseUpdate();
      case Keyword.Delete:
        return this.parseDelete();
      default:
        throw new LanguageSyntaxError(
          `Unsupported statement '${this.context.current.lexeme}'`,
          this.context.current.location
        );
    }
  }

  private parseSelect(): SelectStatement {
    const start = this.context.expectKeyword(Keyword.Select);
    const items = [this.parseSelectItem()];
    while (this.context.matchType(TokenType.Punctuation, ',')) {
      items.push(this.parseSelectItem());
    }

    let from: string | null = null;
    let where: Expression | null = null;
    if (this.context.matchKeyword(Keyword.From)) {
      from = this.parseQualifiedIdentifier();
    }
    if (this.context.matchKeyword(Keyword.Where)) {
      where = this.parseExpression();
    }

    return new SelectStatement(
      items,
      from,
      where,
      SourceLocation.covering(start.location, this.context.previous.location)
    );
  }

  private parseSelectItem(): SelectItem {
    const expression = this.parseExpression();
    const alias = this.context.matchKeyword(Keyword.As)
      ? this.context.expectIdentifier().lexeme
      : undefined;
    return alias === undefined ? { expression } : { expression, alias };
  }

  private parseInsert(): InsertStatement {
    const start = this.context.expectKeyword(Keyword.Insert);
    this.context.expectKeyword(Keyword.Into);
    const table = this.parseQualifiedIdentifier();
    const columns: string[] = [];

    if (this.context.matchType(TokenType.Punctuation, '(')) {
      columns.push(this.context.expectIdentifier().lexeme);
      while (this.context.matchType(TokenType.Punctuation, ',')) {
        columns.push(this.context.expectIdentifier().lexeme);
      }
      this.context.expectType(TokenType.Punctuation, "')'", ')');
    }

    this.context.expectKeyword(Keyword.Values);
    this.context.expectType(TokenType.Punctuation, "'('", '(');
    const values = [this.parseExpression()];
    while (this.context.matchType(TokenType.Punctuation, ',')) {
      values.push(this.parseExpression());
    }
    const close = this.context.expectType(TokenType.Punctuation, "')'", ')');
    if (columns.length > 0 && columns.length !== values.length) {
      throw new LanguageSyntaxError(
        `Expected ${columns.length} values but received ${values.length}`,
        close.location
      );
    }

    return new InsertStatement(
      table,
      columns,
      values,
      SourceLocation.covering(start.location, close.location)
    );
  }

  private parseUpdate(): UpdateStatement {
    const start = this.context.expectKeyword(Keyword.Update);
    const table = this.parseQualifiedIdentifier();
    this.context.expectKeyword(Keyword.Set);
    const assignments = [this.parseAssignment()];
    while (this.context.matchType(TokenType.Punctuation, ',')) {
      assignments.push(this.parseAssignment());
    }

    const where = this.context.matchKeyword(Keyword.Where) ? this.parseExpression() : null;
    return new UpdateStatement(
      table,
      assignments,
      where,
      SourceLocation.covering(start.location, this.context.previous.location)
    );
  }

  private parseAssignment(): UpdateAssignment {
    const column = this.parseQualifiedIdentifier();
    this.context.expectType(TokenType.Operator, "'='", '=');
    return { column, value: this.parseExpression() };
  }

  private parseDelete(): DeleteStatement {
    const start = this.context.expectKeyword(Keyword.Delete);
    this.context.expectKeyword(Keyword.From);
    const table = this.parseQualifiedIdentifier();
    const where = this.context.matchKeyword(Keyword.Where) ? this.parseExpression() : null;
    return new DeleteStatement(
      table,
      where,
      SourceLocation.covering(start.location, this.context.previous.location)
    );
  }

  private parseQualifiedIdentifier(): string {
    let name = this.context.expectIdentifier().lexeme;
    while (this.context.matchType(TokenType.Punctuation, '.')) {
      name += `.${this.context.expectIdentifier().lexeme}`;
    }
    return name;
  }

  private parseExpression(minimumPrecedence = 1): Expression {
    let left = this.parsePrefixExpression();

    while (true) {
      const binaryOperator = getBinaryOperator(this.context.current);
      if (!binaryOperator || binaryOperator.precedence < minimumPrecedence) {
        break;
      }

      this.context.advance();
      const right = this.parseExpression(binaryOperator.precedence + 1);
      left = new BinaryExpression(
        left,
        binaryOperator.operator,
        right,
        SourceLocation.covering(left.location, right.location)
      );
    }

    return left;
  }

  private parsePrefixExpression(): Expression {
    const token = this.context.current;
    if (
      (token.type === TokenType.Keyword && token.lexeme.toUpperCase() === Keyword.Not) ||
      (token.type === TokenType.Operator && ['+', '-'].includes(token.lexeme))
    ) {
      this.context.advance();
      const precedence = token.type === TokenType.Keyword ? 3 : 6;
      const operand = this.parseExpression(precedence);
      return new UnaryExpression(
        token.lexeme.toUpperCase(),
        operand,
        SourceLocation.covering(token.location, operand.location)
      );
    }

    if (this.context.matchType(TokenType.Punctuation, '(')) {
      const start = this.context.previous;
      const expression = this.parseExpression();
      const close = this.context.expectType(TokenType.Punctuation, "')'", ')');
      return new GroupedExpression(
        expression,
        SourceLocation.covering(start.location, close.location)
      );
    }

    if (token.type === TokenType.Number || token.type === TokenType.String) {
      this.context.advance();
      return new LiteralExpression(token.literal, token.location);
    }

    if (token.type === TokenType.Keyword) {
      const keyword = token.lexeme.toUpperCase();
      if (keyword === Keyword.True || keyword === Keyword.False || keyword === Keyword.Null) {
        this.context.advance();
        const value = keyword === Keyword.True ? true : keyword === Keyword.False ? false : null;
        return new LiteralExpression(value, token.location);
      }
    }

    if (token.type === TokenType.Identifier) {
      const name = this.parseQualifiedIdentifier();
      return new IdentifierExpression(
        name,
        SourceLocation.covering(token.location, this.context.previous.location)
      );
    }

    if (token.type === TokenType.Operator && token.lexeme === '*') {
      this.context.advance();
      return new WildcardExpression(token.location);
    }

    throw new LanguageSyntaxError(
      `Expected an expression, received '${token.lexeme || 'end of input'}'`,
      token.location
    );
  }
}
