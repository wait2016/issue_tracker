import * as XLSX from 'xlsx';

export const exportJsonToExcel = <T extends Record<string, unknown>>(
  rows: T[],
  fileName: string,
  sheetName: string = 'Sheet1'
) => {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, fileName);
};

export const readExcelToJson = async <T extends Record<string, unknown>>(
  file: File
): Promise<T[]> => {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    return [];
  }

  const worksheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<T>(worksheet, {
    defval: '',
    raw: false,
  });
};
