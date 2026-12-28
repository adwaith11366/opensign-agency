// Google Sheets bridge: the shared task ledger.
// Auth is a Google service account; share the sheet with its client_email as an Editor.

import { existsSync, readFileSync } from 'node:fs';
import { sheets as sheetsApi, auth as gauth } from '@googleapis/sheets';
import {
  COLUMNS,
  LAST_COLUMN,
  LEDGER_TAB,
  columnLetter,
  PRIORITIES,
  STATUSES,
  rowToTask,
  taskToRow,
  validateTask,
} from '../ledger/schema.js';
import { formatLocal } from '../lib/time.js';

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

function loadCredentials() {
  const b64 = process.env.GOOGLE_SERVICE_ACCOUNT_BASE64;
  if (b64) return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
  if (file) return JSON.parse(readFileSync(file, 'utf8'));
  throw new Error(
    'No Google credentials. Set GOOGLE_SERVICE_ACCOUNT_FILE or GOOGLE_SERVICE_ACCOUNT_BASE64 in .env (see docs/google-setup.md).',
  );
}

function sheetId() {
  const id = process.env.LEDGER_SHEET_ID;
  if (!id) throw new Error('LEDGER_SHEET_ID is not set in .env (see docs/google-setup.md).');
  return id;
}

let cached;
export function getClient() {
  if (cached) return cached;
  const credentials = loadCredentials();
  // The service account signs its own token (JWT); its key stays in the environment, never in the repository.
  const auth = new gauth.JWT({ email: credentials.client_email, key: credentials.private_key, scopes: SCOPES });
  cached = { api: sheetsApi({ version: 'v4', auth }), serviceEmail: credentials.client_email };
  return cached;
}

/** Create the Ledger tab if missing, write headers, and add dropdowns, colours and frozen header. */
export async function ensureLedger() {
  const { api } = getClient();
  const spreadsheetId = sheetId();
  const meta = await api.spreadsheets.get({ spreadsheetId });
  let tab = meta.data.sheets.find((s) => s.properties.title === LEDGER_TAB);

  if (!tab) {
    const res = await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ addSheet: { properties: { title: LEDGER_TAB } } }] },
    });
    tab = { properties: res.data.replies[0].addSheet.properties };
  }
  const tabId = tab.properties.sheetId;

  await api.spreadsheets.values.update({
    spreadsheetId,
    range: `${LEDGER_TAB}!A1:${LAST_COLUMN}1`,
    valueInputOption: 'RAW',
    requestBody: { values: [COLUMNS.map((c) => c.header)] },
  });

  const statusCol = COLUMNS.findIndex((c) => c.key === 'status');
  const priorityCol = COLUMNS.findIndex((c) => c.key === 'priority');
  const dropdown = (col, values) => ({
    setDataValidation: {
      range: { sheetId: tabId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
      rule: {
        condition: { type: 'ONE_OF_LIST', values: values.map((v) => ({ userEnteredValue: v })) },
        strict: true,
        showCustomUi: true,
      },
    },
  });
  const statusColour = (text, rgb) => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [{ sheetId: tabId, startRowIndex: 1, startColumnIndex: statusCol, endColumnIndex: statusCol + 1 }],
        booleanRule: {
          condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: text }] },
          format: { backgroundColor: rgb },
        },
      },
    },
  });

  // Remove our old conditional rules first so repeated setup runs don't stack duplicates.
  const existingRules = tab.conditionalFormats?.length ?? 0;
  const deleteRules = Array.from({ length: existingRules }, () => ({
    deleteConditionalFormatRule: { sheetId: tabId, index: 0 },
  }));

  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        ...deleteRules,
        {
          updateSheetProperties: {
            properties: { sheetId: tabId, gridProperties: { frozenRowCount: 1 } },
            fields: 'gridProperties.frozenRowCount',
          },
        },
        {
          repeatCell: {
            range: { sheetId: tabId, startRowIndex: 0, endRowIndex: 1 },
            cell: {
              userEnteredFormat: {
                textFormat: { bold: true },
                backgroundColor: { red: 0.93, green: 0.93, blue: 0.93 },
              },
            },
            fields: 'userEnteredFormat(textFormat,backgroundColor)',
          },
        },
        dropdown(statusCol, STATUSES),
        dropdown(priorityCol, PRIORITIES),
        statusColour('Completed', { red: 0.85, green: 0.94, blue: 0.85 }),
        statusColour('In Progress', { red: 0.85, green: 0.9, blue: 0.98 }),
        statusColour('Blocked', { red: 0.98, green: 0.85, blue: 0.85 }),
        statusColour('Queued', { red: 0.96, green: 0.96, blue: 0.96 }),
        {
          autoResizeDimensions: {
            dimensions: { sheetId: tabId, dimension: 'COLUMNS', startIndex: 0, endIndex: COLUMNS.length },
          },
        },
      ],
    },
  });

  return { spreadsheetId, tabId };
}

