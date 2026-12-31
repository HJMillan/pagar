interface FieldErrorProps {
  /** Id of the control the message belongs to; the message uses `${fieldId}-error`. */
  fieldId: string;
  message?: string;
}

/** ARIA attributes that tie a form control to its `FieldError`. */
export function fieldErrorProps(fieldId: string, error: unknown) {
  return {
    "aria-invalid": Boolean(error),
    "aria-describedby": error ? `${fieldId}-error` : undefined,
  };
}

export function FieldError({ fieldId, message }: FieldErrorProps) {
  if (!message) return null;
  return (
    <p id={`${fieldId}-error`} className="text-xs text-destructive">
      {message}
    </p>
  );
}
