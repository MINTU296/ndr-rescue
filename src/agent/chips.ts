import { brandConfig } from '../brands.ts';
import { openDays, checkDate } from '../nlu/when.ts';
import type { Lang } from '../nlu/text.ts';
import type { Slot } from '../tms/client.ts';
import type { Conv } from './engine.ts';
import { day, slot } from './templates.ts';

/**
 * Answers the customer can tap instead of typing. A tap is sent as ordinary text and read by the same rules,
 * so it can never do something a typed message could not. test/console.test.ts taps every one in every language.
 */
const L = {
  yes: { en: 'Yes', hinglish: 'Haan', hi: 'हाँ', ta: 'ஆம்' },
  change: { en: 'No, change it', hinglish: 'Nahi, badalna hai', hi: 'नहीं, बदलना है', ta: 'இல்லை, மாற்ற வேண்டும்' },
  deliver: { en: 'Deliver it again', hinglish: 'Dobara deliver karo', hi: 'दोबारा डिलीवरी करें', ta: 'மீண்டும் டெலிவரி செய்யுங்கள்' },
  giveBack: { en: 'Return it', hinglish: 'Return kar do', hi: 'वापस भेज दें', ta: 'திருப்பி அனுப்புங்கள்' },
  online: { en: 'Pay online', hinglish: 'Online pay karunga', hi: 'ऑनलाइन भुगतान करूँगा', ta: 'ஆன்லைனில் செலுத்துகிறேன்' },
  cash: { en: 'Pay cash', hinglish: 'Cash dunga', hi: 'नकद दूँगा', ta: 'பணமாக தருகிறேன்' },
  noLandmark: { en: 'No landmark', hinglish: 'No landmark', hi: 'लैंडमार्क नहीं', ta: 'No landmark' },
} satisfies Record<string, Record<Lang, string>>;
const SLOTS: Slot[] = ['morning', 'afternoon', 'evening'];

export function chips(c: Conv, now: number): string[] {
  const l = c.lang,
    { ask, draft: d } = c.st,
    t = (k: keyof typeof L) => L[k][l];
  if (c.status !== 'active' && !(c.status === 'needs_ops' && !c.st.handed)) return [];
  if (c.st.stopAsked) return ['STOP', t('deliver')];
  const can = brandConfig(c.brand).actions,
    only = (x: string, a: 'prepaid' | 'rto') => (can.includes(a) ? [x] : []); // no button for what the brand has switched off
  const days = () =>
    openDays(now, d.slot ?? null)
      .filter((x) => x !== c.st.avoid)
      .map((x) => day(l, x));
  switch (ask) {
    case 'open':
      if (c.reason === 'ADDRESS_ISSUE') return [];
      if (c.reason === 'COD_NOT_READY') return can.includes('prepaid') ? [t('online'), t('cash')] : days();
      if (c.reason === 'CUSTOMER_REFUSED') return [t('deliver'), ...only(t('giveBack'), 'rto')];
      return days();
    case 'when':
    case 'day':
      return days();
    case 'slot':
      return SLOTS.filter((s) => !checkDate(d.date!, s, now)).map((s) => slot(l, s));
    case 'payment':
      return [t('online'), t('cash')];
    case 'choice':
      return [t('deliver'), ...only(t('giveBack'), 'rto')];
    case 'landmark':
      return [t('noLandmark')];
    case 'confirm':
      return [t('yes'), t('change')];
    case 'confirm_rto':
      return [t('yes'), t('deliver')];
    default:
      return [];
  }
}