/** All ledger rows as task objects, in sheet order. */
export async function listTasks() {
  const { api } = getClient();
  const res = await api.spreadsheets.values.get({
    spreadsheetId: sheetId(),
    range: `${LEDGER_TAB}!A2:${LAST_COLUMN}`,
  });
  return (res.data.values ?? []).filter((r) => r[0]).map(rowToTask);
}

function nextTaskId(tasks) {
  const max = tasks.reduce((m, t) => {
    const n = Number(String(t.taskId).replace(/^OS-/, ''));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `OS-${String(max + 1).padStart(4, '0')}`;
}

/** Append a new task. Fills Task ID, Timestamp and defaults. Returns the saved task. */
export async function addTask(input) {
  const errors = validateTask(input);
  if (errors.length) throw new Error(`Invalid task: ${errors.join('; ')}`);
  const { api } = getClient();
  const existing = await listTasks();
  const now = formatLocal();
  const task = {
    taskId: input.taskId || nextTaskId(existing),
    timestamp: input.timestamp || now,
    assignedBy: input.assignedBy || 'Boss',
    agentName: input.agentName,
    description: input.description,
    priority: input.priority || 'Medium',
    status: input.status || 'Queued',
    outputLink: input.outputLink || '',
    completionTime: input.completionTime || '',
    deadline: input.deadline || '',
    blockedReason: input.blockedReason || '',
    updatedAt: now,
  };
  if (task.status === 'Completed' && !task.completionTime) task.completionTime = now;

  await api.spreadsheets.values.append({
    spreadsheetId: sheetId(),
    range: `${LEDGER_TAB}!A:${LAST_COLUMN}`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [taskToRow(task)] },
  });
  return task;
}

/**
 * Update one task by Task ID. `changes` holds any task fields.
 * Setting status to Completed stamps Completion Time; leaving Blocked clears the reason.
 */
export async function updateTask(taskId, changes) {
  const { api } = getClient();
  const res = await api.spreadsheets.values.get({
    spreadsheetId: sheetId(),
    range: `${LEDGER_TAB}!A2:${LAST_COLUMN}`,
  });
  const rows = res.data.values ?? [];
  const index = rows.findIndex((r) => r[0] === taskId);
  if (index === -1) throw new Error(`Task ${taskId} not found in the ledger.`);

  const now = formatLocal();
  const task = { ...rowToTask(rows[index]), ...changes, updatedAt: now };
  const errors = validateTask(task);
  if (errors.length) throw new Error(`Invalid update: ${errors.join('; ')}`);
  if (changes.status === 'Completed' && !task.completionTime) task.completionTime = now;
  if (changes.status && changes.status !== 'Blocked' && !('blockedReason' in changes)) task.blockedReason = '';

  const rowNumber = index + 2;
  await api.spreadsheets.values.update({
    spreadsheetId: sheetId(),
    range: `${LEDGER_TAB}!A${rowNumber}:${LAST_COLUMN}${rowNumber}`,
    valueInputOption: 'RAW',
    requestBody: { values: [taskToRow(task)] },
  });
  return task;
}

/**
 * Write a complete ledger row (already in ledger shape) for its Task ID:
 * updates the row if the Task ID is there, appends it otherwise.
 * Used by the database mirror, where the database owns every field.
 */
export async function upsertTaskRow(task) {
  const { api } = getClient();
  const spreadsheetId = sheetId();
  const ids = await api.spreadsheets.values.get({ spreadsheetId, range: `${LEDGER_TAB}!A2:A` });
  const index = (ids.data.values ?? []).findIndex((r) => r[0] === task.taskId);
  if (index === -1) {
    await api.spreadsheets.values.append({
      spreadsheetId,
      range: `${LEDGER_TAB}!A:${LAST_COLUMN}`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [taskToRow(task)] },
    });
  } else {
    const rowNumber = index + 2;
    await api.spreadsheets.values.update({
      spreadsheetId,
      range: `${LEDGER_TAB}!A${rowNumber}:${LAST_COLUMN}${rowNumber}`,
      valueInputOption: 'RAW',
      requestBody: { values: [taskToRow(task)] },
    });
  }
}

