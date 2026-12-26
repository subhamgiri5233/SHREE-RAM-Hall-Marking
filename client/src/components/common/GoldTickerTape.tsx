import { memo, useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';

const GOLD_API_URL = 'https://api.gold-api.com/price/XAU/INR';
const PUBLIC_SETTINGS_URL = `${import.meta.env.VITE_API_BASE_URL || '/api/v1'}/settings/public`;
const TROY_OUNCE_IN_GRAMS = 31.1034768;
const MIN_REFRESH_MS = 30_000;
const FETCH_TIMEOUT_MS = 4_500; // Strictly inside 3-5s non-blocking timeout window
const MAX_BACKOFF_MS = 5 * 60_000; // Cap retry backoff at 5 minutes

export interface SpotQuote {
  pricePer10gInr: number;
  rawPricePerOzInr: number;
  updatedAtIso: string;
  source: 'gold-api.com';
  deltaInr: number;
  direction: 'up' | 'down' | 'flat';
  isStale: boolean;
  nextRefreshMs: number;
  fetchedAtMs: number;
}

interface PublishedKolkataRates {
  kolkata24kPer10gInPaise: number | null;
  kolkata22kPer10gInPaise: number | null;
  publishedDate: string | null;
  sourceName: string;
  gstIncluded: boolean;
  updatedAt: string | null;
}

type FeedState = 'idle' | 'live' | 'stale' | 'unavailable';

// Module-level shared cache, in-flight deduplication, and failure backoff
// (completely isolated from AuthContext, React Query, billing, and accounting).
let cachedQuote: SpotQuote | null = null;
let inFlightFetch: Promise<{ quote: SpotQuote | null; ok: boolean; nextDelayMs: number }> | null = null;
let inFlightController: AbortController | null = null;
let cooldownUntilMs = 0;
let consecutiveFailures = 0;

let cachedKolkata: PublishedKolkataRates | null = null;
let cachedKolkataAtMs = 0;
let inFlightKolkata: Promise<PublishedKolkataRates | null> | null = null;

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return MIN_REFRESH_MS;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return MIN_REFRESH_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return MIN_REFRESH_MS;
  return Math.max(MIN_REFRESH_MS, seconds * 1000);
}

function parseRetryAfterMs(retryAfter: string | null): number {
  if (!retryAfter) return 60_000;
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 10 * 60_000);
  const dateMs = Date.parse(retryAfter);
  if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), MIN_REFRESH_MS), 10 * 60_000);
  return 60_000;
}

function computeBackoffMs(failures: number): number {
  const exp = Math.min(Math.max(0, failures - 1), 4);
  return Math.min(MIN_REFRESH_MS * 2 ** exp, MAX_BACKOFF_MS);
}

function formatInrWhole(value: number): string {
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

function formatPaiseWholeInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  })}`;
}

function formatIstTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

function formatAgeSeconds(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${secs}s ago`;
}

