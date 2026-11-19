// User & Auth (Phase 0 legacy + Phase 1)
export type UserRole = 'owner' | 'manager' | 'technician' | 'receptionist'

export interface User {
  id: string
  name: string
  email: string
  role: 'admin' | 'manager' | 'staff' | UserRole
  avatar?: string
}

export interface HotelStaffAssignment {
  id: string
  profile_id: string
  hotel_id: string
  role: 'manager'
  assigned_by: string | null
  assigned_at: string
  is_active: boolean
}

export interface Profile {
  id: string
  hotel_id: string | null
  role: UserRole
  name: string
  email: string
  phone: string | null
  specialty: string | null
  mfa_sms_enabled: boolean | null
  mfa_enabled: boolean | null
  mfa_method: 'sms' | 'email' | 'totp' | null
  mfa_totp_secret: string | null
  mfa_totp_pending_secret: string | null
  invited_by: string | null
  is_active: boolean | null
  onboarding_step?: 'welcome' | 'property' | 'compliance' | 'team' | 'done' | null
  onboarding_completed_at?: string | null
  profile_image_path?: string | null
  created_at: string | null
}

export type OnboardingStep = 'welcome' | 'property' | 'compliance' | 'team' | 'done'

export type VatMode = 'exclusive' | 'inclusive'

export interface Hotel {
  id: string
  name: string
  address: string | null
  city: string | null
  region: string | null
  owner_id: string | null
  gta_license_number: string | null
  gta_license_expiry: string | null
  vat_registration_number: string | null
  invoice_prefix: string | null
  invoice_next_seq: number | null
  invoice_seq_year: number | null
  guest_portal_slug: string | null
  vat_mode: VatMode | null
  tax_nhil_rate?: number | null
  tax_getfund_rate?: number | null
  tax_vat_rate?: number | null
  tax_elevy_rate?: number | null
  tax_covid_rate?: number | null
  tax_tourism_levy_rate?: number | null
  profile_image_path: string | null
  notification_sms_prefs?: Record<string, boolean> | null
  notification_email_prefs?: Record<string, boolean> | null
  notification_from_email?: string | null
  created_at: string | null
}

// Property & Rooms
export interface Property {
  id: string
  name: string
  code: string
  address: string
  city: string
  region: string
  totalRooms: number
  imageUrl: string | null
}

export type RoomStatus = 'occupied' | 'vacant' | 'maintenance' | 'reserved' | 'dirty'

export interface Room {
  id: string
  number: string
  type: 'single' | 'double' | 'suite'
  status: RoomStatus
  propertyId: string
  floor: number
  price: number
}

// Reservations & Bookings
export type ReservationStatus =
  | 'inquiry'
  | 'provisional'
  | 'confirmed'
  | 'pre_arrival'
  | 'checked_in'
  | 'checkout_in_progress'
  | 'checked_out'
  | 'post_stay'
  | 'archived'
  | 'no_show'
  | 'cancelled'
  | 'released'
  | 'dispute_hold'
  | 'overstay'
  | 'walkout'

export type ReservationActorRole = 'guest' | 'staff' | 'manager' | 'system'

export type HoldSource = 'online' | 'phone' | 'agent'

export type NoShowChargePolicy = 'none' | 'one_night' | 'full_stay'

export type CheckInPaymentMode = 'none' | 'percent' | 'fixed' | 'first_night'

export interface ReservationEvent {
  id: string
  reservationId: string
  hotelId: string
  eventType: string
  fromStatus: ReservationStatus | null
  toStatus: ReservationStatus | null
  actorId: string | null
  actorRole: ReservationActorRole | null
  payload: Record<string, unknown> | null
  createdAt: string
}

export interface ReservationHold {
  reservationId: string
  expiresAt: string
  holdSource: HoldSource
  releasedAt: string | null
}

