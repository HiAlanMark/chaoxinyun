export const sdkNames = ['cURL', 'Python', 'Node.js', 'PowerShell'] as const
export type SdkName = (typeof sdkNames)[number]

// Escape the model name when generating snippets for each shell, including
// quoted strings in model identifiers configured by a channel operator.
function shellQuote(text: string) {
  return `'${text.replaceAll("'", "'\\''")}'`
}
function psQuote(text: string) {
  return `'${text.replaceAll("'", "''")}'`
}
export function exampleFor(
  sdk: SdkName,
  base: string,
  model: string,
  greeting: string
) {
  const messages = [{ role: 'user', content: greeting }]
  const body = JSON.stringify({ model, messages, max_tokens: 128 }, null, 2)
  const endpoint = `${base}/chat/completions`
  const modelText = JSON.stringify(model)
  const baseText = JSON.stringify(base)
  const messageText = JSON.stringify(messages)
  if (sdk === 'Python') {
    return `import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["OPENAI_API_KEY"],
    base_url=${baseText}
)
reply = client.chat.completions.create(
    model=${modelText},
    messages=${messageText},
    max_tokens=128
)
print(reply.choices[0].message.content)`
  }
  if (sdk === 'Node.js') {
    return `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: ${baseText}
});
const reply = await client.chat.completions.create({
  model: ${modelText},
  messages: ${messageText},
  max_tokens: 128
});
console.log(reply.choices[0].message.content);`
  }
  if (sdk === 'PowerShell') {
    return `$body = ${psQuote(body)}
$headers = @{ Authorization = "Bearer $env:OPENAI_API_KEY" }
$result = Invoke-RestMethod -Method Post -Uri ${psQuote(endpoint)} -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
$result.choices[0].message.content`
  }
  return `curl ${shellQuote(endpoint)} \\
  -H "Authorization: Bearer $OPENAI_API_KEY" \\
  -H "Content-Type: application/json" \\
  --data-binary @- <<'JSON'
${body}
JSON`
}
