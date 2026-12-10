import { ValidationError } from '@/lib/platform/errors';

import { googleJsonBody, requestGoogleJson, type WorkspaceTransport } from '../transport';
import type { SheetAnalysis, SheetMetadata, SheetValues, SheetWriteInput } from '../types';

const SERVICE_ID = 'google-sheets';
const SHEETS_API = 'https://sheets.googleapis.com/v4';

interface SpreadsheetPayload {
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: {
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
      gridProperties?: { rowCount?: number; columnCount?: number };
    };
  }[];
}

interface ValueRangePayload {
  range?: string;
  majorDimension?: string;
  values?: (string | number | boolean | null)[][];
}

interface BatchUpdatePayload {
  spreadsheetId?: string;
  replies?: unknown[];
}

function columnIndex(label: string): number {
  let value = 0;
  for (const character of label.toUpperCase()) {
    value = value * 26 + (character.charCodeAt(0) - 64);
  }
  return value - 1;
}

function parseA1(range: string): {
  sheetTitle: string | null;
  startRowIndex: number;
  endRowIndex: number;
  startColumnIndex: number;
  endColumnIndex: number;
} {
  const [sheetPart, cellsPart] = range.includes('!') ? range.split('!', 2) : [null, range];
  const match = /^([A-Za-z]+)(\d+)?(?::([A-Za-z]+)(\d+)?)?$/.exec(cellsPart ?? '');
  if (!match) {
    throw new ValidationError('The sheet range must use A1 notation, for example Sheet1!A1:D20.');
  }
  const startColumnIndex = columnIndex(match[1]!);
  const startRowIndex = Math.max(0, Number(match[2] ?? '1') - 1);
  const endColumnIndex = match[3] ? columnIndex(match[3]) + 1 : startColumnIndex + 1;
  const endRowIndex = match[4] ? Number(match[4]) : startRowIndex + 1;
  return {
    sheetTitle: sheetPart ? sheetPart.replace(/^'|'$/g, '') : null,
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex,
  };
}

