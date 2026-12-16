import { z } from "zod";
import { GENDERS } from "../../constants/enums.js";

const idParam = z.object({ params: z.object({ id: z.string().min(1) }) });

export const listMembersSchema = z.object({
  query: z
    .object({
      gender: z.enum(GENDERS).optional(),
      branchId: z.string().min(1).optional(),
      search: z.string().optional(),
    })
    .default({}),
});

export const getMemberSchema = idParam;

export const createMemberSchema = z.object({
  body: z.object({
    memberCode: z.string().min(1).max(64),
    fullName: z.string().min(1).max(191),
    phone: z.string().min(1).max(32),
    email: z.string().email().optional(),
    gender: z.enum(GENDERS),
    branchId: z.string().min(1),
    dateOfBirth: z.coerce.date().optional(),
    address: z.string().optional(),
    profilePhoto: z.string().max(500).optional(),
  }),
});

export const updateMemberSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({
      memberCode: z.string().min(1).max(64).optional(),
      fullName: z.string().min(1).max(191).optional(),
      phone: z.string().min(1).max(32).optional(),
      email: z.string().email().nullable().optional(),
      gender: z.enum(GENDERS).optional(),
      branchId: z.string().min(1).optional(),
      dateOfBirth: z.coerce.date().nullable().optional(),
      address: z.string().nullable().optional(),
      profilePhoto: z.string().max(500).nullable().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "At least one field is required",
    }),
});

export const deleteMemberSchema = idParam;