import {
  DEMO_GUEST_ID,
  DEMO_HOTEL_ANNEX_ID,
  DEMO_HOTEL_MAIN_ID,
  DEMO_TECH_ID,
  type DemoPersona,
} from '@/lib/demo/constants'
import type { Hotel, Profile, Property, UserRole } from '@/types'

const now = '2026-09-04T10:00:00.000Z'

export const DEMO_HOTELS: Hotel[] = [
  {
    id: DEMO_HOTEL_MAIN_ID,
    name: 'Harbor Suites — Main',
    address: '12 Independence Avenue',
    city: 'Accra',
    region: 'Greater Accra',
    owner_id: 'demo-user-owner',
    gta_license_number: 'GTA-DEMO-001',
    gta_license_expiry: '2027-12-31',
    vat_registration_number: 'C0000000000',
    invoice_prefix: 'HBR',
    invoice_next_seq: 42,
    invoice_seq_year: 2026,
    guest_portal_slug: 'harbor-main',
    vat_mode: 'exclusive',
    tax_nhil_rate: 0.025,
    tax_getfund_rate: 0.025,
    tax_vat_rate: 0.15,
    tax_elevy_rate: 0.01,
    tax_covid_rate: 0,
    tax_tourism_levy_rate: 0.01,
    profile_image_path: null,
    created_at: now,
  },
  {
    id: DEMO_HOTEL_ANNEX_ID,
    name: 'Harbor Suites — Annex',
    address: '8 Coastal Road',
    city: 'Tema',
    region: 'Greater Accra',
    owner_id: 'demo-user-owner',
    gta_license_number: 'GTA-DEMO-002',
    gta_license_expiry: '2027-12-31',
    vat_registration_number: 'C0000000000',
    invoice_prefix: 'HBA',
    invoice_next_seq: 18,
    invoice_seq_year: 2026,
    guest_portal_slug: 'harbor-annex',
    vat_mode: 'exclusive',
    profile_image_path: null,
    created_at: now,
  },
]

function hotelToProperty(hotel: Hotel, roomCount: number): Property {
  return {
    id: hotel.id,
    name: hotel.name,
    code: hotel.id === DEMO_HOTEL_MAIN_ID ? 'HBRM' : 'HBRA',
    address: hotel.address ?? '',
    city: hotel.city ?? 'Accra',
    region: hotel.region ?? 'Greater Accra',
    totalRooms: roomCount,
    imageUrl: null,
  }
}

export const DEMO_PROPERTIES: Property[] = [
  hotelToProperty(DEMO_HOTELS[0], 12),
  hotelToProperty(DEMO_HOTELS[1], 8),
]

const BASE_PROFILE = {
  hotel_id: DEMO_HOTEL_MAIN_ID,
  specialty: null,
  mfa_sms_enabled: false,
  mfa_enabled: false,
  mfa_method: null,
  mfa_totp_secret: null,
  mfa_totp_pending_secret: null,
  invited_by: null,
  is_active: true,
  onboarding_step: 'done' as const,
  onboarding_completed_at: now,
  profile_image_path: null,
  created_at: now,
}

export const DEMO_PROFILES: Record<UserRole, Profile> = {
  owner: {
    ...BASE_PROFILE,
    id: 'demo-user-owner',
    role: 'owner',
    name: 'Ama Owusu',
    email: 'owner@demo.harbor',
    phone: '+233201000001',
  },
  manager: {
    ...BASE_PROFILE,
    id: 'demo-user-manager',
    role: 'manager',
    name: 'Kwame Mensah',
    email: 'manager@demo.harbor',
    phone: '+233201000002',
  },
  receptionist: {
    ...BASE_PROFILE,
    id: 'demo-user-receptionist',
    role: 'receptionist',
    name: 'Efua Boateng',
    email: 'reception@demo.harbor',
    phone: '+233201000003',
  },
  technician: {
    ...BASE_PROFILE,
    id: DEMO_TECH_ID,
    role: 'technician',
    name: 'Kofi Asante',
    email: 'tech@demo.harbor',
    phone: '+233201000004',
    specialty: 'Electrical',
  },
}

export function demoProfileForPersona(persona: DemoPersona): Profile | null {
  if (persona === 'guest') return null
  return DEMO_PROFILES[persona]
}

export function demoUserIdForPersona(persona: DemoPersona): string {
  if (persona === 'guest') return DEMO_GUEST_ID
  return DEMO_PROFILES[persona].id
}
