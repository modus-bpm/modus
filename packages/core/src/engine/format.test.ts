import { describe, expect, it } from 'vitest'
import { checkStateFormat, STATE_FORMAT, StateTooNew } from './state'

describe('the stored state format', () => {
  it('reads a state of this format, and one stored before formats were stamped', () => {
    expect(() => checkStateFormat(undefined, 'app_invoice')).not.toThrow()
    expect(() => checkStateFormat(STATE_FORMAT, 'app_invoice')).not.toThrow()
  })

  it('refuses a state a newer release wrote, saying what to do', () => {
    expect(() => checkStateFormat(STATE_FORMAT + 1, 'app_invoice')).toThrow(StateTooNew)
    expect(() => checkStateFormat(STATE_FORMAT + 1, 'app_invoice')).toThrow(/app_invoice.*newer release of Modus BPM.*Upgrade this server/)
  })
})
