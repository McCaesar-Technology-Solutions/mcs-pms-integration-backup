import { z } from 'zod'
import { phoneSchema } from '@/lib/phone'
import { newPasswordFieldSchema } from '@/lib/auth/password-policy'
import { guestIdDocumentFieldShape, refineGuestIdDocumentFields } from '@/lib/guests/id-document'

export const signInSchema = z
  .object({
    identifier: z.string().trim().min(1, 'Enter your email or phone number'),
    password: z.string().min(1, 'Enter your password'),
  })
  .superRefine((data, ctx) => {
    const id = data.identifier
    if (id.includes('@')) {
      if (!z.string().email().safeParse(id).success) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter a valid email address.',
          path: ['identifier'],
        })
      }
      return
    }
    if (!phoneSchema.safeParse(id).success) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a valid phone number.',
        path: ['identifier'],
      })
    }
  })

export const requestResetSchema = z.object({
  email: z.string().email('Enter a valid email'),
})

export const resetPasswordSchema = z
  .object({
    password: newPasswordFieldSchema,
    confirm: newPasswordFieldSchema,
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirm) {
      ctx.addIssue({ code: 'custom', message: 'Passwords do not match.', path: ['confirm'] })
    }
  })

function passwordsMatchRefine(
  data: { password: string; confirmPassword: string },
  ctx: z.RefinementCtx,
) {
  if (data.password !== data.confirmPassword) {
    ctx.addIssue({
      code: 'custom',
      message: 'Passwords do not match.',
      path: ['confirmPassword'],
    })
  }
}

export const inviteStaffSchema = z
  .object({
    role: z.enum(['manager', 'technician', 'receptionist']),
    email: z.string().email().optional(),
    phone: phoneSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'manager' || data.role === 'receptionist') {
      if (!data.email?.trim()) {
        ctx.addIssue({ code: 'custom', message: 'Email is required.', path: ['email'] })
      }
    } else if (!data.phone?.trim()) {
      ctx.addIssue({ code: 'custom', message: 'Phone number is required.', path: ['phone'] })
    }
  })

export const enrollGuestSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  phone: phoneSchema,
  email: z.string().email().optional().or(z.literal('')),
  ...guestIdDocumentFieldShape,
  roomId: z.string().uuid(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter arrival date'),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter departure date'),
  rateType: z.enum(['nightly', 'weekly', 'monthly', 'annual']).default('nightly'),
  nightlyRate: z.coerce.number().min(0).optional(),
  weeklyRate: z.coerce.number().min(0).optional(),
  monthlyRate: z.coerce.number().min(0).optional(),
  annualRate: z.coerce.number().min(0).optional(),
  includeTax: z.boolean().optional(),
  billToSameAsGuest: z.boolean().optional(),
  billToName: z.string().max(120).optional().or(z.literal('')),
}).superRefine(refineGuestIdDocumentFields)

export const submitComplaintSchema = z.object({
  category: z.enum([
    'plumbing',
    'electrical',
    'hvac',
    'furniture',
    'cleaning',
    'noise',
    'other',
  ]),
  description: z.string().min(10, 'Please describe the issue'),
  priority: z.enum(['medium', 'urgent']).default('medium'),
})

export const scheduleComplaintVisitSchema = z.object({
  complaintId: z.string().uuid(),
  visitAt: z
    .string()
    .min(1, 'Pick a date and time')
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date and time'),
})