function getTodayIstDateString(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${y}-${m}-${d}`;
}

function formatPublishedDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

async function fetchGlobalSpotInr(): Promise<{ quote: SpotQuote | null; ok: boolean; nextDelayMs: number }> {
  const now = Date.now();
  if (now < cooldownUntilMs) {
    return {
      quote: cachedQuote ? { ...cachedQuote, isStale: true } : null,
      ok: false,
      nextDelayMs: Math.max(MIN_REFRESH_MS, cooldownUntilMs - now),
    };
  }
  if (cachedQuote && now - cachedQuote.fetchedAtMs < cachedQuote.nextRefreshMs) {
    return {
      quote: cachedQuote,
      ok: true,
      nextDelayMs: Math.max(1_000, cachedQuote.nextRefreshMs - (now - cachedQuote.fetchedAtMs)),
    };
  }
  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    const controller = new AbortController();
    inFlightController = controller;
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(GOLD_API_URL, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (res.status === 429) {
        const retryMs = parseRetryAfterMs(res.headers.get('Retry-After'));
        consecutiveFailures += 1;
        cooldownUntilMs = Date.now() + retryMs;
        return {
          quote: cachedQuote ? { ...cachedQuote, isStale: true } : null,
          ok: false,
          nextDelayMs: retryMs,
        };
      }

      if (!res.ok) {
        consecutiveFailures += 1;
        return {
          quote: cachedQuote ? { ...cachedQuote, isStale: true } : null,
          ok: false,
          nextDelayMs: computeBackoffMs(consecutiveFailures),
        };
      }

      const nextRefreshMs = parseMaxAgeMs(res.headers.get('Cache-Control'));
      const data = (await res.json()) as {
        symbol?: string;
        currency?: string;
        price?: number;
        updatedAt?: string;
      };

      // Verify response unit (XAU troy ounce in INR) before converting to 10 grams
      if (
        data?.symbol !== 'XAU' ||
        data?.currency !== 'INR' ||
        typeof data.price !== 'number' ||
        !Number.isFinite(data.price) ||
        data.price <= 0
      ) {
        consecutiveFailures += 1;
        return {
          quote: cachedQuote ? { ...cachedQuote, isStale: true } : null,
          ok: false,
          nextDelayMs: computeBackoffMs(consecutiveFailures),
        };
      }

      const pricePer10gInr = (data.price / TROY_OUNCE_IN_GRAMS) * 10;
      const updatedAtIso =
        typeof data.updatedAt === 'string' && !Number.isNaN(Date.parse(data.updatedAt))
          ? data.updatedAt
          : new Date().toISOString();

      let deltaInr = cachedQuote?.deltaInr ?? 0;
      let direction: 'up' | 'down' | 'flat' = cachedQuote?.direction ?? 'flat';

      // Genuine price-change calculation only (zero simulated ticks)
      if (cachedQuote && Math.abs(pricePer10gInr - cachedQuote.pricePer10gInr) >= 0.01) {
        deltaInr = pricePer10gInr - cachedQuote.pricePer10gInr;
        direction = deltaInr > 0 ? 'up' : 'down';
      } else if (cachedQuote && updatedAtIso !== cachedQuote.updatedAtIso) {
        deltaInr = 0;
        direction = 'flat';
      }

      consecutiveFailures = 0;
      const quote: SpotQuote = {
        pricePer10gInr,
        rawPricePerOzInr: data.price,
        updatedAtIso,
        source: 'gold-api.com',
        deltaInr,
        direction,
        isStale: false,
        nextRefreshMs,
        fetchedAtMs: Date.now(),
      };

      cachedQuote = quote;
      return { quote, ok: true, nextDelayMs: nextRefreshMs };
    } catch {
      consecutiveFailures += 1;
      return {
        quote: cachedQuote ? { ...cachedQuote, isStale: true } : null,
        ok: false,
        nextDelayMs: computeBackoffMs(consecutiveFailures),
      };
    } finally {
      window.clearTimeout(timer);
      if (inFlightController === controller) {
        inFlightController = null;
      }
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

async function fetchPublishedKolkataRates(): Promise<PublishedKolkataRates | null> {
  if (cachedKolkata && Date.now() - cachedKolkataAtMs < 60_000) {
    return cachedKolkata;
  }
  if (inFlightKolkata) return inFlightKolkata;

  inFlightKolkata = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(PUBLIC_SETTINGS_URL, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return cachedKolkata;
      const json = (await res.json()) as { data?: { marketRates?: PublishedKolkataRates } };
      const mr = json?.data?.marketRates ?? null;
      if (mr) {
        cachedKolkata = mr;
        cachedKolkataAtMs = Date.now();
      }
      return mr;
    } catch {
      return cachedKolkata;
    } finally {
      window.clearTimeout(timer);
      inFlightKolkata = null;
    }
  })();

  return inFlightKolkata;
}

/**
 * Isolated memoized TradingView widget wrapper.
 * Lazy-loaded via requestIdleCallback after primary login render.
 */
const TradingViewStrip = memo(function TradingViewStrip() {
  const widgetHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = widgetHostRef.current;
    if (!host) return;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !widgetHostRef.current) return;
      host.innerHTML = '';

      const container = document.createElement('div');
      container.className = 'tradingview-widget-container';

      const widgetDiv = document.createElement('div');
      widgetDiv.className = 'tradingview-widget-container__widget';
      container.appendChild(widgetDiv);

      const script = document.createElement('script');
      script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-ticker-tape.js';
      script.type = 'text/javascript';
      script.async = true;
      script.textContent = JSON.stringify({
        symbols: [
          { proName: 'COMEX:GC1!', title: 'COMEX Gold Futures' },
          { proName: 'OANDA:XAUUSD', title: 'Gold Spot (USD/oz)' },
        ],
        showSymbolLogo: false,
        isTransparent: true,
        displayMode: 'regular',
        colorTheme: 'dark',
        locale: 'en',
      });

      container.appendChild(script);
      host.appendChild(container);
    };

    let idleHandle: number | undefined;
    let fallbackTimer: number | undefined;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(mountWidget, { timeout: 600 });
    } else {
      fallbackTimer = window.setTimeout(mountWidget, 180);
    }

    return () => {
      cancelled = true;
      if (idleHandle !== undefined && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleHandle);
      }
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
      }
      host.innerHTML = '';
    };
  }, []);

  return (
    <div className="sr-login-ticker">
      <div className="sr-login-ticker-label">
        <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#E8C670]" strokeWidth={2} />
        <span>Gold Market Rates</span>
      </div>

      <span className="sr-login-ticker-sep" aria-hidden="true" />

      <div ref={widgetHostRef} className="sr-login-ticker-widget" />

      <span className="sr-login-ticker-sep sr-login-ticker-meta-sep" aria-hidden="true" />

      <div className="sr-login-ticker-meta">
        <span>Indicative / Delayed</span>
      </div>
    </div>
  );
});

/**
 * Owner-managed daily published Kolkata physical gold reference rates.
 * Strictly manual (never calculated from spot, never hardcoded, never affects billing).
 */
const KolkataRatesBar = memo(function KolkataRatesBar() {
  const [rates, setRates] = useState<PublishedKolkataRates | null>(() => cachedKolkata);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchPublishedKolkataRates().then((next) => {
        if (active && next) setRates(next);
      });
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const has24k = typeof rates?.kolkata24kPer10gInPaise === 'number' && rates.kolkata24kPer10gInPaise > 0;
  const has22k = typeof rates?.kolkata22kPer10gInPaise === 'number' && rates.kolkata22kPer10gInPaise > 0;
  if (!rates || (!has24k && !has22k)) return null;

  const todayIst = getTodayIstDateString();
  const isToday = Boolean(rates.publishedDate && rates.publishedDate === todayIst);

  return (
    <div className="sr-login-kolkata-bar">
      <div className="sr-login-kolkata-prices">
        <span className="sr-login-kolkata-badge">Manual Daily Ref</span>
        {has24k && (
          <span className="sr-login-kolkata-item">
            Kolkata 24K:{' '}
            <strong className="sr-login-kolkata-val">
              {formatPaiseWholeInr(rates.kolkata24kPer10gInPaise!)}
            </strong>{' '}
            <span className="sr-login-spot-note">/ 10g</span>
          </span>
        )}
        {has24k && has22k && (
          <span className="sr-login-ticker-dot" aria-hidden="true">
            •
          </span>
        )}
        {has22k && (
          <span className="sr-login-kolkata-item">
            Kolkata 22K:{' '}
            <strong className="sr-login-kolkata-val">
              {formatPaiseWholeInr(rates.kolkata22kPer10gInPaise!)}
            </strong>{' '}
            <span className="sr-login-spot-note">/ 10g</span>
          </span>
        )}
        <span className="sr-login-kolkata-gst">
          {rates.gstIncluded ? 'Incl. GST' : 'Excl. GST'}
        </span>
      </div>

      <div className="sr-login-spot-meta">
        <span
          className={`sr-login-spot-status ${
            isToday ? '' : 'sr-login-spot-status--cached'
          }`}
        >
          <span className="sr-login-spot-dot" aria-hidden="true" />
          {isToday
            ? 'Published Today'
            : rates.publishedDate
              ? `Outdated · ${formatPublishedDate(rates.publishedDate)}`
              : 'Date Not Set'}
        </span>
        {rates.sourceName && (
          <>
            <span className="sr-login-ticker-dot" aria-hidden="true">
              •
            </span>
            <span>{rates.sourceName}</span>
          </>
        )}
      </div>
    </div>
  );
});

const SpotUpdatedAge = memo(function SpotUpdatedAge({ updatedAtIso }: { updatedAtIso: string }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        setNowMs(Date.now());
      }
    }, 1_000);
    return () => window.clearInterval(id);
  }, [updatedAtIso]);

  const age = formatAgeSeconds(updatedAtIso, nowMs);
  return (
    <span className="tabular-nums">
      Updated {formatIstTime(updatedAtIso)}
      {age ? ` (${age})` : ''}
    </span>
  );
});

/**
 * Isolated memoized Global Spot Gold bar (kept strictly separate from Kolkata rates).
 */
const GlobalSpotBar = memo(function GlobalSpotBar() {
  const [spot, setSpot] = useState<SpotQuote | null>(() => cachedQuote);
  const [feedState, setFeedState] = useState<FeedState>(() =>
    cachedQuote ? (cachedQuote.isStale ? 'stale' : 'live') : 'idle',
  );
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    let active = true;
    let timerId: number | undefined;

    const scheduleNext = (delayMs: number) => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        if (!active) return;
        if (document.visibilityState === 'hidden') {
          scheduleNext(MIN_REFRESH_MS);
          return;
        }
        void loadSpot();
      }, delayMs);
    };

    const loadSpot = async () => {
      const prevPrice = cachedQuote?.pricePer10gInr ?? null;
      const result = await fetchGlobalSpotInr();
      if (!active) return;

      if (result.quote) {
        setSpot(result.quote);
        setFeedState(result.ok && !result.quote.isStale ? 'live' : 'stale');
        if (result.ok && prevPrice !== null && Math.abs(result.quote.pricePer10gInr - prevPrice) >= 0.01) {
          setFlashKey((k) => k + 1);
        }
      } else {
        setFeedState('unavailable');
      }
      scheduleNext(result.nextDelayMs);
    };

    timerId = window.setTimeout(() => {
      if (active) void loadSpot();
    }, 80);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && active) {
        void loadSpot();
      }
    };
    const handleOnline = () => {
      if (active) {
        consecutiveFailures = 0;
        cooldownUntilMs = 0;
        void loadSpot();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      if (inFlightController) {
        inFlightController.abort();
        inFlightController = null;
      }
    };
  }, []);

  if (feedState === 'idle') {
    return null;
  }

  if (feedState === 'unavailable' || !spot) {
    return (
      <div className="sr-login-spot-bar">
        <div className="sr-login-spot-main">
          <span className="sr-login-spot-label">
            Global Spot Gold 24K{' '}
            <span className="sr-login-spot-note">(₹/10g, excluding duty and GST)</span>
          </span>
        </div>
        <div className="sr-login-spot-meta">
          <span className="sr-login-spot-status sr-login-spot-status--unavailable">
            <span className="sr-login-spot-dot" aria-hidden="true" />
            Market Data Unavailable
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="sr-login-spot-bar">
      <div className="sr-login-spot-main">
        <span className="sr-login-spot-label">
          Global Spot Gold 24K{' '}
          <span className="sr-login-spot-note">(₹/10g, excluding duty and GST)</span>
        </span>

        <span
          key={flashKey}
          className={`sr-login-spot-price ${
            flashKey > 0 && spot.direction === 'up'
              ? 'sr-login-spot-flash-up'
              : flashKey > 0 && spot.direction === 'down'
                ? 'sr-login-spot-flash-down'
                : ''
          }`}
        >
          {formatInrWhole(spot.pricePer10gInr)}
        </span>

        {spot.direction !== 'flat' && Math.abs(spot.deltaInr) >= 1 && (
          <span
            className={`sr-login-spot-delta ${
              spot.direction === 'up' ? 'sr-login-spot-delta--up' : 'sr-login-spot-delta--down'
            }`}
          >
            {spot.direction === 'up' ? (
              <ArrowUpRight className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5" />
            )}
            {spot.direction === 'up' ? '+' : '-'}₹
            {Math.abs(Math.round(spot.deltaInr)).toLocaleString('en-IN')}
          </span>
        )}
      </div>

      <div className="sr-login-spot-meta">
        <span
          className={`sr-login-spot-status ${
            feedState === 'stale' ? 'sr-login-spot-status--cached' : ''
          }`}
        >
          <span className="sr-login-spot-dot" aria-hidden="true" />
          {feedState === 'stale' ? 'Stale Data' : 'Spot Live'}
        </span>
        <span className="sr-login-ticker-dot" aria-hidden="true">
          •
        </span>
        <SpotUpdatedAge updatedAtIso={spot.updatedAtIso} />
      </div>
    </div>
  );
});

export const GoldTickerTape = memo(function GoldTickerTape() {
  return (
    <div className="sr-login-market-wrap" role="region" aria-label="Gold market rates">
      <TradingViewStrip />
      <KolkataRatesBar />
      <GlobalSpotBar />
    </div>
  );
});
