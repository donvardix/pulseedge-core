import { useState } from 'react';
import {
  Globe,
  Laptop,
  Link2,
  Search,
  Share2,
  Smartphone,
  Tablet,
  UserCheck,
} from 'lucide-react';
import { formatDateTimeLocal, formatRelativeTime } from '../lib/format';

const AVATAR_PALETTES = [
  { bg: '#3b2459', accent: '#a855f7' },
  { bg: '#164236', accent: '#10b981' },
  { bg: '#173854', accent: '#38bdf8' },
  { bg: '#4a3214', accent: '#f59e0b' },
  { bg: '#4c1d3d', accent: '#ec4899' },
  { bg: '#193f40', accent: '#14b8a6' },
] as const;

function hashVisitorId(visitorId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < visitorId.length; i++) {
    hash ^= visitorId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function VisitorAvatar({
  visitorId,
  isIdentified,
  isOnline,
  size = 'sm',
}: {
  visitorId: string;
  isIdentified?: boolean;
  isOnline?: boolean;
  size?: 'sm' | 'lg';
}) {
  const palette = AVATAR_PALETTES[hashVisitorId(visitorId) % AVATAR_PALETTES.length];
  const boxCls = size === 'lg' ? 'h-10 w-10 rounded-xl' : 'h-7 w-7 rounded-lg';
  const iconCls = size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';
  const checkCls = size === 'lg' ? 'h-5 w-5' : 'h-3.5 w-3.5';

  return (
    <div className="relative shrink-0">
      <div
        className={`flex items-center justify-center border border-pe-border ${boxCls}`}
        style={{ backgroundColor: palette.bg }}
        aria-hidden="true"
      >
        {isIdentified ? (
          <UserCheck className={checkCls} style={{ color: palette.accent }} />
        ) : (
          <svg viewBox="0 0 24 24" className={iconCls}>
            <circle cx="8.5" cy="10" r="1.5" fill={palette.accent} />
            <circle cx="15.5" cy="10" r="1.5" fill={palette.accent} />
            <path
              d="M8.5 14.5c1 1.3 2.2 1.8 3.5 1.8s2.5-.5 3.5-1.8"
              fill="none"
              stroke={palette.accent}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
      {isOnline && (
        <span
          title="Active now"
          className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-pe-positive ring-2 ring-pe-surface"
        />
      )}
    </div>
  );
}

export function VisitorCell({
  visitorId,
  externalId,
  name,
  email,
  isIdentified,
  isOnline,
}: {
  visitorId: string;
  visitorAlias?: string;
  externalId?: string | null;
  name?: string | null;
  email?: string | null;
  isIdentified?: boolean;
  isOnline?: boolean;
}) {
  const primaryLabel = isIdentified ? 'Identified' : 'Anonymous';
  const displayId = isIdentified ? externalId || visitorId : visitorId;
  const profileTooltip = [name, email].filter(Boolean).join(' · ') || displayId;

  return (
    <div className="flex items-center gap-2.5">
      <VisitorAvatar visitorId={visitorId} isIdentified={isIdentified} isOnline={isOnline} />

      <div className="min-w-0">
        <div
          className={`truncate font-medium ${isIdentified ? 'text-pe-emerald' : 'text-zinc-100'}`}
          title={profileTooltip}
        >
          {primaryLabel}
        </div>
        <div
          className="max-w-[220px] truncate font-mono text-[12px] text-zinc-500"
          title={displayId}
        >
          {displayId}
        </div>
      </div>
    </div>
  );
}

export function RelativeTimeCell({ timestamp }: { timestamp: number }) {
  const exact = formatDateTimeLocal(timestamp);
  return (
    <time dateTime={new Date(timestamp * 1000).toISOString()} title={exact} className="text-zinc-300">
      {formatRelativeTime(timestamp)}
    </time>
  );
}

export function SourceIcon({ source }: { source?: string }) {
  const label = source?.trim() || 'Direct';
  const lower = label.toLowerCase();

  if (lower.includes('google')) {
    return (
      <span
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-bold text-zinc-900"
        aria-hidden="true"
      >
        G
      </span>
    );
  }
  if (lower.includes('bing') || lower.includes('duckduckgo') || lower.includes('yandex')) {
    return <Search className="h-3.5 w-3.5 shrink-0 text-pe-teal" aria-hidden="true" />;
  }
  if (lower === 'social' || lower.includes('t.co') || lower.includes('reddit') || lower.includes('x.com')) {
    return <Share2 className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" aria-hidden="true" />;
  }
  if (lower !== 'direct') {
    return <Globe className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />;
  }
  return <Link2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />;
}

export function SourceCell({ source }: { source?: string }) {
  const label = source?.trim() || 'Direct';
  return (
    <div className="flex items-center gap-2 text-zinc-200" title={label}>
      <SourceIcon source={label} />
      <span className="max-w-[140px] truncate">{label}</span>
    </div>
  );
}

const regionNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

export function getCountryFullName(countryCode: string): string {
  const clean = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return countryCode || 'Unknown';
  try {
    return regionNames?.of(clean) || clean;
  } catch {
    return clean;
  }
}

export function CountryFlag({ country }: { country: string }) {
  const code = country.trim().toUpperCase();
  const isValidCode = /^[A-Z]{2}$/.test(code);
  const countryName = isValidCode ? getCountryFullName(code) : 'Unknown';
  const [imgFailed, setImgFailed] = useState(false);

  if (isValidCode && !imgFailed) {
    return (
      <img
        src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`}
        alt={countryName}
        title={countryName}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-3.5 w-5 shrink-0 rounded-[2px] border border-pe-border object-cover"
      />
    );
  }
  if (isValidCode) {
    return (
      <span
        title={countryName}
        className="inline-flex h-3.5 min-w-5 shrink-0 items-center justify-center rounded-[2px] border border-pe-border bg-pe-input px-1 text-[11px] font-semibold text-zinc-300"
      >
        {code}
      </span>
    );
  }
  return <Globe className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-label="Unknown" />;
}

export function LocationCell({ country, city }: { country: string; city: string }) {
  const code = country.trim().toUpperCase();
  const isValidCode = /^[A-Z]{2}$/.test(code);
  const countryName = isValidCode ? getCountryFullName(code) : 'Unknown';
  const cityLabel = city || (isValidCode ? countryName : '—');

  return (
    <div className="flex items-center gap-2 text-zinc-200">
      <CountryFlag country={country} />
      <span className="max-w-[130px] truncate" title={city || countryName}>
        {cityLabel}
      </span>
    </div>
  );
}

export function BrowserIcon({ browser }: { browser: string }) {
  const lower = browser.toLowerCase();
  const label = browser || 'Unknown browser';

  if (lower.includes('chrome')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <path fill="#ea4335" d="M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.34 5.15A9.97 9.97 0 0 1 12 2Z" />
          <path fill="#34a853" d="M4.34 5.15 8.67 12.5A5 5 0 0 0 12 17l-3.34 4.35A10 10 0 0 1 4.34 5.15Z" />
          <path fill="#fbbc05" d="M12 7h8.66a10 10 0 0 1-12 14.35L12 17a5 5 0 0 0 0-10Z" />
          <circle cx="12" cy="12" r="4.2" fill="var(--pe-surface)" />
          <circle cx="12" cy="12" r="3.2" fill="#4285f4" />
        </svg>
      </span>
    );
  }

  if (lower.includes('firefox')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#7c3aed" />
          <path
            fill="#f97316"
            d="M18.9 7.2c-.9-1.9-2.8-3.4-5-4.1.9 1.2 1.2 2.4.7 3.6-1.1-.6-2.5-.8-3.9-.4-2.8.8-4.5 3.6-3.9 6.5.5 2.6 2.8 4.5 5.4 4.5 3.1 0 5.6-2.5 5.6-5.6 0-1.6-.6-3.1-1.7-4.1.7.1 1.6.6 2.8-.4Z"
          />
          <circle cx="12.5" cy="12.5" r="3.5" fill="#fbbf24" />
        </svg>
      </span>
    );
  }

  if (lower.includes('edge')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <path
            fill="#0284c7"
            d="M21 12.2c0-4.9-4-8.8-9-8.8-4.4 0-8.1 3.1-8.9 7.2 1.5-1.9 3.9-3 6.5-3 3.4 0 6.1 2.2 6.1 4.9 0 1-.4 1.8-1 2.4 2.4.3 4.8-1 6.3-2.7Z"
          />
          <path
            fill="#10b981"
            d="M3.1 10.6A9 9 0 0 0 12 21c3.4 0 6.4-1.9 7.9-4.7-1.7 1.1-3.8 1.7-6 1.7-4.1 0-7.2-2.6-7.2-6 0-.5.1-1 .2-1.4Z"
          />
        </svg>
      </span>
    );
  }

  if (lower.includes('safari')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#0ea5e9" />
          <circle cx="12" cy="12" r="8" fill="none" stroke="#e0f2fe" strokeWidth="0.9" />
          <polygon points="15.8,8.2 13.4,13.4 10.6,10.6" fill="#ef4444" />
          <polygon points="8.2,15.8 10.6,10.6 13.4,13.4" fill="#f8fafc" />
        </svg>
      </span>
    );
  }

  if (lower.includes('opera')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#ef4444" />
          <ellipse cx="12" cy="12" rx="3.8" ry="6" fill="var(--pe-surface)" />
        </svg>
      </span>
    );
  }

  if (lower.includes('yandex')) {
    return (
      <span
        title={label}
        className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#ef4444] text-[11px] font-bold text-white"
      >
        Я
      </span>
    );
  }

  if (lower.includes('samsung')) {
    return (
      <span title={label} className="inline-flex items-center">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" fill="#6366f1" />
          <ellipse
            cx="12"
            cy="12"
            rx="10"
            ry="3.6"
            transform="rotate(-24 12 12)"
            fill="none"
            stroke="#e0e7ff"
            strokeWidth="1.6"
          />
        </svg>
      </span>
    );
  }

  return (
    <span title={label} className="inline-flex items-center text-zinc-400">
      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}

export function OsIcon({ os }: { os: string }) {
  const lower = os.toLowerCase();
  const label = os || 'Unknown OS';

  if (lower.includes('windows')) {
    return (
      <span title={label} className="inline-flex items-center text-[#38bdf8]">
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M1.5 3.1 7.3 2.3v5.2H1.5V3.1Zm6.6-.9 6.4-.9v6.2H8.1V2.2ZM1.5 8.4h5.8v5.2l-5.8-.8V8.4Zm6.6 0h6.4v6.2l-6.4-.9V8.4Z" />
        </svg>
      </span>
    );
  }

  if (lower.includes('android')) {
    return (
      <span title={label} className="inline-flex items-center text-[#3ddc84]">
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
          <path d="M16.6 8.8 18 6.4a.4.4 0 1 0-.7-.4l-1.4 2.4a8.2 8.2 0 0 0-7.8 0L6.7 6a.4.4 0 1 0-.7.4l1.4 2.4A7.2 7.2 0 0 0 4.2 15h15.6a7.2 7.2 0 0 0-3.2-6.2ZM9 12.6a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Zm6 0a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" />
        </svg>
      </span>
    );
  }

  if (lower.includes('ios') || lower.includes('mac')) {
    return (
      <span title={label} className="inline-flex items-center text-zinc-200">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M16.4 12.7c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.7-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.8-2.8-.8-1.4 0-2.7.8-3.4 2.1-1.5 2.6-.4 6.4 1 8.5.7 1 1.5 2.2 2.6 2.1 1 0 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.3 1.1-2.3-.1-.1-2.1-.9-2.1-3.5ZM14.3 6.2c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2Z" />
        </svg>
      </span>
    );
  }

  if (lower.includes('linux') || lower.includes('chromeos')) {
    return (
      <span
        title={label}
        className="inline-flex h-4.5 w-4.5 items-center justify-center rounded bg-pe-border text-[11px] font-bold text-zinc-300"
      >
        {lower.includes('linux') ? 'L' : 'C'}
      </span>
    );
  }

  return (
    <span
      title={label}
      className="inline-flex h-4.5 w-4.5 items-center justify-center rounded bg-pe-border text-[11px] font-bold text-zinc-400"
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function DeviceTypeIcon({ device }: { device: string }) {
  const devLower = device.toLowerCase();
  const DeviceIcon =
    devLower === 'mobile' ? Smartphone : devLower === 'tablet' ? Tablet : Laptop;
  return (
    <span title={device || 'Desktop'} className="inline-flex items-center">
      <DeviceIcon className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
    </span>
  );
}

export function DeviceIconsCell({
  device,
  browser,
  os,
}: {
  device: string;
  browser: string;
  os: string;
}) {
  return (
    <div className="flex items-center gap-2 text-zinc-400">
      <DeviceTypeIcon device={device} />
      <BrowserIcon browser={browser} />
      <OsIcon os={os} />
    </div>
  );
}
