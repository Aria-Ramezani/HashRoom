import type { DatabaseStorageMode, DbEngine, SqlRow, SqlStatement } from './types';

interface TableSchema {
  name: string;
  columns: string[];
  primaryKey: string[];
  rows: SqlRow[];
}

function cloneRow(row: SqlRow): SqlRow {
  return { ...row };
}

function matchesWhere(
  row: SqlRow,
  whereClause: string,
  bind: unknown[],
  bindIndexRef: { idx: number },
): boolean {
  const parts = whereClause.split(/\s+AND\s+/i).map((p) => p.trim());
  for (const part of parts) {
    const eqMatch = /^([a-zA-Z0-9_]+)\s*=\s*\?$/.exec(part);
    if (eqMatch) {
      const col = eqMatch[1];
      const expected = bind[bindIndexRef.idx++];
      if (row[col] !== expected) return false;
      continue;
    }
    const isNullMatch = /^([a-zA-Z0-9_]+)\s+IS\s+NULL$/i.exec(part);
    if (isNullMatch) {
      const col = isNullMatch[1];
      if (row[col] !== null && row[col] !== undefined) return false;
      continue;
    }
    const neqMatch = /^([a-zA-Z0-9_]+)\s*!=\s*\?$/.exec(part);
    if (neqMatch) {
      const col = neqMatch[1];
      const expected = bind[bindIndexRef.idx++];
      if (row[col] === expected) return false;
      continue;
    }
    throw new Error(`FallbackSqliteEngine: unsupported WHERE clause "${part}"`);
  }
  return true;
}

