import { describe, expect, it } from 'vitest';
import {
  classifyReferrer,
  computeIdentifiedVisitorId,
  computeTraitsHash,
  computeVisitorId,
  parsePageUrl,
  parseUserAgent,
  sanitizeTraitsJson,
} from './enrich';

describe('collector enrichment', () => {
  it('parses page URLs, normalizes trailing slashes, and extracts UTM parameters', () => {
    expect(
      parsePageUrl(
        'https://Blog.Example.com/pricing/?utm_source=telegram&utm_medium=social&utm_campaign=launch',
      ),
    ).toEqual({
      hostname: 'blog.example.com',
      path: '/pricing',
      utmSource: 'telegram',
      utmMedium: 'social',
      utmCampaign: 'launch',
    });

    expect(parsePageUrl('https://example.com/')).toEqual({
      hostname: 'example.com',
      path: '/',
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
    });

    expect(parsePageUrl('javascript:alert(1)')).toBeNull();

    // keeps only whitelisted query params (sorted canonically) while extracting UTMs
    expect(
      parsePageUrl(
        'https://example.com/catalog/?tab=sale&delivery=delivery&promo=1&utm_source=tg&q=shoes',
        { keepQueryParams: ['promo', 'tab'] },
      ),
    ).toEqual({
      hostname: 'example.com',
      path: '/catalog?promo=1&tab=sale',
      utmSource: 'tg',
      utmMedium: '',
      utmCampaign: '',
    });

    // '*' preserves all query params in sorted canonical order
    expect(
      parsePageUrl('https://example.com/search?b=2&a=1', { keepQueryParams: ['*'] }),
    ).toEqual({
      hostname: 'example.com',
      path: '/search?a=1&b=2',
      utmSource: '',
      utmMedium: '',
      utmCampaign: '',
    });
  });

  it('parses browser, OS, and device from User-Agent', () => {
    expect(
      parseUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      ),
    ).toEqual({ browser: 'Chrome', os: 'Windows', device: 'Desktop' });

    expect(
      parseUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ browser: 'Safari', os: 'iOS', device: 'Mobile' });

    expect(
      parseUserAgent('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'),
    ).toEqual({ browser: 'Safari', os: 'iOS', device: 'Tablet' });
  });

  it('classifies referrers and strips self-referrals', () => {
    expect(classifyReferrer('https://app.example.com/login', 'example.com', true, '', '')).toEqual({
      referrerDomain: '',
      channel: 'Direct',
    });

    expect(classifyReferrer('https://www.google.com/search?q=pulseedge', 'example.com', true, '', '')).toEqual({
      referrerDomain: 'google.com',
      channel: 'Search',
    });

    expect(classifyReferrer('https://t.me/channel', 'example.com', true, '', '')).toEqual({
      referrerDomain: 't.me',
      channel: 'Social',
    });

    expect(classifyReferrer('https://news.site/article', 'example.com', true, 'ads', 'cpc')).toEqual({
      referrerDomain: 'news.site',
      channel: 'Paid',
    });
  });

  it('computes deterministic HMAC visitor IDs per mode', async () => {
    const v1 = await computeVisitorId({
      siteId: 'pe_123',
      ip: '1.2.3.4',
      ua: 'Chrome',
      dailySalt: 'salt1',
      jwtSecret: 'jwt1',
      visitorMode: 'daily_hash',
    });
    const v2 = await computeVisitorId({
      siteId: 'pe_123',
      ip: '1.2.3.4',
      ua: 'Chrome',
      dailySalt: 'salt2',
      jwtSecret: 'jwt1',
      visitorMode: 'daily_hash',
    });
    expect(v1).toHaveLength(24);
    expect(v1).not.toBe(v2);

    const ext1 = await computeVisitorId({
      siteId: 'pe_123',
      ip: '1.2.3.4',
      ua: 'Chrome',
      dailySalt: 'salt1',
      jwtSecret: 'jwt1',
      visitorMode: 'extended_local',
      clientVid: 'client_abcdef123456',
    });
    const ext2 = await computeVisitorId({
      siteId: 'pe_123',
      ip: '9.9.9.9',
      ua: 'Firefox',
      dailySalt: 'salt2',
      jwtSecret: 'jwt1',
      visitorMode: 'extended_local',
      clientVid: 'client_abcdef123456',
    });
    expect(ext1).toBe('client_abcdef123456');
    expect(ext1).toBe(ext2);
  });

  it('computes deterministic identified visitor IDs and canonical trait hashes', async () => {
    const u1 = await computeIdentifiedVisitorId({
      siteId: 'pe_123',
      userId: 'user_42',
      jwtSecret: 'jwt1',
    });
    const u2 = await computeIdentifiedVisitorId({
      siteId: 'pe_123',
      userId: 'user_42',
      jwtSecret: 'jwt1',
    });
    const u3 = await computeIdentifiedVisitorId({
      siteId: 'pe_123',
      userId: 'user_99',
      jwtSecret: 'jwt1',
    });
    expect(u1).toHaveLength(24);
    expect(u1).toBe(u2);
    expect(u1).not.toBe(u3);

    const jsonA = sanitizeTraitsJson({ role: 'admin', plan: 'pro' });
    const jsonB = sanitizeTraitsJson({ plan: 'pro', role: 'admin' });
    expect(jsonA).toBe(jsonB);
    expect(jsonA).toBe('{"plan":"pro","role":"admin"}');

    const h1 = computeTraitsHash({
      externalId: 'user_42',
      name: 'Alice',
      email: 'alice@example.com',
      traitsJson: jsonA,
    });
    const h2 = computeTraitsHash({
      externalId: 'user_42',
      name: 'Alice',
      email: 'alice@example.com',
      traitsJson: jsonB,
    });
    const h3 = computeTraitsHash({
      externalId: 'user_42',
      name: 'Alice',
      email: 'alice@example.com',
      traitsJson: sanitizeTraitsJson({ plan: 'enterprise', role: 'admin' }),
    });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
