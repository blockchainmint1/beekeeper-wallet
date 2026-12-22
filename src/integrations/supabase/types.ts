export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      app_releases: {
        Row: {
          build_number: number | null
          created_at: string
          download_url: string | null
          id: string
          ipfs_cid: string | null
          mandatory: boolean
          notes: string | null
          platform: string
          released_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          build_number?: number | null
          created_at?: string
          download_url?: string | null
          id?: string
          ipfs_cid?: string | null
          mandatory?: boolean
          notes?: string | null
          platform: string
          released_at?: string
          version: string
        }
        Update: {
          build_number?: number | null
          created_at?: string
          download_url?: string | null
          id?: string
          ipfs_cid?: string | null
          mandatory?: boolean
          notes?: string | null
          platform?: string
          released_at?: string
          version?: string
        }
        Relationships: []
      }
      cashout_account_owners: {
        Row: {
          account_ref: string
          created_at: string
          txc_address: string
        }
        ComputedFields: never
        Insert: {
          account_ref: string
          created_at?: string
          txc_address: string
        }
        Update: {
          account_ref?: string
          created_at?: string
          txc_address?: string
        }
        Relationships: []
      }
      cashout_order_status: {
        Row: {
          created_at: string
          detail: string | null
          payout_usd: number | null
          reference: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          payout_usd?: number | null
          reference: string
          status: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          payout_usd?: number | null
          reference?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      topup_customers: {
        Row: {
          base_address: string | null
          bridge_customer_id: string | null
          created_at: string
          destination_address: string | null
          destination_currency: string | null
          destination_rail: string | null
          env: string
          id: string
          kyc_link_id: string | null
          txc_address: string
          updated_at: string
          virtual_account_id: string | null
        }
        ComputedFields: never
        Insert: {
          base_address?: string | null
          bridge_customer_id?: string | null
          created_at?: string
          destination_address?: string | null
          destination_currency?: string | null
          destination_rail?: string | null
          env?: string
          id?: string
          kyc_link_id?: string | null
          txc_address: string
          updated_at?: string
          virtual_account_id?: string | null
        }
        Update: {
          base_address?: string | null
          bridge_customer_id?: string | null
          created_at?: string
          destination_address?: string | null
          destination_currency?: string | null
          destination_rail?: string | null
          env?: string
          id?: string
          kyc_link_id?: string | null
          txc_address?: string
          updated_at?: string
          virtual_account_id?: string | null
        }
        Relationships: []
      }
      topup_events: {
        Row: {
          activity_type: string | null
          amount: string | null
          bridge_event_id: string
          created_at: string
          deposit_id: string | null
          destination_tx_hash: string | null
          developer_fee_amount: string | null
          event_category: string | null
          event_type: string | null
          id: string
          payload: NonNullable<Json>
          virtual_account_id: string | null
        }
        ComputedFields: never
        Insert: {
          activity_type?: string | null
          amount?: string | null
          bridge_event_id: string
          created_at?: string
          deposit_id?: string | null
          destination_tx_hash?: string | null
          developer_fee_amount?: string | null
          event_category?: string | null
          event_type?: string | null
          id?: string
          payload?: NonNullable<Json>
          virtual_account_id?: string | null
        }
        Update: {
          activity_type?: string | null
          amount?: string | null
          bridge_event_id?: string
          created_at?: string
          deposit_id?: string | null
          destination_tx_hash?: string | null
          developer_fee_amount?: string | null
          event_category?: string | null
          event_type?: string | null
          id?: string
          payload?: NonNullable<Json>
          virtual_account_id?: string | null
        }
        Relationships: []
      }
      usdc_receiving_addresses: {
        Row: {
          check_failed_at: string | null
          checked_at: string | null
          created_at: string
          deposit_address: string
          enabled: boolean
          fee_bps: number
          max_usd: number
          min_usd: number
          owner_address: string
          rails: string[]
        }
        ComputedFields: never
        Insert: {
          check_failed_at?: string | null
          checked_at?: string | null
          created_at?: string
          deposit_address: string
          enabled?: boolean
          fee_bps: number
          max_usd: number
          min_usd: number
          owner_address: string
          rails: string[]
        }
        Update: {
          check_failed_at?: string | null
          checked_at?: string | null
          created_at?: string
          deposit_address?: string
          enabled?: boolean
          fee_bps?: number
          max_usd?: number
          min_usd?: number
          owner_address?: string
          rails?: string[]
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_usdc_registration_slot: {
        Args: { p_daily: number; p_minute: number; p_owner: string }
        Returns: string
      }
      claim_usdc_tsd_attempt: {
        Args: { p_global: number; p_owner: string; p_step: string }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
