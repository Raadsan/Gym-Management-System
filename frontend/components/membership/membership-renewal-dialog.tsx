"use client";

import * as React from "react";
import { toast } from "sonner";

import {
  membershipApi,
  membershipPlanApi,
  membershipPlanPriceApi,
  shiftApi,
  trainingTypeApi,
} from "@/api";
import type {
  DiscountType,
  Gender,
  Membership,
  MembershipPlan,
  MembershipPlanPrice,
  PaymentMethod,
  Shift,
  TrainingType,
} from "@/api/types";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  addMonthsIso,
  calcPricing,
  paymentStatusLabel,
} from "@/lib/membership/calculations";
import {
  discountTypeOptions,
  paymentMethodOptions,
} from "@/lib/form-options";
import { formatTime12h } from "@/lib/gym-setup/format";

function shiftOptionLabel(s: Shift) {
  const gender = s.gender === "MALE" ? "Male" : "Female";
  return `${s.name} (${gender}) · ${formatTime12h(s.startTime)} – ${formatTime12h(s.endTime)}`;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: Membership | null;
  onSuccess: (renewed: Membership) => void;
};

export function MembershipRenewalDialog({
  open,
  onOpenChange,
  source,
  onSuccess,
}: Props) {
  const [saving, setSaving] = React.useState(false);
  const [loadingRefs, setLoadingRefs] = React.useState(true);
  const [plans, setPlans] = React.useState<MembershipPlan[]>([]);
  const [trainingTypes, setTrainingTypes] = React.useState<TrainingType[]>([]);
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [planPrices, setPlanPrices] = React.useState<MembershipPlanPrice[]>([]);

  const [planId, setPlanId] = React.useState("");
  const [trainingTypeId, setTrainingTypeId] = React.useState("");
  const [shiftId, setShiftId] = React.useState("");
  const [durationMonths, setDurationMonths] = React.useState("1");
  const [startDate, setStartDate] = React.useState("");
  const [discountType, setDiscountType] = React.useState<DiscountType | "">("");
  const [discountValue, setDiscountValue] = React.useState("");
  const [discountReason, setDiscountReason] = React.useState("");
  const [amountPaid, setAmountPaid] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod | "">("");
  const [paymentDate, setPaymentDate] = React.useState("");
  const [referenceNumber, setReferenceNumber] = React.useState("");
  const [paymentNotes, setPaymentNotes] = React.useState("");

  const gender = (source?.gender ?? source?.member?.gender) as Gender | undefined;

  React.useEffect(() => {
    if (!open || !source) return;

    setPlanId(source.planId);
    setTrainingTypeId(source.trainingTypeId);
    setShiftId(source.shiftId);
    setDurationMonths(String(source.durationMonths || 1));
    setStartDate(new Date().toISOString().slice(0, 10));
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setDiscountType("");
    setDiscountValue("");
    setDiscountReason("");
    setAmountPaid("");
    setPaymentMethod("");
    setReferenceNumber("");
    setPaymentNotes("");

    let cancelled = false;
    (async () => {
      setLoadingRefs(true);
      try {
        const [p, t, s, prices] = await Promise.all([
          membershipPlanApi.list(),
          trainingTypeApi.list({ status: "ACTIVE" }),
          shiftApi.list({ status: "ACTIVE" }),
          membershipPlanPriceApi.list(),
        ]);
        if (!cancelled) {
          setPlans(p.filter((x) => x.status === "ACTIVE"));
          setTrainingTypes(t.filter((x) => x.status === "ACTIVE"));
          setShifts(s.filter((x) => x.status === "ACTIVE"));
          setPlanPrices(prices);
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to load options");
      } finally {
        if (!cancelled) setLoadingRefs(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, source]);

  const monthlyFromPrice = React.useMemo(() => {
    const row = planPrices.find(
      (p) => p.planId === planId && p.trainingTypeId === trainingTypeId
    );
    return row ? Number(row.monthlyPrice) : 0;
  }, [planId, trainingTypeId, planPrices]);

  const pricing = React.useMemo(
    () =>
      calcPricing({
        monthlyPrice: monthlyFromPrice,
        durationMonths: Number(durationMonths) || 1,
        discountType: discountType || undefined,
        discountValue: discountValue ? Number(discountValue) : undefined,
      }),
    [monthlyFromPrice, durationMonths, discountType, discountValue]
  );

  const filteredShifts = React.useMemo(
    () => (gender ? shifts.filter((s) => s.gender === gender) : []),
    [shifts, gender]
  );

  const expiryDate = startDate
    ? addMonthsIso(startDate, Number(durationMonths) || 1)
    : "—";

  const paid = Number(amountPaid) || 0;
  const balance = Math.max(0, pricing.totalAmount - paid);
  const payStatus = paymentStatusLabel(pricing.totalAmount, paid);

  async function confirm() {
    if (!source) return;
    if (!planId || !trainingTypeId || !shiftId || !startDate) {
      toast.error("Complete membership fields");
      return;
    }
    if (monthlyFromPrice <= 0) {
      toast.error("No price for this plan and training type");
      return;
    }
    if (paid < 0 || paid > pricing.totalAmount) {
      toast.error("Invalid payment amount");
      return;
    }
    if (paid > 0 && !paymentMethod) {
      toast.error("Select a payment method");
      return;
    }

    setSaving(true);
    try {
      const renewed = await membershipApi.renew(source.id, {
        planId,
        trainingTypeId,
        shiftId,
        durationMonths: Number(durationMonths),
        startDate: new Date(startDate).toISOString(),
        discountType: discountType || undefined,
        discountValue: discountValue ? Number(discountValue) : undefined,
        discountReason: discountReason || undefined,
        payment: {
          amountPaid: paid,
          paymentMethod: paid > 0 ? (paymentMethod as PaymentMethod) : undefined,
          paymentDate: paymentDate ? new Date(paymentDate).toISOString() : undefined,
          referenceNumber: referenceNumber || undefined,
          notes: paymentNotes || undefined,
        },
      });
      const restoreQueued = renewed.biometricRestore?.enqueued === true;
      const restoreJobCount = Number(renewed.biometricRestore?.jobCount || 0);
      // Biometric display stays Enrolled/Disabled only — restore is an operation status.
      toast.success(
        restoreQueued
          ? `Renewed — membership ACTIVE. Fingerprint restore queued (${restoreJobCount || 1}); biometric stays Disabled until verification completes.`
          : `Renewed — ${renewed.membershipNumber ?? "New membership"} · expires ${String(renewed.expiryDate).slice(0, 10)}`
      );
      onOpenChange(false);
      onSuccess(renewed);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Renewal failed");
    } finally {
      setSaving(false);
    }
  }

  const memberName = source?.fullName ?? source?.member?.fullName ?? "—";
  const memberCode = source?.memberCode ?? source?.member?.memberCode ?? "—";
  const memberPhone = source?.phone ?? source?.member?.phone ?? "—";

  return (
    <GymFormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      dismissOnOutsideClick={false}
      title="Renew membership"
      description="Same member — new membership period and payment."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={saving || loadingRefs} onClick={() => void confirm()}>
            {saving ? "Saving…" : "Confirm renewal"}
          </Button>
        </>
      }
    >
      {!source ? (
        <p className="text-sm text-muted-foreground">No membership selected.</p>
      ) : (
        <div className="grid gap-4">
          <section className="rounded-lg border bg-muted/30 p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Member</h3>
            <dl className="grid gap-2 sm:grid-cols-4 text-sm">
              <ReadOnly label="Code" value={memberCode} />
              <ReadOnly label="Name" value={memberName} />
              <ReadOnly label="Phone" value={memberPhone} />
              <ReadOnly label="Gender" value={gender || "—"} />
            </dl>
          </section>

          {loadingRefs ? (
            <p className="text-sm text-muted-foreground">Loading plans…</p>
          ) : (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Membership plan" required>
                  <Select value={planId} onValueChange={setPlanId}>
                    <SelectTrigger className="h-10 w-full">
                      <SelectValue placeholder="Select plan">
                        {(selected) =>
                          selected ? (plans.find((p) => p.id === selected)?.name ?? null) : null
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map((p) => (
                        <SelectItem key={p.id} value={p.id} label={p.name}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Training type" required>
                  <Select value={trainingTypeId} onValueChange={setTrainingTypeId}>
                    <SelectTrigger className="h-10 w-full">
                      <SelectValue placeholder="Select training">
                        {(selected) =>
                          selected
                            ? (trainingTypes.find((t) => t.id === selected)?.name ?? null)
                            : null
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {trainingTypes.map((t) => (
                        <SelectItem key={t.id} value={t.id} label={t.name}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label="Shift" required>
                <Select value={shiftId} onValueChange={setShiftId}>
                  <SelectTrigger className="h-10 w-full">
                    <SelectValue placeholder="Select shift">
                      {(selected) => {
                        if (!selected) return null;
                        const s = filteredShifts.find((x) => x.id === selected);
                        return s ? shiftOptionLabel(s) : null;
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {filteredShifts.map((s) => (
                      <SelectItem
                        key={s.id}
                        value={s.id}
                        label={shiftOptionLabel(s)}
                      >
                        {shiftOptionLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Duration (months)" required>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(e.target.value)}
                  />
                </Field>
                <Field label="Start date" required>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-2">
                <p>Monthly: ${pricing.monthly.toFixed(2)}</p>
                <p>Subtotal: ${pricing.subtotal.toFixed(2)}</p>
                <p>Discount: ${pricing.discountAmount.toFixed(2)}</p>
                <p className="font-semibold">Total: ${pricing.totalAmount.toFixed(2)}</p>
                <p className="text-muted-foreground sm:col-span-2">Expiry: {expiryDate}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Discount type">
                  <Select
                    value={discountType || "__none__"}
                    onValueChange={(v) =>
                      setDiscountType(v === "__none__" ? "" : (v as DiscountType))
                    }
                  >
                    <SelectTrigger className="h-10 w-full">
                      <SelectValue placeholder="None">
                        {(selected) => {
                          if (!selected || selected === "__none__") return "None";
                          return (
                            discountTypeOptions.find((o) => o.value === selected)?.label ?? null
                          );
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">None</SelectItem>
                      {discountTypeOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {discountType ? (
                  <Field label="Discount value">
                    <Input
                      type="number"
                      min={0}
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                    />
                  </Field>
                ) : (
                  <Field label="Discount reason">
                    <Input
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                    />
                  </Field>
                )}
              </div>
              {discountType ? (
                <Field label="Discount reason">
                  <Input
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                  />
                </Field>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Amount paid" required>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(e.target.value)}
                  />
                </Field>
                <Field label="Payment method">
                  <Select
                    value={paymentMethod}
                    onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
                  >
                    <SelectTrigger className="h-10 w-full">
                      <SelectValue placeholder="Select method">
                        {(selected) =>
                          selected
                            ? (paymentMethodOptions.find((o) => o.value === selected)?.label ??
                              null)
                            : null
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {paymentMethodOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Payment date">
                  <Input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                  />
                </Field>
                <Field label="Reference">
                  <Input
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Notes">
                <Input value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} />
              </Field>
              <p className="text-sm text-muted-foreground">
                Balance: ${balance.toFixed(2)} · {payStatus.replace("_", " ").toLowerCase()}
              </p>
            </div>
          )}
        </div>
      )}
    </GymFormDialog>
  );
}

function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <div className="grid gap-2">
      <Label>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}