/** UI booking status — aligned with stay lifecycle (legacy `pending` = provisional). */
export type BookingStatus = ReservationStatus | 'pending'

/** One stay or extension invoice on a reservation. */
export interface StayInvoiceSummary {
  id: string
  invoiceNumber: string | null
  periodStart: string | null
  periodEnd: string | null
  label: string
  total: number
  amountPaid: number
  balanceDue: number
  paymentStatus: string | null
}

export interface Reservation {
  id: string
  bookingRef: string
  guestId: string
  guestName: string
  guestEmail: string
  guestPhone: string
  roomId: string
  roomNumber: string
  propertyId: string
  checkInDate: string
  checkOutDate: string
  status: BookingStatus
  numberOfNights: number
  totalPrice: number
  paidAmount: number
  folioSubtotal: number
  estimatedTotal: number
  balanceDue: number
  paymentStatus: ReservationPaymentStatus
  depositAmount: number
  /** Oldest unpaid stay invoice (collect). Print any row in stayInvoices. */
  invoiceId?: string | null
  /** Bill-to name on that invoice when it differs from the guest. */
  invoiceBillToName?: string | null
  /** Original stay plus each unique extension invoice. */
  stayInvoices?: StayInvoiceSummary[]
  discountType?: 'none' | 'percent' | 'fixed'
  discountValue?: number
  discountAmount?: number
  discountReason?: string | null
  paymentMethod?: PaymentMethod | null
  currency: string
  source: 'website' | 'airbnb' | 'booking' | 'walk_in' | 'other'
  channel: ReservationChannel
  rateType: RateType
  nightlyRate: number
  weeklyRate: number
  monthlyRate: number
  annualRate?: number
  notes?: string
  createdAt: string
  updatedAt: string
  guestDoNotDisturb?: boolean
  /** Optional ID already on the linked guest record (check-in prefill). */
  guestIdDocumentType?: 'ghana_card' | 'passport' | 'drivers_license' | null
  guestIdDocumentNumber?: string | null
  guestIdDocumentCountry?: string | null
  roomHeldUntil?: string | null
}

export type RateType = 'nightly' | 'weekly' | 'monthly' | 'annual'

// Housekeeping
export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high'

export interface HousekeepingTask {
  id: string
  roomId: string
  roomNumber: string
  taskType: 'clean' | 'inspect' | 'maintenance' | 'restock'
  status: TaskStatus
  priority: TaskPriority
  assignedToId: string
  assignedToName: string
  notes?: string
  dueDate: string
  completedAt?: string
  createdAt: string
}

export interface StaffMember {
  id: string
  name: string
  role: string
  status: 'available' | 'busy' | 'off'
  shift: string
}

// Billing & Invoices
export interface Invoice {
  id: string
  invoiceNumber: string
  reservationId: string
  guestName: string
  issueDate: string
  dueDate: string
  totalAmount: number
  paidAmount: number
  status: 'draft' | 'issued' | 'paid' | 'overdue'
  items: InvoiceItem[]
  notes?: string
  createdAt: string
}

export interface InvoiceItem {
  description: string
  quantity: number
  unitPrice: number
  amount: number
}

// GRA Tax Compliance
export interface GRATaxSummary {
  period: string
  totalRevenue: number
  totalTax: number
  taxRate: number
  invoicesIssued: number
  invoicesPaid: number
  status: 'pending' | 'submitted' | 'approved'
}

// Channels & Distribution (manual booking source tracking)
export interface ChannelPerformance {
  channel: 'website' | 'airbnb' | 'booking' | 'walk_in' | 'other'
  bookings: number
  revenue: number
  averageRating?: number
  occupancyRate: number
}

// Analytics
export interface KPIMetrics {
  totalRevenue: number
  occupancyRate: number
  averageNightlyRate: number
  totalBookings: number
  totalGuests: number
  reviParMetric: number
  outstandingBalance: number
  outstandingCount: number
}

