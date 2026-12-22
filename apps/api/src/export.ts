import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { fail } from "./core.ts";

export type Cell = string | number | Date | null;
export type Table = { columns: string[]; rows: Cell[][]; totals: Cell[]; numeric: number[] };
export type ExportInfo = {
  company: string;
  project: string;
  filters: string;
  generated: string;
  title: string;
};

export async function excel(table: Table, info: ExportInfo) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("JengaPro", { views: [{ state: "frozen", ySplit: 4 }] });
  sheet.addRow([info.company, info.project, info.title]);
  sheet.addRow([info.filters, info.generated, "TZS"]);
  sheet.addRow([]);
  const header = sheet.addRow(table.columns);
  for (const cells of [...table.rows, ...(table.totals.length ? [table.totals] : [])]) {
    const row = sheet.addRow(
      cells.map((value, i) => {
        if (value === null || value === "") return null;
        if (table.numeric.includes(i)) {
          if (String(value).replace(/\D/g, "").replace(/^0+/, "").length > 15)
            fail(422, "EXCEL_PRECISION", "Value exceeds Excel precision. Use the PDF report.");
          return Number(value);
        }
        // Assign a string value, never an ExcelJS formula object.
        return value;
      }),
    );
    row.eachCell((cell, i) => {
      if (cell.type === ExcelJS.ValueType.Date) cell.numFmt = "yyyy-mm-dd";
      else if (table.numeric.includes(i - 1)) cell.numFmt = "#,##0.00#";
    });
  }
  sheet.columns.forEach((col) => {
    col.width = 26;
  });
  header.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF142C40" } };
  });
  if (table.totals.length && sheet.lastRow) sheet.lastRow.font = { bold: true };
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function pdf(table: Table, info: ExportInfo) {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 34, bufferPages: true });
  const parts: Buffer[] = [];
  const end = new Promise<Buffer>((ok, no) => {
    doc.on("data", (chunk) => parts.push(chunk));
    doc.on("end", () => ok(Buffer.concat(parts)));
    doc.on("error", no);
  });
  const width = doc.page.width - 68;
  const col = width / table.columns.length;
  let y = 0;
  function draw(values: string[], height: number, head = false, shade = false) {
    if (head || shade) doc.rect(34, y, width, height).fill(head ? "#142C40" : "#F1F6F7");
    doc
      .fillColor(head ? "white" : "#142C40")
      .font(head ? "Helvetica-Bold" : "Helvetica")
      .fontSize(9);
    values.forEach((v, i) => {
      doc.text(v, 39 + i * col, y + 5, { width: col - 10 });
    });
    y += height;
  }
  function header() {
    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor("#142C40")
      .text(info.company + "  /  " + info.title, 34, 28, { width });
    doc
      .fontSize(11)
      .fillColor("#087F79")
      .text(info.project + "  |  TZS", 34, doc.y + 4, { width });
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#536577")
      .text(info.filters + "   |   " + info.generated, 34, doc.y + 4);
    y = doc.y + 10;
    draw(table.columns, 28, true);
  }
  header();
  const rows = table.totals.length ? [...table.rows, table.totals] : table.rows;
  rows.forEach((r, i) => {
    const values = r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "")));
    doc.font("Helvetica").fontSize(9);
    const h = Math.max(22, ...values.map((v) => doc.heightOfString(v, { width: col - 10 }) + 11));
    if (h > 350) fail(422, "PDF_ROW_LIMIT", "Long entry. Use the Excel report.");
    if (y + h > doc.page.height - 53) {
      doc.addPage();
      header();
    }
    draw(values, h, false, i % 2 === 1);
  });
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc
      .fillColor("#536577")
      .fontSize(8)
      .text("JengaPro   /   " + (i + 1) + " of " + count, 34, doc.page.height - 46, {
        width,
        align: "right",
        lineBreak: false,
      });
  }
  doc.end();
  return end;
}
