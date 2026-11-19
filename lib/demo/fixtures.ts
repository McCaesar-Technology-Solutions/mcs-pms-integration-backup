import type { DashboardData } from '@/lib/data/dashboard'
import type { OccupancySpan, RoomRef } from '@/lib/data/occupancy'
import type { OccupancyTimelineBar } from '@/lib/data/occupancy-timeline'
import type { ExpenseRow } from '@/lib/expenses/summary'
import {
  DEMO_GUEST_ID,
  DEMO_HOTEL_MAIN_ID,
  DEMO_TECH_ID,
} from '@/lib/demo/constants'
import { demoDate } from '@/lib/demo/dates'
import type { DbInvoice, DbRoom, Guest, Reservation, Room } from '@/types'
import type { HousekeepingTaskView } from '@/lib/housekeeping/task-view'

const today = demoDate(0)
const tomorrow = demoDate(1)
const nextWeek = demoDate(7)
const yesterday = demoDate(-1)

export const DEMO_DB_ROOMS = [
  {
    id: 'demo-room-101',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    number: '101',
    floor: 1,
    status: 'occupied',
    nightly_rate: 450,
    weekly_rate: 2800,
    monthly_rate: 10000,
    annual_rate: null,
    category_id: 'demo-cat-deluxe',
    updated_at: null,
    updated_by: null,
    room_categories: {
      name: 'Deluxe',
      default_nightly_rate: 450,
      default_weekly_rate: 2800,
      default_monthly_rate: 10000,
      default_annual_rate: null,
    },
  },
  {
    id: 'demo-room-102',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    number: '102',
    floor: 1,
    status: 'available',
    nightly_rate: 450,
    weekly_rate: 2800,
    monthly_rate: 10000,
    annual_rate: null,
    category_id: 'demo-cat-deluxe',
    updated_at: null,
    updated_by: null,
    room_categories: {
      name: 'Deluxe',
      default_nightly_rate: 450,
      default_weekly_rate: 2800,
      default_monthly_rate: 10000,
      default_annual_rate: null,
    },
  },
  {
    id: 'demo-room-201',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    number: '201',
    floor: 2,
    status: 'cleaning',
    nightly_rate: 650,
    weekly_rate: 4000,
    monthly_rate: 14000,
    annual_rate: null,
    category_id: 'demo-cat-suite',
    updated_at: null,
    updated_by: null,
    room_categories: {
      name: 'Suite',
      default_nightly_rate: 650,
      default_weekly_rate: 4000,
      default_monthly_rate: 14000,
      default_annual_rate: null,
    },
  },
  {
    id: 'demo-room-202',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    number: '202',
    floor: 2,
    status: 'available',
    nightly_rate: 650,
    weekly_rate: 4000,
    monthly_rate: 14000,
    annual_rate: null,
    category_id: 'demo-cat-suite',
    updated_at: null,
    updated_by: null,
    room_categories: {
      name: 'Suite',
      default_nightly_rate: 650,
      default_weekly_rate: 4000,
      default_monthly_rate: 14000,
      default_annual_rate: null,
    },
  },
] as DbRoom[]

export const DEMO_ROOMS: Room[] = [
  {
    id: 'demo-room-101',
    number: '101',
    type: 'double',
    status: 'occupied',
    propertyId: DEMO_HOTEL_MAIN_ID,
    floor: 1,
    price: 450,
  },
  {
    id: 'demo-room-102',
    number: '102',
    type: 'double',
    status: 'vacant',
    propertyId: DEMO_HOTEL_MAIN_ID,
    floor: 1,
    price: 450,
  },
  {
    id: 'demo-room-201',
    number: '201',
    type: 'suite',
    status: 'dirty',
    propertyId: DEMO_HOTEL_MAIN_ID,
    floor: 2,
    price: 650,
  },
  {
    id: 'demo-room-202',
    number: '202',
    type: 'suite',
    status: 'vacant',
    propertyId: DEMO_HOTEL_MAIN_ID,
    floor: 2,
    price: 650,
  },
]

function demoReservation(partial: Partial<Reservation> & Pick<Reservation, 'id' | 'guestName' | 'roomId' | 'roomNumber' | 'checkInDate' | 'checkOutDate' | 'status' | 'totalPrice' | 'paidAmount' | 'paymentStatus' | 'source'>): Reservation {
  const nights = Math.max(
    1,
    Math.round(
      (new Date(partial.checkOutDate).getTime() - new Date(partial.checkInDate).getTime()) /
        86_400_000,
    ),
  )
  return {
    bookingRef: `HBR-${partial.id.slice(-3).toUpperCase()}`,
    guestId: DEMO_GUEST_ID,
    guestEmail: 'guest@example.com',
    guestPhone: '+233244000000',
    propertyId: DEMO_HOTEL_MAIN_ID,
    numberOfNights: nights,
    folioSubtotal: partial.totalPrice,
    estimatedTotal: partial.totalPrice,
    balanceDue: Math.max(0, partial.totalPrice - partial.paidAmount),
    depositAmount: 0,
    currency: 'GHS',
    channel: partial.source === 'airbnb' ? 'airbnb' : partial.source === 'website' ? 'direct' : 'walk_in',
    rateType: 'nightly',
    nightlyRate: 450,
    weeklyRate: 2800,
    monthlyRate: 10000,
    createdAt: yesterday,
    updatedAt: today,
    ...partial,
  }
}

