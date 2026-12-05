import { describe, expect, it } from 'vitest'
import { cleanRecordText } from '../src/lib/record-text'

describe('cleanRecordText', () => {
  it('drops leading legal citations and sentence-cases all-caps text', () => {
    expect(cleanRecordText('§ 27-2005 ADM CODE REPAIR THE ROOF SO THAT IT WILL NOT LEAK')).toBe('Repair the roof so that it will not leak')
    expect(cleanRecordText('HMC ADM CODE: § 27-2017.4 ABATE THE INFESTATION CONSISTING OF MICE IN THE ENTIRE [unit redacted]'))
      .toBe('Abate the infestation consisting of mice in the entire [unit redacted]')
    expect(cleanRecordText('§ 27-2005, 27-2007, 27-2041.1 HMC, §238, § 309; § 107 (2) ( C) MDL AND 28 RCNY §25-171: REPLACE OR REPAIR THE DOOR'))
      .toBe('Replace or repair the door')
    expect(cleanRecordText('§ 53, 187, 231 M/D LAW AND DEPARTMENT RULES AND REGULATIONS. PROVIDE A SHOE')).toBe('Provide a shoe')
    expect(cleanRecordText('(A) § HMC:FILE ANNUAL BEDBUG REPORT IN ACCORDANCE WITH HPD RULE')).toBe('File annual bedbug report in accordance with HPD rule')
  })

  it('cleans 311 categories and stray characters, keeping abbreviations lowercase', () => {
    expect(cleanRecordText('HEAT/HOT WATER — ENTIRE BUILDING')).toBe('Heat/hot water — entire building')
    expect(cleanRecordText('§ 27-2005 HMC: REFIT\u001a DOOR AT SECTION \'\'BLDG4\'\'')).toBe('Refit door at section "bldg4"')
    expect(cleanRecordText('§ 27-2005 ADM CODE PAINT METAL IN ACCORDANCE WITH DEPT. REGULATION. THEN CLEAN')).toBe('Paint metal in accordance with dept. regulation. Then clean')
  })

  it('leaves normal text alone', () => {
    for (const text of ['Failed for Rat Activity', 'Passed', 'Rodent — Rat Sighting', 'Class B · leaking pipe']) expect(cleanRecordText(text)).toBe(text)
  })
})
