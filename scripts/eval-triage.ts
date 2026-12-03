import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { configuredProvider, llmTriage, localTriage, type Triage } from '../src/lib/channels/triage'

type Row = {
  id: number
  subject: string
  body: string
  category: string
  urgency: string
  language: string
}
const rows: Row[] = readFileSync('eval/triage-set.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))

const fields = ['category', 'urgency', 'language'] as const
type Field = (typeof fields)[number]
const norm = (field: Field, value: string) =>
  field === 'language' ? value.toLowerCase().split('-')[0] : value

type Scored = { predictions: (Triage | null)[]; failures: number }
function score(predictions: (Triage | null)[]) {
  const accuracy: Record<string, string> = {}
  const per: Record<string, Record<string, [number, number]>> = {}
  for (const field of fields) {
    let right = 0
    let total = 0
    per[field] = {}
    rows.forEach((row, i) => {
      const prediction = predictions[i]
      if (!prediction) return
      total++
      const ok = norm(field, prediction[field]) === norm(field, row[field])
      if (ok) right++
      const bucket = (per[field][row[field]] ||= [0, 0])
      bucket[1]++
      if (ok) bucket[0]++
    })
    accuracy[field] = total
      ? ((100 * right) / total).toFixed(1) + '% (' + right + '/' + total + ')'
      : 'n/a'
  }
  return { accuracy, per }
}
const pct = ([a, b]: [number, number]) => a + '/' + b

function table(title: string, result: ReturnType<typeof score>) {
  let out = '### ' + title + '\n\n| Field | Accuracy |\n| --- | ---: |\n'
  for (const field of fields) out += '| ' + field + ' | ' + result.accuracy[field] + ' |\n'
  out += '\nPer label (correct/total):\n\n'
  for (const field of fields) {
    out +=
      '- **' +
      field +
      '**: ' +
      Object.entries(result.per[field])
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([label, counts]) => label + ' ' + pct(counts))
        .join(', ') +
      '\n'
  }
  return out + '\n'
}

async function runLlm(): Promise<Scored | null> {
  const provider = configuredProvider()
  if (provider === 'heuristic') return null
  const predictions: (Triage | null)[] = []
  let failures = 0
  for (const row of rows) {
    try {
      predictions.push(await llmTriage(provider, row.subject, row.body))
    } catch {
      predictions.push(null)
      failures++
    }
  }
  return { predictions, failures }
}

async function main() {
  const heuristic = score(rows.map((row) => localTriage(row.subject, row.body)))
  console.log('Heuristic triage on ' + rows.length + ' labeled tickets')
  for (const field of fields) console.log('  ' + field.padEnd(9) + heuristic.accuracy[field])
  let llmSection = ''
  if (process.argv.includes('--llm')) {
    const provider = configuredProvider()
    const llm = await runLlm()
    if (!llm) console.log('\nNo LLM configured: set AI_PROVIDER and the matching API key.')
    else {
      const result = score(llm.predictions)
      console.log(
        '\n' +
          provider +
          ' on ' +
          rows.length +
          ' labeled tickets (' +
          llm.failures +
          ' failed calls)',
      )
      for (const field of fields) console.log('  ' + field.padEnd(9) + result.accuracy[field])
      llmSection = table(
        'LLM: ' + provider + ' (' + llm.failures + ' failed calls excluded)',
        result,
      )
    }
  }
  if (process.argv.includes('--write')) {
    let commit = 'unknown'
    try {
      commit = execSync('git rev-parse --short HEAD').toString().trim()
    } catch {
      // not a git checkout
    }
    const counts = (key: Field) =>
      Object.entries(
        rows.reduce<Record<string, number>>((acc, row) => {
          acc[row[key]] = (acc[row[key]] || 0) + 1
          return acc
        }, {}),
      )
        .sort(([, a], [, b]) => b - a)
        .map(([label, n]) => label + ' ' + n)
        .join(', ')
    const report =
      '# Triage evaluation\n\n' +
      'Run with `npm run eval:triage -- --write` (add `--llm` with `AI_PROVIDER` and an API key to score a model).\n\n' +
      '**Read this honestly.** The set is ' +
      rows.length +
      ' hand-written tickets in `eval/triage-set.jsonl`, labeled by the project author, not by independent annotators, and small enough that one ticket moves a score by about ' +
      (100 / rows.length).toFixed(1) +
      ' points. The heuristic was not tuned on this set. Treat the numbers as a regression baseline, not a benchmark.\n\n' +
      '- Source revision: `' +
      commit +
      '`\n- Label mix, category: ' +
      counts('category') +
      '\n- Label mix, urgency: ' +
      counts('urgency') +
      '\n- Label mix, language: ' +
      counts('language') +
      '\n\n' +
      table('Heuristic (the default, no AI)', heuristic) +
      (llmSection ||
        '_No LLM run is committed here: it needs an API key. The LLM path falls back to the heuristic on failure._\n')
    mkdirSync('reports', { recursive: true })
    writeFileSync('reports/triage-eval.md', report)
    console.log('\nWrote reports/triage-eval.md')
  }
}
void main()
