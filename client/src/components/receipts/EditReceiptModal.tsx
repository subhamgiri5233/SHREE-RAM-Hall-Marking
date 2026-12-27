import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateReceipt,
  derivePaymentStatus,
  formatINR,
  PERMISSIONS,
  type PaperWidth,
  type ReceiptDTO,
  type ServiceDTO,
} from '@shree-ram/shared';
import { useAuth } from '@/app/AuthContext';
import { api } from '@/lib/api';
import {
  getApiErrorMessage,
  invalidateBusinessQueries,
  paiseToRupeesInput,
  rupeesInputToPaise,
  triggerBlobDownload,
} from '@/lib/utils';
import { Button, Input, Label, Modal, Select, StatusBadge } from '@/components/ui';

interface DraftLine {
  uid: string;
  categoryId: string;
  serviceId: string;
  quantity: string;
  weightGrams: string;
  overridePriceRupees: string;
  priceOverrideReason: string;
}

interface PaymentLine {
  uid: string;
  paymentMethod: string;
  amountRupees: string;
  transactionReference: string;
}

interface EditReceiptModalProps {
  receipt: ReceiptDTO | null;
  paperWidth: PaperWidth;
  onClose: () => void;
  onSaved?: (updated: ReceiptDTO, action?: 'print' | 'pdf') => void;
}

