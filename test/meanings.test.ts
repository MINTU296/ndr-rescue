import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { landmarkIn, parseAddress } from '../src/nlu/address.ts';
import { understandRules, type Flag, type Nlu } from '../src/nlu/rules.ts';

// About 1,300 ways to say 30 things, in English, Hinglish, Hindi and Tamil. Each group has its look-alikes next to it:
// "take me off your list" and "don't stop the messages", "send this one back" and "send it back to me".
const NOW = Date.parse('2026-12-22T10:00:00+05:30'); // a Tuesday
const SAID: Record<string, string[]> = JSON.parse(readFileSync(new URL('./meanings.json', import.meta.url), 'utf8'));

const all =
    (...f: Flag[]) =>
    (n: Nlu) =>
      f.every((x) => n.flags.has(x)),
  none =
    (...f: Flag[]) =>
    (n: Nlu) =>
      !f.some((x) => n.flags.has(x)),
  on = (date: string, slot?: string) => (n: Nlu) => n.date === date && (!slot || n.slot === slot);
const MEANS: Record<string, (n: Nlu) => boolean> = {
  nothing_to_change: (n) => n.yes && !n.no && !n.date && none('rto', 'no_cash', 'cash')(n),
  something_to_change: (n) => !(n.yes && n.flags.has('address_ok')),
  return: all('rto'),
  no_return: none('rto'),
  courier_had_no_change: (n) => all('small_change', 'cash')(n) && none('no_cash', 'rto')(n),
  cash_is_ready: (n) => n.flags.has('cash') && none('no_cash', 'rto', 'small_change')(n),
  no_cash: (n) => n.flags.has('no_cash') && !n.flags.has('small_change'),
  not_about_change: none('small_change'),
  on_24_december: on('2026-12-24'),
  on_25_december: on('2026-12-25'),
  in_the_evening: (n) => n.slot === 'evening',
  in_the_morning: (n) => n.slot === 'morning',
  no_day_or_time: (n) => !n.date && !n.slot,
  wants_it_cheaper: all('promise'),
  not_about_the_price: none('promise'),
  keeps_the_parcel: none('rto'),
  stop: all('stop'),
  stop_is_unclear: (n) => n.flags.has('stop_maybe') && !n.flags.has('stop'), // we ask
  no_stop: none('stop', 'stop_maybe'),
  pays_cash: none('prepaid', 'rto', 'stop', 'stop_maybe'),
  pays_online: (n) => n.flags.has('prepaid') && none('rto', 'stop')(n),
  insult: all('abuse'),
  complaint: none('abuse'), // "worst service, you cannot even deliver one parcel" is something we can put right
  waited_so_long: (n) => !n.far && !n.date, // "waiting since 3 days" is no "in 3 days"
  too_far_ahead: (n) => n.far && !n.date,
  tomorrow_morning: on('2026-12-23', 'morning'),
  tomorrow_afternoon: on('2026-12-23', 'afternoon'),
  tomorrow_evening: on('2026-12-23', 'evening'),
  this_evening: on('2026-12-22', 'evening'),
  this_afternoon: on('2026-12-22', 'afternoon'),
  already_happened: (n) => !n.date && !n.slot, // "he came this morning" is no wish for a morning
  call_first: (n) => n.flags.has('call_first') && none('human', 'rto', 'stop')(n),
  no_call_first: none('call_first'),
};

test('every group of wordings has a check', () => assert.deepEqual(Object.keys(SAID).sort(), Object.keys(MEANS).sort()));
for (const [what, list] of Object.entries(SAID))
  test(`${list.length} wordings: ${what.replaceAll('_', ' ')}`, () => {
    const read = (t: string) => {
      const n = understandRules(t, NOW);
      return MEANS[what]!(n)
        ? null
        : `${t} -> ${[n.date, n.slot, n.yes && 'yes', n.no && 'no', n.far && 'far', ...n.flags].filter(Boolean).join(' ') || 'nothing'}`;
    };
    assert.deepEqual(list.map(read).filter(Boolean), []);
  });

test('"what is near your house?" and the answers to it', () => {
  const NONE = null, // they know none
    ELSE = undefined; // they talk about something else, so we ask again
  for (const [said, want] of [
    ['there is nothing famous here', NONE],
    ['i dont know any landmark', NONE],
    ['not really', NONE],
    ['its a new area, there is nothing around', NONE],
    ['just come to the building', ELSE],
    ['call me when you are near', ELSE],
    ['google map will show it', ELSE],
    ['what do you mean?', ELSE],
    ['city hospital', 'city hospital'],
    ['the big temple', 'big temple'],
    ['there is a park opposite', 'park'],
    ['its opposite reliance fresh', 'reliance fresh'],
    ['pillaiyar kovil pakkathula', 'pillaiyar kovil'],
    ['பக்கத்துல ஒரு ஸ்கூல் இருக்கு', 'ஸ்கூல்'],
    ['வந்து கால் பண்ணுங்க', ELSE],
  ] as const)
    assert.equal(landmarkIn(said, parseAddress(said, { force: true })), want, said);
});
