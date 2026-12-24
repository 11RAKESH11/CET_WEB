/**
 * Database errors carry the values of the query, such as names and password
 * hashes. Removes them before the error can reach a log.
 */
export function withoutValues(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const { query, params } = error as Error & { query?: string; params?: unknown[] };
  if (typeof query === "string" && Array.isArray(params)) {
    const wrapped = error as Error & { params: unknown[] };
    const before = wrapped.message;
    wrapped.message = `Failed query: ${query}`;
    wrapped.stack = wrapped.stack?.replace(before, () => wrapped.message);
    wrapped.params = [];
    wrapped.cause = withoutValues(wrapped.cause);
    return wrapped;
  }
  if (error.name !== "PostgresError") return error;
  // The driver fixes the values to its own error for good, so what is safe moves to a new one.
  const { code, severity, constraint_name, table_name } = error as Error & Record<string, unknown>;
  return Object.assign(new Error(error.message), { name: "PostgresError", code, severity, constraint_name, table_name });
}

/** PostgreSQL error code, whether or not Drizzle wrapped the error. */
export function pgCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } } | undefined;
  return e?.cause?.code ?? e?.code;
}
export const isUniqueViolation = (error: unknown) => pgCode(error) === "23505";
export const isForeignKeyViolation = (error: unknown) => pgCode(error) === "23503";
