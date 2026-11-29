"use client";

import { useLayoutEffect, useState } from "react";

export function useFormProblem() {
  const [problem, setProblem] = useState<{
    id: string;
    message: string;
  } | null>(null);

  useLayoutEffect(() => {
    if (problem) {
      const field = document.getElementById(problem.id);
      const target =
        field instanceof HTMLSelectElement && field.hidden
          ? document.getElementById(problem.id + "-trigger")
          : field;
      target?.focus();
    }
  }, [problem]);

  return {
    report: (id: string, message: string) => setProblem({ id, message }),
    clear: (id?: string) =>
      setProblem((current) => (!id || current?.id === id ? null : current)),
    message: (id: string) => (problem?.id === id ? problem.message : undefined),
  };
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p className="auth-field-error" id={id}>
      {message}
    </p>
  ) : null;
}
