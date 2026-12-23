/** What every import of a list has in common, on the page and on the server. */
export const MAX_ROWS = 500;

export type ImportState = {
  error?: string;
  /** What each row would do. Only what the page shows is sent back. */
  rows?: { line: number; name: string; details: string; problems: string[]; exists: boolean }[];
  added?: number;
  skipped?: number;
};
