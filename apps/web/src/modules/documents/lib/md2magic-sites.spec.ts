import { describe, expect, it } from 'vitest';
import settings from '../../../../public/md2magic.json';
import { readMd2MagicSites } from './md2magic-sites';

describe('readMd2MagicSites', () => {
  it('reads the five addresses in order', () => {
    expect(readMd2MagicSites(settings)).toEqual({
      hub: 'https://md2magic.cybertechmind.com',
      arch: 'https://md2arch.cybertechmind.com',
      slides: 'https://md2slides.cybertechmind.com',
      db: 'https://md2db.cybertechmind.com',
      api: 'https://md2api.cybertechmind.com',
    });
    expect(readMd2MagicSites({ sites: 'http://localhost:1 http://localhost:2 http://localhost:3 http://127.0.0.1:4 https://a.example/path ' })?.api).toBe('https://a.example');
  });

  it('is off when empty, incomplete, or not a safe address', () => {
    for (const sites of ['', 'https://a.example', 'https://a.example https://b.example https://c.example https://d.example http://e.example', 'https://a.example https://b.example https://c.example https://d.example javascript:alert(1)', undefined]) expect(readMd2MagicSites({ sites })).toBeNull();
    expect(readMd2MagicSites(null)).toBeNull();
  });
});
