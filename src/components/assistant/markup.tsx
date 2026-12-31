import type { ReactNode } from 'react'

const inline = (text: string) =>
  text.split(/(\*\*[^*\n]+\*\*)/).map((part, i) => (part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong> : part))

/** Titles, lists and bold written by an AI. Everything else stays text: nothing in it can become a link or code. */
export function Markup({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let items: string[] = []
  const flush = () => {
    if (items.length) blocks.push(<ul key={blocks.length} className="list-disc space-y-1 pl-5 marker:text-muted-foreground">{items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>)
    items = []
  }
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^\s*[-*•]\s+(.+)/)
    if (item) {
      items.push(item[1])
      continue
    }
    flush()
    const title = line.match(/^#{1,4}\s+(.+)/)
    if (title) blocks.push(<h3 key={blocks.length} className="pt-2 text-[15.5px] font-semibold first:pt-0">{inline(title[1])}</h3>)
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <div className="space-y-2.5 break-words text-[14.5px] leading-relaxed">{blocks}</div>
}