function splitTopLevelComma(input: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (current.trim()) result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

export class FallbackSqliteEngine implements DbEngine {
  public readonly mode: DatabaseStorageMode = 'fallback';
  public readonly isWorker = false;
  private tables = new Map<string, TableSchema>();

  public async init(): Promise<DatabaseStorageMode> {
    return this.mode;
  }

  public async exec(sql: string, bind: unknown[] = []): Promise<number> {
    return this.executeSync(sql, bind).changes;
  }

  public async query<T extends SqlRow = SqlRow>(
    sql: string,
    bind: unknown[] = [],
  ): Promise<T[]> {
    return this.executeSync(sql, bind).rows as T[];
  }

  public async transaction(statements: SqlStatement[]): Promise<void> {
    const snapshot = new Map<string, TableSchema>();
    for (const [name, table] of this.tables.entries()) {
      snapshot.set(name, {
        name: table.name,
        columns: [...table.columns],
        primaryKey: [...table.primaryKey],
        rows: table.rows.map(cloneRow),
      });
    }

    try {
      for (const stmt of statements) {
        this.executeSync(stmt.sql, stmt.bind ?? []);
      }
    } catch (error) {
      this.tables = snapshot;
      throw error;
    }
  }

  public async exportBytes(): Promise<Uint8Array | null> {
    return null;
  }

  public async close(): Promise<void> {
    this.tables.clear();
  }

  private getRowKey(table: TableSchema, row: SqlRow): string {
    return table.primaryKey.map((col) => String(row[col])).join('\u0000');
  }

  private executeSync(
    rawSql: string,
    bind: unknown[],
  ): { rows: SqlRow[]; changes: number } {
    const sql = rawSql.trim().replace(/;$/, '').trim();
    if (!sql) return { rows: [], changes: 0 };

    if (/^PRAGMA\s+/i.test(sql) || /^CREATE\s+INDEX\s+/i.test(sql)) {
      return { rows: [], changes: 0 };
    }

    if (/^CREATE\s+TABLE\s+/i.test(sql)) {
      this.handleCreateTable(sql);
      return { rows: [], changes: 0 };
    }

    if (/^INSERT\s+/i.test(sql)) {
      const changes = this.handleInsert(sql, bind);
      return { rows: [], changes };
    }

    if (/^UPDATE\s+/i.test(sql)) {
      const changes = this.handleUpdate(sql, bind);
      return { rows: [], changes };
    }

    if (/^DELETE\s+/i.test(sql)) {
      const changes = this.handleDelete(sql, bind);
      return { rows: [], changes };
    }

    if (/^SELECT\s+/i.test(sql)) {
      const rows = this.handleSelect(sql, bind);
      return { rows, changes: 0 };
    }

    throw new Error(`FallbackSqliteEngine: unsupported SQL "${sql}"`);
  }

  private handleCreateTable(sql: string): void {
    const match = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)\s*\(([\s\S]+)\)$/i.exec(
      sql,
    );
    if (!match) throw new Error(`Invalid CREATE TABLE: ${sql}`);
    const tableName = match[1];
    if (this.tables.has(tableName)) return;

    const defs = splitTopLevelComma(match[2]);
    const columns: string[] = [];
    let primaryKey: string[] = [];

    for (const def of defs) {
      const tablePkMatch = /^PRIMARY\s+KEY\s*\(([^)]+)\)$/i.exec(def);
      if (tablePkMatch) {
        primaryKey = tablePkMatch[1].split(',').map((s) => s.trim());
        continue;
      }
      if (/^(FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(def)) {
        continue;
      }
      const colMatch = /^([a-zA-Z0-9_]+)\s+/.exec(def);
      if (colMatch) {
        const colName = colMatch[1];
        columns.push(colName);
        if (/\bPRIMARY\s+KEY\b/i.test(def)) {
          primaryKey = [colName];
        }
      }
    }

    this.tables.set(tableName, {
      name: tableName,
      columns,
      primaryKey,
      rows: [],
    });
  }

  private handleInsert(sql: string, bind: unknown[]): number {
    const match = /^INSERT\s+(?:OR\s+(REPLACE|IGNORE)\s+)?INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/i.exec(
      sql,
    );
    if (!match) throw new Error(`Invalid INSERT: ${sql}`);

    const conflictMode = match[1]?.toUpperCase() ?? null;
    const tableName = match[2];
    const cols = match[3].split(',').map((c) => c.trim());
    const table = this.tables.get(tableName);
    if (!table) throw new Error(`Unknown table: ${tableName}`);

    const row: SqlRow = {};
    for (let i = 0; i < cols.length; i += 1) {
      const val = bind[i];
      row[cols[i]] = val === undefined ? null : val;
    }

    const key = this.getRowKey(table, row);
    const existingIdx =
      table.primaryKey.length > 0
        ? table.rows.findIndex((r) => this.getRowKey(table, r) === key)
        : -1;

    if (existingIdx >= 0) {
      if (conflictMode === 'IGNORE') {
        return 0;
      }
      if (conflictMode === 'REPLACE') {
        table.rows[existingIdx] = row;
        return 1;
      }
      throw new Error(`UNIQUE constraint failed on ${tableName}`);
    }

    table.rows.push(row);
    return 1;
  }

  private handleUpdate(sql: string, bind: unknown[]): number {
    const match = /^UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(
      sql,
    );
    if (!match) throw new Error(`Invalid UPDATE: ${sql}`);

    const tableName = match[1];
    const setParts = splitTopLevelComma(match[2]);
    const whereClause = match[3]?.trim() ?? null;
    const table = this.tables.get(tableName);
    if (!table) throw new Error(`Unknown table: ${tableName}`);

    let bindIdx = 0;
    const assignments: { col: string; value: unknown }[] = [];
    for (const part of setParts) {
      const assignMatch = /^([a-zA-Z0-9_]+)\s*=\s*\?$/.exec(part.trim());
      if (!assignMatch) {
        throw new Error(`FallbackSqliteEngine: unsupported SET "${part}"`);
      }
      const val = bind[bindIdx++];
      assignments.push({
        col: assignMatch[1],
        value: val === undefined ? null : val,
      });
    }

    let changes = 0;
    for (const row of table.rows) {
      const whereBindRef = { idx: bindIdx };
      if (!whereClause || matchesWhere(row, whereClause, bind, whereBindRef)) {
        for (const a of assignments) {
          row[a.col] = a.value;
        }
        changes += 1;
      }
    }
    return changes;
  }

  private handleDelete(sql: string, bind: unknown[]): number {
    const match = /^DELETE\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(
      sql,
    );
    if (!match) throw new Error(`Invalid DELETE: ${sql}`);

    const tableName = match[1];
    const whereClause = match[2]?.trim() ?? null;
    const table = this.tables.get(tableName);
    if (!table) throw new Error(`Unknown table: ${tableName}`);

    if (!whereClause) {
      const count = table.rows.length;
      table.rows = [];
      return count;
    }

    const before = table.rows.length;
    table.rows = table.rows.filter((row) => {
      const ref = { idx: 0 };
      return !matchesWhere(row, whereClause, bind, ref);
    });
    return before - table.rows.length;
  }

  private handleSelect(sql: string, bind: unknown[]): SqlRow[] {
    const match = /^SELECT\s+([\s\S]+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+|\?))?$/i.exec(
      sql,
    );
    if (!match) throw new Error(`Invalid SELECT: ${sql}`);

    const selectCols = match[1].trim();
    const tableName = match[2];
    const whereClause = match[3]?.trim() ?? null;
    const orderBy = match[4]?.trim() ?? null;
    const limitRaw = match[5]?.trim() ?? null;

    const table = this.tables.get(tableName);
    if (!table) throw new Error(`Unknown table: ${tableName}`);

    const bindRef = { idx: 0 };
    let rows = table.rows
      .filter((row) => {
        if (!whereClause) return true;
        const ref = { idx: 0 };
        const ok = matchesWhere(row, whereClause, bind, ref);
        bindRef.idx = ref.idx;
        return ok;
      })
      .map(cloneRow);

    if (orderBy) {
      const orderParts = orderBy.split(',').map((p) => p.trim());
      rows.sort((a, b) => {
        for (const part of orderParts) {
          const [col, dirRaw] = part.split(/\s+/);
          const dir = dirRaw?.toUpperCase() === 'DESC' ? -1 : 1;
          const av = a[col];
          const bv = b[col];
          if (av === bv) continue;
          if (av === null || av === undefined) return -1 * dir;
          if (bv === null || bv === undefined) return 1 * dir;
          if (typeof av === 'number' && typeof bv === 'number') {
            return (av - bv) * dir;
          }
          return String(av).localeCompare(String(bv)) * dir;
        }
        return 0;
      });
    }

    // Handle MAX(col) AS alias or COUNT(*) AS alias
    const maxMatch = /^MAX\(([a-zA-Z0-9_]+)\)\s+AS\s+([a-zA-Z0-9_]+)$/i.exec(
      selectCols,
    );
    if (maxMatch) {
      const col = maxMatch[1];
      const alias = maxMatch[2];
      let maxVal: number | null = null;
      for (const r of rows) {
        const v = Number(r[col]);
        if (Number.isFinite(v) && (maxVal === null || v > maxVal)) {
          maxVal = v;
        }
      }
      return [{ [alias]: maxVal }];
    }

    const countMatch = /^COUNT\(\*\)\s+AS\s+([a-zA-Z0-9_]+)$/i.exec(selectCols);
    if (countMatch) {
      return [{ [countMatch[1]]: rows.length }];
    }

    if (limitRaw !== null) {
      const limit =
        limitRaw === '?' ? Number(bind[bindRef.idx++] ?? 0) : Number(limitRaw);
      if (Number.isFinite(limit) && limit >= 0) {
        rows = rows.slice(0, limit);
      }
    }

    if (selectCols === '*') return rows;

    const cols = selectCols.split(',').map((c) => c.trim());
    return rows.map((r) => {
      const projected: SqlRow = {};
      for (const col of cols) {
        projected[col] = r[col];
      }
      return projected;
    });
  }
}
