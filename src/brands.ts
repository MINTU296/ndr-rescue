import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { all, run } from './db.ts';

export const BrandSchema = z.object({
  tone: z.enum(['friendly', 'formal']),
  languages: z.array(z.enum(['en', 'hi', 'hinglish', 'ta'])).min(1),
  actions: z.array(z.enum(['reattempt', 'address', 'prepaid', 'rto'])),
});
export type Brand = z.infer<typeof BrandSchema>;
const file = JSON.parse(readFileSync(new URL('../config/brands.json', import.meta.url), 'utf8')) as Record<string, Partial<Brand>>;
const DEFAULT = BrandSchema.parse(file._default);

export function brandConfig(name: string): Brand {
  const saved = all('SELECT json FROM brand_config WHERE brand = ?', name)[0];
  return BrandSchema.parse({ ...DEFAULT, ...(file[name] ?? {}), ...(saved ? JSON.parse(saved.json) : {}) });
}
export function saveBrand(name: string, b: Brand) {
  run('INSERT INTO brand_config VALUES (?,?) ON CONFLICT(brand) DO UPDATE SET json = excluded.json', name, JSON.stringify(BrandSchema.parse(b)));
}
