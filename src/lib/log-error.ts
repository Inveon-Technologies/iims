/** One JSON line. Database errors list the values used in the query, which can be personal data. */
export const logError = (message: string, error: unknown) =>
  console.error(JSON.stringify({ level: "error", message, cause: String(error).split("\nparams:")[0] }));
