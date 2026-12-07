import { z } from "zod";

export const registrationSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your full legal name.").max(100, "Name must be 100 characters or fewer."),
    email: z.string().trim().email("Enter a valid email address.").max(255, "Email must be 255 characters or fewer."),
    password: z.string().min(8, "Use at least 8 characters for your password.").max(128, "Password must be 128 characters or fewer."),
    confirmPassword: z.string(),
    accountType: z.enum(["buyer", "seller", "both"], { error: "Choose Buyer, Seller, or Both." }),
    termsAccepted: z.boolean().refine(Boolean, "Accept the Terms and Conditions to continue."),
    privacyAcknowledged: z.boolean().refine(Boolean, "Acknowledge the Privacy Policy to continue."),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(255, "Email must be 255 characters or fewer."),
  password: z.string().min(1, "Enter your password.").max(128, "Password must be 128 characters or fewer."),
});