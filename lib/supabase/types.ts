export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      hotels: {
        Row: {
          id: string
          name: string
          address: string | null
          city: string | null
          region: string | null
          owner_id: string | null
          organization_id: string | null
          gta_license_number: string | null
          gta_license_expiry: string | null
          vat_registration_number: string | null
          invoice_prefix: string
          invoice_next_seq: number
          invoice_seq_year: number | null
          guest_portal_slug: string | null
          vat_mode: string
          profile_image_path: string | null
          notification_sms_prefs: Json
          notification_email_prefs: Json
          notification_whatsapp_prefs: Json
          notification_from_email: string | null
          guest_rules_version: number
          guest_portal_wifi_ssid: string | null
          guest_portal_wifi_password: string | null
          guest_portal_parking: string | null
          guest_portal_emergency_phone: string | null
          guest_portal_check_out_time: string | null
          guest_portal_welcome: string | null
          hold_duration_online_minutes: number
          hold_duration_phone_minutes: number
          hold_duration_agent_minutes: number
          no_show_time: string
          post_stay_archive_delay_days: number
          no_show_charge_policy: 'none' | 'one_night' | 'full_stay'
          no_show_hold_room: boolean
          default_free_cancel_days: number
          default_refundable: boolean
          default_penalty_nights: number
          use_lifecycle_v2: boolean
          check_in_payment_mode: 'none' | 'percent' | 'fixed' | 'first_night'
          check_in_payment_value: number
          access_control_enabled: boolean
          timezone: string
          tax_nhil_rate: number | null
          tax_getfund_rate: number | null
          tax_vat_rate: number | null
          tax_elevy_rate: number | null
          tax_covid_rate: number | null
          tax_tourism_levy_rate: number | null
          created_at: string | null
        }
        Insert: {
          id?: string
          name: string
          address?: string | null
          city?: string | null
          region?: string | null
          owner_id?: string | null
          organization_id?: string | null
          gta_license_number?: string | null
          gta_license_expiry?: string | null
          vat_registration_number?: string | null
          invoice_prefix?: string
          invoice_next_seq?: number
          invoice_seq_year?: number | null
          guest_portal_slug?: string | null
          vat_mode?: string
          profile_image_path?: string | null
          notification_sms_prefs?: Json
          notification_email_prefs?: Json
          notification_whatsapp_prefs?: Json
          notification_from_email?: string | null
          guest_rules_version?: number
          guest_portal_wifi_ssid?: string | null
          guest_portal_wifi_password?: string | null
          guest_portal_parking?: string | null
          guest_portal_emergency_phone?: string | null
          guest_portal_check_out_time?: string | null
          guest_portal_welcome?: string | null
          hold_duration_online_minutes?: number
          hold_duration_phone_minutes?: number
          hold_duration_agent_minutes?: number
          no_show_time?: string
          post_stay_archive_delay_days?: number
          no_show_charge_policy?: 'none' | 'one_night' | 'full_stay'
          no_show_hold_room?: boolean
          default_free_cancel_days?: number
          default_refundable?: boolean
          default_penalty_nights?: number
          use_lifecycle_v2?: boolean
          check_in_payment_mode?: 'none' | 'percent' | 'fixed' | 'first_night'
          check_in_payment_value?: number
          access_control_enabled?: boolean
          timezone?: string
          tax_nhil_rate?: number | null
          tax_getfund_rate?: number | null
          tax_vat_rate?: number | null
          tax_elevy_rate?: number | null
          tax_covid_rate?: number | null
          tax_tourism_levy_rate?: number | null
          created_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          address?: string | null
          city?: string | null
          region?: string | null
          owner_id?: string | null
          organization_id?: string | null
          gta_license_number?: string | null
          gta_license_expiry?: string | null
          vat_registration_number?: string | null
          invoice_prefix?: string
          invoice_next_seq?: number
          invoice_seq_year?: number | null
          guest_portal_slug?: string | null
          vat_mode?: string
          profile_image_path?: string | null
          notification_sms_prefs?: Json
          notification_email_prefs?: Json
          notification_whatsapp_prefs?: Json
          notification_from_email?: string | null
          guest_rules_version?: number
          guest_portal_wifi_ssid?: string | null
          guest_portal_wifi_password?: string | null
          guest_portal_parking?: string | null
          guest_portal_emergency_phone?: string | null
          guest_portal_check_out_time?: string | null
          guest_portal_welcome?: string | null
          hold_duration_online_minutes?: number
          hold_duration_phone_minutes?: number
          hold_duration_agent_minutes?: number
          no_show_time?: string
          post_stay_archive_delay_days?: number
          no_show_charge_policy?: 'none' | 'one_night' | 'full_stay'
          no_show_hold_room?: boolean
          default_free_cancel_days?: number
          default_refundable?: boolean
          default_penalty_nights?: number
          use_lifecycle_v2?: boolean
          check_in_payment_mode?: 'none' | 'percent' | 'fixed' | 'first_night'
          check_in_payment_value?: number
          access_control_enabled?: boolean
          timezone?: string
          tax_nhil_rate?: number | null
          tax_getfund_rate?: number | null
          tax_vat_rate?: number | null
          tax_elevy_rate?: number | null
          tax_covid_rate?: number | null
          tax_tourism_levy_rate?: number | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'hotels_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          id: string
          hotel_id: string | null
          role: 'owner' | 'manager' | 'technician' | 'receptionist'
          name: string
          email: string
          phone: string | null
          specialty: string | null
          mfa_sms_enabled: boolean | null
          mfa_enabled: boolean
          mfa_method: 'sms' | 'email' | 'totp' | null
          mfa_totp_secret: string | null
          mfa_totp_pending_secret: string | null
          invited_by: string | null
          is_active: boolean | null
          organization_id: string | null
          onboarding_step: 'welcome' | 'property' | 'compliance' | 'team' | 'done' | null
          onboarding_completed_at: string | null
          profile_image_path: string | null
          created_at: string | null
        }
        Insert: {
          id: string
          hotel_id?: string | null
          role: 'owner' | 'manager' | 'technician' | 'receptionist'
          name: string
          email: string
          phone?: string | null
          specialty?: string | null
          mfa_sms_enabled?: boolean | null
          mfa_enabled?: boolean
          mfa_method?: 'sms' | 'email' | 'totp' | null
          mfa_totp_secret?: string | null
          mfa_totp_pending_secret?: string | null
          invited_by?: string | null
          is_active?: boolean | null
          organization_id?: string | null
          onboarding_step?: 'welcome' | 'property' | 'compliance' | 'team' | 'done' | null
          onboarding_completed_at?: string | null
          profile_image_path?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string | null
          role?: 'owner' | 'manager' | 'technician' | 'receptionist'
          name?: string
          email?: string
          phone?: string | null
          specialty?: string | null
          mfa_sms_enabled?: boolean | null
          mfa_enabled?: boolean
          mfa_method?: 'sms' | 'email' | 'totp' | null
          mfa_totp_secret?: string | null
          mfa_totp_pending_secret?: string | null
          invited_by?: string | null
          is_active?: boolean | null
          organization_id?: string | null
          onboarding_step?: 'welcome' | 'property' | 'compliance' | 'team' | 'done' | null
          onboarding_completed_at?: string | null
          profile_image_path?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'profiles_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      rooms: {
        Row: {
          id: string
          hotel_id: string
          number: string
          floor: number | null
          category_id: string | null
          nightly_rate: number | null
          weekly_rate: number | null
          monthly_rate: number | null
          annual_rate: number | null
          status:
            | 'available'
            | 'occupied'
            | 'maintenance'
            | 'needs_inspection'
            | 'cleaning'
            | null
          updated_at: string | null
          updated_by: string | null
          profile_image_path: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          number: string
          floor?: number | null
          category_id?: string | null
          nightly_rate?: number | null
          weekly_rate?: number | null
          monthly_rate?: number | null
          annual_rate?: number | null
          status?:
            | 'available'
            | 'occupied'
            | 'maintenance'
            | 'needs_inspection'
            | 'cleaning'
            | null
          updated_at?: string | null
          updated_by?: string | null
          profile_image_path?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          number?: string
          floor?: number | null
          category_id?: string | null
          nightly_rate?: number | null
          weekly_rate?: number | null
          monthly_rate?: number | null
          annual_rate?: number | null
          status?:
            | 'available'
            | 'occupied'
            | 'maintenance'
            | 'needs_inspection'
            | 'cleaning'
            | null
          updated_at?: string | null
          updated_by?: string | null
          profile_image_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'rooms_category_id_fkey'
            columns: ['category_id']
            isOneToOne: false
            referencedRelation: 'room_categories'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rooms_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      room_categories: {
        Row: {
          id: string
          hotel_id: string
          name: string
          default_nightly_rate: number
          default_weekly_rate: number | null
          default_monthly_rate: number | null
          default_annual_rate: number | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          name: string
          default_nightly_rate?: number
          default_weekly_rate?: number | null
          default_monthly_rate?: number | null
          default_annual_rate?: number | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          name?: string
          default_nightly_rate?: number
          default_weekly_rate?: number | null
          default_monthly_rate?: number | null
          default_annual_rate?: number | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'room_categories_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      hotel_guest_rules: {
        Row: {
          id: string
          hotel_id: string
          rule_text: string
          sort_order: number
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          rule_text: string
          sort_order?: number
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          rule_text?: string
          sort_order?: number
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'hotel_guest_rules_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      hotel_local_guide: {
        Row: {
          id: string
          hotel_id: string
          title: string
          body: string
          sort_order: number
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          title: string
          body: string
          sort_order?: number
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          title?: string
          body?: string
          sort_order?: number
          created_at?: string | null
        }
        Relationships: []
      }
      guest_requests: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string
          room_id: string | null
          request_type: 'housekeeping' | 'late_checkout' | 'extension' | 'self_checkout'
          note: string | null
          status: 'pending' | 'acknowledged' | 'completed' | 'declined'
          requested_date: string | null
          requested_time: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id: string
          room_id?: string | null
          request_type: 'housekeeping' | 'late_checkout' | 'extension' | 'self_checkout'
          note?: string | null
          status?: 'pending' | 'acknowledged' | 'completed' | 'declined'
          requested_date?: string | null
          requested_time?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string
          room_id?: string | null
          request_type?: 'housekeeping' | 'late_checkout' | 'extension' | 'self_checkout'
          note?: string | null
          status?: 'pending' | 'acknowledged' | 'completed' | 'declined'
          requested_date?: string | null
          requested_time?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      guest_feedback: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string
          complaint_id: string | null
          rating: number
          comment: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id: string
          complaint_id?: string | null
          rating: number
          comment?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string
          complaint_id?: string | null
          rating?: number
          comment?: string | null
          created_at?: string | null
        }
        Relationships: []
      }
      complaint_messages: {
        Row: {
          id: string
          complaint_id: string
          author_role: 'guest' | 'staff'
          author_id: string | null
          body: string
          created_at: string | null
          edited_at: string | null
        }
        Insert: {
          id?: string
          complaint_id: string
          author_role: 'guest' | 'staff'
          author_id?: string | null
          body: string
          created_at?: string | null
          edited_at?: string | null
        }
        Update: {
          id?: string
          complaint_id?: string
          author_role?: 'guest' | 'staff'
          author_id?: string | null
          body?: string
          created_at?: string | null
          edited_at?: string | null
        }
        Relationships: []
      }
      guest_conversation_messages: {
        Row: {
          id: string
          conversation_id: string
          author_role: 'guest' | 'staff'
          author_id: string | null
          body: string
          created_at: string | null
          edited_at: string | null
        }
        Insert: {
          id?: string
          conversation_id: string
          author_role: 'guest' | 'staff'
          author_id?: string | null
          body: string
          created_at?: string | null
          edited_at?: string | null
        }
        Update: {
          id?: string
          conversation_id?: string
          author_role?: 'guest' | 'staff'
          author_id?: string | null
          body?: string
          created_at?: string | null
          edited_at?: string | null
        }
        Relationships: []
      }
      guest_conversations: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string
          staff_last_read_at: string | null
          guest_last_read_at: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id: string
          staff_last_read_at?: string | null
          guest_last_read_at?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string
          staff_last_read_at?: string | null
          guest_last_read_at?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      guests: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          name: string
          email: string | null
          phone: string | null
          ghana_card_number: string | null
          id_document_type: string | null
          id_document_number: string | null
          id_document_country: string | null
          token: string | null
          token_expires_at: string | null
          check_in: string | null
          check_out: string | null
          guest_rules_accepted_version: number | null
          do_not_disturb: boolean
          portal_pin: string | null
          portal_pin_hash: string | null
          profile_image_path: string | null
          guest_photo_path: string | null
          guest_photo_mime: string | null
          pre_arrival_eta: string | null
          pre_arrival_notes: string | null
          pre_arrival_id_path: string | null
          pre_arrival_id_mime: string | null
          pre_arrival_submitted_at: string | null
          enrolled_by: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          name: string
          email?: string | null
          phone?: string | null
          ghana_card_number?: string | null
          id_document_type?: string | null
          id_document_number?: string | null
          id_document_country?: string | null
          token?: string | null
          token_expires_at?: string | null
          check_in?: string | null
          check_out?: string | null
          guest_rules_accepted_version?: number | null
          do_not_disturb?: boolean
          portal_pin?: string | null
          portal_pin_hash?: string | null
          profile_image_path?: string | null
          guest_photo_path?: string | null
          guest_photo_mime?: string | null
          pre_arrival_eta?: string | null
          pre_arrival_notes?: string | null
          pre_arrival_id_path?: string | null
          pre_arrival_id_mime?: string | null
          pre_arrival_submitted_at?: string | null
          enrolled_by?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          name?: string
          email?: string | null
          phone?: string | null
          ghana_card_number?: string | null
          id_document_type?: string | null
          id_document_number?: string | null
          id_document_country?: string | null
          token?: string | null
          token_expires_at?: string | null
          check_in?: string | null
          check_out?: string | null
          guest_rules_accepted_version?: number | null
          do_not_disturb?: boolean
          portal_pin?: string | null
          portal_pin_hash?: string | null
          profile_image_path?: string | null
          guest_photo_path?: string | null
          guest_photo_mime?: string | null
          pre_arrival_eta?: string | null
          pre_arrival_notes?: string | null
          pre_arrival_id_path?: string | null
          pre_arrival_id_mime?: string | null
          pre_arrival_submitted_at?: string | null
          enrolled_by?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'guests_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      reservations: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          guest_id: string | null
          guest_name: string
          check_in: string
          check_out: string
          status:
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
            | null
          channel:
            | 'airbnb'
            | 'booking_com'
            | 'direct'
            | 'walk_in'
            | 'other'
            | 'emergency_gap'
            | null
          rate_type: 'nightly' | 'weekly' | 'monthly' | 'annual' | null
          nightly_rate: number | null
          weekly_rate: number | null
          monthly_rate: number | null
          annual_rate: number | null
          total_amount: number | null
          discount_type: 'none' | 'percent' | 'fixed'
          discount_value: number
          discount_amount: number
          discount_reason: string | null
          payment_status:
            | 'unpaid'
            | 'deposit_paid'
            | 'pending'
            | 'partial'
            | 'paid'
            | 'overdue'
            | 'refunded'
            | 'complimentary'
            | null
          amount_paid: number | null
          deposit_amount: number | null
          payment_method:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          ical_uid: string | null
          ical_feed_id: string | null
          website_enquiry_id: string | null
          website_property_id: string | null
          checked_in_at: string | null
          checked_out_at: string | null
          folio_locked: boolean
          room_held_until: string | null
          created_by: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          guest_id?: string | null
          guest_name: string
          check_in: string
          check_out: string
          status?:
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
            | null
          channel?:
            | 'airbnb'
            | 'booking_com'
            | 'direct'
            | 'walk_in'
            | 'other'
            | 'emergency_gap'
            | null
          rate_type?: 'nightly' | 'weekly' | 'monthly' | 'annual' | null
          nightly_rate?: number | null
          weekly_rate?: number | null
          monthly_rate?: number | null
          annual_rate?: number | null
          total_amount?: number | null
          discount_type?: 'none' | 'percent' | 'fixed'
          discount_value?: number
          discount_amount?: number
          discount_reason?: string | null
          payment_status?:
            | 'unpaid'
            | 'deposit_paid'
            | 'pending'
            | 'partial'
            | 'paid'
            | 'overdue'
            | 'refunded'
            | 'complimentary'
            | null
          amount_paid?: number | null
          deposit_amount?: number | null
          payment_method?:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          ical_uid?: string | null
          ical_feed_id?: string | null
          website_enquiry_id?: string | null
          website_property_id?: string | null
          checked_in_at?: string | null
          checked_out_at?: string | null
          folio_locked?: boolean
          room_held_until?: string | null
          created_by?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          guest_id?: string | null
          guest_name?: string
          check_in?: string
          check_out?: string
          status?:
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
            | null
          channel?:
            | 'airbnb'
            | 'booking_com'
            | 'direct'
            | 'walk_in'
            | 'other'
            | 'emergency_gap'
            | null
          rate_type?: 'nightly' | 'weekly' | 'monthly' | 'annual' | null
          nightly_rate?: number | null
          weekly_rate?: number | null
          monthly_rate?: number | null
          annual_rate?: number | null
          total_amount?: number | null
          discount_type?: 'none' | 'percent' | 'fixed'
          discount_value?: number
          discount_amount?: number
          discount_reason?: string | null
          payment_status?:
            | 'unpaid'
            | 'deposit_paid'
            | 'pending'
            | 'partial'
            | 'paid'
            | 'overdue'
            | 'refunded'
            | 'complimentary'
            | null
          amount_paid?: number | null
          deposit_amount?: number | null
          payment_method?:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          ical_uid?: string | null
          ical_feed_id?: string | null
          website_enquiry_id?: string | null
          website_property_id?: string | null
          checked_in_at?: string | null
          checked_out_at?: string | null
          folio_locked?: boolean
          room_held_until?: string | null
          created_by?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'reservations_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      complaints: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          guest_id: string | null
          category:
            | 'plumbing'
            | 'electrical'
            | 'hvac'
            | 'furniture'
            | 'cleaning'
            | 'noise'
            | 'other'
          description: string
          priority: 'low' | 'medium' | 'high' | 'urgent' | null
          status:
            | 'open'
            | 'assigned'
            | 'in_progress'
            | 'pending_approval'
            | 'rejected'
            | 'resolved'
            | null
          assigned_to: string | null
          approval_stage: 'estimate' | 'completion' | null
          estimate_approved_at: string | null
          scheduled_visit_at: string | null
          scheduled_visit_by: 'guest' | 'manager' | 'owner' | 'technician' | null
          guest_completion_approved_at: string | null
          rejection_note: string | null
          submitted_at: string | null
          resolved_at: string | null
          sla_due_at: string | null
          guest_photo_path: string | null
          guest_photo_mime: string | null
          guest_last_read_at: string | null
          staff_last_read_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          guest_id?: string | null
          category:
            | 'plumbing'
            | 'electrical'
            | 'hvac'
            | 'furniture'
            | 'cleaning'
            | 'noise'
            | 'other'
          description: string
          priority?: 'low' | 'medium' | 'high' | 'urgent' | null
          status?:
            | 'open'
            | 'assigned'
            | 'in_progress'
            | 'pending_approval'
            | 'rejected'
            | 'resolved'
            | null
          assigned_to?: string | null
          approval_stage?: 'estimate' | 'completion' | null
          estimate_approved_at?: string | null
          scheduled_visit_at?: string | null
          scheduled_visit_by?: 'guest' | 'manager' | 'owner' | 'technician' | null
          guest_completion_approved_at?: string | null
          rejection_note?: string | null
          submitted_at?: string | null
          resolved_at?: string | null
          sla_due_at?: string | null
          guest_photo_path?: string | null
          guest_photo_mime?: string | null
          guest_last_read_at?: string | null
          staff_last_read_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          guest_id?: string | null
          category?:
            | 'plumbing'
            | 'electrical'
            | 'hvac'
            | 'furniture'
            | 'cleaning'
            | 'noise'
            | 'other'
          description?: string
          priority?: 'low' | 'medium' | 'high' | 'urgent' | null
          status?:
            | 'open'
            | 'assigned'
            | 'in_progress'
            | 'pending_approval'
            | 'rejected'
            | 'resolved'
            | null
          assigned_to?: string | null
          approval_stage?: 'estimate' | 'completion' | null
          estimate_approved_at?: string | null
          scheduled_visit_at?: string | null
          scheduled_visit_by?: 'guest' | 'manager' | 'owner' | 'technician' | null
          guest_completion_approved_at?: string | null
          rejection_note?: string | null
          submitted_at?: string | null
          resolved_at?: string | null
          sla_due_at?: string | null
          guest_photo_path?: string | null
          guest_photo_mime?: string | null
          guest_last_read_at?: string | null
          staff_last_read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'complaints_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'complaints_room_id_fkey'
            columns: ['room_id']
            isOneToOne: false
            referencedRelation: 'rooms'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'complaints_guest_id_fkey'
            columns: ['guest_id']
            isOneToOne: false
            referencedRelation: 'guests'
            referencedColumns: ['id']
          },
        ]
      }
      complaint_events: {
        Row: {
          id: string
          complaint_id: string
          actor_id: string | null
          actor_role: string | null
          event_type:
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
          note: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          complaint_id: string
          actor_id?: string | null
          actor_role?: string | null
          event_type:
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
          note?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          complaint_id?: string
          actor_id?: string | null
          actor_role?: string | null
          event_type?:
            | 'submitted'
            | 'assigned'
            | 'started'
            | 'completion_requested'
            | 'rejected'
            | 'resolved'
            | 'estimate_submitted'
            | 'estimate_approved'
          note?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'complaint_events_complaint_id_fkey'
            columns: ['complaint_id']
            isOneToOne: false
            referencedRelation: 'complaints'
            referencedColumns: ['id']
          },
        ]
      }
      complaint_estimates: {
        Row: {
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
        }
        Insert: {
          id?: string
          complaint_id: string
          hotel_id: string
          technician_id: string
          note?: string | null
          labour_cost?: number
          materials_total?: number
          total_cost?: number
          invoice_file_path?: string | null
          invoice_file_name?: string | null
          invoice_file_mime?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          complaint_id?: string
          hotel_id?: string
          technician_id?: string
          note?: string | null
          labour_cost?: number
          materials_total?: number
          total_cost?: number
          invoice_file_path?: string | null
          invoice_file_name?: string | null
          invoice_file_mime?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'complaint_estimates_complaint_id_fkey'
            columns: ['complaint_id']
            isOneToOne: true
            referencedRelation: 'complaints'
            referencedColumns: ['id']
          },
        ]
      }
      complaint_estimate_items: {
        Row: {
          id: string
          estimate_id: string
          material_name: string
          quantity: number
          unit_cost: number
          line_total: number
          sort_order: number
          inventory_item_id: string | null
        }
        Insert: {
          id?: string
          estimate_id: string
          material_name: string
          quantity?: number
          unit_cost?: number
          line_total?: number
          sort_order?: number
          inventory_item_id?: string | null
        }
        Update: {
          id?: string
          estimate_id?: string
          material_name?: string
          quantity?: number
          unit_cost?: number
          line_total?: number
          sort_order?: number
          inventory_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'complaint_estimate_items_estimate_id_fkey'
            columns: ['estimate_id']
            isOneToOne: false
            referencedRelation: 'complaint_estimates'
            referencedColumns: ['id']
          },
        ]
      }
      invoices: {
        Row: {
          id: string
          hotel_id: string
          reservation_id: string | null
          guest_id: string | null
          guest_name: string
          bill_to_name: string | null
          invoice_number: string | null
          subtotal: number
          discount_amount: number
          discount_reason: string | null
          vat_amount: number | null
          nhil_amount: number | null
          getfund_amount: number | null
          covid_levy_amount: number | null
          elevy_amount: number | null
          tourism_levy_amount: number
          tax_snapshot: Json | null
          guest_tax_id: string | null
          room_category_name: string | null
          billing_period_start: string | null
          billing_period_end: string | null
          total_amount: number
          payment_method:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          payment_status: 'pending' | 'partial' | 'paid' | 'overdue' | 'refunded' | null
          amount_paid: number | null
          issued_at: string | null
          due_at: string | null
          paid_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          reservation_id?: string | null
          guest_id?: string | null
          guest_name: string
          bill_to_name?: string | null
          invoice_number: string | null
          subtotal: number
          discount_amount?: number
          discount_reason?: string | null
          vat_amount?: number | null
          nhil_amount?: number | null
          getfund_amount?: number | null
          covid_levy_amount?: number | null
          elevy_amount?: number | null
          tourism_levy_amount?: number
          tax_snapshot?: Json | null
          guest_tax_id?: string | null
          room_category_name?: string | null
          billing_period_start?: string | null
          billing_period_end?: string | null
          total_amount: number
          payment_method?:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          payment_status?: 'pending' | 'partial' | 'paid' | 'overdue' | 'refunded' | null
          amount_paid?: number | null
          issued_at?: string | null
          due_at?: string | null
          paid_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          reservation_id?: string | null
          guest_id?: string | null
          guest_name?: string
          bill_to_name?: string | null
          subtotal?: number
          discount_amount?: number
          discount_reason?: string | null
          vat_amount?: number | null
          nhil_amount?: number | null
          getfund_amount?: number | null
          covid_levy_amount?: number | null
          elevy_amount?: number | null
          tourism_levy_amount?: number
          tax_snapshot?: Json | null
          guest_tax_id?: string | null
          room_category_name?: string | null
          billing_period_start?: string | null
          billing_period_end?: string | null
          total_amount?: number
          payment_method?:
            | 'mtn_momo'
            | 'telecel_cash'
            | 'airteltigo'
            | 'visa'
            | 'mastercard'
            | 'cash'
            | 'bank_transfer'
            | null
          payment_status?: 'pending' | 'partial' | 'paid' | 'overdue' | 'refunded' | null
          amount_paid?: number | null
          issued_at?: string | null
          due_at?: string | null
          paid_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'invoices_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'invoices_reservation_id_fkey'
            columns: ['reservation_id']
            isOneToOne: false
            referencedRelation: 'reservations'
            referencedColumns: ['id']
          },
        ]
      }
      housekeeping_tasks: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          task_type: 'clean' | 'inspect' | 'maintenance' | 'restock'
          status: 'todo' | 'in_progress' | 'done'
          priority: 'low' | 'medium' | 'high'
          assigned_to: string | null
          notes: string | null
          due_date: string | null
          created_by: string | null
          created_at: string | null
          completed_at: string | null
          started_at: string | null
          completed_by: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          task_type: 'clean' | 'inspect' | 'maintenance' | 'restock'
          status?: 'todo' | 'in_progress' | 'done'
          priority?: 'low' | 'medium' | 'high'
          assigned_to?: string | null
          notes?: string | null
          due_date?: string | null
          created_by?: string | null
          created_at?: string | null
          completed_at?: string | null
          started_at?: string | null
          completed_by?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          task_type?: 'clean' | 'inspect' | 'maintenance' | 'restock'
          status?: 'todo' | 'in_progress' | 'done'
          priority?: 'low' | 'medium' | 'high'
          assigned_to?: string | null
          notes?: string | null
          due_date?: string | null
          created_by?: string | null
          created_at?: string | null
          completed_at?: string | null
          started_at?: string | null
          completed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'housekeeping_tasks_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'housekeeping_tasks_room_id_fkey'
            columns: ['room_id']
            isOneToOne: false
            referencedRelation: 'rooms'
            referencedColumns: ['id']
          },
        ]
      }
      hotel_staff_assignments: {
        Row: {
          id: string
          profile_id: string
          hotel_id: string
          role: 'manager'
          assigned_by: string | null
          assigned_at: string
          is_active: boolean
        }
        Insert: {
          id?: string
          profile_id: string
          hotel_id: string
          role?: 'manager'
          assigned_by?: string | null
          assigned_at?: string
          is_active?: boolean
        }
        Update: {
          id?: string
          profile_id?: string
          hotel_id?: string
          role?: 'manager'
          assigned_by?: string | null
          assigned_at?: string
          is_active?: boolean
        }
        Relationships: [
          {
            foreignKeyName: 'hotel_staff_assignments_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'hotel_staff_assignments_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'hotel_staff_assignments_assigned_by_fkey'
            columns: ['assigned_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      staff_invites: {
        Row: {
          id: string
          hotel_id: string
          email: string
          phone: string | null
          role: 'manager' | 'technician' | 'receptionist'
          invited_by: string | null
          token: string
          accepted: boolean | null
          created_at: string | null
          expires_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          email: string
          phone?: string | null
          role: 'manager' | 'technician' | 'receptionist'
          invited_by?: string | null
          token?: string
          accepted?: boolean | null
          created_at?: string | null
          expires_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          email?: string
          phone?: string | null
          role?: 'manager' | 'technician' | 'receptionist'
          invited_by?: string | null
          token?: string
          accepted?: boolean | null
          created_at?: string | null
          expires_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'staff_invites_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      mfa_otp_challenges: {
        Row: {
          id: string
          user_id: string
          code_hash: string
          expires_at: string
          consumed_at: string | null
          pending_phone: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          code_hash: string
          expires_at: string
          consumed_at?: string | null
          pending_phone?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          code_hash?: string
          expires_at?: string
          consumed_at?: string | null
          pending_phone?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'mfa_otp_challenges_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      mfa_verified_sessions: {
        Row: {
          id: string
          user_id: string
          session_key: string
          session_id: string | null
          verified_at: string
          expires_at: string
        }
        Insert: {
          id?: string
          user_id: string
          session_key: string
          session_id?: string | null
          verified_at?: string
          expires_at: string
        }
        Update: {
          id?: string
          user_id?: string
          session_key?: string
          session_id?: string | null
          verified_at?: string
          expires_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'mfa_verified_sessions_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      audit_log: {
        Row: {
          id: string
          hotel_id: string
          actor_id: string | null
          actor_name: string | null
          entity_type: string
          entity_id: string | null
          action: string
          summary: string
          details: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          actor_id?: string | null
          actor_name?: string | null
          entity_type: string
          entity_id?: string | null
          action: string
          summary: string
          details?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          actor_id?: string | null
          actor_name?: string | null
          entity_type?: string
          entity_id?: string | null
          action?: string
          summary?: string
          details?: Json | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'audit_log_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      notification_log: {
        Row: {
          id: string
          hotel_id: string | null
          recipient_phone: string | null
          recipient_email: string | null
          channel: 'sms' | 'whatsapp' | 'email'
          template_key: string
          body: string
          provider: string | null
          provider_id: string | null
          status: 'sent' | 'failed' | 'skipped'
          error_message: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id?: string | null
          recipient_phone?: string | null
          recipient_email?: string | null
          channel: 'sms' | 'whatsapp' | 'email'
          template_key: string
          body: string
          provider?: string | null
          provider_id?: string | null
          status?: 'sent' | 'failed' | 'skipped'
          error_message?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string | null
          recipient_phone?: string | null
          recipient_email?: string | null
          channel?: 'sms' | 'whatsapp' | 'email'
          template_key?: string
          body?: string
          provider?: string | null
          provider_id?: string | null
          status?: 'sent' | 'failed' | 'skipped'
          error_message?: string | null
          created_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'notification_log_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      action_rate_limits: {
        Row: { id: string; rate_key: string; created_at: string | null }
        Insert: { id?: string; rate_key: string; created_at?: string | null }
        Update: { id?: string; rate_key?: string; created_at?: string | null }
        Relationships: []
      }
      organizations: {
        Row: {
          id: string
          name: string
          slug: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          slug: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          slug?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      organization_members: {
        Row: {
          id: string
          organization_id: string
          user_id: string
          role: 'owner' | 'billing'
          created_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          user_id: string
          role?: 'owner' | 'billing'
          created_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          user_id?: string
          role?: 'owner' | 'billing'
          created_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          id: string
          organization_id: string
          plan: 'trial' | 'starter' | 'growth' | 'enterprise'
          status: 'trialing' | 'active' | 'past_due' | 'cancelled'
          trial_ends_at: string
          current_period_end: string | null
          max_properties: number
          max_rooms_per_property: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          plan?: 'trial' | 'starter' | 'growth' | 'enterprise'
          status?: 'trialing' | 'active' | 'past_due' | 'cancelled'
          trial_ends_at?: string
          current_period_end?: string | null
          max_properties?: number
          max_rooms_per_property?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          plan?: 'trial' | 'starter' | 'growth' | 'enterprise'
          status?: 'trialing' | 'active' | 'past_due' | 'cancelled'
          trial_ends_at?: string
          current_period_end?: string | null
          max_properties?: number
          max_rooms_per_property?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      channel_ical_feeds: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          name: string
          provider: 'airbnb' | 'booking_com' | 'other'
          direction: 'import' | 'export'
          import_url: string | null
          export_token: string
          is_active: boolean
          last_sync_at: string | null
          last_sync_status: 'ok' | 'error' | 'pending' | null
          last_sync_message: string | null
          events_synced: number
          last_http_etag: string | null
          last_content_hash: string | null
          sync_lock_until: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          name: string
          provider: 'airbnb' | 'booking_com' | 'other'
          direction: 'import' | 'export'
          import_url?: string | null
          export_token?: string
          is_active?: boolean
          last_sync_at?: string | null
          last_sync_status?: 'ok' | 'error' | 'pending' | null
          last_sync_message?: string | null
          events_synced?: number
          last_http_etag?: string | null
          last_content_hash?: string | null
          sync_lock_until?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          name?: string
          provider?: 'airbnb' | 'booking_com' | 'other'
          direction?: 'import' | 'export'
          import_url?: string | null
          export_token?: string
          is_active?: boolean
          last_sync_at?: string | null
          last_sync_status?: 'ok' | 'error' | 'pending' | null
          last_sync_message?: string | null
          events_synced?: number
          last_http_etag?: string | null
          last_content_hash?: string | null
          sync_lock_until?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'channel_ical_feeds_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
        ]
      }
      website_listing_maps: {
        Row: {
          id: string
          hotel_id: string
          room_id: string | null
          room_category_id: string | null
          website_property_id: string
          website_slug: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          room_id?: string | null
          room_category_id?: string | null
          website_property_id: string
          website_slug?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          room_id?: string | null
          room_category_id?: string | null
          website_property_id?: string
          website_slug?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'website_listing_maps_hotel_id_fkey'
            columns: ['hotel_id']
            isOneToOne: false
            referencedRelation: 'hotels'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'website_listing_maps_room_id_fkey'
            columns: ['room_id']
            isOneToOne: false
            referencedRelation: 'rooms'
            referencedColumns: ['id']
          },
        ]
      }
      guest_charges: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string
          reservation_id: string | null
          description: string
          amount: number
          charge_type: 'room' | 'incidental' | 'tax' | 'deposit' | 'adjustment' | 'discount'
          posted_by: string | null
          invoice_id: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id: string
          reservation_id?: string | null
          description: string
          amount: number
          charge_type?: 'room' | 'incidental' | 'tax' | 'deposit' | 'adjustment' | 'discount'
          posted_by?: string | null
          invoice_id?: string | null
          created_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string
          reservation_id?: string | null
          description?: string
          amount?: number
          charge_type?: 'room' | 'incidental' | 'tax' | 'deposit' | 'adjustment' | 'discount'
          posted_by?: string | null
          invoice_id?: string | null
          created_at?: string | null
        }
        Relationships: []
      }
      night_audits: {
        Row: {
          id: string
          hotel_id: string
          business_date: string
          closed_by: string | null
          rooms_occupied: number
          rooms_available: number
          arrivals: number
          departures: number
          revenue_posted: number
          notes: string | null
          closed_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          business_date: string
          closed_by?: string | null
          rooms_occupied?: number
          rooms_available?: number
          arrivals?: number
          departures?: number
          revenue_posted?: number
          notes?: string | null
          closed_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          business_date?: string
          closed_by?: string | null
          rooms_occupied?: number
          rooms_available?: number
          arrivals?: number
          departures?: number
          revenue_posted?: number
          notes?: string | null
          closed_at?: string | null
        }
        Relationships: []
      }
      period_audits: {
        Row: {
          id: string
          hotel_id: string
          period_type: 'monthly' | 'yearly'
          period_year: number
          period_month: number | null
          period_key: string
          closed_by: string | null
          rooms_occupied: number
          rooms_available: number
          arrivals: number
          departures: number
          revenue_posted: number
          night_audits_count: number
          notes: string | null
          closed_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          period_type: 'monthly' | 'yearly'
          period_year: number
          period_month?: number | null
          period_key: string
          closed_by?: string | null
          rooms_occupied?: number
          rooms_available?: number
          arrivals?: number
          departures?: number
          revenue_posted?: number
          night_audits_count?: number
          notes?: string | null
          closed_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          period_type?: 'monthly' | 'yearly'
          period_year?: number
          period_month?: number | null
          period_key?: string
          closed_by?: string | null
          rooms_occupied?: number
          rooms_available?: number
          arrivals?: number
          departures?: number
          revenue_posted?: number
          night_audits_count?: number
          notes?: string | null
          closed_at?: string | null
        }
        Relationships: []
      }
      payment_records: {
        Row: {
          id: string
          hotel_id: string
          invoice_id: string | null
          reservation_id: string | null
          guest_id: string | null
          provider: 'paystack' | 'hubtel' | 'manual'
          provider_reference: string | null
          amount: number
          currency: string
          status: 'pending' | 'success' | 'failed' | 'refunded' | 'voided'
          metadata: Json | null
          idempotency_key: string | null
          created_at: string | null
          completed_at: string | null
        }
        Insert: {
          id?: string
          hotel_id: string
          invoice_id?: string | null
          reservation_id?: string | null
          guest_id?: string | null
          provider: 'paystack' | 'hubtel' | 'manual'
          provider_reference?: string | null
          amount: number
          currency?: string
          status?: 'pending' | 'success' | 'failed' | 'refunded' | 'voided'
          metadata?: Json | null
          idempotency_key?: string | null
          created_at?: string | null
          completed_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string
          invoice_id?: string | null
          reservation_id?: string | null
          guest_id?: string | null
          provider?: 'paystack' | 'hubtel' | 'manual'
          provider_reference?: string | null
          amount?: number
          currency?: string
          status?: 'pending' | 'success' | 'failed' | 'refunded' | 'voided'
          metadata?: Json | null
          idempotency_key?: string | null
          created_at?: string | null
          completed_at?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string | null
          reservation_id: string | null
          invoice_id: string | null
          provider: 'paystack'
          provider_reference: string
          provider_transaction_id: string | null
          amount: number
          currency: string
          channel: string | null
          status: 'pending' | 'success' | 'failed' | 'abandoned' | 'refunded'
          initiated_by: string | null
          guest_portal_initiated: boolean
          authorization_url: string | null
          raw_webhook_payload: Json | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id?: string | null
          reservation_id?: string | null
          invoice_id?: string | null
          provider: 'paystack'
          provider_reference: string
          provider_transaction_id?: string | null
          amount: number
          currency?: string
          channel?: string | null
          status?: 'pending' | 'success' | 'failed' | 'abandoned' | 'refunded'
          initiated_by?: string | null
          guest_portal_initiated?: boolean
          authorization_url?: string | null
          raw_webhook_payload?: Json | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string | null
          reservation_id?: string | null
          invoice_id?: string | null
          provider?: 'paystack'
          provider_reference?: string
          provider_transaction_id?: string | null
          amount?: number
          currency?: string
          channel?: string | null
          status?: 'pending' | 'success' | 'failed' | 'abandoned' | 'refunded'
          initiated_by?: string | null
          guest_portal_initiated?: boolean
          authorization_url?: string | null
          raw_webhook_payload?: Json | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_integrations: {
        Row: {
          id: string
          hotel_id: string
          provider: 'hikvision'
          enabled: boolean
          agent_token_hash: string | null
          agent_token_prefix: string | null
          agent_last_seen_at: string | null
          agent_version: string | null
          agent_hostname: string | null
          device_credential_mode: 'local' | 'cloud'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          provider?: 'hikvision'
          enabled?: boolean
          agent_token_hash?: string | null
          agent_token_prefix?: string | null
          agent_last_seen_at?: string | null
          agent_version?: string | null
          agent_hostname?: string | null
          device_credential_mode?: 'local' | 'cloud'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          provider?: 'hikvision'
          enabled?: boolean
          agent_token_hash?: string | null
          agent_token_prefix?: string | null
          agent_last_seen_at?: string | null
          agent_version?: string | null
          agent_hostname?: string | null
          device_credential_mode?: 'local' | 'cloud'
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_devices: {
        Row: {
          id: string
          hotel_id: string
          device_key: string
          label: string
          model: string | null
          serial_number: string | null
          firmware: string | null
          last_seen_at: string | null
          is_online: boolean
          host: string | null
          port: number | null
          username: string | null
          use_https: boolean
          managed_in_cloud: boolean
          device_role: 'door' | 'enrollment' | 'attendance'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          device_key: string
          label: string
          model?: string | null
          serial_number?: string | null
          firmware?: string | null
          last_seen_at?: string | null
          is_online?: boolean
          host?: string | null
          port?: number | null
          username?: string | null
          use_https?: boolean
          managed_in_cloud?: boolean
          device_role?: 'door' | 'enrollment' | 'attendance'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          device_key?: string
          label?: string
          model?: string | null
          serial_number?: string | null
          firmware?: string | null
          last_seen_at?: string | null
          is_online?: boolean
          host?: string | null
          port?: number | null
          username?: string | null
          use_https?: boolean
          managed_in_cloud?: boolean
          device_role?: 'door' | 'enrollment' | 'attendance'
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_device_secrets: {
        Row: {
          device_id: string
          hotel_id: string
          password_encrypted: string
          updated_at: string
        }
        Insert: {
          device_id: string
          hotel_id: string
          password_encrypted: string
          updated_at?: string
        }
        Update: {
          device_id?: string
          hotel_id?: string
          password_encrypted?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_points: {
        Row: {
          id: string
          hotel_id: string
          device_key: string
          door_no: number
          label: string
          zone: 'unit' | 'lobby' | 'gate' | 'elevator' | 'gym' | 'other'
          room_id: string | null
          grants_shared_access: boolean
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          device_key: string
          door_no?: number
          label: string
          zone?: 'unit' | 'lobby' | 'gate' | 'elevator' | 'gym' | 'other'
          room_id?: string | null
          grants_shared_access?: boolean
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          device_key?: string
          door_no?: number
          label?: string
          zone?: 'unit' | 'lobby' | 'gate' | 'elevator' | 'gym' | 'other'
          room_id?: string | null
          grants_shared_access?: boolean
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_credentials: {
        Row: {
          id: string
          hotel_id: string
          guest_id: string | null
          reservation_id: string | null
          person_type:
            | 'tenant'
            | 'owner'
            | 'manager'
            | 'receptionist'
            | 'housekeeping'
            | 'security'
            | 'maintenance'
            | 'other_staff'
            | 'technical_admin'
          profile_id: string | null
          staff_status: 'active' | 'suspended' | 'on_leave' | 'terminated' | null
          access_policy_id: string | null
          employee_no: string
          display_name: string
          card_no: string | null
          has_pin: boolean
          has_face: boolean
          has_fingerprint: boolean
          valid_from: string
          valid_to: string
          status: 'pending' | 'active' | 'revoking' | 'revoked' | 'error'
          sync_status: 'pending' | 'synced' | 'failed'
          last_error: string | null
          last_synced_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          guest_id?: string | null
          reservation_id?: string | null
          person_type?:
            | 'tenant'
            | 'owner'
            | 'manager'
            | 'receptionist'
            | 'housekeeping'
            | 'security'
            | 'maintenance'
            | 'other_staff'
            | 'technical_admin'
          profile_id?: string | null
          staff_status?: 'active' | 'suspended' | 'on_leave' | 'terminated' | null
          access_policy_id?: string | null
          employee_no: string
          display_name: string
          card_no?: string | null
          has_pin?: boolean
          has_face?: boolean
          has_fingerprint?: boolean
          valid_from: string
          valid_to: string
          status?: 'pending' | 'active' | 'revoking' | 'revoked' | 'error'
          sync_status?: 'pending' | 'synced' | 'failed'
          last_error?: string | null
          last_synced_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          guest_id?: string | null
          reservation_id?: string | null
          person_type?:
            | 'tenant'
            | 'owner'
            | 'manager'
            | 'receptionist'
            | 'housekeeping'
            | 'security'
            | 'maintenance'
            | 'other_staff'
            | 'technical_admin'
          profile_id?: string | null
          staff_status?: 'active' | 'suspended' | 'on_leave' | 'terminated' | null
          access_policy_id?: string | null
          employee_no?: string
          display_name?: string
          card_no?: string | null
          has_pin?: boolean
          has_face?: boolean
          has_fingerprint?: boolean
          valid_from?: string
          valid_to?: string
          status?: 'pending' | 'active' | 'revoking' | 'revoked' | 'error'
          sync_status?: 'pending' | 'synced' | 'failed'
          last_error?: string | null
          last_synced_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_policies: {
        Row: {
          id: string
          hotel_id: string
          code: string
          name: string
          audience: 'staff' | 'guest'
          assignable_by_manager: boolean
          is_system: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          code: string
          name: string
          audience?: 'staff' | 'guest'
          assignable_by_manager?: boolean
          is_system?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          code?: string
          name?: string
          audience?: 'staff' | 'guest'
          assignable_by_manager?: boolean
          is_system?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_policy_points: {
        Row: {
          id: string
          hotel_id: string
          policy_id: string
          access_point_id: string
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          policy_id: string
          access_point_id: string
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          policy_id?: string
          access_point_id?: string
          created_at?: string
        }
        Relationships: []
      }
      attendance_records: {
        Row: {
          id: string
          hotel_id: string
          credential_id: string | null
          profile_id: string | null
          employee_no: string
          display_name: string | null
          event_type: 'clock_in' | 'clock_out' | 'unknown'
          occurred_at: string
          device_key: string | null
          raw_ref: string | null
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          credential_id?: string | null
          profile_id?: string | null
          employee_no: string
          display_name?: string | null
          event_type?: 'clock_in' | 'clock_out' | 'unknown'
          occurred_at: string
          device_key?: string | null
          raw_ref?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          credential_id?: string | null
          profile_id?: string | null
          employee_no?: string
          display_name?: string | null
          event_type?: 'clock_in' | 'clock_out' | 'unknown'
          occurred_at?: string
          device_key?: string | null
          raw_ref?: string | null
          created_at?: string
        }
        Relationships: []
      }
      access_jobs: {
        Row: {
          id: string
          hotel_id: string
          credential_id: string | null
          job_type:
            | 'provision'
            | 'revoke'
            | 'update_validity'
            | 'assign_card'
            | 'unlock'
            | 'sync_device'
            | 'enroll_card_capture'
            | 'enroll_face_capture'
            | 'enroll_fingerprint_capture'
            | 'pull_attendance'
            | 'pull_attendance'
          status: 'pending' | 'claimed' | 'succeeded' | 'failed' | 'dead' | 'cancelled'
          priority: number
          payload: Json
          result: Json | null
          idempotency_key: string | null
          attempts: number
          max_attempts: number
          next_retry_at: string
          claimed_at: string | null
          claimed_by: string | null
          last_error: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          credential_id?: string | null
          job_type:
            | 'provision'
            | 'revoke'
            | 'update_validity'
            | 'assign_card'
            | 'unlock'
            | 'sync_device'
            | 'enroll_card_capture'
            | 'enroll_face_capture'
            | 'enroll_fingerprint_capture'
            | 'pull_attendance'
          status?: 'pending' | 'claimed' | 'succeeded' | 'failed' | 'dead' | 'cancelled'
          priority?: number
          payload?: Json
          result?: Json | null
          idempotency_key?: string | null
          attempts?: number
          max_attempts?: number
          next_retry_at?: string
          claimed_at?: string | null
          claimed_by?: string | null
          last_error?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          credential_id?: string | null
          job_type?:
            | 'provision'
            | 'revoke'
            | 'update_validity'
            | 'assign_card'
            | 'unlock'
            | 'sync_device'
            | 'enroll_card_capture'
            | 'enroll_face_capture'
            | 'enroll_fingerprint_capture'
            | 'pull_attendance'
          status?: 'pending' | 'claimed' | 'succeeded' | 'failed' | 'dead' | 'cancelled'
          priority?: number
          payload?: Json
          result?: Json | null
          idempotency_key?: string | null
          attempts?: number
          max_attempts?: number
          next_retry_at?: string
          claimed_at?: string | null
          claimed_by?: string | null
          last_error?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      access_events: {
        Row: {
          id: string
          hotel_id: string
          device_key: string | null
          door_no: number | null
          employee_no: string | null
          guest_id: string | null
          event_type: string
          success: boolean
          raw: Json | null
          occurred_at: string
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          device_key?: string | null
          door_no?: number | null
          employee_no?: string | null
          guest_id?: string | null
          event_type: string
          success?: boolean
          raw?: Json | null
          occurred_at?: string
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          device_key?: string | null
          door_no?: number | null
          employee_no?: string | null
          guest_id?: string | null
          event_type?: string
          success?: boolean
          raw?: Json | null
          occurred_at?: string
          created_at?: string
        }
        Relationships: []
      }
      notification_outbox: {
        Row: {
          id: string
          hotel_id: string | null
          channel: 'sms' | 'email' | 'whatsapp'
          recipient: string
          template_key: string
          payload: Json
          idempotency_key: string | null
          status: 'pending' | 'processing' | 'sent' | 'failed' | 'dead'
          attempts: number
          max_attempts: number
          next_retry_at: string | null
          last_error: string | null
          provider_id: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          hotel_id?: string | null
          channel: 'sms' | 'email' | 'whatsapp'
          recipient: string
          template_key: string
          payload: Json
          idempotency_key?: string | null
          status?: 'pending' | 'processing' | 'sent' | 'failed' | 'dead'
          attempts?: number
          max_attempts?: number
          next_retry_at?: string | null
          last_error?: string | null
          provider_id?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          hotel_id?: string | null
          channel?: 'sms' | 'email' | 'whatsapp'
          recipient?: string
          template_key?: string
          payload?: Json
          idempotency_key?: string | null
          status?: 'pending' | 'processing' | 'sent' | 'failed' | 'dead'
          attempts?: number
          max_attempts?: number
          next_retry_at?: string | null
          last_error?: string | null
          provider_id?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      expenses: {
        Row: {
          id: string
          hotel_id: string
          category: string
          description: string
          amount: number
          expense_date: string
          vendor: string | null
          payment_status: 'pending' | 'paid'
          created_by: string | null
          created_at: string
          updated_at: string
          inventory_item_id: string | null
          quantity_received: number | null
        }
        Insert: {
          id?: string
          hotel_id: string
          category: string
          description: string
          amount: number
          expense_date?: string
          vendor?: string | null
          payment_status?: 'pending' | 'paid'
          created_by?: string | null
          created_at?: string
          updated_at?: string
          inventory_item_id?: string | null
          quantity_received?: number | null
        }
        Update: {
          id?: string
          hotel_id?: string
          category?: string
          description?: string
          amount?: number
          expense_date?: string
          vendor?: string | null
          payment_status?: 'pending' | 'paid'
          created_by?: string | null
          created_at?: string
          updated_at?: string
          inventory_item_id?: string | null
          quantity_received?: number | null
        }
        Relationships: []
      }
      payroll_settings: {
        Row: {
          id: string
          hotel_id: string
          default_cycle: 'monthly' | 'biweekly' | 'weekly'
          post_expense_on_paid: boolean
          ssnit_employee_rate: number
          ssnit_employer_rate: number
          ssnit_mode: 'always' | 'when_number' | 'never'
          paye_mode: 'always' | 'when_tin' | 'never'
          ssnit_max_insurable: number
          ssnit_min_insurable: number
          require_submit_before_approve: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          default_cycle?: 'monthly' | 'biweekly' | 'weekly'
          post_expense_on_paid?: boolean
          ssnit_employee_rate?: number
          ssnit_employer_rate?: number
          ssnit_mode?: 'always' | 'when_number' | 'never'
          paye_mode?: 'always' | 'when_tin' | 'never'
          ssnit_max_insurable?: number
          ssnit_min_insurable?: number
          require_submit_before_approve?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          default_cycle?: 'monthly' | 'biweekly' | 'weekly'
          post_expense_on_paid?: boolean
          ssnit_employee_rate?: number
          ssnit_employer_rate?: number
          ssnit_mode?: 'always' | 'when_number' | 'never'
          paye_mode?: 'always' | 'when_tin' | 'never'
          ssnit_max_insurable?: number
          ssnit_min_insurable?: number
          require_submit_before_approve?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      employee_compensation: {
        Row: {
          id: string
          hotel_id: string
          profile_id: string | null
          display_name: string | null
          job_title: string | null
          phone: string | null
          pay_type: 'salary' | 'daily' | 'hourly'
          base_amount: number
          currency: string
          momo_number: string | null
          bank_name: string | null
          bank_account: string | null
          tin: string | null
          ssnit_number: string | null
          hire_date: string | null
          payroll_active: boolean
          notes: string | null
          provident_rate: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          profile_id?: string | null
          display_name?: string | null
          job_title?: string | null
          phone?: string | null
          pay_type?: 'salary' | 'daily' | 'hourly'
          base_amount?: number
          currency?: string
          momo_number?: string | null
          bank_name?: string | null
          bank_account?: string | null
          tin?: string | null
          ssnit_number?: string | null
          hire_date?: string | null
          payroll_active?: boolean
          notes?: string | null
          provident_rate?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          profile_id?: string | null
          display_name?: string | null
          job_title?: string | null
          phone?: string | null
          pay_type?: 'salary' | 'daily' | 'hourly'
          base_amount?: number
          currency?: string
          momo_number?: string | null
          bank_name?: string | null
          bank_account?: string | null
          tin?: string | null
          ssnit_number?: string | null
          hire_date?: string | null
          payroll_active?: boolean
          notes?: string | null
          provident_rate?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      pay_periods: {
        Row: {
          id: string
          hotel_id: string
          cycle: 'monthly' | 'biweekly' | 'weekly'
          period_start: string
          period_end: string
          status: 'open' | 'closed'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          cycle?: 'monthly' | 'biweekly' | 'weekly'
          period_start: string
          period_end: string
          status?: 'open' | 'closed'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          cycle?: 'monthly' | 'biweekly' | 'weekly'
          period_start?: string
          period_end?: string
          status?: 'open' | 'closed'
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      pay_runs: {
        Row: {
          id: string
          hotel_id: string
          pay_period_id: string
          status: 'draft' | 'pending_approval' | 'approved' | 'paid' | 'void'
          total_base: number
          total_commission: number
          total_allowances: number
          total_deductions: number
          total_net: number
          total_ssnit_employee: number
          total_ssnit_employer: number
          total_paye: number
          employee_count: number
          notes: string | null
          created_by: string | null
          approved_by: string | null
          approved_at: string | null
          paid_by: string | null
          paid_at: string | null
          expense_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          pay_period_id: string
          status?: 'draft' | 'pending_approval' | 'approved' | 'paid' | 'void'
          total_base?: number
          total_commission?: number
          total_allowances?: number
          total_deductions?: number
          total_net?: number
          total_ssnit_employee?: number
          total_ssnit_employer?: number
          total_paye?: number
          employee_count?: number
          notes?: string | null
          created_by?: string | null
          approved_by?: string | null
          approved_at?: string | null
          paid_by?: string | null
          paid_at?: string | null
          expense_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          pay_period_id?: string
          status?: 'draft' | 'pending_approval' | 'approved' | 'paid' | 'void'
          total_base?: number
          total_commission?: number
          total_allowances?: number
          total_deductions?: number
          total_net?: number
          total_ssnit_employee?: number
          total_ssnit_employer?: number
          total_paye?: number
          employee_count?: number
          notes?: string | null
          created_by?: string | null
          approved_by?: string | null
          approved_at?: string | null
          paid_by?: string | null
          paid_at?: string | null
          expense_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      pay_run_lines: {
        Row: {
          id: string
          hotel_id: string
          pay_run_id: string
          profile_id: string | null
          compensation_id: string | null
          worker_name: string | null
          worker_role: string | null
          worker_phone: string | null
          base_pay: number
          commission: number
          allowances: number
          deductions: number
          ssnit_employee: number
          ssnit_employer: number
          paye: number
          net_pay: number
          status: 'unpaid' | 'paid' | 'excluded'
          override_reason: string | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          pay_run_id: string
          profile_id?: string | null
          compensation_id?: string | null
          worker_name?: string | null
          worker_role?: string | null
          worker_phone?: string | null
          base_pay?: number
          commission?: number
          allowances?: number
          deductions?: number
          ssnit_employee?: number
          ssnit_employer?: number
          paye?: number
          net_pay?: number
          status?: 'unpaid' | 'paid' | 'excluded'
          override_reason?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          pay_run_id?: string
          profile_id?: string | null
          compensation_id?: string | null
          worker_name?: string | null
          worker_role?: string | null
          worker_phone?: string | null
          base_pay?: number
          commission?: number
          allowances?: number
          deductions?: number
          ssnit_employee?: number
          ssnit_employer?: number
          paye?: number
          net_pay?: number
          status?: 'unpaid' | 'paid' | 'excluded'
          override_reason?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      commission_rules: {
        Row: {
          id: string
          hotel_id: string
          name: string
          trigger: 'housekeeping_complete' | 'manual' | 'reservation_created' | 'complaint_resolved'
          rate_type: 'flat' | 'percent'
          rate_value: number
          percent_base_amount: number
          percent_source: 'fixed' | 'room_nightly'
          task_type: 'clean' | 'inspect' | 'maintenance' | 'restock' | null
          role_filter: 'manager' | 'technician' | 'receptionist' | null
          active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          name?: string
          trigger?: 'housekeeping_complete' | 'manual' | 'reservation_created' | 'complaint_resolved'
          rate_type?: 'flat' | 'percent'
          rate_value?: number
          percent_base_amount?: number
          percent_source?: 'fixed' | 'room_nightly'
          task_type?: 'clean' | 'inspect' | 'maintenance' | 'restock' | null
          role_filter?: 'manager' | 'technician' | 'receptionist' | null
          active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          name?: string
          trigger?: 'housekeeping_complete' | 'manual' | 'reservation_created' | 'complaint_resolved'
          rate_type?: 'flat' | 'percent'
          rate_value?: number
          percent_base_amount?: number
          percent_source?: 'fixed' | 'room_nightly'
          task_type?: 'clean' | 'inspect' | 'maintenance' | 'restock' | null
          role_filter?: 'manager' | 'technician' | 'receptionist' | null
          active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      commission_entries: {
        Row: {
          id: string
          hotel_id: string
          profile_id: string
          rule_id: string | null
          source_type: 'housekeeping_task' | 'manual' | 'reservation' | 'complaint'
          source_id: string | null
          description: string
          amount: number
          accrued_on: string
          pay_period_id: string | null
          pay_run_line_id: string | null
          status: 'accrued' | 'included' | 'void'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          profile_id: string
          rule_id?: string | null
          source_type?: 'housekeeping_task' | 'manual' | 'reservation' | 'complaint'
          source_id?: string | null
          description: string
          amount: number
          accrued_on?: string
          pay_period_id?: string | null
          pay_run_line_id?: string | null
          status?: 'accrued' | 'included' | 'void'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          profile_id?: string
          rule_id?: string | null
          source_type?: 'housekeeping_task' | 'manual' | 'reservation' | 'complaint'
          source_id?: string | null
          description?: string
          amount?: number
          accrued_on?: string
          pay_period_id?: string | null
          pay_run_line_id?: string | null
          status?: 'accrued' | 'included' | 'void'
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      payroll_advances: {
        Row: {
          id: string
          hotel_id: string
          profile_id: string | null
          compensation_id: string | null
          amount: number
          description: string
          issued_on: string
          status: 'open' | 'recovered' | 'void'
          recovered_pay_run_line_id: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          profile_id?: string | null
          compensation_id?: string | null
          amount: number
          description: string
          issued_on?: string
          status?: 'open' | 'recovered' | 'void'
          recovered_pay_run_line_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          profile_id?: string | null
          compensation_id?: string | null
          amount?: number
          description?: string
          issued_on?: string
          status?: 'open' | 'recovered' | 'void'
          recovered_pay_run_line_id?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      inventory_items: {
        Row: {
          id: string
          hotel_id: string
          name: string
          category: string
          quantity_in_stock: number
          reorder_level: number
          unit: string
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          name: string
          category?: string
          quantity_in_stock?: number
          reorder_level?: number
          unit?: string
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          name?: string
          category?: string
          quantity_in_stock?: number
          reorder_level?: number
          unit?: string
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      inventory_movements: {
        Row: {
          id: string
          hotel_id: string
          item_id: string
          delta: number
          quantity_after: number
          reason: string
          note: string | null
          created_by: string | null
          housekeeping_task_id: string | null
          complaint_id: string | null
          expense_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          item_id: string
          delta: number
          quantity_after: number
          reason: string
          note?: string | null
          created_by?: string | null
          housekeeping_task_id?: string | null
          complaint_id?: string | null
          expense_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          item_id?: string
          delta?: number
          quantity_after?: number
          reason?: string
          note?: string | null
          created_by?: string | null
          housekeeping_task_id?: string | null
          complaint_id?: string | null
          expense_id?: string | null
          created_at?: string
        }
        Relationships: []
      }
      staff_conversations: {
        Row: {
          id: string
          hotel_id: string
          conversation_type: 'dm' | 'group'
          name: string | null
          dm_key: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          conversation_type: 'dm' | 'group'
          name?: string | null
          dm_key?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          conversation_type?: 'dm' | 'group'
          name?: string | null
          dm_key?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      staff_conversation_members: {
        Row: {
          conversation_id: string
          profile_id: string
          last_read_at: string | null
          joined_at: string
        }
        Insert: {
          conversation_id: string
          profile_id: string
          last_read_at?: string | null
          joined_at?: string
        }
        Update: {
          conversation_id?: string
          profile_id?: string
          last_read_at?: string | null
          joined_at?: string
        }
        Relationships: []
      }
      staff_conversation_messages: {
        Row: {
          id: string
          conversation_id: string
          author_id: string
          body: string
          created_at: string
          edited_at: string | null
        }
        Insert: {
          id?: string
          conversation_id: string
          author_id: string
          body: string
          created_at?: string
          edited_at?: string | null
        }
        Update: {
          id?: string
          conversation_id?: string
          author_id?: string
          body?: string
          created_at?: string
          edited_at?: string | null
        }
        Relationships: []
      }
      ops_calendar_events: {
        Row: {
          id: string
          hotel_id: string
          title: string
          category: string
          starts_at: string
          ends_at: string | null
          all_day: boolean
          room_id: string | null
          reservation_id: string | null
          notes: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          hotel_id: string
          title: string
          category?: string
          starts_at: string
          ends_at?: string | null
          all_day?: boolean
          room_id?: string | null
          reservation_id?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          hotel_id?: string
          title?: string
          category?: string
          starts_at?: string
          ends_at?: string | null
          all_day?: boolean
          room_id?: string | null
          reservation_id?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
        }
        Relationships: []
      }
      reservation_events: {
        Row: {
          id: string
          reservation_id: string
          hotel_id: string
          event_type: string
          from_status: string | null
          to_status: string | null
          actor_id: string | null
          actor_role: string | null
          payload: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          reservation_id: string
          hotel_id: string
          event_type: string
          from_status?: string | null
          to_status?: string | null
          actor_id?: string | null
          actor_role?: string | null
          payload?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          reservation_id?: string
          hotel_id?: string
          event_type?: string
          from_status?: string | null
          to_status?: string | null
          actor_id?: string | null
          actor_role?: string | null
          payload?: Json | null
          created_at?: string
        }
        Relationships: []
      }
      reservation_holds: {
        Row: {
          reservation_id: string
          expires_at: string
          hold_source: 'online' | 'phone' | 'agent'
          released_at: string | null
        }
        Insert: {
          reservation_id: string
          expires_at: string
          hold_source: 'online' | 'phone' | 'agent'
          released_at?: string | null
        }
        Update: {
          reservation_id?: string
          expires_at?: string
          hold_source?: 'online' | 'phone' | 'agent'
          released_at?: string | null
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      allocate_invoice_number: { Args: { p_hotel_id: string }; Returns: string }
      app_schema_revision: { Args: Record<string, never>; Returns: string }
      apply_pay_run_status: {
        Args: {
          p_run_id: string
          p_hotel_id: string
          p_status: string
          p_actor_id: string
          p_expense_id?: string | null
        }
        Returns: Json
      }
      auth_hotel_id: { Args: Record<string, never>; Returns: string }
      auth_role: { Args: Record<string, never>; Returns: string }
      transition_reservation_status: {
        Args: {
          p_reservation_id: string
          p_hotel_id: string
          p_to_status: string
          p_event_type: string
          p_actor_id?: string | null
          p_actor_role?: string | null
          p_payload?: Json
          p_room_status?: string | null
          p_room_updated_by?: string | null
          p_hold_source?: string | null
          p_hold_minutes?: number | null
          p_expected_from?: string | null
          p_room_id?: string | null
        }
        Returns: Json
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row']
