import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

/**
 * Safe_Text: trimmed UTF-8 text that excludes control characters other than
 * line breaks and tabs (glossary). Line feed (U+000A), carriage return
 * (U+000D), and tab (U+0009) are permitted; every other C0/C1 control and
 * U+007F is rejected.
 */
// eslint-disable-next-line no-control-regex
const PROHIBITED_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

export function isSafeText(value: unknown): boolean {
  return typeof value === 'string' && !PROHIBITED_CONTROL.test(value);
}

@ValidatorConstraint({ name: 'isSafeText', async: false })
export class SafeTextConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isSafeText(value);
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must not contain prohibited control characters`;
  }
}

/** Validates a string as Safe_Text. Combine with length decorators as needed. */
export function IsSafeText(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      target: target.constructor,
      propertyName: propertyName as string,
      options,
      constraints: [],
      validator: SafeTextConstraint,
    });
  };
}
