/** Spreadsheets run a cell that starts like a formula: it is written as plain text. */
const cell = (value: unknown) => {
  const text = Array.isArray(value) ? value.join(', ') : value === true ? 'Oui' : value === false ? 'Non' : value === null || value === undefined ? '' : String(value)
  return `"${(/^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s.,]+$/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
}

/** Saves rows as a file that Excel, Sheets and Numbers open directly. */
export function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  // The mark at the start keeps the accents in Excel
  const text = `\ufeff${[head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')}`
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  link.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'export'}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
