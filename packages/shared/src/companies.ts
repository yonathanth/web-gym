import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .default(null);

export const companySchema = z.object({
  name: z.string().trim().min(2, "Enter the registered company name").max(150),
  tin: z.string().trim().regex(/^\d{10}$/, "TIN is 10 digits"),
  vatNumber: optionalText(30),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[0-9 ]{9,16})?$/, "Enter a valid phone number")
    .transform((v) => v.replace(/\s/g, "") || null)
    .nullable()
    .default(null),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.union([z.literal(""), z.email("Enter a valid email")]))
    .transform((v) => v || null)
    .nullable()
    .default(null),
  region: optionalText(60),
  city: optionalText(60),
  address: optionalText(150),
});
export type CompanyInput = z.input<typeof companySchema>;

export type CompanySummary = {
  id: string;
  name: string;
  tin: string;
  vatNumber: string | null;
  phone: string | null;
  email: string | null;
  region: string | null;
  city: string | null;
  address: string | null;
  archived: boolean;
};
