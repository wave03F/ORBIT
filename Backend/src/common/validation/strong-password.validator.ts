import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

/**
 * Strong_Password: 8–72 characters containing at least one uppercase letter,
 * one lowercase letter, one decimal digit, and one non-alphanumeric character.
 * Whitespace is significant and never trimmed (glossary Strong_Password).
 *
 * The 72-character ceiling matches bcrypt's effective input limit so no
 * accepted password is silently truncated before hashing.
 */
@ValidatorConstraint({ name: 'isStrongPassword', async: false })
export class IsStrongPasswordConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }
    if (value.length < 8 || value.length > 72) {
      return false;
    }
    const hasUpper = /[A-Z]/.test(value);
    const hasLower = /[a-z]/.test(value);
    const hasDigit = /[0-9]/.test(value);
    const hasSymbol = /[^A-Za-z0-9]/.test(value);
    return hasUpper && hasLower && hasDigit && hasSymbol;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be 8-72 characters and include an uppercase letter, a lowercase letter, a digit, and a non-alphanumeric character`;
  }
}

export function IsStrongPassword(options?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options,
      constraints: [],
      validator: IsStrongPasswordConstraint,
    });
  };
}