export const guestRoomEntrySchema = z.object({
  slug: z
    .string()
    .min(3, 'Invalid property link')
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid property link'),
  roomNumber: z
    .string()
    .trim()
    .min(1, 'Enter your room number')
    .max(20, 'Room number is too long'),
  portalPin: z
    .string()
    .trim()
    .transform((value) => value.replace(/\D/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit PIN from the front desk')),
})

export const staffComplaintSchema = z.object({
  category: z.enum([
    'plumbing',
    'electrical',
    'hvac',
    'furniture',
    'cleaning',
    'noise',
    'other',
  ]),
  description: z.string().min(10, 'Please describe the issue'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  roomId: z.string().uuid('Select a room').optional(),
  guestId: z.string().uuid().optional(),
})

/** Shape only — Zod v4 forbids `.partial()` on schemas that already have refinements. */
const reservationDiscountFields = z.object({
  // Optional so updateReservation without discount fields does not wipe existing discounts.
  discountType: z.enum(['none', 'percent', 'fixed']).optional(),
  discountValue: z.coerce.number().min(0, 'Discount cannot be negative').optional(),
  discountReason: z.string().max(200).optional().or(z.literal('')),
})

function refineReservationDiscount(
  data: { discountType?: 'none' | 'percent' | 'fixed'; discountValue?: number },
  ctx: z.RefinementCtx,
) {
  if (data.discountType === 'percent' && (data.discountValue ?? 0) > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Percent discount cannot exceed 100%.',
      path: ['discountValue'],
    })
  }
}

const createReservationObjectSchema = z
  .object({
    guestName: z.string().min(2, 'Guest name is required'),
    roomId: z.string().uuid('Select a room'),
    checkIn: z.string().min(1),
    checkOut: z.string().min(1),
    channel: z.enum(['airbnb', 'booking_com', 'direct', 'walk_in', 'other', 'emergency_gap']),
    rateType: z.enum(['nightly', 'weekly', 'monthly', 'annual']).default('nightly'),
    nightlyRate: z.coerce.number().min(0, 'Rate cannot be negative'),
    weeklyRate: z.coerce.number().min(0, 'Rate cannot be negative').optional(),
    monthlyRate: z.coerce.number().min(0, 'Rate cannot be negative').optional(),
    annualRate: z.coerce.number().min(0, 'Rate cannot be negative').optional(),
    guestId: z.string().uuid().optional(),
  })
  .merge(reservationDiscountFields)

export const createReservationSchema = createReservationObjectSchema.superRefine(
  refineReservationDiscount,
)

export const updateReservationSchema = createReservationObjectSchema
  .partial()
  .extend({
    guestName: z.string().min(2, 'Guest name is required').optional(),
    roomId: z.string().uuid().optional(),
    checkIn: z.string().min(1).optional(),
    checkOut: z.string().min(1).optional(),
  })
  .superRefine(refineReservationDiscount)

export const createHousekeepingTaskSchema = z.object({
  roomId: z.string().uuid(),
  taskType: z.enum(['clean', 'inspect', 'maintenance', 'restock']),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  assignedTo: z.string().uuid().optional().or(z.literal('')),
  dueDate: z.string().optional().or(z.literal('')),
  notes: z.string().max(500).optional().or(z.literal('')),
})

export const acceptInviteSchema = z
  .object({
    token: z.string().uuid(),
    name: z.string().min(2),
    password: newPasswordFieldSchema,
    confirmPassword: newPasswordFieldSchema,
    phone: phoneSchema,
  })
  .superRefine(passwordsMatchRefine)

/** UI sends percent string (e.g. "2.5"). Empty clears override (use system default). */
const taxPercentOverride = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((v, ctx) => {
    if (v === null || v === undefined) return null
    const raw = String(v).trim()
    if (raw === '') return null
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Tax rate must be between 0 and 100%.',
      })
      return z.NEVER
    }
    return Math.round(n * 10000) / 1_000_000
  })

export const updateHotelSettingsSchema = z.object({
  hotelId: z.string().uuid(),
  name: z.string().min(2, 'Property name is required'),
  address: z.string().min(2, 'Address is required'),
  city: z.string().min(2, 'City is required'),
  region: z.string().min(2, 'Region is required'),
  vat_registration_number: z.string().max(80).optional().or(z.literal('')),
  vat_mode: z.enum(['exclusive', 'inclusive']).optional(),
  invoice_prefix: z
    .string()
    .min(2, 'Prefix must be at least 2 characters')
    .max(12, 'Prefix is too long')
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers, or hyphens only')
    .optional()
    .or(z.literal('')),
  taxNhilPercent: taxPercentOverride.optional(),
  taxGetfundPercent: taxPercentOverride.optional(),
  taxVatPercent: taxPercentOverride.optional(),
  taxElevyPercent: taxPercentOverride.optional(),
  taxCovidPercent: taxPercentOverride.optional(),
  taxTourismPercent: taxPercentOverride.optional(),
})

