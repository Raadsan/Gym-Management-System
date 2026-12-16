import {
  membershipPlanApi,
  membershipPlanPriceApi,
  membershipPriceHistoryApi,
  shiftApi,
  shiftDayApi,
  trainingTypeApi,
} from "@/api";
import {
  genderOptions,
  planDurationTypeOptions,
  recordStatusOptions,
  weekDayOptions,
} from "@/lib/form-options";
import type {
  MembershipPlanPrice,
  MembershipPriceHistory,
} from "@/api/types";
import type { ResourceConfig } from "./types";

async function asRecords<T extends object>(fn: () => Promise<T[]>) {
  return (await fn()) as unknown as Record<string, unknown>[];
}

export const trainingTypeResource: ResourceConfig = {
  id: "training-types",
  title: "Training Types",
  description: "Manage gym training categories.",
  canCreate: true,
  canEdit: true,
  canDelete: true,
  fields: [
    { key: "name", label: "Name", required: true, showInTable: true },
    { key: "slug", label: "Slug", showInTable: true },
    { key: "description", label: "Description", type: "textarea" },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: recordStatusOptions,
      showInTable: true,
    },
  ],
  list: () => asRecords(() => trainingTypeApi.list()),
  create: (body) => trainingTypeApi.create(body as never),
  update: (id, body) => trainingTypeApi.update(id, body as never),
  remove: (id) => trainingTypeApi.delete(id),
};

export const shiftResource: ResourceConfig = {
  id: "shifts",
  title: "Shifts",
  description: "Gym time slots by gender.",
  canCreate: true,
  canEdit: true,
  canDelete: true,
  fields: [
    { key: "name", label: "Name", required: true, showInTable: true },
    {
      key: "gender",
      label: "Gender",
      type: "select",
      options: genderOptions,
      required: true,
      showInTable: true,
    },
    {
      key: "startTime",
      label: "Start (HH:mm)",
      required: true,
      showInTable: true,
      placeholder: "06:00",
    },
    {
      key: "endTime",
      label: "End (HH:mm)",
      required: true,
      showInTable: true,
      placeholder: "09:00",
    },
    { key: "description", label: "Description", type: "textarea" },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: recordStatusOptions,
      showInTable: true,
    },
  ],
  list: () => asRecords(() => shiftApi.list()),
  create: (body) => shiftApi.create(body as never),
  update: (id, body) => shiftApi.update(id, body as never),
  remove: (id) => shiftApi.delete(id),
};

export const shiftDayResource: ResourceConfig = {
  id: "shift-days",
  title: "Shift Days",
  description: "Assign working days to a shift.",
  canCreate: true,
  canEdit: false,
  canDelete: true,
  fields: [
    { key: "shiftId", label: "Shift ID", required: true, showInTable: true },
    {
      key: "day",
      label: "Day",
      type: "select",
      options: weekDayOptions,
      required: true,
      showInTable: true,
    },
  ],
  list: () => asRecords(() => shiftDayApi.list()),
  create: (body) => shiftDayApi.create(body as never),
  remove: (id) => shiftDayApi.delete(id),
};

export const membershipPlanResource: ResourceConfig = {
  id: "membership-plans",
  title: "Membership Plans",
  canCreate: true,
  canEdit: true,
  canDelete: true,
  fields: [
    { key: "name", label: "Name", required: true, showInTable: true },
    { key: "description", label: "Description", type: "textarea" },
    {
      key: "durationType",
      label: "Duration",
      type: "select",
      options: planDurationTypeOptions,
      showInTable: true,
    },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: recordStatusOptions,
      showInTable: true,
    },
  ],
  list: () => asRecords(() => membershipPlanApi.list()),
  create: (body) => membershipPlanApi.create(body as never),
  update: (id, body) => membershipPlanApi.update(id, body as never),
  remove: (id) => membershipPlanApi.delete(id),
};

