/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
// A small UTF-8 text attachment is inserted into the editable draft only.
// The request still uses the selected model's ordinary text protocol.
export async function readDraftFile(file: File): Promise<string> {
  if (
    !/\.(?:txt|md|markdown)$/i.test(file.name) ||
    !file.size ||
    file.size > 32768
  ) {
    throw new Error('unsupported')
  }
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const fail = () => reject(new Error('read'))
    reader.addEventListener('error', fail)
    reader.addEventListener('abort', fail)
    reader.addEventListener('load', () => resolve(String(reader.result ?? '')))
    reader.readAsText(file, 'UTF-8')
  })
  if (!content.trim() || content.includes('\0') || content.includes('\uFFFD')) {
    throw new Error('invalid text')
  }
  return content
}
