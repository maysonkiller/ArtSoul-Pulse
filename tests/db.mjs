// Local in-memory adapter for the D1 surface used by the Worker.
// SQLite runs the real migrations, queries, constraints and RETURNING clauses.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'

export function makeDB() {
  const db = new DatabaseSync(':memory:')
  const migrations = new URL('../drizzle/', import.meta.url)
  for (const name of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(name, migrations), 'utf8'))
  }

  const execute = Symbol('execute')
  const count = db.prepare('SELECT total_changes() AS n')
  function statement(sql, values = []) {
    const stmt = db.prepare(sql)
    return {
      bind(...args) { return statement(sql, args) },
      [execute]() {
        const before = count.get().n
        const results = stmt.all(...values).map(row => ({ ...row }))
        return { success: true, results, meta: { changes: count.get().n - before } }
      },
      async all() { return this[execute]() },
      async run() { return this[execute]() },
      async first(column) {
        const row = stmt.get(...values)
        if (!row) return null
        if (column === undefined) return { ...row }
        if (!Object.hasOwn(row, column)) throw Error('Unknown column ' + column)
        return row[column]
      }
    }
  }

  return {
    prepare(sql) { return statement(sql) },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const results = statements.map(s => s[execute]())
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close() { db.close() }
  }
}
