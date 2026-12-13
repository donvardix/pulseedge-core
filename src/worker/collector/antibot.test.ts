import { describe, expect, it } from 'vitest';
import { checkAntibot, isHostAllowed, type SiteAntibotConfig } from './antibot';

const baseSite: SiteAntibotConfig = {
  domain: 'example.com',
  allowedOrigins: ['https://blog.partner.io'],
  includeSubdomains: true,
  allowLocalhost: false,
  botProtection: 'balanced',
};

describe('isHostAllowed', () => {
  it('matches root domain, www, subdomains, and allowedOrigins', () => {
    expect(isHostAllowed('example.com', baseSite)).toBe(true);
    expect(isHostAllowed('www.example.com', baseSite)).toBe(true);
    expect(isHostAllowed('app.example.com', baseSite)).toBe(true);
    expect(isHostAllowed('blog.partner.io', baseSite)).toBe(true);
    expect(isHostAllowed('evil.com', baseSite)).toBe(false);
    expect(isHostAllowed('localhost', baseSite)).toBe(false);
  });

  it('respects includeSubdomains=false and allowLocalhost=true', () => {
    const strictSubdomain: SiteAntibotConfig = {
      ...baseSite,
      includeSubdomains: false,
      allowLocalhost: true,
    };
    expect(isHostAllowed('example.com', strictSubdomain)).toBe(true);
    expect(isHostAllowed('www.example.com', strictSubdomain)).toBe(true);
    expect(isHostAllowed('app.example.com', strictSubdomain)).toBe(false);
    expect(isHostAllowed('localhost', strictSubdomain)).toBe(true);
    expect(isHostAllowed('127.0.0.1', strictSubdomain)).toBe(true);
  });
});

describe('checkAntibot', () => {
  const validInput = {
    site: baseSite,
    pageHostname: 'example.com',
    originHeader: 'https://example.com',
    refererHeader: null,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    acceptLanguage: 'en-US,en;q=0.9',
    secFetchMode: 'cors',
    secFetchSite: 'same-origin',
    asn: 3320,
  };

  it('allows normal residential browser traffic', () => {
    expect(checkAntibot(validInput)).toEqual({ blocked: false });
  });

  it('blocks origin mismatch even when botProtection is off', () => {
    const res = checkAntibot({
      ...validInput,
      site: { ...baseSite, botProtection: 'off' },
      originHeader: 'https://evil.test',
    });
    expect(res).toMatchObject({ blocked: true, reason: 'origin_mismatch' });
  });

  it('blocks known bots and headless browsers', () => {
    const res = checkAntibot({
      ...validInput,
      userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.0; +https://openai.com/gptbot)',
    });
    expect(res).toEqual({ blocked: true, reason: 'known_bot', uaLabel: 'GPTBot' });
  });

  it('blocks missing Accept-Language and strict Sec-Fetch headers', () => {
    const missingLang = checkAntibot({
      ...validInput,
      acceptLanguage: null,
    });
    expect(missingLang).toMatchObject({ blocked: true, reason: 'missing_headers' });

    const missingSecFetchStrict = checkAntibot({
      ...validInput,
      site: { ...baseSite, botProtection: 'strict' },
      secFetchMode: null,
    });
    expect(missingSecFetchStrict).toMatchObject({ blocked: true, reason: 'missing_headers' });
  });

  it('blocks cloud/datacenter ASNs according to protection level', () => {
    // Hetzner ASN 24940 blocked in balanced
    expect(checkAntibot({ ...validInput, asn: 24940 })).toMatchObject({
      blocked: true,
      reason: 'datacenter_asn',
    });

    // M247 ASN 9009 allowed in balanced, blocked in strict
    expect(checkAntibot({ ...validInput, asn: 9009 })).toEqual({ blocked: false });
    expect(
      checkAntibot({
        ...validInput,
        site: { ...baseSite, botProtection: 'strict' },
        asn: 9009,
      }),
    ).toMatchObject({ blocked: true, reason: 'datacenter_asn' });

    // Off mode allows bot UAs and datacenter ASNs if origin matches
    expect(
      checkAntibot({
        ...validInput,
        site: { ...baseSite, botProtection: 'off' },
        userAgent: 'GPTBot/1.0',
        asn: 24940,
      }),
    ).toEqual({ blocked: false });
  });
});
