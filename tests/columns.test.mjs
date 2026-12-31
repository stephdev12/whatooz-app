import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { openDatabase } from './db.mjs'

const FILTERS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is', 'order', 'ilike', 'like', 'contains', 'not']

test('the code only uses tables and columns that exist', async () => {
  const db = await openDatabase()
  const schema = {}
  for (const { t, c } of (await db.query(`select table_name t, column_name c from information_schema.columns where table_schema='public'`)).rows) (schema[t] ??= []).push(c)

  const root = new URL('../src', import.meta.url).pathname
  const problems = []
  for (const name of fs.readdirSync(root, { recursive: true })) {
    if (!/\.tsx?$/.test(name)) continue
    const file = ts.createSourceFile(name, fs.readFileSync(path.join(root, name), 'utf8'), ts.ScriptTarget.Latest, true)
    const visit = (n) => {
      if (
        ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) &&
        ((n.expression.name.text === 'from' && !/storage|Array|Buffer/.test(n.expression.expression.getText()))) 
      ) check(n, n.arguments[0].text)
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'mine' && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) {
        check(n, n.arguments[0].text, ts.isStringLiteralLike(n.arguments[1]) ? n.arguments[1].text : '')
      }
      ts.forEachChild(n, visit)
    }
    const check = (n, table, columns = '') => {
      const where = `${name}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
      if (!schema[table]) return problems.push(`${where} table ${table}`)
      const need = (column) => {
        const c = column.trim().split('->')[0]
        if (/^[a-z_0-9]+$/.test(c) && !schema[table].includes(c)) problems.push(`${where} ${table}.${c}`)
      }
      const list = (text) => {
        let previous
        do { previous = text; text = text.replace(/[\w:!]+\s*\([^()]*\)/g, '') } while (text !== previous)
        text.split(',').forEach((x) => need(x.includes(':') ? x.split(':')[1] : x))
      }
      list(columns)
      for (let cur = n; cur.parent && ts.isPropertyAccessExpression(cur.parent) && ts.isCallExpression(cur.parent.parent) && cur.parent.parent.expression === cur.parent; cur = cur.parent.parent) {
        const [method, args] = [cur.parent.name.text, cur.parent.parent.arguments]
        if (!args[0]) continue
        if (FILTERS.includes(method) && ts.isStringLiteral(args[0])) need(args[0].text)
        if (method === 'select' && ts.isStringLiteralLike(args[0])) list(args[0].text)
        if (['insert', 'update', 'upsert'].includes(method)) {
          const value = ts.isArrayLiteralExpression(args[0]) ? args[0].elements[0] : args[0]
          if (value && ts.isObjectLiteralExpression(value)) for (const p of value.properties) if (p.name) need(p.name.getText())
        }
      }
    }
    visit(file)
  }
  assert.deepEqual(problems, [])
})