function metadataFromPayload(payload: SpreadsheetPayload): SheetMetadata {
  if (!payload.spreadsheetId) {
    throw new ValidationError('Google Sheets returned no spreadsheet identifier.');
  }
  return {
    spreadsheetId: payload.spreadsheetId,
    title: payload.properties?.title ?? 'Untitled spreadsheet',
    spreadsheetUrl:
      payload.spreadsheetUrl ??
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(payload.spreadsheetId)}/edit`,
    sheets: (payload.sheets ?? []).map((sheet) => ({
      sheetId: sheet.properties?.sheetId ?? 0,
      title: sheet.properties?.title ?? 'Sheet',
      index: sheet.properties?.index ?? 0,
      rowCount: sheet.properties?.gridProperties?.rowCount ?? 0,
      columnCount: sheet.properties?.gridProperties?.columnCount ?? 0,
    })),
  };
}

function normalizedValues(payload: ValueRangePayload): string[][] {
  return (payload.values ?? []).map((row) =>
    row.map((cell) => (cell === null ? '' : String(cell))),
  );
}

export interface SheetsAdapter {
  create(
    accessToken: string,
    input: { title: string; firstSheetTitle?: string },
  ): Promise<SheetMetadata>;
  metadata(accessToken: string, spreadsheetId: string): Promise<SheetMetadata>;
  read(accessToken: string, spreadsheetId: string, range: string): Promise<SheetValues>;
  write(
    accessToken: string,
    input: SheetWriteInput,
  ): Promise<{ updatedRange: string; updatedCells: number }>;
  append(
    accessToken: string,
    input: SheetWriteInput,
  ): Promise<{ updatedRange: string; updatedCells: number }>;
  addSheet(accessToken: string, spreadsheetId: string, title: string): Promise<{ sheetId: number }>;
  renameSheet(
    accessToken: string,
    spreadsheetId: string,
    sheetId: number,
    title: string,
  ): Promise<void>;
  formatNumber(
    accessToken: string,
    spreadsheetId: string,
    input: { range: string; type: 'NUMBER' | 'CURRENCY' | 'PERCENT' | 'DATE' | 'TEXT' },
  ): Promise<void>;
  sortRange(
    accessToken: string,
    spreadsheetId: string,
    input: { range: string; dimensionIndex: number; ascending: boolean },
  ): Promise<void>;
  analyze(accessToken: string, spreadsheetId: string, range: string): Promise<SheetAnalysis>;
}

export function createSheetsAdapter(transport: WorkspaceTransport): SheetsAdapter {
  function rangeUrl(spreadsheetId: string, range: string, suffix = ''): string {
    return `${SHEETS_API}/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}${suffix}`;
  }

  async function readMode(
    accessToken: string,
    spreadsheetId: string,
    range: string,
    render: 'FORMULA' | 'UNFORMATTED_VALUE',
  ): Promise<ValueRangePayload> {
    return requestGoogleJson<ValueRangePayload>(
      transport,
      {
        method: 'GET',
        url: rangeUrl(spreadsheetId, range, `?valueRenderOption=${render}`),
        accessToken,
      },
      SERVICE_ID,
    );
  }

  async function writeValues(
    accessToken: string,
    input: SheetWriteInput,
    mode: 'write' | 'append',
  ): Promise<{ updatedRange: string; updatedCells: number }> {
    if (input.values.length === 0) throw new ValidationError('No sheet values were supplied.');
    if (input.values.length > 10_000) throw new ValidationError('Too many sheet rows.');
    const option = input.valueInputOption ?? 'USER_ENTERED';
    const suffix =
      mode === 'append'
        ? `:append?valueInputOption=${option}&insertDataOption=INSERT_ROWS`
        : `?valueInputOption=${option}`;
    const payload = await requestGoogleJson<{
      updates?: { updatedRange?: string; updatedCells?: number };
    }>(
      transport,
      {
        method: mode === 'write' ? 'PUT' : 'POST',
        url: rangeUrl(input.spreadsheetId, input.range, suffix),
        accessToken,
        ...googleJsonBody({ range: input.range, majorDimension: 'ROWS', values: input.values }),
      },
      SERVICE_ID,
    );
    return {
      updatedRange: payload.updates?.updatedRange ?? input.range,
      updatedCells: payload.updates?.updatedCells ?? 0,
    };
  }

  async function gridRange(
    accessToken: string,
    spreadsheetId: string,
    range: string,
  ): Promise<Record<string, unknown>> {
    const parsed = parseA1(range);
    const metadata = metadataFromPayload(
      await requestGoogleJson<SpreadsheetPayload>(
        transport,
        {
          method: 'GET',
          url: `${SHEETS_API}/spreadsheets/${encodeURIComponent(spreadsheetId)}?includeGridData=false`,
          accessToken,
        },
        SERVICE_ID,
      ),
    );
    const sheet = parsed.sheetTitle
      ? metadata.sheets.find((entry) => entry.title === parsed.sheetTitle)
      : metadata.sheets[0];
    if (!sheet) throw new ValidationError('The requested worksheet was not found.');
    return {
      sheetId: sheet.sheetId,
      startRowIndex: parsed.startRowIndex,
      endRowIndex: parsed.endRowIndex,
      startColumnIndex: parsed.startColumnIndex,
      endColumnIndex: parsed.endColumnIndex,
    };
  }

  async function batch(
    accessToken: string,
    spreadsheetId: string,
    requests: Record<string, unknown>[],
  ): Promise<void> {
    await requestGoogleJson<BatchUpdatePayload>(
      transport,
      {
        method: 'POST',
        url: `${SHEETS_API}/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        ...googleJsonBody({ requests }),
      },
      SERVICE_ID,
    );
  }

  return {
    async create(accessToken, input) {
      const payload = await requestGoogleJson<SpreadsheetPayload>(
        transport,
        {
          method: 'POST',
          url: `${SHEETS_API}/spreadsheets`,
          accessToken,
          ...googleJsonBody({
            properties: { title: input.title },
            ...(input.firstSheetTitle
              ? { sheets: [{ properties: { title: input.firstSheetTitle } }] }
              : {}),
          }),
        },
        SERVICE_ID,
      );
      return metadataFromPayload(payload);
    },

    async metadata(accessToken, spreadsheetId) {
      return metadataFromPayload(
        await requestGoogleJson<SpreadsheetPayload>(
          transport,
          {
            method: 'GET',
            url: `${SHEETS_API}/spreadsheets/${encodeURIComponent(spreadsheetId)}?includeGridData=false`,
            accessToken,
          },
          SERVICE_ID,
        ),
      );
    },

    async read(accessToken, spreadsheetId, range) {
      const [formulas, calculated] = await Promise.all([
        readMode(accessToken, spreadsheetId, range, 'FORMULA'),
        readMode(accessToken, spreadsheetId, range, 'UNFORMATTED_VALUE'),
      ]);
      return {
        range: calculated.range ?? range,
        majorDimension: calculated.majorDimension ?? 'ROWS',
        values: normalizedValues(calculated),
        formulas: normalizedValues(formulas),
        calculated: normalizedValues(calculated),
      };
    },

    write(accessToken, input) {
      return writeValues(accessToken, input, 'write');
    },

    append(accessToken, input) {
      return writeValues(accessToken, input, 'append');
    },

    async addSheet(accessToken, spreadsheetId, title) {
      await batch(accessToken, spreadsheetId, [{ addSheet: { properties: { title } } }]);
      const metadata = await this.metadata(accessToken, spreadsheetId);
      const sheet = metadata.sheets.find((entry) => entry.title === title);
      if (!sheet) throw new ValidationError('Google did not confirm the new worksheet.');
      return { sheetId: sheet.sheetId };
    },

    async renameSheet(accessToken, spreadsheetId, sheetId, title) {
      await batch(accessToken, spreadsheetId, [
        {
          updateSheetProperties: {
            properties: { sheetId, title },
            fields: 'title',
          },
        },
      ]);
    },

    async formatNumber(accessToken, spreadsheetId, input) {
      const range = await gridRange(accessToken, spreadsheetId, input.range);
      await batch(accessToken, spreadsheetId, [
        {
          repeatCell: {
            range,
            cell: { userEnteredFormat: { numberFormat: { type: input.type } } },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
      ]);
    },

    async sortRange(accessToken, spreadsheetId, input) {
      const range = await gridRange(accessToken, spreadsheetId, input.range);
      await batch(accessToken, spreadsheetId, [
        {
          sortRange: {
            range,
            sortSpecs: [
              {
                dimensionIndex: input.dimensionIndex,
                sortOrder: input.ascending ? 'ASCENDING' : 'DESCENDING',
              },
            ],
          },
        },
      ]);
    },

    async analyze(accessToken, spreadsheetId, range) {
      const [metadata, values] = await Promise.all([
        this.metadata(accessToken, spreadsheetId),
        this.read(accessToken, spreadsheetId, range),
      ]);
      const rows = values.values.length;
      const columns = values.values.reduce((max, row) => Math.max(max, row.length), 0);
      const nonEmptyCells = values.values.reduce(
        (sum, row) => sum + row.filter((cell) => cell !== '').length,
        0,
      );
      const formulaCells = (values.formulas ?? []).reduce(
        (sum, row) => sum + row.filter((cell) => cell.startsWith('=')).length,
        0,
      );
      const numericColumns: SheetAnalysis['numericColumns'] = [];
      for (let column = 0; column < columns; column += 1) {
        const numeric = values.values
          .map((row) => row[column] ?? '')
          .filter((cell) => /^-?\d+(?:\.\d+)?$/.test(cell.trim()))
          .map(Number);
        if (numeric.length === 0) continue;
        const sum = numeric.reduce((total, value) => total + value, 0);
        numericColumns.push({
          column: String.fromCharCode(65 + (column % 26)),
          count: numeric.length,
          sum,
          min: Math.min(...numeric),
          max: Math.max(...numeric),
          average: sum / numeric.length,
        });
      }
      const notes = [
        'Values come from Google Sheets; A E does not infer missing business data.',
        formulaCells > 0
          ? `${formulaCells} formula cell${formulaCells === 1 ? '' : 's'} were read. Calculated values are provider-returned, not locally recalculated.`
          : 'No formula cells were found in the requested range.',
      ];
      return {
        spreadsheetId,
        title: metadata.title,
        sheet: range,
        rows,
        columns,
        nonEmptyCells,
        emptyCells: rows * columns - nonEmptyCells,
        formulaCells,
        numericColumns,
        notes,
      };
    },
  };
}
