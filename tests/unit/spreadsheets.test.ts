import { expect, test } from "vitest";
import { parseCells, toCsv } from "@/lib/csv";
import { parseDay, readStudents, studentKey } from "@/lib/student-import";

test("a download keeps commas, quotes and Indian scripts, and cannot run formulas", () => {
  const csv = toCsv([["Name", "Fees"], ['Asha "A", Patil', 500], ["आशा", null], ["=1+1", -5]]);
  expect(csv).toBe('\uFEFFName,Fees\r\n"Asha ""A"", Patil",500\r\nआशा,\r\n\'=1+1,-5\r\n');
  expect(parseCells(csv).map((row) => row.cells)).toEqual([["Name", "Fees"], ['Asha "A", Patil', "500"], ["आशा", ""], ["'=1+1", "-5"]]);
});

test("copied cells, semicolons, empty lines and line breaks inside a cell are read", () => {
  expect(parseCells("a\tb\n\n1, 2\t3")).toEqual([{ line: 1, cells: ["a", "b"] }, { line: 3, cells: ["1, 2", "3"] }]);
  expect(parseCells("a;b\r\n1;2").map((row) => row.cells)).toEqual([["a", "b"], ["1", "2"]]);
  expect(parseCells('a,b\n"x\ny",2').map((row) => row.cells)).toEqual([["a", "b"], ["x\ny", "2"]]);
});

test("dates are read with the day first", () => {
  for (const text of ["2027-01-04", "04/01/2027", "4-1-2027", "4 Jan 2027", "04-Jan-2027", "4 January, 2027"]) {
    expect(parseDay(text), text).toBe("2027-01-04");
  }
  for (const text of ["12/22/2026", "31/02/2027", "04/01/27", "soon", "4 Foo 2027", ""]) expect(parseDay(text), text).toBeNull();
});

const lists = {
  courses: [{ id: "c1", name: "Python" }],
  batches: [{ id: "b1", name: "Morning", courseId: "c1" }],
  existing: new Set([studentKey("Old Student", "+91 98765 00000", "c1")]),
  today: "2027-01-10",
};
const read = (...rows: string[]) => {
  const result = readStudents(["Name,Mobile,Course,Batch,Admission Date,Fees to pay,Pay by,Parent's phone,WhatsApp", ...rows].join("\n"), lists);
  if (typeof result === "string") throw new Error(result);
  return result;
};

test("a good row becomes a student with fees", () => {
  const [row] = read('Asha Patil,9876543210,python,MORNING,04/01/2027,"12,500",01/02/2027,9000000001,Yes');
  expect(row).toMatchObject({ problems: [], exists: false });
  expect(row.student).toMatchObject({
    name: "Asha Patil", courseId: "c1", batchId: "b1", admittedOn: "2027-01-04", guardianPhone: "9000000001",
    whatsappOk: true, emailOk: true, email: null, fees: { amount: 1250000, dueOn: "2027-02-01" },
  });
});

test("problems name the row, and one bad row does not hide the others", () => {
  const rows = read(
    "Asha,9.87654E+11,Python,,04/01/2027",
    "Ben,9876543210,Java,,04/01/2027",
    "Cara,9876543211,Python,Evening,04/02/2027,500",
    "Dev,9876543212,Python,,04/01/2027",
    "dev,09876543212,Python,,05/01/2027",
    "OLD  student,9876500000,Python,,04/01/2027",
  );
  expect(rows.map((row) => row.problems.length)).toEqual([1, 1, 3, 0, 1, 0]);
  expect(rows[0].problems[0]).toMatch(/^Phone:/);
  expect(rows[4]).toMatchObject({ line: 6, problems: ["This is the same student as in row 5."] });
  expect(rows[5].exists).toBe(true);
});

test("a list without headings or with too many rows is refused as a whole", () => {
  expect(readStudents("Asha,9876543210", lists)).toMatch(/Missing: Student name, Phone, Course, Admission date/);
  expect(readStudents("", lists)).toMatch(/Paste/);
  expect(() => read(...Array.from({ length: 501 }, () => "A,1"))).toThrow("at most 500");
});
