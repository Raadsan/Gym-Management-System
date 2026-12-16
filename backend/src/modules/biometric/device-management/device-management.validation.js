import { z } from "zod";

const connectionModes = ["TCP", "ADMS"];
const recordStatuses = ["ACTIVE", "INACTIVE"];
const connectionStatuses = ["ONLINE", "OFFLINE", "UNKNOWN"];

const ipv4 = z
  .string()
  .trim()
  .regex(
    /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/,
    "IP address must be a valid IPv4 address"
  );

const deviceFields = {
  name: z.string().trim().min(1).max(191),
  serialNumber: z.string().trim().min(1).max(100),
  deviceModel: z.string().trim().min(1).max(100),
  branchId: z.string().trim().min(1),
  connectionMode: z.enum(connectionModes),
  ipAddress: z.string().trim().max(45).optional().nullable(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
};

const deviceBody = z.object(deviceFields).superRefine((value, ctx) => {
  if (value.connectionMode === "TCP") {
    if (!value.ipAddress || !ipv4.safeParse(value.ipAddress).success) {
      ctx.addIssue({
        code: "custom",
        path: ["ipAddress"],
        message: "A valid IPv4 address is required for TCP devices",
      });
    }
    if (value.port == null) {
      ctx.addIssue({
        code: "custom",
        path: ["port"],
        message: "Port is required for TCP devices",
      });
    }
  }
});

const devicePatch = z.object(deviceFields).partial();

export const listDevicesSchema = z.object({
  query: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().optional(),
      branchId: z.string().optional(),
      status: z.enum(recordStatuses).optional(),
      connectionStatus: z.enum(connectionStatuses).optional(),
      sort: z.enum(["name", "createdAt", "lastSeenAt", "serialNumber"]).optional(),
      direction: z.enum(["asc", "desc"]).optional(),
    })
    .default({}),
});

export const deviceIdSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
});

export const createDeviceSchema = z.object({ body: deviceBody });

export const updateDeviceSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: devicePatch.refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  }),
});

export const changeDeviceStatusSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ status: z.enum(recordStatuses) }),
});
