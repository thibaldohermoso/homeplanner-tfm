import { amountToCents, type TransactionKind } from "@/lib/utils/money";

export type ExpenseImportRow = {
  line: number;
  spentOn: string;
  description: string;
  categoryName: string;
  amountCents: number;
  kind: TransactionKind;
  duplicate?: boolean;
};

export type ExpenseImportError = {
  line: number;
  message: string;
};

export type ParsedExpenseImport = {
  rows: ExpenseImportRow[];
  errors: ExpenseImportError[];
};

export type ExistingExpenseForImport = {
  spent_on: string;
  description: string | null;
  amount: number | string;
};

function normalizeHeader(value: string) {
  return value.trim().toLocaleLowerCase("es-ES").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function parseCsv(text: string, delimiter: "," | ";") {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    if (character === '"') {
      if (quoted && next === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  return { rows, unterminatedQuote: quoted };
}

function parseDate(value: string) {
  const clean = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const match = clean.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return null;
  return `${year}-${String(Number(month)).padStart(2, "0")}-${String(Number(day)).padStart(2, "0")}`;
}

function parseCsvAmount(value: string) {
  const clean = value.trim().replace(/\s/g, "").replace(/[€$]/g, "");
  if (!clean) return null;
  const normalized = clean.includes(",") && clean.includes(".")
    ? clean.lastIndexOf(",") > clean.lastIndexOf(".") ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "")
    : clean.replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const cents = amountToCents(normalized);
  return cents === 0 ? null : cents;
}

function parseKind(value: string | undefined, signedCents: number): TransactionKind | null {
  const normalized = value?.trim().toLocaleLowerCase("es-ES");
  if (!normalized) return signedCents < 0 ? "expense" : "income";
  if (["income", "ingreso", "ingresos", "entrada", "+"].includes(normalized)) return "income";
  if (["expense", "gasto", "gastos", "salida", "-"].includes(normalized)) return "expense";
  return null;
}

function duplicateKey(row: Pick<ExpenseImportRow, "spentOn" | "amountCents" | "description">) {
  return `${row.spentOn}|${Math.abs(row.amountCents)}|${row.description.trim()}`;
}

export function markDuplicateExpenseRows<T extends ExpenseImportRow>(rows: T[], existing: ExistingExpenseForImport[]) {
  const existingKeys = new Set(existing.map((expense) => duplicateKey({
    spentOn: expense.spent_on,
    amountCents: amountToCents(expense.amount),
    description: expense.description ?? "",
  })));
  const seen = new Set<string>();
  return rows.map((row) => {
    const key = duplicateKey(row);
    const duplicate = existingKeys.has(key) || seen.has(key);
    seen.add(key);
    return { ...row, duplicate };
  });
}

export function parseExpenseCsv(text: string): ParsedExpenseImport {
  const cleanText = text.replace(/^\uFEFF/, "");
  const firstLine = cleanText.split(/\r?\n/, 1)[0] ?? "";
  const delimiter: "," | ";" = firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const parsed = parseCsv(cleanText, delimiter);
  if (parsed.unterminatedQuote) return { rows: [], errors: [{ line: 1, message: "El CSV contiene una comilla sin cerrar." }] };
  const [header, ...dataRows] = parsed.rows;
  if (!header) return { rows: [], errors: [{ line: 1, message: "El CSV está vacío." }] };

  const headers = header.map(normalizeHeader);
  const findHeader = (...names: string[]) => names.map(normalizeHeader).map((name) => headers.indexOf(name)).find((index) => index >= 0) ?? -1;
  const dateIndex = findHeader("fecha", "date");
  const descriptionIndex = findHeader("concepto", "descripcion", "description", "concept");
  const categoryIndex = findHeader("categoria", "category");
  const amountIndex = findHeader("importe", "amount", "cantidad");
  const kindIndex = findHeader("tipo", "kind", "type");
  const required: string[] = [];
  if (dateIndex < 0) required.push("fecha");
  if (descriptionIndex < 0) required.push("concepto");
  if (categoryIndex < 0) required.push("categoría");
  if (amountIndex < 0) required.push("importe");
  if (required.length) return { rows: [], errors: [{ line: 1, message: `Faltan columnas: ${required.join(", ")}.` }] };

  const rows: ExpenseImportRow[] = [];
  const errors: ExpenseImportError[] = [];
  dataRows.forEach((values, index) => {
    const line = index + 2;
    const date = parseDate(values[dateIndex] ?? "");
    const description = (values[descriptionIndex] ?? "").trim();
    const categoryName = (values[categoryIndex] ?? "").trim();
    const amount = parseCsvAmount(values[amountIndex] ?? "");
    const kind = parseKind(kindIndex >= 0 ? values[kindIndex] : undefined, amount ?? 0);
    const rowErrors: string[] = [];
    if (!date) rowErrors.push("fecha no válida");
    if (!description) rowErrors.push("concepto vacío");
    if (!categoryName) rowErrors.push("categoría vacía");
    if (amount == null) rowErrors.push("importe no válido o igual a cero");
    if (!kind) rowErrors.push("tipo debe ser gasto o ingreso");
    if (rowErrors.length) errors.push({ line, message: rowErrors.join("; ") });
    else rows.push({ line, spentOn: date as string, description, categoryName, amountCents: Math.abs(amount as number), kind: kind as TransactionKind });
  });
  return { rows, errors };
}

export function expenseImportKey(row: Pick<ExpenseImportRow, "spentOn" | "amountCents" | "description">) {
  return duplicateKey(row);
}
