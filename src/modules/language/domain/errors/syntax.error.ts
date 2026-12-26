import { LanguageDomainError } from './language-domain.error';
import { SourceLocation } from '../value-objects/source-location.value-object';

export class LanguageSyntaxError extends LanguageDomainError {
  constructor(message: string, location: SourceLocation) {
    super(message, location);
  }
}
