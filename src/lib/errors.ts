/** A problem the person can fix. The message is shown to them as is. */
export class UserError extends Error {}

/** Signed in, but not allowed to do this. */
export class ForbiddenError extends Error {
  constructor() {
    super("You do not have permission to do this.");
  }
}