export const updateReservationLifecycleSettingsSchema = z
  .object({
    hotelId: z.string().uuid(),
    holdDurationOnlineMinutes: z.coerce.number().int().min(5).max(1440),
    holdDurationPhoneMinutes: z.coerce.number().int().min(15).max(10080),
    holdDurationAgentMinutes: z.coerce.number().int().min(60).max(20160),
    noShowTime: z.string().min(4).max(12),
    postStayArchiveDelayDays: z.coerce.number().int().min(1).max(365),
    noShowChargePolicy: z.enum(['none', 'one_night', 'full_stay']),
    noShowHoldRoom: z.boolean(),
    useLifecycleV2: z.boolean(),
    timezone: z.string().min(3).max(64),
    checkInPaymentMode: z.enum(['none', 'percent', 'fixed', 'first_night']),
    checkInPaymentValue: z.coerce.number().min(0),
  })
  .superRefine((data, ctx) => {
    if (data.checkInPaymentMode === 'percent' && data.checkInPaymentValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Percent minimum cannot exceed 100%.',
        path: ['checkInPaymentValue'],
      })
    }
  })

export const updateNotificationPrefsSchema = z.object({
  hotelId: z.string().uuid(),
  prefs: z.record(z.string(), z.boolean()),
  notificationFromEmail: z
    .string()
    .email('Enter a valid sender email address')
    .optional()
    .or(z.literal('')),
})

export const createPropertySchema = z.object({
  name: z.string().min(2, 'Property name is required'),
  address: z.string().min(2, 'Address is required'),
  city: z.string().min(2, 'City is required'),
  region: z.string().min(2, 'Region is required'),
  totalRooms: z.number().int().min(1).max(999),
})

const estimateMaterialRowSchema = z.object({
  materialName: z.string().min(1, 'Material name is required').max(120),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  unitCost: z.coerce.number().min(0, 'Unit cost cannot be negative'),
  inventoryItemId: z.string().uuid().optional(),
})

export const submitComplaintEstimateSchema = z.object({
  complaintId: z.string().uuid(),
  note: z.string().max(2000).optional().or(z.literal('')),
  labourCost: z.coerce.number().min(0, 'Labour cost cannot be negative'),
  materials: z.array(estimateMaterialRowSchema).max(30),
})

export const createRoomCategorySchema = z.object({
  name: z.string().min(1, 'Category name is required').max(80),
  defaultNightlyRate: z.coerce.number().min(0, 'Rate cannot be negative'),
  defaultWeeklyRate: z.coerce.number().min(0, 'Rate cannot be negative').optional().or(z.literal('')),
  defaultMonthlyRate: z.coerce.number().min(0, 'Rate cannot be negative').optional().or(z.literal('')),
  defaultAnnualRate: z.coerce.number().min(0, 'Rate cannot be negative').optional().or(z.literal('')),
})

export const updateRoomCategorySchema = createRoomCategorySchema.partial()

export const createRoomSchema = z.object({
  number: z.string().min(1, 'Room number is required'),
  floor: z.coerce.number().int().min(0),
  categoryId: z.string().uuid('Select a room category'),
  nightlyRate: z.coerce.number().min(0, 'Price cannot be negative').optional(),
  weeklyRate: z.coerce.number().min(0, 'Price cannot be negative').optional().or(z.literal('')),
  monthlyRate: z.coerce.number().min(0, 'Price cannot be negative').optional().or(z.literal('')),
  annualRate: z.coerce.number().min(0, 'Price cannot be negative').optional().or(z.literal('')),
})

export const updateRoomSchema = createRoomSchema
  .partial()
  .extend({
    status: z
      .enum(['available', 'occupied', 'maintenance', 'needs_inspection', 'cleaning'])
      .optional(),
  })

export const signUpOwnerSchema = z
  .object({
    name: z.string().min(2, 'Your name is required'),
    email: z.string().email('Enter a valid email'),
    password: newPasswordFieldSchema,
    confirmPassword: newPasswordFieldSchema,
  })
  .superRefine(passwordsMatchRefine)

export type SignInInput = z.infer<typeof signInSchema>
export type EnrollGuestInput = z.infer<typeof enrollGuestSchema>
export type SubmitComplaintInput = z.infer<typeof submitComplaintSchema>
export type StaffComplaintInput = z.infer<typeof staffComplaintSchema>
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>
