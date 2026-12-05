// City records arrive in all caps and often start with legal citations, e.g.
// "§ 27-2005 ADM CODE REPAIR THE ROOF ...". This turns them into readable text.

// One piece of a leading citation: section signs, code numbers, code names and joining words.
const citationPiece = new RegExp('^(?:' + [
  '\\(A\\)', '§+', '\\d[\\w.\\-()]*', '\\([\\w ]+\\)',
  '(?:HMC|ADM|CODE|MDL|M/D|LAW|RCNY|NYC|FIRE|AND|&|DEPARTMENT|DEPT\\.|RULES|REGULATIONS\\.?)(?=[\\s:,;.]|$)',
].join('|') + ')[\\s,;:]*', 'i')
const codeName = /§|\b(?:HMC|ADM CODE|MDL|M\/D LAW|RCNY)\b/i
const keepUpper = new Set(['NYC', 'HPD', 'DOB', 'DOHMH', 'HVAC', 'CO'])

function stripCitation(text: string) {
  let rest = text
  for (let piece = rest.match(citationPiece); piece && piece[0]; piece = rest.match(citationPiece)) rest = rest.slice(piece[0].length)
  const prefix = text.slice(0, text.length - rest.length)
  // Only strip when the prefix really was a citation and some text is left.
  return codeName.test(prefix) && /[a-z]{3}/i.test(rest) ? rest : text
}

function sentenceCase(text: string) {
  const letters = text.replace(/\[unit redacted\]/g, '').replace(/[^a-z]/gi, '')
  const upper = letters.replace(/[^A-Z]/g, '').length
  if (letters.length < 4 || upper / letters.length < 0.8) return text
  return text.toLowerCase()
    .replace(/\b[a-z]+\b/g, word => keepUpper.has(word.toUpperCase()) ? word.toUpperCase() : word)
    .replace(/(^|(?<!\bdept)[.!?]\s+)([a-z])/g, (_, start: string, letter: string) => start + letter.toUpperCase())
}

/** Readable version of a raw city record description. */
export function cleanRecordText(raw: string) {
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/''/g, '"').replace(/\s+/g, ' ').trim()
  return sentenceCase(stripCitation(text))
}