async function listPlanPriceRows() {
  const rows = await membershipPlanPriceApi.list();
  return rows.map((row: MembershipPlanPrice) => ({
    ...row,
    planName: row.plan?.name ?? row.planId,
    trainingTypeName: row.trainingType?.name ?? row.trainingTypeId,
  })) as Record<string, unknown>[];
}

async function listPriceHistoryRows() {
  const rows = await membershipPriceHistoryApi.list();
  return rows.map((row: MembershipPriceHistory & { planPrice?: MembershipPlanPrice }) => {
    const planName = row.planPrice?.plan?.name;
    const trainingTypeName = row.planPrice?.trainingType?.name;
    const priceLabel =
      planName && trainingTypeName
        ? `${planName} · ${trainingTypeName}`
        : row.planPriceId;
    return {
      ...row,
      priceLabel,
    };
  }) as Record<string, unknown>[];
}

export const membershipPlanPriceResource: ResourceConfig = {
  id: "membership-plan-prices",
  title: "Plan Prices",
  canCreate: true,
  canEdit: true,
  canDelete: true,
  fields: [
    {
      key: "planId",
      label: "Membership plan",
      type: "select",
      required: true,
      hideOnEdit: true,
      showInTable: false,
      loadOptions: async () => {
        const plans = await membershipPlanApi.list();
        return plans.map((p) => ({ label: p.name, value: p.id }));
      },
    },
    {
      key: "planName",
      label: "Plan",
      showInTable: true,
      readOnly: true,
      hideOnCreate: true,
    },
    {
      key: "trainingTypeId",
      label: "Training type",
      type: "select",
      required: true,
      hideOnEdit: true,
      showInTable: false,
      loadOptions: async () => {
        const types = await trainingTypeApi.list({ status: "ACTIVE" });
        return types.map((t) => ({ label: t.name, value: t.id }));
      },
    },
    {
      key: "trainingTypeName",
      label: "Training type",
      showInTable: true,
      readOnly: true,
      hideOnCreate: true,
    },
    {
      key: "monthlyPrice",
      label: "Monthly price",
      type: "number",
      inputPrefix: "$",
      required: true,
      showInTable: true,
      placeholder: "0.00",
    },
    {
      key: "reason",
      label: "Change reason",
      type: "textarea",
      section: "Audit",
      hideOnCreate: true,
      placeholder: "Why is this price changing?",
      hint: "Saved to Price History when you update the amount.",
    },
    {
      key: "changedBy",
      label: "Changed by",
      hideOnCreate: true,
      section: "Audit",
      placeholder: "Staff name or username",
    },
  ],
  list: () => listPlanPriceRows(),
  create: (body) => membershipPlanPriceApi.create(body as never),
  update: (id, body) => membershipPlanPriceApi.update(id, body as never),
  remove: (id) => membershipPlanPriceApi.delete(id),
};

export const membershipPriceHistoryResource: ResourceConfig = {
  id: "membership-price-history",
  title: "Price History",
  description: "Read-only audit of price changes.",
  canCreate: false,
  canEdit: false,
  canDelete: false,
  fields: [
    { key: "priceLabel", label: "Plan · Training", showInTable: true },
    { key: "oldPrice", label: "Old price", showInTable: true },
    { key: "newPrice", label: "New price", showInTable: true },
    { key: "reason", label: "Reason", showInTable: true },
    { key: "changedBy", label: "Changed by", showInTable: true },
    { key: "changedAt", label: "Changed at", showInTable: true },
  ],
  list: () => listPriceHistoryRows(),
};

export type ResourceId = keyof typeof resourceRegistry;

/** Client-only lookup — do not pass these configs from Server Components. */
export const resourceRegistry = {
  "training-types": trainingTypeResource,
  shifts: shiftResource,
  "shift-days": shiftDayResource,
  "membership-plans": membershipPlanResource,
  "membership-plan-prices": membershipPlanPriceResource,
  "membership-price-history": membershipPriceHistoryResource,
} as const;