export interface Availability {
  date: string
  available: number
  occupied: number
  maintenance: number
  reserved: number
}

// Phase 1 — Supabase schema types
export type DbRoomStatus =
  | 'available'
  | 'occupied'
  | 'maintenance'
  | 'needs_inspection'
  | 'cleaning'

export interface RoomCategory {
  id: string
  hotel_id: string
  name: string
  default_nightly_rate: number
  default_weekly_rate: number | null
  default_monthly_rate: number | null
  default_annual_rate: number | null
  created_at: string | null
}

export type ReservationChannel =
  | 'airbnb'
  | 'booking_com'
  | 'direct'
  | 'walk_in'
  | 'other'
  | 'emergency_gap'

export type ComplaintCategory =
  | 'plumbing'
  | 'electrical'
  | 'hvac'
  | 'furniture'
  | 'cleaning'
  | 'noise'
  | 'other'

export type ComplaintPriority = 'low' | 'medium' | 'high' | 'urgent'

export type ComplaintStatus =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'pending_approval'
  | 'rejected'
  | 'resolved'

export type ComplaintEventType =
  | 'submitted'
  | 'assigned'
  | 'started'
  | 'completion_requested'
  | 'rejected'
  | 'resolved'
  | 'estimate_submitted'
  | 'estimate_approved'
  | 'visit_scheduled'
  | 'guest_completion_approved'

export type ScheduledVisitBy = 'guest' | 'manager' | 'owner' | 'technician'

export type ApprovalStage = 'estimate' | 'completion'

export interface ComplaintEstimateItem {
  id: string
  estimate_id: string
  material_name: string
  quantity: number
  unit_cost: number
  line_total: number
  sort_order: number
  inventory_item_id?: string | null
}

export interface ComplaintEstimate {
  id: string
  complaint_id: string
  hotel_id: string
  technician_id: string
  note: string | null
  labour_cost: number
  materials_total: number
  total_cost: number
  invoice_file_path: string | null
  invoice_file_name: string | null
  invoice_file_mime: string | null
  created_at: string | null
  updated_at: string | null
  items?: ComplaintEstimateItem[]
  technician?: { name: string } | null
}

export type PaymentMethod =
  | 'mtn_momo'
  | 'telecel_cash'
  | 'airteltigo'
  | 'visa'
  | 'mastercard'
  | 'cash'
  | 'bank_transfer'

export type PaymentStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'refunded'

export type ReservationPaymentStatus =
  | 'unpaid'
  | 'deposit_paid'
  | 'pending'
  | 'partial'
  | 'paid'
  | 'overdue'
  | 'refunded'
  | 'complimentary'

export interface DbRoom {
  id: string
  hotel_id: string
  number: string
  floor: number | null
  category_id: string | null
  nightly_rate: number | null
  weekly_rate: number | null
  monthly_rate: number | null
  annual_rate: number | null
  status: DbRoomStatus | null
  updated_at: string | null
  updated_by: string | null
  profile_image_path?: string | null
  room_categories?: Pick<
    RoomCategory,
    | 'name'
    | 'default_nightly_rate'
    | 'default_weekly_rate'
    | 'default_monthly_rate'
    | 'default_annual_rate'
  > | null
}

export interface Guest {
  id: string
  hotel_id: string
  room_id: string | null
  name: string
  email: string | null
  phone: string | null
  ghana_card_number: string | null
  id_document_type?: string | null
  id_document_number?: string | null
  id_document_country?: string | null
  token: string
  token_expires_at: string | null
  check_in: string | null
  check_out: string | null
  guest_rules_accepted_version: number | null
  do_not_disturb?: boolean | null
  portal_pin?: string | null
  portal_pin_hash?: string | null
  profile_image_path?: string | null
  enrolled_by: string | null
  created_at: string | null
}

