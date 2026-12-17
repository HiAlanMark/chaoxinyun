// Keep short, selectable public snippets in the initial render. Token spans
// are React text children, including model IDs supplied by the site.
const tokens =
  /(#[^\n]*|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\$[A-Za-z_]\w*(?::\w+)?|\b(?:await|const|true|false|null|import|from|as|for|in|if|return|new|print|curl|export|async|function|POST|GET|let)\b|\b\d+(?:\.\d+)?\b)/g
function highlight(line: string) {
  const parts = []
  let start = 0
  for (const token of line.matchAll(tokens)) {
    const part = token[0]
    if (token.index > start) parts.push(line.slice(start, token.index))
    let kind = 'keyword'
    if (/^["']/.test(part)) kind = 'string'
    if (/^\d/.test(part)) kind = 'number'
    if (/^#|^\/\//.test(part)) kind = 'comment'
    if (part.startsWith('$')) kind = 'variable'
    parts.push(
      <span className={`cx-syntax-${kind}`} key={token.index}>
        {part}
      </span>
    )
    start = token.index + part.length
  }
  parts.push(line.slice(start))
  return parts
}
export function Syntax({ code }: { code: string }) {
  return (
    <pre tabIndex={0}>
      <code>
        {[...code.matchAll(/^.*$/gm)].map((line) => (
          <span className='cx-line' key={line.index}>
            {highlight(line[0])}
            {line.index + line[0].length < code.length ? '\n' : null}
          </span>
        ))}
      </code>
    </pre>
  )
}