export const DEMO_RESERVATIONS: Reservation[] = [
  demoReservation({
    id: 'demo-res-001',
    guestName: 'Akosua Darko',
    guestEmail: 'akosua@example.com',
    guestPhone: '+233244000111',
    roomId: 'demo-room-101',
    roomNumber: '101',
    checkInDate: yesterday,
    checkOutDate: nextWeek,
    status: 'checked_in',
    totalPrice: 3150,
    paidAmount: 1500,
    paymentStatus: 'partial',
    source: 'other',
  }),
  demoReservation({
    id: 'demo-res-002',
    guestName: 'James Okoro',
    guestEmail: 'james@example.com',
    guestPhone: '+233244000222',
    roomId: 'demo-room-202',
    roomNumber: '202',
    checkInDate: today,
    checkOutDate: tomorrow,
    status: 'confirmed',
    totalPrice: 650,
    paidAmount: 0,
    paymentStatus: 'unpaid',
    source: 'airbnb',
  }),
  demoReservation({
    id: 'demo-res-003',
    guestName: 'Nadia Mensah',
    guestEmail: 'nadia@example.com',
    guestPhone: '+233244000333',
    roomId: 'demo-room-102',
    roomNumber: '102',
    checkInDate: tomorrow,
    checkOutDate: nextWeek,
    status: 'confirmed',
    totalPrice: 2700,
    paidAmount: 2700,
    paymentStatus: 'paid',
    source: 'website',
  }),
]

export const DEMO_INVOICES: DbInvoice[] = [
  {
    id: 'demo-inv-001',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    reservation_id: 'demo-res-001',
    guest_id: DEMO_GUEST_ID,
    guest_name: 'Akosua Darko',
    invoice_number: 'HBR-2026-00041',
    subtotal: 2740,
    vat_amount: 410,
    nhil_amount: null,
    getfund_amount: null,
    covid_levy_amount: null,
    elevy_amount: null,
    total_amount: 3150,
    payment_method: 'cash',
    payment_status: 'partial',
    amount_paid: 1500,
    issued_at: yesterday,
    due_at: tomorrow,
    paid_at: null,
  },
  {
    id: 'demo-inv-002',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    reservation_id: 'demo-res-002',
    guest_id: 'demo-guest-002',
    guest_name: 'James Okoro',
    invoice_number: 'HBR-2026-00042',
    subtotal: 565,
    vat_amount: 85,
    nhil_amount: null,
    getfund_amount: null,
    covid_levy_amount: null,
    elevy_amount: null,
    total_amount: 650,
    payment_method: null,
    payment_status: 'pending',
    amount_paid: 0,
    issued_at: today,
    due_at: today,
    paid_at: null,
  },
  {
    id: 'demo-inv-003',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    reservation_id: 'demo-res-003',
    guest_id: 'demo-guest-003',
    guest_name: 'Nadia Mensah',
    invoice_number: 'HBR-2026-00040',
    subtotal: 2348,
    vat_amount: 352,
    nhil_amount: null,
    getfund_amount: null,
    covid_levy_amount: null,
    elevy_amount: null,
    total_amount: 2700,
    payment_method: 'mtn_momo',
    payment_status: 'paid',
    amount_paid: 2700,
    issued_at: demoDate(-12),
    due_at: demoDate(-12),
    paid_at: demoDate(-10),
  },
  {
    id: 'demo-inv-004',
    hotel_id: DEMO_HOTEL_MAIN_ID,
    reservation_id: null,
    guest_id: 'demo-guest-004',
    guest_name: 'Yaw Boateng',
    invoice_number: 'HBR-2026-00028',
    subtotal: 4000,
    vat_amount: 600,
    nhil_amount: null,
    getfund_amount: null,
    covid_levy_amount: null,
    elevy_amount: null,
    total_amount: 4600,
    payment_method: 'bank_transfer',
    payment_status: 'paid',
    amount_paid: 4600,
    issued_at: demoDate(-40),
    due_at: demoDate(-40),
    paid_at: demoDate(-38),
  },
]

