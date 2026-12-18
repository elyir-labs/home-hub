/*
 * The patterns docs/copy.md lists as tells of copy that says little, each as a test a script can run.
 * They are flags for a person to look at: "something" is sometimes the right word. The words sheet shows
 * them beside each entry, and `npm run lint:words` counts them.
 *
 * CI runs --check, which fails on a flag that is not in words-flagged.json, so a new line that breaks
 * docs/copy.md is caught in its own pull request rather than in the next wording pass. One that is
 * right anyway is kept with --accept, and the list's diff puts that choice in front of the review.
 * An entry on the list whose words change is checked again.
 *
 *   node mock/words-lint.mjs            every flagged entry, by pattern
 *   node mock/words-lint.mjs --counts   only how many of each
 *   node mock/words-lint.mjs --check    fail on a flag not on the list
 *   node mock/words-lint.mjs --accept   write every flag there is now to the list
 */
import { createServer } from 'vite'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const PATTERNS = [
  { id: 'twist', label: 'Twist at the end', test: (s) => /,\s*never \w+\.?$|;\s*(some|none|never|all|only)\b|\bnever what\b/i.test(s) },
  { id: 'negation', label: 'Describes by negation', test: (s) => /\b(that|which) (is|are) not\b|\bnot an? \w+, an? \w+,? or an? \w+/i.test(s) },
  { id: 'vague', label: 'Vague amount or time', test: (s) => /\b(a while|a bit|a little while|small things|something|some things|soon|at some point)\b/i.test(s) },
  { id: 'standin', label: 'Stand-in for a name', test: (s) => /\b(browser|model|phone|app)['’]s maker\b|\bthe service\b/i.test(s) },
  { id: 'person', label: 'Personifies the house', test: (s) => /\bthe (house|hub) (decides|knows|wants|thinks|feels|keeps its own|only does)\b|\b(house|hub)\b[^.]*\bon its own\b/i.test(s) },
  { id: 'semicolon', label: 'Semicolon or dash', test: (s) => /;|\s[—–]\s|\s--\s/.test(s) },
  { id: 'spelled', label: 'Number spelled out', test: (s) => /\b(two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)\s+(seconds?|minutes?|hours?|days?|weeks?|lights?|rooms?|switches|phones|times)\b/i.test(s) },
  { id: 'reassure', label: 'Reassurance', test: (s) => /\b(nothing changes|that['’]s it|no need to|don['’]t worry|nothing else changes)\b/i.test(s) },
  { id: 'oops', label: 'Oops', test: (s) => /\boops\b/i.test(s) },
]

/** The patterns `text` matches; `key` lets an intro be held to one sentence. */
export function flags(text, key = '') {
  const found = PATTERNS.filter((p) => p.test(text)).map((p) => p.id)
  if (/(lede|intro|hint|foot)/i.test(key) && (text.match(/[.!?](\s|$)/g) || []).length > 1) found.push('long')
  return found
}
export const LABEL = { ...Object.fromEntries(PATTERNS.map((p) => [p.id, p.label])), long: 'Intro over one sentence' }

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..', '..')

export const idOf = (x) => x.catalog === 'Brain messages' ? `messages ${x.key}` : `${{ Panel: '', 'Houses app': 'houses ', Hub: 'hub ' }[x.catalog]}${x.area}.${x.key}`

/** Every catalog as one list: the panel's, the Houses app's, the hub's, and the hub's messages table. */
export async function everyEntry() {
  const server = await createServer({ root: path.join(HERE, '..'), server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  const panel = (await server.ssrLoadModule('/src/words/index.ts')).AREAS
  const houses = (await server.ssrLoadModule('/houses/src/words/index.ts')).AREAS
  await server.close()
  const out = []
  const add = (where, areas) => {
    for (const [area, a] of Object.entries(areas)) for (const [key, e] of Object.entries(a.words)) {
      const forms = 'text' in e ? [e.text] : [e.zero, e.one, e.other].filter((x) => x != null)
      out.push({ catalog: where, area, about: a.about, key, forms, counted: !('text' in e), where: e.where, note: e.note ?? '' })
    }
  }
  add('Panel', panel)
  add('Houses app', houses)
  add('Hub', hubAreas())
  for (const m of brainMessages()) out.push(m)
  for (const x of out) x.flags = [...new Set(x.forms.flatMap((f) => flags(f, x.key)))]
  return out
}

/* The hub's own catalog: one JSON file per module in brain/hub/words/, read with wording() there. */
function hubAreas() {
  const dir = path.join(ROOT, 'brain', 'hub', 'words')
  return Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]))
}

/* The brain's messages are already one table in messages.py. It imports nothing from the hub, so
   plain python3 can read it without the brain's environment. */
function brainMessages() {
  const script = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("messages", sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
out = []
for x in m.TABLE:
    out.append({"id": x.id, "cls": x.cls, "subject": x.subject, "text": x.text, "also": x.also,
                "buttons": [{k: v for k, v in b.items() if k in ("do", "ask", "yes", "no")} for b in x.back.values()]})
print(json.dumps(out))`
  const raw = execFileSync('python3', ['-I', '-c', script, path.join(ROOT, 'brain', 'hub', 'messages.py')], { encoding: 'utf8' })
  const CLASS = { receipt: 'a toast on the screen that asked', house: 'a toast on every screen at home', attention: 'the band until somebody answers it', alert: 'the band and a notification' }
  return JSON.parse(raw).map((m) => {
    const buttons = m.buttons.flatMap((b) => Object.values(b))
    return {
      catalog: 'Brain messages', area: m.id.split('.')[0], about: 'What the hub says on its own, from brain/hub/messages.py', key: m.id,
      forms: [m.text, ...Object.values(m.also)], counted: false,
      where: `Shown as ${CLASS[m.cls] ?? m.cls}; about a ${m.subject}`, note: buttons.length ? `Buttons and questions: ${buttons.join(' / ')}` : '',
    }
  })
}

const ACCEPTED = path.join(HERE, 'words-flagged.json')

/** Flags on `all` that the accepted list does not cover: a new entry, a new flag, or changed words. */
export function unaccepted(all, accepted) {
  return all.filter((x) => x.flags.length).flatMap((x) => {
    const ok = accepted[idOf(x)]
    const same = ok && ok.text === x.forms.join(' | ')
    return x.flags.filter((f) => !same || !ok.flags.includes(f)).map((f) => ({ x, f }))
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = await everyEntry()
  if (process.argv.includes('--accept')) {
    const list = Object.fromEntries(all.filter((x) => x.flags.length).map((x) => [idOf(x), { flags: x.flags, text: x.forms.join(' | ') }]).sort(([a], [b]) => a.localeCompare(b)))
    fs.writeFileSync(ACCEPTED, '{\n' + Object.entries(list).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n')
    console.log(`${Object.keys(list).length} entries kept as they are in ${path.relative(ROOT, ACCEPTED)}`)
    process.exit(0)
  }
  if (process.argv.includes('--check')) {
    const bad = unaccepted(all, JSON.parse(fs.readFileSync(ACCEPTED, 'utf8')))
    for (const { x, f } of bad) console.log(`${LABEL[f]}: ${idOf(x)}  ${x.forms.join(' | ')}`)
    if (bad.length) {
      console.log(`\n${bad.length} line(s) break docs/copy.md. Reword them, or if one is right anyway run \`npm run lint:words -- --accept\` and say why in the pull request.`)
      process.exit(1)
    }
    console.log('every flagged line is one already accepted')
    process.exit(0)
  }
  const counts = process.argv.includes('--counts')
  let total = 0
  for (const id of Object.keys(LABEL)) {
    const hit = all.filter((x) => x.flags.includes(id))
    if (!hit.length) continue
    total += hit.length
    console.log(`\n${LABEL[id]}: ${hit.length}`)
    if (!counts) for (const x of hit) console.log(`  ${idOf(x)}  ${x.forms.join(' | ')}`)
  }
  console.log(`\n${all.length} entries, ${new Set(all.filter((x) => x.flags.length).map((x) => x.catalog + x.area + x.key)).size} flagged (${total} flags)`)
}
