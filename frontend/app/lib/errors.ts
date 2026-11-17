export function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    if (
      error instanceof TypeError ||
      /failed to fetch|load failed|network request failed|networkerror/i.test(
        error.message,
      )
    ) {
      return "Please try again in a moment.";
    }
    return error.message || fallback;
  }
  return fallback;
}
