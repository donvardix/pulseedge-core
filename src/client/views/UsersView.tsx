import { useEffect, useMemo, useRef, useState } from 'react';
import { IdCard, Layers, Radio, Repeat, User, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router';
import type {
  UserListItem,
  UsersResponse,
  UserSortKey,
  UserTypeFilter,
} from '../../shared/analytics';
import {
  DataTable,
  type DataTableColumn,
  type DataTableSortState,
} from '../components/DataTable';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import {
  DeviceIconsCell,
  LocationCell,
  RelativeTimeCell,
  SourceCell,
  VisitorCell,
} from '../components/TableCells';
import { t } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatNumber,
  type QueryState,
} from '../lib/format';

const USER_TYPE_TABS: Array<{
  id: UserTypeFilter;
  labelKey: 'users.type.all' | 'users.type.identified' | 'users.type.anonymous' | 'users.type.returning';
}> = [
  { id: 'all', labelKey: 'users.type.all' },
  { id: 'identified', labelKey: 'users.type.identified' },
  { id: 'anonymous', labelKey: 'users.type.anonymous' },
  { id: 'returning', labelKey: 'users.type.returning' },
];

export function UsersView({
  apiBase,
  query,
  onRetentionNotice,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [userType, setUserType] = useState<UserTypeFilter>('all');
  const [sort, setSort] = useState<DataTableSortState>({
    key: 'lastSeen',
    direction: 'desc',
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [data, setData] = useState<UsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const lastListKeyRef = useRef<string>('');

  useEffect(() => {
    setPage(1);
  }, [query, search, userType, pageSize]);

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query, {
      page,
      pageSize,
      search: search.trim() || undefined,
      searchField: search.trim() ? 'id' : undefined,
      userType: userType !== 'all' ? userType : undefined,
      sortBy: sort.key,
      sortDir: sort.direction,
    });
    const fetchKey = `${apiBase}/users?${qs}`;
    const isSilent = lastListKeyRef.current === fetchKey;
    lastListKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
    }
    apiFetch<UsersResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        onRetentionNotice(res.retentionNotice);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, page, pageSize, search, userType, sort, liveVersion, onRetentionNotice]);

  const columns = useMemo<DataTableColumn<UserListItem>[]>(
    () => [
      {
        id: 'user',
        label: t('users.col.user'),
        hideable: false,
        render: (u) => (
          <VisitorCell
            visitorId={u.visitorId}
            externalId={u.externalId}
            name={u.name}
            email={u.email}
            isIdentified={u.isIdentified}
            isOnline={u.isOnline}
          />
        ),
      },
      {
        id: 'lastSeen',
        label: t('users.col.lastSeen'),
        sortable: true,
        render: (u) => <RelativeTimeCell timestamp={u.lastSeen} />,
      },
      {
        id: 'firstSeen',
        label: t('users.col.firstSeen'),
        sortable: true,
        render: (u) => <RelativeTimeCell timestamp={u.firstSeen} />,
      },
      {
        id: 'sessionsCount',
        label: t('users.col.sessions'),
        align: 'right',
        sortable: true,
        render: (u) => <span className="text-zinc-200">{formatNumber(u.sessionsCount)}</span>,
      },
      {
        id: 'pageviewsCount',
        label: t('users.col.pageviews'),
        align: 'right',
        sortable: true,
        render: (u) => <span className="text-zinc-200">{formatNumber(u.pageviewsCount)}</span>,
      },
      {
        id: 'eventsCount',
        label: t('users.col.events'),
        align: 'right',
        sortable: true,
        render: (u) => (
          <span className={u.eventsCount > 0 ? 'text-pe-teal' : 'text-zinc-400'}>
            {formatNumber(u.eventsCount)}
          </span>
        ),
      },
      {
        id: 'firstSource',
        label: t('users.col.firstSource'),
        render: (u) => <SourceCell source={u.firstSource} />,
      },
      {
        id: 'location',
        label: t('users.col.location'),
        render: (u) => <LocationCell country={u.country} city={u.city} />,
      },
      {
        id: 'device',
        label: t('users.col.device'),
        render: (u) => (
          <DeviceIconsCell device={u.device} browser={u.browser} os={u.os} />
        ),
      },
    ],
    [],
  );

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    const s = data?.summary;
    if (!s) return null;
    const total = s.users.value;
    const pct = (part: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

    return [
      {
        id: 'users',
        label: t('users.summary.users'),
        icon: <User className="h-3.5 w-3.5" />,
        value: formatNumber(s.users.value),
        deltaPct: s.users.deltaPct,
        subtext:
          s.users.deltaPct === null
            ? t('datePicker.noComparison')
            : t('users.summary.prevPeriod', { count: formatNumber(s.users.previous) }),
      },
      {
        id: 'identified',
        label: t('users.summary.identified'),
        icon: <IdCard className="h-3.5 w-3.5" />,
        value: formatNumber(s.identified.value),
        deltaPct: s.identified.deltaPct,
        subtext: t('users.summary.pctOfUsers', { pct: pct(s.identified.value) }),
      },
      {
        id: 'new',
        label: t('users.summary.new'),
        icon: <UserPlus className="h-3.5 w-3.5" />,
        value: formatNumber(s.newUsers.value),
        deltaPct: s.newUsers.deltaPct,
        subtext: t('users.summary.singleSession', {
          pct: pct(s.newUsers.value),
        }),
      },
      {
        id: 'returning',
        label: t('users.summary.returning'),
        icon: <Repeat className="h-3.5 w-3.5" />,
        value: formatNumber(s.returningUsers.value),
        deltaPct: s.returningUsers.deltaPct,
        subtext: t('users.summary.returningSessions', {
          pct: pct(s.returningUsers.value),
        }),
      },
      {
        id: 'spu',
        label: t('users.summary.sessionsPerUser'),
        icon: <Layers className="h-3.5 w-3.5" />,
        value: s.sessionsPerUser.value.toFixed(2),
        deltaPct: s.sessionsPerUser.deltaPct,
        subtext:
          s.identified.value > 0
            ? t('users.summary.identifiedAvg', {
                avg: s.identifiedSessionsPerUser.toFixed(2),
              })
            : t('users.summary.noIdentified'),
      },
      {
        id: 'activeNow',
        label: t('users.summary.activeNow'),
        icon: <Radio className="h-3.5 w-3.5 text-pe-emerald" />,
        value: formatNumber(s.activeNow),
        subtext: t('users.summary.seenLast5m'),
      },
    ];
  }, [data?.summary]);

  function handleOpenUser(visitorId: string) {
    navigate(`/users/${encodeURIComponent(visitorId)}`);
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold text-zinc-100">{t('users.title')}</h1>

      {summaryItems && <StatStrip items={summaryItems} />}

      <DataTable
        rows={data?.users ?? []}
        columns={columns}
        getRowKey={(u) => u.visitorId}
        caption={t('users.tableCaption')}
        storageKey="users"
        loading={loading && !data}
        itemLabel={{ singular: t('users.itemSingular'), plural: t('users.itemPlural') }}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('users.search.idPlaceholder')}
        toolbarExtra={
          <div className="inline-flex items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
            {USER_TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setUserType(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  userType === tab.id
                    ? 'bg-pe-emerald/15 text-pe-emerald'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t(tab.labelKey)}
              </button>
            ))}
          </div>
        }
        sort={sort}
        onSortChange={(next) => {
          setSort({
            key: next.key as UserSortKey,
            direction: next.direction,
          });
          setPage(1);
        }}
        page={page}
        pageSize={pageSize}
        total={data?.total ?? 0}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        onRowClick={(u) => handleOpenUser(u.visitorId)}
      />
    </div>
  );
}
