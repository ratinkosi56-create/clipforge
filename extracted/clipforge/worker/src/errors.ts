/** A failure a retry cannot fix (bad file, missing config, refused content). Fails the job immediately. */
export class PermanentError extends Error {}
/** The job was deleted or cancelled while running. Stop quietly. */
export class JobCancelled extends Error {
  constructor() { super("Job cancelled"); }
}
