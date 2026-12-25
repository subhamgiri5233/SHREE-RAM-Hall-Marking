import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import {
  AlertTriangle,
  Download,
  Megaphone,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, type ServiceDTO } from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import { getApiErrorMessage, triggerBlobDownload } from '@/lib/utils';
import { Button, Card, Input, Label, PageHeader, Textarea } from '@/components/ui';

type PosterTheme = 'royal-gold' | 'alert-red' | 'clean-mono';
type PosterPaperSize = 'A4' | 'A5';

interface PosterRow {
  uid: string;
  label: string;
  previousValue: string;
  newValue: string;
}

const THEME_STYLES: Record<
  PosterTheme,
  {
    name: string;
    swatch: string;
    outerBorder: string;
    innerBorder: string;
    headerBg: string;
    headerText: string;
    headerSub: string;
    accentBar: string;
    badge: string;
    highlightBox: string;
    tableHead: string;
    valueAccent: string;
    footerBg: string;
    rule: string;
  }
> = {
  'royal-gold': {
    name: 'Royal Gold',
    swatch: 'bg-[#0F172A] ring-2 ring-[#C6A75E]',
    outerBorder: 'border-[#0F172A]',
    innerBorder: 'border-[#C6A75E]',
    headerBg: 'bg-[#0F172A]',
    headerText: 'text-white',
    headerSub: 'text-[#E5C365]',
    accentBar: 'bg-[#C6A75E]',
    badge: 'bg-[#C6A75E] text-[#0F172A]',
    highlightBox: 'border-[#C6A75E] bg-[#FDF8EB] text-[#0F172A]',
    tableHead: 'bg-[#0F172A] text-white',
    valueAccent: 'text-[#9A7B32]',
    footerBg: 'bg-[#F8FAFC]',
    rule: 'bg-[#C6A75E]',
  },
  'alert-red': {
    name: 'Notice Red',
    swatch: 'bg-[#991B1B] ring-2 ring-[#DC2626]',
    outerBorder: 'border-[#7F1D1D]',
    innerBorder: 'border-[#DC2626]',
    headerBg: 'bg-[#991B1B]',
    headerText: 'text-white',
    headerSub: 'text-red-100',
    accentBar: 'bg-[#B91C1C]',
    badge: 'bg-[#B91C1C] text-white',
    highlightBox: 'border-[#DC2626] bg-[#FEF2F2] text-[#7F1D1D]',
    tableHead: 'bg-[#7F1D1D] text-white',
    valueAccent: 'text-[#B91C1C]',
    footerBg: 'bg-[#F9FAFB]',
    rule: 'bg-[#B91C1C]',
  },
  'clean-mono': {
    name: 'Classic B&W',
    swatch: 'bg-white ring-2 ring-black',
    outerBorder: 'border-black',
    innerBorder: 'border-neutral-600',
    headerBg: 'bg-white border-b-2 border-black',
    headerText: 'text-black',
    headerSub: 'text-neutral-700',
    accentBar: 'bg-black',
    badge: 'bg-black text-white',
    highlightBox: 'border-black bg-neutral-100 text-black',
    tableHead: 'bg-black text-white',
    valueAccent: 'text-black',
    footerBg: 'bg-neutral-100',
    rule: 'bg-black',
  },
};

function makeRow(label = '', previousValue = '', newValue = ''): PosterRow {
  return { uid: crypto.randomUUID(), label, previousValue, newValue };
}

