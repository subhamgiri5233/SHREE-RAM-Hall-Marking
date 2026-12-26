import { useEffect, useRef } from 'react';
import { TrendingUp } from 'lucide-react';

/**
 * Official free TradingView Ticker Tape widget.
 * Displays indicative/delayed global gold benchmarks (COMEX:GC1! & OANDA:XAUUSD)
 * subject to TradingView data availability, preserving required attribution.
 */
export function GoldTickerTape() {
  const widgetHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = widgetHostRef.current;
    if (!host) return;

    // Clear previous mount (prevents duplicate widgets in React StrictMode)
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

  return (
    <div className="sr-login-ticker" role="region" aria-label="Indicative global gold market rates">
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
  );
}