/** Replace the whole content of a tab (made when missing): first row is the header. */
export async function writeTab(title, rows) {
  const { api } = getClient();
  const spreadsheetId = sheetId();
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(sheetId,title,gridProperties)' });
  let tab = meta.data.sheets.find((s) => s.properties.title === title)?.properties;
  const requests = [];
  if (!tab) {
    const res = await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title, gridProperties: { rowCount: 1000, columnCount: rows[0].length } } } }] } });
    tab = res.data.replies[0].addSheet.properties;
    requests.push(
      { updateSheetProperties: { properties: { sheetId: tab.sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.93, green: 0.93, blue: 0.93 } } }, fields: 'userEnteredFormat(textFormat,backgroundColor)' } },
      { repeatCell: { range: { sheetId: tab.sheetId, startRowIndex: 1 }, cell: { userEnteredFormat: { wrapStrategy: 'CLIP', verticalAlignment: 'TOP' } }, fields: 'userEnteredFormat(wrapStrategy,verticalAlignment)' } },
      { updateDimensionProperties: { range: { sheetId: tab.sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: rows[0].length }, properties: { pixelSize: 150 }, fields: 'pixelSize' } },
    );
  }
  const have = tab.gridProperties?.rowCount ?? 1000;
  if (rows.length > have) requests.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: rows.length - have + 100 } });
  if (requests.length) await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  const range = `'${title}'!A1:${columnLetter(rows[0].length - 1)}`;
  // Blank rows underneath wipe what an earlier, longer list left behind, in the same write.
  const old = await api.spreadsheets.values.get({ spreadsheetId, range: `'${title}'!A1:A` });
  const blank = Math.max(0, (old.data.values?.length ?? 0) - rows.length);
  await api.spreadsheets.values.update({ spreadsheetId, range, valueInputOption: 'RAW', requestBody: { values: [...rows, ...Array.from({ length: blank }, () => rows[0].map(() => ''))] } });
}

/** What is in a tab of the sheet right now, with its link. */
export async function readTab(title) {
  const { api } = getClient();
  const spreadsheetId = sheetId();
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(sheetId,title)' });
  const tab = meta.data.sheets.find((s) => s.properties.title === title)?.properties;
  if (!tab) return { rows: [], url: null };
  const res = await api.spreadsheets.values.get({ spreadsheetId, range: `'${title}'!A1:Z2000` });
  return { rows: res.data.values ?? [], url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${tab.sheetId}` };
}

export function sheetsConfigured() {
  const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
  return Boolean(process.env.LEDGER_SHEET_ID && (process.env.GOOGLE_SERVICE_ACCOUNT_BASE64 || (file && existsSync(file))));
}
