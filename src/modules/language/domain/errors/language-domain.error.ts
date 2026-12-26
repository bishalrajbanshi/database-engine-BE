import { SourceLocation } from '../value-objects/source-location.value-object';

export class LanguageDomainError extends Error {
  constructor(
    message: string,
    public readonly location?: SourceLocation
  ) {
    super(message);
    this.name = new.target.name;
  }
}
