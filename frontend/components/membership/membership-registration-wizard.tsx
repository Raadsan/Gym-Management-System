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
  MembershipPlan,
  MembershipPlanPrice,
  PaymentMethod,
  Shift,
  TrainingType,
} from "@/api/types";
import { BranchSelect } from "@/components/branches/branch-select";
import { GymFormDialog } from "@/components/gym/gym-form-dialog";
import { FingerprintEnrollPanel } from "@/components/biometric/fingerprint-enroll-panel";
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
  genderOptions,
  paymentMethodOptions,
} from "@/lib/form-options";
import { formatTime12h } from "@/lib/gym-setup/format";

function shiftOptionLabel(s: Shift) {
  const gender = s.gender === "MALE" ? "Male" : "Female";
  return `${s.name} (${gender}) · ${formatTime12h(s.startTime)} – ${formatTime12h(s.endTime)}`;
}

const STEPS = [
  "Member",
  "Membership",
  "Pricing",
  "Discount",
  "Payment",
  "Confirm",
] as const;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /** When set, wizard edits this membership (same UI as new). */
  editMembershipId?: string | null;
};

export function MembershipRegistrationWizard({
  open,
  onOpenChange,
  onSuccess,
  editMembershipId = null,
}: Props) {
  const isEdit = Boolean(editMembershipId);
  const [step, setStep] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [loadingRefs, setLoadingRefs] = React.useState(true);

  const [plans, setPlans] = React.useState<MembershipPlan[]>([]);
  const [trainingTypes, setTrainingTypes] = React.useState<TrainingType[]>([]);
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [planPrices, setPlanPrices] = React.useState<MembershipPlanPrice[]>([]);

  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [gender, setGender] = React.useState<Gender | "">("");
  const [branchId, setBranchId] = React.useState("");

  const [planId, setPlanId] = React.useState("");
  const [trainingTypeId, setTrainingTypeId] = React.useState("");
  const [shiftId, setShiftId] = React.useState("");
  const [durationMonths, setDurationMonths] = React.useState("1");
  const [startDate, setStartDate] = React.useState("");

  const [discountType, setDiscountType] = React.useState<DiscountType | "">("");
  const [discountValue, setDiscountValue] = React.useState("");
  const [discountReason, setDiscountReason] = React.useState("");

  const [amountPaid, setAmountPaid] = React.useState("");
  const [registeredMember, setRegisteredMember] = React.useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);
  const [fingerprintDone, setFingerprintDone] = React.useState(false);
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod | "">("");
  const [referenceNumber, setReferenceNumber] = React.useState("");
  const [paymentNotes, setPaymentNotes] = React.useState("");
  const [existingPaid, setExistingPaid] = React.useState(0);
  const [loadingEdit, setLoadingEdit] = React.useState(false);

  function resetWizardForm() {
    setStep(0);
    setSaving(false);
    setFullName("");
    setPhone("");
    setGender("");
    setBranchId("");
    setPlanId("");
    setTrainingTypeId("");
    setShiftId("");
    setDurationMonths("1");
    setStartDate("");
    setDiscountType("");
    setDiscountValue("");
    setDiscountReason("");
    setAmountPaid("");
    setPaymentMethod("");
    setReferenceNumber("");
    setPaymentNotes("");
    setExistingPaid(0);
    setRegisteredMember(null);
    setFingerprintDone(false);
  }

  React.useEffect(() => {
    if (!open) {
      resetWizardForm();
      return;
    }
    resetWizardForm();
    if (!isEdit) {
      setStartDate(new Date().toISOString().slice(0, 10));
    }
    let cancelled = false;
    (async () => {
      setLoadingRefs(true);
      setLoadingEdit(isEdit);
      try {
        const [p, t, s, prices, existing] = await Promise.all([
          membershipPlanApi.list(),
          trainingTypeApi.list({ status: "ACTIVE" }),
          shiftApi.list({ status: "ACTIVE" }),
          membershipPlanPriceApi.list(),
          isEdit && editMembershipId
            ? membershipApi.getById(editMembershipId)
            : Promise.resolve(null),
        ]);
        if (!cancelled) {
          setPlans(p.filter((x) => x.status === "ACTIVE"));
          setTrainingTypes(t.filter((x) => x.status === "ACTIVE"));
          setShifts(s.filter((x) => x.status === "ACTIVE"));
          setPlanPrices(prices);
          if (existing) {
            setFullName(existing.fullName ?? existing.member?.fullName ?? "");
            setPhone(existing.phone ?? existing.member?.phone ?? "");
            setGender((existing.gender ?? existing.member?.gender ?? "") as Gender);
            setBranchId(
              existing.branchId ??
                existing.member?.branchId ??
                existing.member?.branch?.id ??
                ""
            );
            setPlanId(existing.planId);
            setTrainingTypeId(existing.trainingTypeId);
            setShiftId(existing.shiftId);
            setDurationMonths(String(existing.durationMonths));
            setStartDate(existing.startDate.slice(0, 10));
            setDiscountType((existing.discountType as DiscountType) ?? "");
            setDiscountValue(existing.discountValue ? String(existing.discountValue) : "");
            setDiscountReason(existing.discountReason ?? "");
            setExistingPaid(existing.paidAmount ?? 0);
          }
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to load options");
      } finally {
        if (!cancelled) {
          setLoadingRefs(false);
          setLoadingEdit(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, editMembershipId]);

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
  const totalPaidAfter = existingPaid + paid;
  const payStatus = paymentStatusLabel(pricing.totalAmount, totalPaidAfter);
  const balance = Math.max(0, pricing.totalAmount - totalPaidAfter);

  function validateStepAt(stepIndex: number): boolean {
    if (stepIndex === 0) {
      if (!fullName.trim() || !phone.trim() || !gender || !branchId) {
        toast.error("Full name, phone, gender, and branch are required");
        return false;
      }
    }
    if (stepIndex === 1) {
      if (!planId || !trainingTypeId || !shiftId || !durationMonths) {
        toast.error("Complete membership selections");
        return false;
      }
      if (monthlyFromPrice <= 0) {
        toast.error("No price found for this plan and training type");
        return false;
      }
    }
    if (stepIndex === 3 && discountType && discountValue) {
      const v = Number(discountValue);
      if (discountType === "PERCENTAGE" && (v < 0 || v > 100)) {
        toast.error("Percentage must be 0–100");
        return false;
      }
      if (discountType === "FIXED" && v > pricing.subtotal) {
        toast.error("Discount cannot exceed subtotal");
        return false;
      }
    }
    if (stepIndex === 4) {
      if (paid < 0) {
        toast.error("Invalid payment amount");
        return false;
      }
      if (totalPaidAfter > pricing.totalAmount) {
        toast.error(
          isEdit
            ? "Existing plus new payment cannot exceed total due"
            : "Payment cannot exceed amount due"
        );
        return false;
      }
      if (paid > 0 && !paymentMethod) {
        toast.error("Select a payment method");
        return false;
      }
    }
    return true;
  }

  function goToStep(target: number) {
    if (target === step || target < 0 || target >= STEPS.length) return;
    if (target < step) {
      setStep(target);
      return;
    }
    for (let s = step; s < target; s++) {
      if (!validateStepAt(s)) return;
    }
    setStep(target);
  }

  async function confirm() {
    if (!gender) return;
    setSaving(true);
    try {
      const body = {
        member: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          gender,
          branchId,
        },
        membership: {
          planId,
          trainingTypeId,
          shiftId,
          durationMonths: Number(durationMonths),
          startDate: new Date(startDate).toISOString(),
          discountType: discountType || undefined,
          discountValue: discountValue ? Number(discountValue) : undefined,
          discountReason: discountReason || undefined,
        },
        payment:
          paid > 0
            ? {
                amountPaid: paid,
                paymentMethod: paymentMethod as PaymentMethod,
                referenceNumber: referenceNumber || undefined,
                notes: paymentNotes || undefined,
              }
            : { amountPaid: 0 },
      };

      if (isEdit && editMembershipId) {
        await membershipApi.updateFull(editMembershipId, body);
        toast.success("Membership updated");
      } else {
        const created = await membershipApi.register(body);
        toast.success("Membership registered");
        if (created.paymentStatus === "PAID" && created.status === "ACTIVE") {
          const named = created as typeof created & { fullName?: string; memberCode?: string };
          setRegisteredMember({
            id: created.memberId,
            name: named.fullName ?? created.member?.fullName ?? fullName.trim(),
            code: named.memberCode ?? created.member?.memberCode ?? "",
          });
          onSuccess();
          return;
        }
      }
      onOpenChange(false);
      onSuccess();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : isEdit ? "Update failed" : "Registration failed");
    } finally {
      setSaving(false);
    }
  }

  const planName = plans.find((p) => p.id === planId)?.name;
  const trainingName = trainingTypes.find((t) => t.id === trainingTypeId)?.name;
  const shiftName = shifts.find((s) => s.id === shiftId)?.name;

  if (registeredMember) {
    const finishEnrollmentStep = (nextOpen: boolean) => {
      onOpenChange(nextOpen);
      // Membership row was added at register time (often Biometric=Disabled).
      // Reload when the enroll step closes so Enrolled appears without a manual Refresh.
      if (!nextOpen) onSuccess();
    };

    return (
      <GymFormDialog
        open={open}
        onOpenChange={finishEnrollmentStep}
        size="xl"
        dismissOnOutsideClick={false}
        title="Fingerprint enrollment"
        description="Registration is saved. Place the member's thumb on the ZKTeco scanner."
        footer={
          <Button type="button" variant="outline" onClick={() => finishEnrollmentStep(false)}>
            {fingerprintDone ? "Done" : "Skip for now"}
          </Button>
        }
      >
        <FingerprintEnrollPanel
          memberId={registeredMember.id}
          memberName={registeredMember.name}
          memberCode={registeredMember.code}
          onStateChange={(state) => {
            if (state === "completed") {
              setFingerprintDone(true);
              onSuccess();
            }
          }}
        />
      </GymFormDialog>
    );
  }

  return (
    <GymFormDialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      dismissOnOutsideClick={false}
      title={isEdit ? "Edit membership" : "New Membership"}
      description={
        isEdit
          ? "Update member and this membership in one workflow."
          : "Register member and membership in one workflow."
      }
      footer={
        step < STEPS.length - 1 ? (
          <>
            {step > 0 ? (
              <Button type="button" variant="outline" onClick={() => goToStep(step - 1)}>
                Back
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            )}
            <Button type="button" onClick={() => goToStep(step + 1)}>
              Next
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => goToStep(step - 1)}>
              Back
            </Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={saving} onClick={() => void confirm()}>
              {saving ? "Saving…" : isEdit ? "Save changes" : "Confirm registration"}
            </Button>
          </>
        )
      }
    >
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Registration steps">
        {STEPS.map((label, i) => {
          const active = i === step;
          return (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={active}
              aria-current={active ? "step" : undefined}
              onClick={() => goToStep(i)}
              className={
                active
                  ? "rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                  : "cursor-pointer rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground"
              }
            >
              {i + 1}. {label}
            </button>
          );
        })}
      </div>

      {(loadingRefs || loadingEdit) && step < 2 ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : null}

      {step === 0 ? (
        <div className="grid gap-4">
          <Field label="Full name" required>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field label="Phone" required>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Gender" required>
            <Select
              value={gender}
              onValueChange={(v) => {
                setGender(v as Gender);
                setShiftId("");
              }}
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue placeholder="Select gender">
                  {(selected) =>
                    selected
                      ? (genderOptions.find((o) => o.value === selected)?.label ?? null)
                      : null
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {genderOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Branch" required>
            <BranchSelect value={branchId} onValueChange={setBranchId} />
          </Field>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="grid gap-4">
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
          <Field label="Shift" required>
            <Select value={shiftId} onValueChange={setShiftId} disabled={!gender}>
              <SelectTrigger className="h-10 w-full">
                <SelectValue
                  placeholder={
                    gender ? "Select shift" : "Select gender first"
                  }
                >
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
          <div className="grid gap-4 sm:grid-cols-2">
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
        </div>
      ) : null}

      {step === 2 ? (
        <PriceSummary
          monthly={pricing.monthly}
          duration={Number(durationMonths)}
          subtotal={pricing.subtotal}
          discount={pricing.discountAmount}
          total={pricing.totalAmount}
          expiry={expiryDate}
        />
      ) : null}

      {step === 3 ? (
        <div className="grid gap-4">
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
                      discountTypeOptions.find((o) => o.value === selected)?.label ??
                      null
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
          ) : null}
          <Field label="Reason">
            <textarea
              className="min-h-20 w-full rounded-lg border border-input px-3 py-2 text-sm"
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
            />
          </Field>
          <PriceSummary
            monthly={pricing.monthly}
            duration={Number(durationMonths)}
            subtotal={pricing.subtotal}
            discount={pricing.discountAmount}
            total={pricing.totalAmount}
            expiry={expiryDate}
          />
        </div>
      ) : null}

      {step === 4 ? (
        <div className="grid gap-4">
          <Field label="Amount due">
            <Input readOnly value={`$${pricing.totalAmount.toFixed(2)}`} />
          </Field>
          {isEdit ? (
            <Field label="Already recorded">
              <Input readOnly value={`$${existingPaid.toFixed(2)}`} />
            </Field>
          ) : null}
          <Field label={isEdit ? "Additional payment" : "Amount paid"}>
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
          <Field label="Reference">
            <Input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} />
          </Field>
          <p className="text-sm text-muted-foreground">
            Balance: ${balance.toFixed(2)} · {payStatus.replace("_", " ").toLowerCase()}
          </p>
        </div>
      ) : null}

      {step === 5 ? (
        <div className="grid gap-4 text-sm">
          <SummaryBlock title="Member">
            <p>{fullName}</p>
            <p>{phone}</p>
            <p className="capitalize">{gender?.toLowerCase()}</p>
            <p>Branch selected</p>
          </SummaryBlock>
          <SummaryBlock title="Membership">
            <p>
              {planName} · {trainingName} · {shiftName}
            </p>
            <p>
              {durationMonths} mo · {startDate} → {expiryDate}
            </p>
          </SummaryBlock>
          <SummaryBlock title="Pricing">
            <p>Monthly ${pricing.monthly.toFixed(2)}</p>
            <p>Subtotal ${pricing.subtotal.toFixed(2)}</p>
            <p>Discount ${pricing.discountAmount.toFixed(2)}</p>
            <p className="font-semibold">Total ${pricing.totalAmount.toFixed(2)}</p>
          </SummaryBlock>
          <SummaryBlock title="Payment">
            {isEdit ? <p>Already paid ${existingPaid.toFixed(2)}</p> : null}
            <p>{isEdit ? "Additional" : "Paid"} ${paid.toFixed(2)}</p>
            <p>Balance ${balance.toFixed(2)}</p>
            <p>{paymentMethod || "—"}</p>
          </SummaryBlock>
        </div>
      ) : null}
    </GymFormDialog>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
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

function PriceSummary({
  monthly,
  duration,
  subtotal,
  discount,
  total,
  expiry,
}: {
  monthly: number;
  duration: number;
  subtotal: number;
  discount: number;
  total: number;
  expiry: string;
}) {
  return (
    <div className="rounded-xl border bg-muted/40 p-4 text-sm">
      <p>Monthly price: ${monthly.toFixed(2)}</p>
      <p>Duration: {duration} month(s)</p>
      <p>Subtotal: ${subtotal.toFixed(2)}</p>
      <p>Discount: ${discount.toFixed(2)}</p>
      <p className="font-semibold">Final total: ${total.toFixed(2)}</p>
      <p className="text-muted-foreground">Expiry: {expiry}</p>
    </div>
  );
}

function SummaryBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{title}</p>
      <div className="mt-1 space-y-0.5">{children}</div>
    </div>
  );
}