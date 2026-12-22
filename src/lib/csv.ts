/** One line per row, in the form that Excel and Google Sheets open directly. */
export function toCsv(rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return String(value);
    // A spreadsheet would run a cell that starts like this as a formula.
    const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  // The first character tells Excel that the file is UTF-8.
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Reads a CSV file, or cells copied from a spreadsheet. Empty lines are left out. */
export function parseCells(text: string): { line: number; cells: string[] }[] {
  const input = text.replace(/^\uFEFF/, "");
  const head = input.trimStart().split(/\r?\n/, 1)[0];
  const separator = head.includes("\t") ? "\t" : head.includes(";") && !head.includes(",") ? ";" : ",";
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ line, cells });
    cells = [];
    cell = "";
    line++;
  };
  for (let i = 0; i < input.length; i++) {
    const letter = input[i];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (input[i + 1] === '"') cell += input[++i];
      else quoted = false;
    } else if (letter === '"' && cell === "") quoted = true;
    else if (letter === separator) {
      cells.push(cell.trim());
      cell = "";
    } else if (letter === "\n") endRow();
    else if (letter !== "\r") cell += letter;
  }
  endRow();
  return rows;
}
