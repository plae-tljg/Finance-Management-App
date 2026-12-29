// Spreadsheet imports store local wall time, while the app stores UTC ISO dates.
// Hermes needs the ISO separator to parse a local date-time consistently.
export function parseTransactionDate(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00`);
  return new Date(value.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T'));
}

export function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}
