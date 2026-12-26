import { LanguageDomainError } from '../errors/language-domain.error';

export class Language {
  private constructor(public readonly source: string) {}

  static fromSource(source: string): Language {
    if (typeof source !== 'string') {
      throw new LanguageDomainError('Language source must be a string');
    }

    return new Language(source);
  }
}