export function PostersPage() {
  const { settings } = useAuth();
  const posterRef = useRef<HTMLDivElement>(null);

  const [theme, setTheme] = useState<PosterTheme>('royal-gold');
  const [paperSize, setPaperSize] = useState<PosterPaperSize>('A4');
  const [badgeText, setBadgeText] = useState('IMPORTANT NOTICE');
  const [headline, setHeadline] = useState('Revision of Hallmarking Charges');
  const [highlightDate, setHighlightDate] = useState('Effective From: 1st January 2027');
  const [bodyText, setBodyText] = useState(
    'Dear Valued Customers,\nDue to increased operational and assaying costs, our service charges are being revised as listed below. We sincerely appreciate your continued trust and support.',
  );
  const [tableHeading, setTableHeading] = useState('Updated Rate List');
  const [rows, setRows] = useState<PosterRow[]>([
    makeRow('Hallmarking (HM)', '₹100.00', '₹120.00'),
    makeRow('Hallmark Card (CARD)', '₹80.00', '₹90.00'),
    makeRow('HUID Registration', '₹88.50', '₹100.00'),
  ]);
  const [footerNote, setFooterNote] = useState(
    'Thank you for your continued trust and cooperation.',
  );
  const [shopPhone, setShopPhone] = useState(settings?.phone ?? '');
  const [downloading, setDownloading] = useState(false);

  const { data: activeServices = [] } = useQuery({
    queryKey: ['services-active'],
    queryFn: async () => (await api.get('/services?status=active')).data.data as ServiceDTO[],
  });

  const shopName = settings?.shopName || 'SREE RAM ASSAY AND HALLMARKING CENTRE';
  const shopAddress =
    settings?.address ||
    'Kakdwip Purba Bajar, Baidyanath Market, South 24 Parganas, Kakdwip, West Bengal - 743347';
  const logoSrc = settings?.receiptLogo || '/branding/sr-receipt-mono.svg';
  const st = THEME_STYLES[theme];
  const validRows = rows.filter((r) => r.label.trim() && r.newValue.trim());
  const hasPrevCol = validRows.some((r) => r.previousValue.trim().length > 0);

  const handlePrint = useReactToPrint({
    contentRef: posterRef,
    documentTitle: headline || 'Sree-Ram-Notice-Poster',
    pageStyle:
      paperSize === 'A5'
        ? '@page { size: A5 portrait; margin: 0mm; } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } .printable-poster { width: 148mm !important; min-height: 209mm !important; box-shadow: none !important; margin: 0 auto !important; }'
        : '@page { size: A4 portrait; margin: 0mm; } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } .printable-poster { width: 210mm !important; min-height: 296mm !important; box-shadow: none !important; margin: 0 auto !important; }',
  });

  const applyTemplate = (kind: 'price' | 'closed' | 'offer' | 'custom') => {
    if (kind === 'price') {
      setTheme('royal-gold');
      setBadgeText('RATE REVISION NOTICE');
      setHeadline('Revision of Hallmarking Charges');
      setHighlightDate('Effective From: 1st Next Month');
      setBodyText(
        'Dear Valued Customers,\nDue to rising assaying and operational expenses, our service charges are being updated as detailed below. We appreciate your continued support.',
      );
      setTableHeading('Updated Rate List');
      if (activeServices.length > 0) {
        setRows(
          activeServices.slice(0, 6).map((s) =>
            makeRow(
              `${s.name} (${s.code})`,
              formatINR(s.priceInPaise),
              formatINR(s.priceInPaise),
            ),
          ),
        );
      } else {
        setRows([
          makeRow('Hallmarking (HM)', '₹100.00', '₹120.00'),
          makeRow('Hallmark Card (CARD)', '₹80.00', '₹90.00'),
        ]);
      }
      setFooterNote('Thank you for your continued trust and cooperation.');
    } else if (kind === 'closed') {
      setTheme('alert-red');
      setBadgeText('SHOP CLOSED NOTICE');
      setHeadline('Our Centre Will Remain Closed');
      setHighlightDate('Closed On: 26th January 2027  •  Reopens: 27th January 2027');
      setBodyText(
        'Dear Valued Customers,\nPlease note that our hallmarking centre will remain closed on the date mentioned above. Regular billing and hallmarking services will resume as scheduled.\n\nWe regret any inconvenience caused.',
      );
      setTableHeading('Important Timing Details');
      setRows([
        makeRow('Reason', '', 'Public Holiday / Maintenance'),
        makeRow('Closed Date', '', '26 January 2027'),
        makeRow('Normal Hours Resume', '', '27 January 2027 (10:00 AM)'),
      ]);
      setFooterNote('We apologize for the inconvenience. Thank you for understanding.');
    } else if (kind === 'offer') {
      setTheme('royal-gold');
      setBadgeText('ANNOUNCEMENT');
      setHeadline('Fast & Trusted BIS Hallmarking Services');
      setHighlightDate('Open Monday to Saturday  •  Same-Day Delivery Available');
      setBodyText(
        'We are pleased to announce enhanced testing capacity and quicker turnaround times for all jewellery hallmarking, HUID registration, and assaying services.',
      );
      setTableHeading('Key Highlights');
      setRows([
        makeRow('Precision Testing', '', 'Latest XRF Assaying'),
        makeRow('Turnaround Time', '', 'Same-Day Service'),
        makeRow('Support', '', 'Walk-in & Bulk Orders'),
      ]);
      setFooterNote('Visit us today for accurate, certified, and transparent service.');
    } else {
      setTheme('royal-gold');
      setBadgeText('NOTICE');
      setHeadline('Important Announcement');
      setHighlightDate('');
      setBodyText('Write your announcement or advertisement message here...');
      setTableHeading('');
      setRows([]);
      setFooterNote('Thank you for your continued trust and cooperation.');
    }
  };

  const loadCurrentRates = () => {
    if (activeServices.length === 0) {
      toast.info('No active items found in Items & Pricing yet.');
      return;
    }
    setTableHeading('Current / Updated Rate List');
    setRows(
      activeServices.slice(0, 10).map((s) =>
        makeRow(
          `${s.name} (${s.code})`,
          formatINR(s.priceInPaise),
          formatINR(s.priceInPaise),
        ),
      ),
    );
    toast.success(`Loaded ${Math.min(activeServices.length, 10)} items from your catalog.`);
  };

  const handleDownloadPdf = async () => {
    if (!headline.trim()) {
      toast.error('Please enter a headline for the poster.');
      return;
    }
    setDownloading(true);
    try {
      const res = await api.post(
        '/posters/pdf',
        {
          theme,
          paperSize,
          badgeText: badgeText.trim() || 'NOTICE',
          headline: headline.trim(),
          highlightDate: highlightDate.trim(),
          bodyText: bodyText.trim(),
          tableHeading: tableHeading.trim(),
          rows: validRows.map((r) => ({
            label: r.label.trim(),
            previousValue: r.previousValue.trim(),
            newValue: r.newValue.trim(),
          })),
          footerNote: footerNote.trim(),
          shopName,
          shopAddress,
          shopPhone: shopPhone.trim(),
        },
        { responseType: 'blob' },
      );
      const slug =
        headline
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32) || 'notice';
      triggerBlobDownload(res.data, `sree-ram-poster-${slug}.pdf`);
      toast.success(`${paperSize} poster PDF downloaded.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to generate poster PDF.'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Posters & Notices"
        subtitle="Create branded A4/A5 printable PDF posters for rate revisions, holiday closures, or shop announcements."
        actions={
          <>
            <Button variant="secondary" onClick={() => handlePrint()}>
              <Printer className="h-4 w-4" /> Print Poster
            </Button>
            <Button variant="gold" isLoading={downloading} onClick={() => void handleDownloadPdf()}>
              <Download className="h-4 w-4" /> Download PDF ({paperSize})
            </Button>
          </>
        }
      />

      {/* Quick Template Presets */}
      <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-4 sm:overflow-visible">
        {[
          { key: 'price', label: 'Rate Increase', desc: 'Old → New price list', icon: TrendingUp },
          { key: 'closed', label: 'Shop Closed', desc: 'Holiday / date notice', icon: AlertTriangle },
          { key: 'offer', label: 'Announcement', desc: 'Promo / timing update', icon: Sparkles },
          { key: 'custom', label: 'Blank Notice', desc: 'Write anything custom', icon: Megaphone },
        ].map((tpl) => {
          const Icon = tpl.icon;
          return (
            <button
              key={tpl.key}
              type="button"
              onClick={() => applyTemplate(tpl.key as 'price' | 'closed' | 'offer' | 'custom')}
              className="flex min-w-[155px] shrink-0 items-center gap-3 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-left transition hover:border-[#C6A75E] dark:border-slate-800 dark:bg-[#0D131F] dark:hover:border-[#F5D76E]/60 sm:min-w-0"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C6A75E]/15 text-[#9A7B32] dark:text-[#F5D76E]">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-[#0F172A] dark:text-white">
                  {tpl.label}
                </div>
                <div className="truncate text-[10px] text-slate-500">{tpl.desc}</div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left Editor Panel */}
        <div className="space-y-4 xl:col-span-5">
          <Card className="space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Label>Poster Theme</Label>
                <div className="mt-1 flex gap-2">
                  {(Object.keys(THEME_STYLES) as PosterTheme[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTheme(key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                        theme === key
                          ? 'border-[#C6A75E] bg-[#C6A75E]/10 text-[#0F172A] dark:text-white'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full ${THEME_STYLES[key].swatch}`} />
                      {THEME_STYLES[key].name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label>Paper Size</Label>
                <div className="mt-1 flex gap-1 rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
                  {(['A4', 'A5'] as PosterPaperSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setPaperSize(sz)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                        paperSize === sz
                          ? 'bg-[#0F172A] text-white dark:bg-[#F5D76E] dark:text-[#0F172A]'
                          : 'text-slate-500'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Top Badge Text</Label>
                <Input
                  value={badgeText}
                  maxLength={40}
                  onChange={(e) => setBadgeText(e.target.value)}
                  placeholder="IMPORTANT NOTICE"
                />
              </div>
              <div>
                <Label>Contact Phone (optional)</Label>
                <Input
                  value={shopPhone}
                  maxLength={40}
                  onChange={(e) => setShopPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                />
              </div>
            </div>

            <div>
              <Label>Main Headline *</Label>
              <Input
                value={headline}
                maxLength={120}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Revision of Hallmarking Charges"
              />
            </div>

            <div>
              <Label>Highlighted Date / Timing Bar (optional)</Label>
              <Input
                value={highlightDate}
                maxLength={120}
                onChange={(e) => setHighlightDate(e.target.value)}
                placeholder="e.g. Closed On: 26 Jan 2027 • Reopens: 27 Jan 2027"
              />
            </div>

            <div>
              <Label>Message Body</Label>
              <Textarea
                rows={4}
                maxLength={1200}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Write the notice details..."
              />
            </div>

            <div>
              <Label>Footer Note</Label>
              <Input
                value={footerNote}
                maxLength={220}
                onChange={(e) => setFooterNote(e.target.value)}
                placeholder="Thank you for your continued trust and cooperation."
              />
            </div>
          </Card>

          {/* Optional Rate / Details Table Editor */}
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Rate / Detail Table (optional)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Leave Old Rate blank for a simple 2-column info list.
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="secondary" onClick={loadCurrentRates}>
                  Load Items
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setRows((prev) => [...prev, makeRow()])}
                >
                  <Plus className="h-3.5 w-3.5" /> Row
                </Button>
              </div>
            </div>

            <Input
              value={tableHeading}
              maxLength={80}
              onChange={(e) => setTableHeading(e.target.value)}
              placeholder="Table heading (e.g. Updated Rate List)"
            />

            <div className="space-y-2">
              {rows.map((r) => (
                <div
                  key={r.uid}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60"
                >
                  <Input
                    className="col-span-5 h-8 text-xs"
                    placeholder="Item / Label"
                    value={r.label}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((x) => (x.uid === r.uid ? { ...x, label: e.target.value } : x)),
                      )
                    }
                  />
                  <Input
                    className="col-span-3 h-8 text-xs"
                    placeholder="Old (opt)"
                    value={r.previousValue}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((x) =>
                          x.uid === r.uid ? { ...x, previousValue: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <Input
                    className="col-span-3 h-8 text-xs font-semibold"
                    placeholder="New / Info"
                    value={r.newValue}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((x) => (x.uid === r.uid ? { ...x, newValue: e.target.value } : x)),
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label="Remove row"
                    onClick={() => setRows((prev) => prev.filter((x) => x.uid !== r.uid))}
                    className="col-span-1 flex items-center justify-center rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right Live Printable Poster Preview */}
        <div className="xl:col-span-7">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold uppercase tracking-wider">
              Live {paperSize} Poster Preview
            </span>
            <span>Ready for print &amp; WhatsApp PDF</span>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-slate-200/70 p-3 dark:border-slate-800 dark:bg-slate-900/60 sm:p-5">
            <div
              ref={posterRef}
              className={`printable-poster mx-auto flex min-h-[680px] w-full max-w-[560px] flex-col justify-between bg-white p-3 text-slate-900 shadow-xl ${
                paperSize === 'A5' ? 'max-w-[440px] min-h-[580px]' : ''
              }`}
            >
              {/* Double Ornamental Border */}
              <div className={`flex flex-1 flex-col border-[3px] p-1 ${st.outerBorder}`}>
                <div className={`flex flex-1 flex-col justify-between border ${st.innerBorder}`}>
                  {/* Header Banner */}
                  <div>
                    <div className={`${st.headerBg} px-5 py-5 text-center`}>
                      <div className="mx-auto mb-2.5 flex h-14 w-24 items-center justify-center rounded-lg bg-white p-1.5">
                        <img
                          src={logoSrc}
                          alt="SR Logo"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = '/branding/sr-receipt-mono.svg';
                          }}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <h2 className={`font-serif text-lg font-bold tracking-wide sm:text-xl ${st.headerText}`}>
                        {shopName}
                      </h2>
                      <p className={`mx-auto mt-1 max-w-md text-[10px] leading-snug ${st.headerSub}`}>
                        {shopAddress}
                      </p>
                    </div>
                    <div className={`h-1 ${st.accentBar}`} />

                    {/* Poster Content */}
                    <div className="space-y-4 px-5 py-6 text-center sm:px-8">
                      <div>
                        <span
                          className={`inline-block rounded-full px-4 py-1 text-[11px] font-bold uppercase tracking-widest ${st.badge}`}
                        >
                          {badgeText || 'NOTICE'}
                        </span>
                      </div>

                      <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[26px]">
                        {headline || 'Important Notice'}
                      </h1>

                      <div className={`mx-auto h-1 w-24 rounded-full ${st.rule}`} />

                      {highlightDate.trim() && (
                        <div className={`rounded-lg border-2 px-4 py-2.5 text-sm font-bold ${st.highlightBox}`}>
                          {highlightDate}
                        </div>
                      )}

                      {bodyText.trim() && (
                        <p className="whitespace-pre-line text-[13px] leading-relaxed text-slate-700">
                          {bodyText}
                        </p>
                      )}

                      {validRows.length > 0 && (
                        <div className="pt-2 text-left">
                          {tableHeading.trim() && (
                            <div className="mb-2 text-center text-[11px] font-bold uppercase tracking-widest text-slate-800">
                              {tableHeading}
                            </div>
                          )}
                          <div className="overflow-hidden rounded-md border border-slate-300">
                            <table className="w-full text-xs">
                              <thead className={`${st.tableHead} text-[10px] uppercase tracking-wider`}>
                                <tr>
                                  <th className="px-3 py-2 text-left">
                                    {hasPrevCol ? 'Item / Service' : 'Detail'}
                                  </th>
                                  {hasPrevCol && <th className="px-3 py-2 text-center">Old Rate</th>}
                                  <th className="px-3 py-2 text-right">
                                    {hasPrevCol ? 'New Rate' : 'Information'}
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {validRows.map((row, idx) => (
                                  <tr
                                    key={row.uid}
                                    className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}
                                  >
                                    <td className="px-3 py-2 font-semibold text-slate-800">
                                      {row.label}
                                    </td>
                                    {hasPrevCol && (
                                      <td className="px-3 py-2 text-center text-slate-500">
                                        {row.previousValue || '—'}
                                      </td>
                                    )}
                                    <td className={`px-3 py-2 text-right font-bold ${st.valueAccent}`}>
                                      {row.newValue}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Footer Bar */}
                  <div className={`border-t-2 px-5 py-3.5 text-center ${st.footerBg} ${st.innerBorder}`}>
                    <p className="text-xs font-semibold italic text-slate-900">
                      {footerNote || 'Thank you for your continued trust and cooperation.'}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-600">
                      {shopAddress}
                      {shopPhone.trim() ? `  •  Ph: ${shopPhone.trim()}` : ''}
                    </p>
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-900">
                      {shopName}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
