import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';

const GOLD_API_URL = 'https://api.gold-api.com/price/XAU/INR';
const TROY_OUNCE_IN_GRAMS = 31.1034768;
const MIN_REFRESH_MS = 30_000;
const FETCH_TIMEOUT_MS = 6_000;

interface SpotQuote {
  pricePer10gInr: number;
  rawPricePerOzInr: number;
  updatedAtIso: string;
  source: 'gold-api.com';
  deltaInr: number; // genuine change vs last distinct quote; 0 when unchanged
  direction: 'up' | 'down' | 'flat';
  isCached: boolean;
  nextRefreshMs: number;
  fetchedAtMs: number;
}

// Module-level shared cache & in-flight deduplication (prevents duplicate calls across StrictMode/remounts)
let cachedQuote: SpotQuote | null = null;
let inFlightFetch: Promise<SpotQuote | null> | null = null;
let cooldownUntilMs = 0;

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
  if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 30_000), 10 * 60_000);
  return 60_000;
}

function formatInrWhole(value: number): string {
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

function formatIstTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })} IST`;
}

async function fetchGlobalSpotInr(): Promise<SpotQuote | null> {
  const now = Date.now();
  if (now < cooldownUntilMs) {
    return cachedQuote ? { ...cachedQuote, isCached: true } : null;
  }
  if (cachedQuote && now - cachedQuote.fetchedAtMs < cachedQuote.nextRefreshMs) {
    return cachedQuote;
  }
  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(GOLD_API_URL, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (res.status === 429) {
        cooldownUntilMs = Date.now() + parseRetryAfterMs(res.headers.get('Retry-After'));
        return cachedQuote ? { ...cachedQuote, isCached: true } : null;
      }

      if (!res.ok) {
        return cachedQuote ? { ...cachedQuote, isCached: true } : null;
      }

      const nextRefreshMs = parseMaxAgeMs(res.headers.get('Cache-Control'));
      const data = (await res.json()) as {
        symbol?: string;
        currency?: string;
        price?: number;
        updatedAt?: string;
      };

      // Strictly verify expected unit (XAU troy oz in INR) before converting to 10 grams
      if (
        data?.symbol !== 'XAU' ||
        data?.currency !== 'INR' ||
        typeof data.price !== 'number' ||
        !Number.isFinite(data.price) ||
        data.price <= 0
      ) {
        return cachedQuote ? { ...cachedQuote, isCached: true } : null;
      }

      const pricePer10gInr = (data.price / TROY_OUNCE_IN_GRAMS) * 10;
      const updatedAtIso =
        typeof data.updatedAt === 'string' && !Number.isNaN(Date.parse(data.updatedAt))
          ? data.updatedAt
          : new Date().toISOString();

      let deltaInr = cachedQuote?.deltaInr ?? 0;
      let direction: 'up' | 'down' | 'flat' = cachedQuote?.direction ?? 'flat';

      // Only compute directional change when a genuinely distinct price arrives
      if (cachedQuote && Math.abs(pricePer10gInr - cachedQuote.pricePer10gInr) >= 0.01) {
        deltaInr = pricePer10gInr - cachedQuote.pricePer10gInr;
        direction = deltaInr > 0 ? 'up' : 'down';
      } else if (cachedQuote && data.updatedAt !== cachedQuote.updatedAtIso) {
        deltaInr = 0;
        direction = 'flat';
      }

      const quote: SpotQuote = {
        pricePer10gInr,
        rawPricePerOzInr: data.price,
        updatedAtIso,
        source: 'gold-api.com',
        deltaInr,
        direction,
        isCached: false,
        nextRefreshMs,
        fetchedAtMs: Date.now(),
      };

      cachedQuote = quote;
      return quote;
    } catch {
      // Network timeout or offline: never block login, gracefully reuse cached quote if available
      return cachedQuote ? { ...cachedQuote, isCached: true } : null;
    } finally {
      window.clearTimeout(timer);
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

/**
 * Combined market bar:
 * 1) Official free TradingView Ticker Tape (COMEX:GC1! & OANDA:XAUUSD, indicative/delayed)
 * 2) Automatic free Global Spot Gold 24K (₹/10g, excl. duty & GST) from gold-api.com
 *    refreshed every 30s (or longer if Cache-Control max-age demands it).
 * Optional owner-managed Kolkata 24K/22K rates will be wired in after schema approval.
 */
export function GoldTickerTape() {
  const widgetHostRef = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<SpotQuote | null>(() => cachedQuote);
  const [flashKey, setFlashKey] = useState(0);

  // Mount official free TradingView Ticker Tape cleanly (StrictMode-safe)
  useEffect(() => {
    const host = widgetHostRef.current;
    if (!host) return;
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

    return () => {
      host.innerHTML = '';
    };
  }, []);

  // Poll free gold-api.com XAU/INR spot feed (never blocks login render)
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
      const next = await fetchGlobalSpotInr();
      if (!active) return;
      if (next) {
        setSpot(next);
        if (prevPrice !== null && Math.abs(next.pricePer10gInr - prevPrice) >= 0.01) {
          setFlashKey((k) => k + 1);
        }
      }
      scheduleNext(next?.nextRefreshMs ?? MIN_REFRESH_MS);
    };

    void loadSpot();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && active) {
        void loadSpot();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <div className="sr-login-market-wrap" role="region" aria-label="Gold market rates">
      {/* Row 1: Official TradingView Ticker Tape (COMEX:GC1! & OANDA:XAUUSD) */}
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
          <span className="sr-login-ticker-dot" aria-hidden="true">
            •
          </span>
          <a
            href="https://www.tradingview.com/"
            rel="noopener nofollow noreferrer"
            target="_blank"
            className="sr-login-ticker-attr"
          >
            TradingView
          </a>
        </div>
      </div>

      {/* Row 2: Automatic Global Spot Gold 24K (₹/10g, excluding duty and GST) */}
      {spot && (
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
                spot.isCached ? 'sr-login-spot-status--cached' : ''
              }`}
            >
              <span className="sr-login-spot-dot" aria-hidden="true" />
              {spot.isCached ? 'Cached' : 'Spot Live'}
            </span>
            <span className="sr-login-ticker-dot" aria-hidden="true">
              •
            </span>
            <span>Updated {formatIstTime(spot.updatedAtIso)}</span>
            <span className="sr-login-ticker-dot" aria-hidden="true">
              •
            </span>
            <a
              href="https://www.gold-api.com/"
              rel="noopener nofollow noreferrer"
              target="_blank"
              className="sr-login-ticker-attr"
            >
              {spot.source}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