export interface DbReservation {
  id: string
  hotel_id: string
  room_id: string | null
  guest_id: string | null
  guest_name: string
  check_in: string
  check_out: string
  status: ReservationStatus | null
  channel: ReservationChannel | null
  rate_type: RateType | null
  nightly_rate: number | null
  weekly_rate: number | null
  monthly_rate: number | null
  annual_rate: number | null
  total_amount: number | null
  discount_type?: 'none' | 'percent' | 'fixed' | null
  discount_value?: number | null
  discount_amount?: number | null
  discount_reason?: string | null
  payment_status: ReservationPaymentStatus | null
  amount_paid: number | null
  deposit_amount: number | null
  payment_method: PaymentMethod | null
  ical_uid: string | null
  ical_feed_id: string | null
  created_by: string | null
  created_at: string | null
  room_held_until?: string | null
}

export interface Complaint {
  id: string
  hotel_id: string
  room_id: string | null
  guest_id: string | null
  category: ComplaintCategory
  description: string
  priority: ComplaintPriority | null
  status: ComplaintStatus | null
  assigned_to: string | null
  approval_stage: ApprovalStage | null
  estimate_approved_at: string | null
  scheduled_visit_at: string | null
  scheduled_visit_by: ScheduledVisitBy | null
  guest_completion_approved_at: string | null
  rejection_note: string | null
  submitted_at: string | null
  resolved_at: string | null
  guest_photo_path?: string | null
  guest_photo_mime?: string | null
  room?: DbRoom | null
  guest?: Guest | null
  assignee?: Pick<Profile, 'id' | 'name' | 'phone' | 'specialty'> | null
  rooms?: { number: string; profile_image_path?: string | null } | null
  guests?: {
    name: string
    phone: string | null
    profile_image_path?: string | null
    do_not_disturb?: boolean | null
  } | null
}

export interface ComplaintEvent {
  id: string
  complaint_id: string
  actor_id: string | null
  actor_role: string | null
  event_type: ComplaintEventType
  note: string | null
  created_at: string | null
}

export interface DbInvoice {
  id: string
  hotel_id: string
  reservation_id: string | null
  guest_id: string | null
  guest_name: string
  /** Payer printed on BILL TO. Null = same as guest_name. */
  bill_to_name?: string | null
  invoice_number: string | null
  subtotal: number
  discount_amount?: number | null
  discount_reason?: string | null
  vat_amount: number | null
  nhil_amount: number | null
  getfund_amount: number | null
  covid_levy_amount: number | null
  elevy_amount: number | null
  tourism_levy_amount?: number | null
  /** Frozen room category name at issue. */
  room_category_name?: string | null
  tax_snapshot?: {
    nhil: number
    getfund: number
    covid: number
    vat: number
    elevy: number
    tourism: number
    vat_base?: 'stay' | 'stacked'
  } | null
  /** Hotel GRA Tax ID frozen at issue (not the guest’s ID document). */
  guest_tax_id?: string | null
  total_amount: number
  payment_method: PaymentMethod | null
  payment_status: PaymentStatus | null
  amount_paid: number | null
  issued_at: string | null
  due_at: string | null
  paid_at: string | null
  billing_period_start?: string | null
  billing_period_end?: string | null
}

export interface StaffInvite {
  id: string
  hotel_id: string
  email: string
  phone: string | null
  role: 'manager' | 'technician' | 'receptionist'
  invited_by: string | null
  token: string
  accepted: boolean | null
  created_at: string | null
}

export type HousekeepingTaskType = 'clean' | 'inspect' | 'maintenance' | 'restock'

export interface DbHousekeepingTask {
  id: string
  hotel_id: string
  room_id: string | null
  task_type: HousekeepingTaskType
  status: TaskStatus
  priority: TaskPriority
  assigned_to: string | null
  notes: string | null
  due_date: string | null
  created_by: string | null
  created_at: string | null
  completed_at: string | null
  started_at: string | null
  completed_by: string | null
}