export function getDemoDashboardData(): DashboardData {
  const totalRooms = DEMO_DB_ROOMS.length
  const occupied = DEMO_DB_ROOMS.filter((r) => r.status === 'occupied').length
  const occupancySpans: OccupancySpan[] = [
    {
      roomId: 'demo-room-101',
      checkIn: yesterday,
      checkOut: nextWeek,
      kind: 'reservation',
    },
  ]

  return {
    hotelId: DEMO_HOTEL_MAIN_ID,
    rooms: DEMO_ROOMS,
    dbRooms: DEMO_DB_ROOMS,
    reservations: DEMO_RESERVATIONS,
    invoices: DEMO_INVOICES,
    metrics: {
      totalRevenue: 48500,
      occupancyRate: Math.round((occupied / totalRooms) * 100),
      averageNightlyRate: 520,
      totalBookings: DEMO_RESERVATIONS.length,
      totalGuests: 4,
      reviParMetric: 380,
      outstandingBalance: 2300,
      outstandingCount: 2,
    },
    availability: [
      {
        date: today,
        available: 2,
        occupied: 1,
        reserved: 1,
        maintenance: 0,
      },
    ],
    roomOptions: DEMO_DB_ROOMS.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      nightlyRate: Number(r.nightly_rate ?? 0),
      weeklyRate: Number(r.weekly_rate ?? 0),
      monthlyRate: Number(r.monthly_rate ?? 0),
      annualRate: Number(r.annual_rate ?? 0),
    })),
    occupancySpans,
    timelineRooms: DEMO_DB_ROOMS.map((r) => ({
      id: r.id,
      number: r.number,
      floor: r.floor,
    })),
    timelineBars: getDemoOccupancyTimeline().bars,
  }
}

export function getDemoOccupancyTimeline(): { rooms: RoomRef[]; bars: OccupancyTimelineBar[] } {
  const rooms: RoomRef[] = DEMO_DB_ROOMS.map((r) => ({
    id: r.id,
    number: r.number,
    floor: r.floor,
  }))
  const bars: OccupancyTimelineBar[] = DEMO_RESERVATIONS.map((r) => ({
    id: r.id,
    roomId: r.roomId,
    roomNumber: r.roomNumber,
    guestName: r.guestName,
    checkIn: r.checkInDate,
    checkOut: r.checkOutDate,
    source:
      r.source === 'airbnb'
        ? 'airbnb'
        : r.source === 'website'
          ? 'website'
          : r.source === 'walk_in'
            ? 'walk_in'
            : 'other',
    kind: 'reservation',
  }))
  return { rooms, bars }
}

export const DEMO_HOUSEKEEPING: HousekeepingTaskView[] = [
  {
    id: 'demo-hk-001',
    roomId: 'demo-room-201',
    roomNumber: '201',
    taskType: 'clean',
    status: 'todo',
    priority: 'high',
    assignedTo: null,
    notes: 'Checkout clean — guest left at 11:00',
    dueDate: today,
    createdAt: today,
    startedAt: null,
    completedAt: null,
    completedBy: null,
    isOverdue: false,
    roomDoNotDisturb: false,
  },
  {
    id: 'demo-hk-002',
    roomId: 'demo-room-101',
    roomNumber: '101',
    taskType: 'clean',
    status: 'in_progress',
    priority: 'medium',
    assignedTo: DEMO_TECH_ID,
    notes: 'Stayover tidy',
    dueDate: today,
    createdAt: today,
    startedAt: `${today}T08:30:00.000Z`,
    completedAt: null,
    completedBy: null,
    isOverdue: false,
    roomDoNotDisturb: false,
  },
]

export const DEMO_GUEST: Guest = {
  id: DEMO_GUEST_ID,
  hotel_id: DEMO_HOTEL_MAIN_ID,
  room_id: 'demo-room-101',
  name: 'Akosua Darko',
  email: 'akosua@example.com',
  phone: '+233244000111',
  ghana_card_number: null,
  id_document_type: 'passport',
  id_document_number: 'G1234567',
  id_document_country: 'GH',
  token: 'demo-guest-token',
  token_expires_at: '2026-12-31T23:59:59.000Z',
  check_in: yesterday,
  check_out: nextWeek,
  guest_rules_accepted_version: 1,
  do_not_disturb: false,
  enrolled_by: null,
  created_at: yesterday,
}

export const DEMO_EXPENSES: ExpenseRow[] = [
  {
    id: 'demo-expense-1',
    category: 'utilities',
    description: 'ECG prepaid top-up',
    amount: 850,
    expenseDate: yesterday,
    vendor: 'ECG',
    paymentStatus: 'paid',
    createdAt: `${yesterday}T10:00:00.000Z`,
  },
  {
    id: 'demo-expense-2',
    category: 'supplies',
    description: 'Housekeeping linens',
    amount: 320,
    expenseDate: today,
    vendor: 'Makola Textiles',
    paymentStatus: 'pending',
    createdAt: `${today}T09:15:00.000Z`,
  },
  {
    id: 'demo-expense-3',
    category: 'maintenance',
    description: 'AC service — room 201',
    amount: 450,
    expenseDate: today,
    vendor: 'CoolTech GH',
    paymentStatus: 'paid',
    createdAt: `${today}T11:00:00.000Z`,
  },
]