export function EditReceiptModal({
  receipt,
  paperWidth,
  onClose,
  onSaved,
}: EditReceiptModalProps) {
  const { settings, user, can, isOwner } = useAuth();
  const queryClient = useQueryClient();

  const canOverride =
    isOwner ||
    can(PERMISSIONS.RECEIPTS_PRICE_OVERRIDE) ||
    Boolean(settings?.allowEmployeePriceOverrides);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [payments, setPayments] = useState<PaymentLine[]>([]);
  const [submittingAction, setSubmittingAction] = useState<'save' | 'print' | 'pdf' | null>(null);
  const isSubmitting = submittingAction !== null;

  const { data: services = [] } = useQuery({
    queryKey: ['services-active'],
    queryFn: async () => (await api.get('/services?status=active')).data.data as ServiceDTO[],
    enabled: Boolean(receipt),
  });

  // Hydrate fields whenever a receipt is opened in the modal
  useEffect(() => {
    if (!receipt) return;
    setCustomerName(receipt.customerSnapshot.name);
    setCustomerPhone(receipt.customerSnapshot.phone);
    setCustomerAddress(receipt.customerSnapshot.address);
    setDueDate(receipt.dueDate ? receipt.dueDate.slice(0, 10) : '');
    setPayments([]);
    setLines(
      receipt.items.map((item) => ({
        uid: crypto.randomUUID(),
        categoryId: item.categoryId,
        serviceId: item.serviceId,
        quantity: item.quantity,
        weightGrams: item.weightGrams || '',
        overridePriceRupees: item.priceOverridden ? paiseToRupeesInput(item.unitPriceInPaise) : '',
        priceOverrideReason: item.priceOverridden ? item.priceOverrideReason || '' : '',
      })),
    );
  }, [receipt]);

  const serviceById = useMemo(
    () => new Map(services.map((s) => [s.id, s])),
    [services],
  );

  const previewCalc = useMemo(() => {
    const validLines = lines
      .map((l) => {
        const svc = serviceById.get(l.serviceId);
        if (!svc) return null;
        const unitPrice =
          canOverride && l.overridePriceRupees.trim() !== ''
            ? rupeesInputToPaise(l.overridePriceRupees)
            : svc.priceInPaise;
        const taxBps = svc.taxConfiguration?.enabled
          ? svc.taxConfiguration.rateBps
          : settings?.taxConfiguration?.enabled
            ? settings.taxConfiguration.rateBps
            : 0;
        return {
          svc,
          line: l,
          unitPrice,
          calcInput: {
            unitPriceInPaise: unitPrice,
            quantity: l.quantity || '1',
            taxRateBps: taxBps,
          },
        };
      })
      .filter(Boolean) as Array<{
      svc: ServiceDTO;
      line: DraftLine;
      unitPrice: number;
      calcInput: { unitPriceInPaise: number; quantity: string; taxRateBps: number };
    }>;

    if (validLines.length === 0) return { validLines: [], result: null, error: null };

    try {
      const result = calculateReceipt({
        lines: validLines.map((v) => v.calcInput),
      });
      return { validLines, result, error: null };
    } catch (err) {
      return {
        validLines,
        result: null,
        error: err instanceof Error ? err.message : 'Invalid calculation',
      };
    }
  }, [lines, serviceById, settings, canOverride]);

  const alreadyPaidPaise = receipt?.paidAmountInPaise ?? 0;
  const grandTotalPaise = previewCalc.result?.grandTotalInPaise ?? 0;
  const remainingBeforeNewPaymentsPaise = Math.max(0, grandTotalPaise - alreadyPaidPaise);
  const newPaymentTotalPaise = payments.reduce((sum, p) => sum + rupeesInputToPaise(p.amountRupees), 0);
  const totalPaidPaise = alreadyPaidPaise + newPaymentTotalPaise;
  const overpaymentPaise = Math.max(0, totalPaidPaise - grandTotalPaise);
  const isOverpaid = overpaymentPaise > 0;
  const currentDuePaise = Math.max(0, grandTotalPaise - totalPaidPaise);
  const paymentStatus = derivePaymentStatus(
    grandTotalPaise,
    Math.min(totalPaidPaise, grandTotalPaise),
  );

  const addRow = () => {
    setLines((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        categoryId: prev[prev.length - 1]?.categoryId || '',
        serviceId: '',
        quantity: '1',
        weightGrams: '',
        overridePriceRupees: '',
        priceOverrideReason: '',
      },
    ]);
  };

  const handleSave = async (afterAction?: 'print' | 'pdf') => {
    if (!receipt) return;
    if (!customerName.trim()) {
      toast.error('Please enter the customer name.');
      return;
    }
    if (previewCalc.validLines.length === 0) {
      toast.error('Add at least one valid service item.');
      return;
    }
    if (previewCalc.error) {
      toast.error(previewCalc.error);
      return;
    }
    if (grandTotalPaise < alreadyPaidPaise) {
      toast.error(
        `New total (${formatINR(grandTotalPaise)}) cannot be less than already paid amount (${formatINR(alreadyPaidPaise)}).`,
      );
      return;
    }
    if (totalPaidPaise > grandTotalPaise) {
      toast.error('Total payment amount cannot exceed the updated receipt grand total.');
      return;
    }

    setSubmittingAction(afterAction ?? 'save');
    try {
      const payload = {
        customerId: null,
        walkInCustomer: {
          name: customerName.trim(),
          phone: customerPhone.trim(),
          address: customerAddress.trim(),
        },
        items: previewCalc.validLines.map((v) => ({
          serviceId: v.svc.id,
          quantity: v.line.quantity,
          ...(v.line.weightGrams.trim() ? { weightGrams: v.line.weightGrams.trim() } : {}),
          ...(canOverride && v.line.overridePriceRupees.trim() !== ''
            ? {
                overridePriceInPaise: rupeesInputToPaise(v.line.overridePriceRupees),
                priceOverrideReason: v.line.priceOverrideReason.trim(),
              }
            : {}),
        })),
        overallDiscount: null,
        payments:
          receipt.receiptStatus === 'FINALIZED'
            ? payments
                .filter((p) => rupeesInputToPaise(p.amountRupees) > 0)
                .map((p) => ({
                  paymentMethod: p.paymentMethod,
                  amountInPaise: rupeesInputToPaise(p.amountRupees),
                  transactionReference: p.transactionReference.trim(),
                }))
            : [],
        customerReference: '',
        notes: '',
        dueDate: dueDate || null,
        saveAsDraft: false,
      };

      const res = await api.patch(`/receipts/${receipt.id}`, payload);
      const updated = res.data.data as ReceiptDTO;
      invalidateBusinessQueries(queryClient);
      toast.success(`Receipt ${updated.receiptNumber || 'DRAFT'} updated!`);

      if (afterAction === 'pdf') {
        const pdfRes = await api.get(
          `/receipts/${updated.id}/pdf?paperWidth=${paperWidth}`,
          { responseType: 'blob' },
        );
        triggerBlobDownload(pdfRes.data, `${updated.receiptNumber || 'receipt'}.pdf`);
      }

      onClose();
      onSaved?.(updated, afterAction);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <Modal
      open={Boolean(receipt)}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={`Edit Receipt ${receipt?.receiptNumber || 'DRAFT'}`}
      description="Receipt number and billing date stay preserved. Totals, customer links, and ledger update automatically."
      maxWidth="max-w-4xl"
    >
      {receipt && (
        <div className="space-y-4">
          {/* Customer Information */}
          <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              1. Customer Information
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label>Customer Name *</Label>
                <Input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter customer name"
                />
              </div>
              <div>
                <Label>Mobile Number</Label>
                <Input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Enter mobile number"
                />
              </div>
              <div>
                <Label>Address</Label>
                <Input
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Enter address"
                />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Due Date (optional)</Label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div>
                <Label>Salesperson</Label>
                <Input value={receipt.salespersonSnapshot?.name || user?.name || ''} disabled />
              </div>
            </div>
          </div>

          {/* Items */}
          <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                2. Items
              </h3>
              <Button size="sm" variant="secondary" type="button" onClick={addRow}>
                <Plus className="h-3.5 w-3.5" /> Add Row
              </Button>
            </div>

            {/* Mobile Card Layout */}
            <div className="space-y-3 md:hidden">
              {lines.map((line, idx) => {
                const svc = serviceById.get(line.serviceId);
                const calcIdx = previewCalc.validLines.findIndex((v) => v.line.uid === line.uid);
                const lineTotal =
                  calcIdx >= 0 ? previewCalc.result?.lines[calcIdx]?.lineTotalInPaise ?? 0 : 0;

                return (
                  <div
                    key={line.uid}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-900/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Item #{idx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#0F172A] tabular-nums dark:text-[#C6A75E]">
                          {formatINR(lineTotal)}
                        </span>
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((l) => l.uid !== line.uid))}
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <Label>Item</Label>
                      <Select
                        value={line.serviceId}
                        onChange={(e) => {
                          const nextSvc = serviceById.get(e.target.value);
                          setLines((prev) =>
                            prev.map((l) =>
                              l.uid === line.uid
                                ? {
                                    ...l,
                                    serviceId: e.target.value,
                                    categoryId: nextSvc?.categoryId ?? l.categoryId,
                                    overridePriceRupees: '',
                                    priceOverrideReason: '',
                                  }
                                : l,
                            ),
                          );
                        }}
                      >
                        <option value="">Select item...</option>
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name} ({formatINR(s.priceInPaise)})
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label>Price (₹)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!canOverride || !svc}
                          value={
                            line.overridePriceRupees !== ''
                              ? line.overridePriceRupees
                              : svc
                                ? paiseToRupeesInput(svc.priceInPaise)
                                : ''
                          }
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.uid === line.uid
                                  ? { ...l, overridePriceRupees: e.target.value }
                                  : l,
                              ),
                            )
                          }
                          className="text-right tabular-nums"
                        />
                      </div>
                      <div>
                        <Label>Qty</Label>
                        <Input
                          type="number"
                          min="0.001"
                          step={svc?.allowDecimalQuantity ? '0.001' : '1'}
                          value={line.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.uid === line.uid ? { ...l, quantity: e.target.value } : l,
                              ),
                            )
                          }
                          className="text-right tabular-nums"
                        />
                      </div>
                      <div>
                        <Label>Weight (g)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.001"
                          placeholder="Opt."
                          value={line.weightGrams}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.uid === line.uid ? { ...l, weightGrams: e.target.value } : l,
                              ),
                            )
                          }
                          className="text-right tabular-nums"
                        />
                      </div>
                    </div>

                    {svc && canOverride && line.overridePriceRupees.trim() !== '' && (
                      <Input
                        placeholder="Reason for price override (required)"
                        value={line.priceOverrideReason}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.uid === line.uid
                                ? { ...l, priceOverrideReason: e.target.value }
                                : l,
                            ),
                          )
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table Layout */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Item</th>
                    <th className="w-28 py-2 pr-2">Price (₹)</th>
                    <th className="w-24 py-2 pr-2">Qty</th>
                    <th className="w-28 py-2 pr-2">Weight (g)</th>
                    <th className="py-2 pr-2 text-right">Line Total</th>
                    <th className="w-8 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line, idx) => {
                    const svc = serviceById.get(line.serviceId);
                    const calcIdx = previewCalc.validLines.findIndex((v) => v.line.uid === line.uid);
                    const lineTotal =
                      calcIdx >= 0 ? previewCalc.result?.lines[calcIdx]?.lineTotalInPaise ?? 0 : 0;

                    return (
                      <tr key={line.uid} className="align-top">
                        <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
                        <td className="py-2 pr-2">
                          <Select
                            value={line.serviceId}
                            onChange={(e) => {
                              const nextSvc = serviceById.get(e.target.value);
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid
                                    ? {
                                        ...l,
                                        serviceId: e.target.value,
                                        categoryId: nextSvc?.categoryId ?? l.categoryId,
                                        overridePriceRupees: '',
                                        priceOverrideReason: '',
                                      }
                                    : l,
                                ),
                              );
                            }}
                          >
                            <option value="">Select item...</option>
                            {services.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.code} — {s.name} ({formatINR(s.priceInPaise)})
                              </option>
                            ))}
                          </Select>
                          {svc && canOverride && line.overridePriceRupees.trim() !== '' && (
                            <Input
                              className="mt-1 h-7 text-[11px]"
                              placeholder="Reason for price override (required)"
                              value={line.priceOverrideReason}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.uid === line.uid
                                      ? { ...l, priceOverrideReason: e.target.value }
                                      : l,
                                  ),
                                )
                              }
                            />
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canOverride || !svc}
                            value={
                              line.overridePriceRupees !== ''
                                ? line.overridePriceRupees
                                : svc
                                  ? paiseToRupeesInput(svc.priceInPaise)
                                  : ''
                            }
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid
                                    ? { ...l, overridePriceRupees: e.target.value }
                                    : l,
                                ),
                              )
                            }
                            className="text-right tabular-nums"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            min="0.001"
                            step={svc?.allowDecimalQuantity ? '0.001' : '1'}
                            value={line.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, quantity: e.target.value } : l,
                                ),
                              )
                            }
                            className="text-right tabular-nums"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <Input
                            type="number"
                            min="0"
                            step="0.001"
                            placeholder="Optional"
                            value={line.weightGrams}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.uid === line.uid ? { ...l, weightGrams: e.target.value } : l,
                                ),
                              )
                            }
                            className="text-right tabular-nums"
                          />
                        </td>
                        <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="py-2">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((l) => l.uid !== line.uid))}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="Remove row"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {previewCalc.error && (
              <p className="mt-2 text-xs font-medium text-red-600">{previewCalc.error}</p>
            )}
          </div>

          {/* Financial Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span>{formatINR(previewCalc.result?.subtotalInPaise ?? 0)}</span>
              </div>
              {(previewCalc.result?.taxInPaise ?? 0) > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Tax</span>
                  <span>{formatINR(previewCalc.result?.taxInPaise ?? 0)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-[#0F172A] dark:border-slate-700 dark:text-white">
                <span>Updated Grand Total</span>
                <span>{formatINR(grandTotalPaise)}</span>
              </div>

              {receipt.receiptStatus === 'FINALIZED' && (remainingBeforeNewPaymentsPaise > 0 || payments.length > 0) && (
                <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Payments Received Now
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPayments([
                            {
                              uid: crypto.randomUUID(),
                              paymentMethod: settings?.paymentMethods?.[0] || 'CASH',
                              amountRupees: paiseToRupeesInput(remainingBeforeNewPaymentsPaise),
                              transactionReference: '',
                            },
                          ])
                        }
                        className="text-[11px] font-medium text-[#16A34A] hover:underline"
                      >
                        Mark Full Paid
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPayments((p) => [
                            ...p,
                            {
                              uid: crypto.randomUUID(),
                              paymentMethod: settings?.paymentMethods?.[0] || 'CASH',
                              amountRupees: '',
                              transactionReference: '',
                            },
                          ])
                        }
                        className="text-[11px] font-medium text-[#8A6D29] hover:underline dark:text-[#F5D76E]"
                      >
                        + Split
                      </button>
                    </div>
                  </div>

                  {payments.map((p) => (
                    <div
                      key={p.uid}
                      className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="flex gap-1.5">
                        <Select
                          value={p.paymentMethod}
                          onChange={(e) =>
                            setPayments((prev) =>
                              prev.map((x) =>
                                x.uid === p.uid ? { ...x, paymentMethod: e.target.value } : x,
                              ),
                            )
                          }
                          className="h-8 text-xs"
                        >
                          {(settings?.paymentMethods ?? ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).map(
                            (m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ),
                          )}
                        </Select>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Amount"
                          value={p.amountRupees}
                          onChange={(e) =>
                            setPayments((prev) =>
                              prev.map((x) =>
                                x.uid === p.uid ? { ...x, amountRupees: e.target.value } : x,
                              ),
                            )
                          }
                          className="h-8 w-28 text-right text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setPayments((prev) => prev.filter((x) => x.uid !== p.uid))}
                          className="px-1 text-slate-400 hover:text-red-600"
                          aria-label="Remove payment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <Input
                        placeholder="Transaction reference (UPI / Card / Bank ref)"
                        value={p.transactionReference}
                        onChange={(e) =>
                          setPayments((prev) =>
                            prev.map((x) =>
                              x.uid === p.uid ? { ...x, transactionReference: e.target.value } : x,
                            ),
                          )
                        }
                        className="h-7 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between font-medium text-[#16A34A]">
                <span>Already Paid</span>
                <span>{formatINR(alreadyPaidPaise)}</span>
              </div>
              {newPaymentTotalPaise > 0 && (
                <div className="flex justify-between font-medium text-[#16A34A]">
                  <span>New Payment Now</span>
                  <span>+{formatINR(newPaymentTotalPaise)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-[#D97706]">
                <span>Updated Receipt Due</span>
                <span>{formatINR(currentDuePaise)}</span>
              </div>
              {isOverpaid && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-[11px] font-medium text-red-700 dark:text-red-300">
                  Payment exceeds grand total by{' '}
                  <strong className="tabular-nums">{formatINR(overpaymentPaise)}</strong>. Max
                  additional payment allowed:{' '}
                  <strong className="tabular-nums">
                    {formatINR(remainingBeforeNewPaymentsPaise)}
                  </strong>
                  .
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-500">Payment Status</span>
                {isOverpaid ? (
                  <span className="whitespace-nowrap rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
                    OVERPAID
                  </span>
                ) : (
                  <StatusBadge status={paymentStatus} />
                )}
              </div>
            </div>

            {alreadyPaidPaise > 0 && (
              <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                Previously recorded payments stay untouched. Any payments entered above are added as
                new transactions when you save.
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={isOverpaid || isSubmitting}
              isLoading={submittingAction === 'pdf'}
              onClick={() => void handleSave('pdf')}
            >
              <Download className="h-4 w-4" /> Update &amp; PDF
            </Button>
            <Button
              type="button"
              variant="gold"
              disabled={isOverpaid || isSubmitting}
              isLoading={submittingAction === 'save'}
              onClick={() => void handleSave()}
            >
              <Save className="h-4 w-4" /> Save Changes
            </Button>
            <Button
              type="button"
              disabled={isOverpaid || isSubmitting}
              isLoading={submittingAction === 'print'}
              onClick={() => void handleSave('print')}
            >
              <Printer className="h-4 w-4" /> Update &amp; Print
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
