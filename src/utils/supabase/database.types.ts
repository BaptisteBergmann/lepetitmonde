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
      affiliate_click_daily: {
        Row: {
          clicks: number
          day: string
          partner: string
        }
        Insert: {
          clicks?: number
          day: string
          partner: string
        }
        Update: {
          clicks?: number
          day?: string
          partner?: string
        }
        Relationships: []
      }
      album_photos: {
        Row: {
          album_id: string | null
          baby_id: string
          content_hash: string | null
          created_at: string
          id: string
          mime_type: string
          position: number
          source_post_id: string | null
          source_story_id: string | null
          storage_path: string
          submitted_by: string | null
          taken_at: string | null
          thumbnail_path: string | null
        }
        Insert: {
          album_id?: string | null
          baby_id: string
          content_hash?: string | null
          created_at?: string
          id?: string
          mime_type: string
          position?: number
          source_post_id?: string | null
          source_story_id?: string | null
          storage_path: string
          submitted_by?: string | null
          taken_at?: string | null
          thumbnail_path?: string | null
        }
        Update: {
          album_id?: string | null
          baby_id?: string
          content_hash?: string | null
          created_at?: string
          id?: string
          mime_type?: string
          position?: number
          source_post_id?: string | null
          source_story_id?: string | null
          storage_path?: string
          submitted_by?: string | null
          taken_at?: string | null
          thumbnail_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "album_photos_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_source_post_id_fkey"
            columns: ["source_post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_source_story_id_fkey"
            columns: ["source_story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      album_photos_circles: {
        Row: {
          circle_id: string
          photo_id: string
        }
        Insert: {
          circle_id: string
          photo_id: string
        }
        Update: {
          circle_id?: string
          photo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "album_photos_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_circles_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "album_photos"
            referencedColumns: ["id"]
          },
        ]
      }
      album_share_accesses: {
        Row: {
          accessed_at: string
          id: number
          ip: unknown
          share_id: string
          user_agent: string | null
        }
        Insert: {
          accessed_at?: string
          id?: never
          ip?: unknown
          share_id: string
          user_agent?: string | null
        }
        Update: {
          accessed_at?: string
          id?: never
          ip?: unknown
          share_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "album_share_accesses_share_id_fkey"
            columns: ["share_id"]
            isOneToOne: false
            referencedRelation: "album_shares"
            referencedColumns: ["id"]
          },
        ]
      }
      album_share_photos: {
        Row: {
          photo_id: string
          position: number
          share_id: string
        }
        Insert: {
          photo_id: string
          position?: number
          share_id: string
        }
        Update: {
          photo_id?: string
          position?: number
          share_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "album_share_photos_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "album_photos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_share_photos_share_id_fkey"
            columns: ["share_id"]
            isOneToOne: false
            referencedRelation: "album_shares"
            referencedColumns: ["id"]
          },
        ]
      }
      album_shares: {
        Row: {
          album_id: string | null
          baby_id: string | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          kind: string
          label: string | null
          opened_at: string | null
          revoked_at: string | null
          single_use: boolean
          token_hash: string | null
        }
        Insert: {
          album_id?: string | null
          baby_id?: string | null
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          kind?: string
          label?: string | null
          opened_at?: string | null
          revoked_at?: string | null
          single_use?: boolean
          token_hash?: string | null
        }
        Update: {
          album_id?: string | null
          baby_id?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          kind?: string
          label?: string | null
          opened_at?: string | null
          revoked_at?: string | null
          single_use?: boolean
          token_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "album_shares_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_shares_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_shares_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          id: string
          name: string
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "albums_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      albums_circles: {
        Row: {
          album_id: string
          circle_id: string
        }
        Insert: {
          album_id: string
          circle_id: string
        }
        Update: {
          album_id?: string
          circle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_circles_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "albums_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
        ]
      }
      anecdotes: {
        Row: {
          baby_id: string
          content: string
          created_at: string
          created_by: string | null
          happened_at: string
          id: string
          photo_mime_type: string | null
          photo_path: string | null
          photo_thumbnail_path: string | null
        }
        Insert: {
          baby_id: string
          content: string
          created_at?: string
          created_by?: string | null
          happened_at?: string
          id?: string
          photo_mime_type?: string | null
          photo_path?: string | null
          photo_thumbnail_path?: string | null
        }
        Update: {
          baby_id?: string
          content?: string
          created_at?: string
          created_by?: string | null
          happened_at?: string
          id?: string
          photo_mime_type?: string | null
          photo_path?: string | null
          photo_thumbnail_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "anecdotes_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anecdotes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      anecdotes_circles: {
        Row: {
          anecdote_id: string
          circle_id: string
        }
        Insert: {
          anecdote_id: string
          circle_id: string
        }
        Update: {
          anecdote_id?: string
          circle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "anecdotes_circles_anecdote_id_fkey"
            columns: ["anecdote_id"]
            isOneToOne: false
            referencedRelation: "anecdotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anecdotes_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
        ]
      }
      api_tokens: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      babies: {
        Row: {
          affiliate_links_enabled: boolean
          baby_surname: string
          created_at: string
          id: string
        }
        Insert: {
          affiliate_links_enabled?: boolean
          baby_surname: string
          created_at?: string
          id?: string
        }
        Update: {
          affiliate_links_enabled?: boolean
          baby_surname?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      baby_access: {
        Row: {
          access_level: Database["public"]["Enums"]["role"]
          baby_id: string
          created_at: string
          id: string
          nickname: string | null
          relation_to_baby: string
          user_id: string
        }
        Insert: {
          access_level?: Database["public"]["Enums"]["role"]
          baby_id: string
          created_at?: string
          id?: string
          nickname?: string | null
          relation_to_baby?: string
          user_id?: string
        }
        Update: {
          access_level?: Database["public"]["Enums"]["role"]
          baby_id?: string
          created_at?: string
          id?: string
          nickname?: string | null
          relation_to_baby?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "baby_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_access_project_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
        ]
      }
      baby_health_profiles: {
        Row: {
          baby_id: string
          birth_date: string | null
          gestational_age_weeks: number | null
          sex: Database["public"]["Enums"]["baby_sex"] | null
          updated_at: string
          updated_by: string | null
          vaccine_schedule: string
        }
        Insert: {
          baby_id: string
          birth_date?: string | null
          gestational_age_weeks?: number | null
          sex?: Database["public"]["Enums"]["baby_sex"] | null
          updated_at?: string
          updated_by?: string | null
          vaccine_schedule?: string
        }
        Update: {
          baby_id?: string
          birth_date?: string | null
          gestational_age_weeks?: number | null
          sex?: Database["public"]["Enums"]["baby_sex"] | null
          updated_at?: string
          updated_by?: string | null
          vaccine_schedule?: string
        }
        Relationships: [
          {
            foreignKeyName: "baby_health_profiles_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: true
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baby_health_profiles_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      baby_recaps: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          full_access: boolean
          id: string
          kind: string
          month_index: number | null
          period_end: string
          period_start: string
          pinned_photo_ids: string[]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          full_access?: boolean
          id?: string
          kind: string
          month_index?: number | null
          period_end: string
          period_start: string
          pinned_photo_ids?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          full_access?: boolean
          id?: string
          kind?: string
          month_index?: number | null
          period_end?: string
          period_start?: string
          pinned_photo_ids?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "baby_recaps_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baby_recaps_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baby_recaps_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      bug_reports: {
        Row: {
          created_at: string
          created_by: string
          description: string
          id: string
          page_url: string | null
          screenshot_path: string | null
          status: Database["public"]["Enums"]["bug_report_status"]
          user_agent: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string
          description: string
          id?: string
          page_url?: string | null
          screenshot_path?: string | null
          status?: Database["public"]["Enums"]["bug_report_status"]
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          page_url?: string | null
          screenshot_path?: string | null
          status?: Database["public"]["Enums"]["bug_report_status"]
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bug_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      care_events: {
        Row: {
          amount_ml: number | null
          baby_id: string
          breast_side: Database["public"]["Enums"]["breast_side"] | null
          created_at: string
          created_by: string | null
          ended_at: string | null
          id: string
          kind: Database["public"]["Enums"]["care_event_kind"]
          note: string | null
          ongoing: boolean
          pee: boolean | null
          poop: boolean | null
          poop_color: Database["public"]["Enums"]["diaper_poop_color"] | null
          poop_texture:
            | Database["public"]["Enums"]["diaper_poop_texture"]
            | null
          reflux_severity: Database["public"]["Enums"]["reflux_severity"] | null
          started_at: string
          time_zone: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          amount_ml?: number | null
          baby_id: string
          breast_side?: Database["public"]["Enums"]["breast_side"] | null
          created_at?: string
          created_by?: string | null
          ended_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["care_event_kind"]
          note?: string | null
          ongoing?: boolean
          pee?: boolean | null
          poop?: boolean | null
          poop_color?: Database["public"]["Enums"]["diaper_poop_color"] | null
          poop_texture?:
            | Database["public"]["Enums"]["diaper_poop_texture"]
            | null
          reflux_severity?:
            | Database["public"]["Enums"]["reflux_severity"]
            | null
          started_at: string
          time_zone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount_ml?: number | null
          baby_id?: string
          breast_side?: Database["public"]["Enums"]["breast_side"] | null
          created_at?: string
          created_by?: string | null
          ended_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["care_event_kind"]
          note?: string | null
          ongoing?: boolean
          pee?: boolean | null
          poop?: boolean | null
          poop_color?: Database["public"]["Enums"]["diaper_poop_color"] | null
          poop_texture?:
            | Database["public"]["Enums"]["diaper_poop_texture"]
            | null
          reflux_severity?:
            | Database["public"]["Enums"]["reflux_severity"]
            | null
          started_at?: string
          time_zone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "care_events_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "care_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "care_events_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      circles: {
        Row: {
          baby_id: string
          created_at: string
          id: string
          name: string | null
          parent_circle: string | null
        }
        Insert: {
          baby_id: string
          created_at?: string
          id?: string
          name?: string | null
          parent_circle?: string | null
        }
        Update: {
          baby_id?: string
          created_at?: string
          id?: string
          name?: string | null
          parent_circle?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "circles_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circles_parent_same_baby_fkey"
            columns: ["parent_circle", "baby_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id", "baby_id"]
          },
        ]
      }
      circles_access: {
        Row: {
          baby_id: string | null
          circle_id: string
          created_at: string
          id: number
          user_id: string
        }
        Insert: {
          baby_id?: string | null
          circle_id: string
          created_at?: string
          id?: number
          user_id?: string
        }
        Update: {
          baby_id?: string | null
          circle_id?: string
          created_at?: string
          id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "circles_access_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circles_access_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_reactions: {
        Row: {
          comment_id: string
          created_at: string
          emoji: string
          id: number
          user_id: string
        }
        Insert: {
          comment_id: string
          created_at?: string
          emoji?: string
          id?: number
          user_id?: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          emoji?: string
          id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_reactions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      data_exports: {
        Row: {
          baby_id: string | null
          bytes: number | null
          completed_at: string | null
          created_at: string
          download_count: number
          expires_at: string
          file_count: number | null
          id: string
          last_downloaded_at: string | null
          token_hash: string
          user_id: string
        }
        Insert: {
          baby_id?: string | null
          bytes?: number | null
          completed_at?: string | null
          created_at?: string
          download_count?: number
          expires_at: string
          file_count?: number | null
          id?: string
          last_downloaded_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          baby_id?: string | null
          bytes?: number | null
          completed_at?: string | null
          created_at?: string
          download_count?: number
          expires_at?: string
          file_count?: number | null
          id?: string
          last_downloaded_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_exports_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_exports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string
          description: string | null
          event_date: string
          event_time: string | null
          id: string
          kind: Database["public"]["Enums"]["event_kind"]
          milestone_type: Database["public"]["Enums"]["milestone_type"] | null
          title: string
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string
          description?: string | null
          event_date: string
          event_time?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["event_kind"]
          milestone_type?: Database["public"]["Enums"]["milestone_type"] | null
          title: string
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          event_date?: string
          event_time?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["event_kind"]
          milestone_type?: Database["public"]["Enums"]["milestone_type"] | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      events_circles: {
        Row: {
          circle_id: string
          event_id: string
        }
        Insert: {
          circle_id: string
          event_id: string
        }
        Update: {
          circle_id?: string
          event_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_circles_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_measurements: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          head_circumference_mm: number | null
          id: string
          length_mm: number | null
          measured_on: string
          note: string | null
          updated_at: string
          updated_by: string | null
          weight_g: number | null
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          head_circumference_mm?: number | null
          id?: string
          length_mm?: number | null
          measured_on: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_g?: number | null
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          head_circumference_mm?: number | null
          id?: string
          length_mm?: number | null
          measured_on?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
          weight_g?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "growth_measurements_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_measurements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "growth_measurements_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      guess_questions: {
        Row: {
          baby_id: string
          correct_answer: Json | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          options: Json | null
          position: number
          resolved_at: string | null
          status: string
          title: string | null
          type: string
        }
        Insert: {
          baby_id: string
          correct_answer?: Json | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active: boolean
          options?: Json | null
          position?: number
          resolved_at?: string | null
          status?: string
          title?: string | null
          type: string
        }
        Update: {
          baby_id?: string
          correct_answer?: Json | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          options?: Json | null
          position?: number
          resolved_at?: string | null
          status?: string
          title?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "guess_questions_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guess_questions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      guesses: {
        Row: {
          answer: Json | null
          baby_id: string
          created_at: string
          id: string
          is_correct: boolean | null
          is_funny: boolean
          question_id: string
          user_id: string
        }
        Insert: {
          answer?: Json | null
          baby_id: string
          created_at?: string
          id?: string
          is_correct?: boolean | null
          is_funny?: boolean
          question_id?: string
          user_id?: string
        }
        Update: {
          answer?: Json | null
          baby_id?: string
          created_at?: string
          id?: string
          is_correct?: boolean | null
          is_funny?: boolean
          question_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guesses_question_id_project_id_fkey"
            columns: ["question_id", "baby_id"]
            isOneToOne: false
            referencedRelation: "guess_questions"
            referencedColumns: ["id", "baby_id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          baby_id: string
          condition: Database["public"]["Enums"]["item_condition"] | null
          created_at: string
          created_by: string | null
          detail: string | null
          id: string
          kind: string
          name: string
          position: number
          price_paid: number | null
          purchased_from: string | null
          quantity_owned: number
          quantity_target: number | null
          size: string | null
          updated_at: string
          updated_by: string | null
          url: string | null
        }
        Insert: {
          baby_id: string
          condition?: Database["public"]["Enums"]["item_condition"] | null
          created_at?: string
          created_by?: string | null
          detail?: string | null
          id?: string
          kind?: string
          name: string
          position: number
          price_paid?: number | null
          purchased_from?: string | null
          quantity_owned?: number
          quantity_target?: number | null
          size?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Update: {
          baby_id?: string
          condition?: Database["public"]["Enums"]["item_condition"] | null
          created_at?: string
          created_by?: string | null
          detail?: string | null
          id?: string
          kind?: string
          name?: string
          position?: number
          price_paid?: number | null
          purchased_from?: string | null
          quantity_owned?: number
          quantity_target?: number | null
          size?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          baby_id: string
          created_at: string
          expires_at: string
          id: string
          revoked_at: string | null
          role: Database["public"]["Enums"]["role"]
          used_at: string | null
          used_by: string | null
        }
        Insert: {
          baby_id: string
          created_at?: string
          expires_at: string
          id?: string
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["role"]
          used_at?: string | null
          used_by?: string | null
        }
        Update: {
          baby_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["role"]
          used_at?: string | null
          used_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invitations_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_used_by_fkey"
            columns: ["used_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          baby_id: string
          notification_type: Database["public"]["Enums"]["notification_type"]
          updated_at: string
          user_id: string
        }
        Insert: {
          baby_id: string
          notification_type: Database["public"]["Enums"]["notification_type"]
          updated_at?: string
          user_id: string
        }
        Update: {
          baby_id?: string
          notification_type?: Database["public"]["Enums"]["notification_type"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_settings: {
        Row: {
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          user_id: string
        }
        Insert: {
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          user_id: string
        }
        Update: {
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_settings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          baby_id: string
          body: string
          created_at: string
          id: string
          notification_type: Database["public"]["Enums"]["notification_type"]
          read_at: string | null
          title: string
          url: string | null
          user_id: string
        }
        Insert: {
          baby_id: string
          body: string
          created_at?: string
          id?: string
          notification_type: Database["public"]["Enums"]["notification_type"]
          read_at?: string | null
          title: string
          url?: string | null
          user_id: string
        }
        Update: {
          baby_id?: string
          body?: string
          created_at?: string
          id?: string
          notification_type?: Database["public"]["Enums"]["notification_type"]
          read_at?: string | null
          title?: string
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_clients: {
        Row: {
          client_name: string
          client_secret_hash: string | null
          created_at: string
          id: string
          redirect_uris: string[]
          token_endpoint_auth_method: string
        }
        Insert: {
          client_name: string
          client_secret_hash?: string | null
          created_at?: string
          id?: string
          redirect_uris: string[]
          token_endpoint_auth_method: string
        }
        Update: {
          client_name?: string
          client_secret_hash?: string | null
          created_at?: string
          id?: string
          redirect_uris?: string[]
          token_endpoint_auth_method?: string
        }
        Relationships: []
      }
      oauth_grants: {
        Row: {
          access_expires_at: string | null
          access_token_hash: string | null
          client_id: string
          code_challenge: string
          code_expires_at: string
          code_hash: string
          code_used_at: string | null
          created_at: string
          id: string
          last_used_at: string | null
          previous_refresh_token_hash: string | null
          redirect_uri: string
          refresh_expires_at: string | null
          refresh_token_hash: string | null
          resource: string
          revoked_at: string | null
          scope: string
          user_id: string
        }
        Insert: {
          access_expires_at?: string | null
          access_token_hash?: string | null
          client_id: string
          code_challenge: string
          code_expires_at: string
          code_hash: string
          code_used_at?: string | null
          created_at?: string
          id?: string
          last_used_at?: string | null
          previous_refresh_token_hash?: string | null
          redirect_uri: string
          refresh_expires_at?: string | null
          refresh_token_hash?: string | null
          resource: string
          revoked_at?: string | null
          scope: string
          user_id: string
        }
        Update: {
          access_expires_at?: string | null
          access_token_hash?: string | null
          client_id?: string
          code_challenge?: string
          code_expires_at?: string
          code_hash?: string
          code_used_at?: string | null
          created_at?: string
          id?: string
          last_used_at?: string | null
          previous_refresh_token_hash?: string | null
          redirect_uri?: string
          refresh_expires_at?: string | null
          refresh_token_hash?: string | null
          resource?: string
          revoked_at?: string | null
          scope?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_grants_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "oauth_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      page_settings: {
        Row: {
          baby_id: string
          enabled: boolean
          id: string
          page_id: string
          required_role: Database["public"]["Enums"]["role"]
          updated_at: string
        }
        Insert: {
          baby_id: string
          enabled?: boolean
          id?: string
          page_id: string
          required_role?: Database["public"]["Enums"]["role"]
          updated_at?: string
        }
        Update: {
          baby_id?: string
          enabled?: boolean
          id?: string
          page_id?: string
          required_role?: Database["public"]["Enums"]["role"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_settings_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_submissions: {
        Row: {
          baby_id: string
          batch_id: string
          content_hash: string
          created_at: string
          id: string
          mime_type: string
          storage_path: string
          submitted_by: string
          taken_at: string | null
          thumbnail_path: string | null
        }
        Insert: {
          baby_id: string
          batch_id: string
          content_hash: string
          created_at?: string
          id?: string
          mime_type: string
          storage_path: string
          submitted_by?: string
          taken_at?: string | null
          thumbnail_path?: string | null
        }
        Update: {
          baby_id?: string
          batch_id?: string
          content_hash?: string
          created_at?: string
          id?: string
          mime_type?: string
          storage_path?: string
          submitted_by?: string
          taken_at?: string | null
          thumbnail_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "photo_submissions_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_submissions_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_options: {
        Row: {
          id: string
          label: string
          poll_id: string
          position: number
        }
        Insert: {
          id?: string
          label: string
          poll_id: string
          position?: number
        }
        Update: {
          id?: string
          label?: string
          poll_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "poll_options_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          id: number
          option_id: string
          poll_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: number
          option_id: string
          poll_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: number
          option_id?: string
          poll_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_option_id_poll_id_fkey"
            columns: ["option_id", "poll_id"]
            isOneToOne: false
            referencedRelation: "poll_options"
            referencedColumns: ["id", "poll_id"]
          },
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          created_at: string
          created_by: string
          id: string
          post_id: string
          question: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          post_id: string
          question: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          post_id?: string
          question?: string
        }
        Relationships: [
          {
            foreignKeyName: "polls_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: true
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_comments: {
        Row: {
          body: string
          circle_ids: string[]
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          body: string
          circle_ids?: string[]
          created_at?: string
          id?: string
          post_id: string
          user_id?: string
        }
        Update: {
          body?: string
          circle_ids?: string[]
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      post_photos: {
        Row: {
          created_at: string
          id: string
          mime_type: string | null
          position: number
          post_id: string
          storage_path: string
          thumbnail_path: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          mime_type?: string | null
          position?: number
          post_id: string
          storage_path: string
          thumbnail_path?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          mime_type?: string | null
          position?: number
          post_id?: string
          storage_path?: string
          thumbnail_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "post_photos_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: number
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          emoji?: string
          id?: number
          post_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: number
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      post_views: {
        Row: {
          id: number
          post_id: string
          user_id: string
          viewed_at: string
        }
        Insert: {
          id?: number
          post_id: string
          user_id?: string
          viewed_at?: string
        }
        Update: {
          id?: number
          post_id?: string
          user_id?: string
          viewed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_views_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_views_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          baby_id: string
          caption: string | null
          created_at: string
          created_by: string
          id: string
          taken_at: string
        }
        Insert: {
          baby_id: string
          caption?: string | null
          created_at?: string
          created_by?: string
          id?: string
          taken_at?: string
        }
        Update: {
          baby_id?: string
          caption?: string | null
          created_at?: string
          created_by?: string
          id?: string
          taken_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      posts_circles: {
        Row: {
          circle_id: string
          post_id: string
        }
        Insert: {
          circle_id: string
          post_id: string
        }
        Update: {
          circle_id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_circles_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          created_at: string
          device_label: string | null
          endpoint: string
          id: number
          last_seen_at: string
          subscription: Json
          user_id: string
        }
        Insert: {
          created_at?: string
          device_label?: string | null
          endpoint: string
          id?: number
          last_seen_at?: string
          subscription: Json
          user_id: string
        }
        Update: {
          created_at?: string
          device_label?: string | null
          endpoint?: string
          id?: number
          last_seen_at?: string
          subscription?: Json
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      stories: {
        Row: {
          baby_id: string
          caption: string | null
          created_at: string
          created_by: string | null
          expires_at: string | null
          group_label: string | null
          id: string
          media_path: string
          mime_type: string
          thumbnail_path: string | null
        }
        Insert: {
          baby_id: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          group_label?: string | null
          id?: string
          media_path: string
          mime_type: string
          thumbnail_path?: string | null
        }
        Update: {
          baby_id?: string
          caption?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          group_label?: string | null
          id?: string
          media_path?: string
          mime_type?: string
          thumbnail_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stories_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      stories_circles: {
        Row: {
          circle_id: string
          story_id: string
        }
        Insert: {
          circle_id: string
          story_id: string
        }
        Update: {
          circle_id?: string
          story_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stories_circles_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stories_circles_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_highlight_items: {
        Row: {
          highlight_id: string
          position: number
          story_id: string
        }
        Insert: {
          highlight_id: string
          position?: number
          story_id: string
        }
        Update: {
          highlight_id?: string
          position?: number
          story_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_highlight_items_highlight_id_fkey"
            columns: ["highlight_id"]
            isOneToOne: false
            referencedRelation: "story_highlights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_highlight_items_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_highlights: {
        Row: {
          baby_id: string
          cover_story_id: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
        }
        Insert: {
          baby_id: string
          cover_story_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
        }
        Update: {
          baby_id?: string
          cover_story_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_highlights_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_highlights_cover_story_id_fkey"
            columns: ["cover_story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_highlights_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      story_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: number
          story_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          emoji?: string
          id?: number
          story_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: number
          story_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_reactions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      story_views: {
        Row: {
          id: number
          story_id: string
          user_id: string
          viewed_at: string
        }
        Insert: {
          id?: number
          story_id: string
          user_id?: string
          viewed_at?: string
        }
        Update: {
          id?: number
          story_id?: string
          user_id?: string
          viewed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_views_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_views_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      todo_items: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          done: boolean
          done_at: string | null
          id: string
          list_id: string
          position: number
          title: string
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          done?: boolean
          done_at?: string | null
          id?: string
          list_id: string
          position: number
          title: string
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          done?: boolean
          done_at?: string | null
          id?: string
          list_id?: string
          position?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "todo_items_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "todo_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "todo_items_list_fkey"
            columns: ["list_id", "baby_id"]
            isOneToOne: false
            referencedRelation: "todo_lists"
            referencedColumns: ["id", "baby_id"]
          },
        ]
      }
      todo_lists: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          position: number
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          position: number
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "todo_lists_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "todo_lists_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          first_name: string | null
          id: string
          last_name: string | null
        }
        Insert: {
          created_at?: string
          first_name?: string | null
          id?: string
          last_name?: string | null
        }
        Update: {
          created_at?: string
          first_name?: string | null
          id?: string
          last_name?: string | null
        }
        Relationships: []
      }
      vaccinations: {
        Row: {
          baby_id: string
          created_at: string
          created_by: string | null
          dose_number: number | null
          given_on: string
          id: string
          note: string | null
          updated_at: string
          updated_by: string | null
          vaccine_code: string
          vaccine_label: string | null
        }
        Insert: {
          baby_id: string
          created_at?: string
          created_by?: string | null
          dose_number?: number | null
          given_on: string
          id?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
          vaccine_code: string
          vaccine_label?: string | null
        }
        Update: {
          baby_id?: string
          created_at?: string
          created_by?: string | null
          dose_number?: number | null
          given_on?: string
          id?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
          vaccine_code?: string
          vaccine_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vaccinations_baby_id_fkey"
            columns: ["baby_id"]
            isOneToOne: false
            referencedRelation: "babies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vaccinations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vaccinations_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_inventory_owned: {
        Args: {
          actor_id: string
          delta: number
          item_id: string
          target_baby_id: string
        }
        Returns: {
          baby_id: string
          condition: Database["public"]["Enums"]["item_condition"] | null
          created_at: string
          created_by: string | null
          detail: string | null
          id: string
          kind: string
          name: string
          position: number
          price_paid: number | null
          purchased_from: string | null
          quantity_owned: number
          quantity_target: number | null
          size: string | null
          updated_at: string
          updated_by: string | null
          url: string | null
        }
        SetofOptions: {
          from: "*"
          to: "inventory_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      approve_photo_submissions: {
        Args: { p_album_id?: string; p_baby_id: string; p_ids: string[] }
        Returns: number
      }
      circle_descendants_or_self: {
        Args: { target_circle_ids: string[] }
        Returns: string[]
      }
      forget_story_photo_circles: {
        Args: { p_baby_id: string; p_story_id: string }
        Returns: undefined
      }
      increment_affiliate_click: {
        Args: { p_partner: string }
        Returns: undefined
      }
      is_baby_admin: { Args: { target_baby_id: string }; Returns: boolean }
      is_baby_editor: { Args: { target_baby_id: string }; Returns: boolean }
      is_baby_member: { Args: { target_baby_id: string }; Returns: boolean }
      is_circle_visible: {
        Args: { target_baby_id: string; target_circle_ids: string[] }
        Returns: boolean
      }
      shares_baby_with: { Args: { target_user_id: string }; Returns: boolean }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
    }
    Enums: {
      baby_sex: "female" | "male"
      breast_side: "left" | "right" | "both"
      bug_report_status: "new" | "reviewed" | "fixed"
      care_event_kind:
        | "sleep"
        | "breastfeed"
        | "bottle"
        | "diaper"
        | "pumping"
        | "reflux"
      diaper_poop_color:
        | "black"
        | "green"
        | "yellow"
        | "brown"
        | "red"
        | "white"
      diaper_poop_texture: "liquid" | "seedy" | "soft" | "formed" | "hard"
      event_kind: "occasion" | "life_stage" | "medical"
      item_condition: "new" | "secondhand"
      milestone_type:
        | "first_steps"
        | "first_tooth"
        | "first_word"
        | "first_smile"
        | "first_laugh"
        | "birthday"
        | "other"
      notification_type:
        | "new_post"
        | "new_comment"
        | "new_pronostic"
        | "new_member"
        | "new_reaction"
        | "new_life_stage"
        | "circle_access_granted"
        | "new_story"
        | "new_anecdote"
        | "new_comment_reaction"
        | "new_story_reaction"
        | "new_recap"
        | "new_photo_submission"
        | "photo_submission_approved"
      reflux_severity: "small" | "medium" | "large"
      role: "admin" | "viewer" | "contributor"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      baby_sex: ["female", "male"],
      breast_side: ["left", "right", "both"],
      bug_report_status: ["new", "reviewed", "fixed"],
      care_event_kind: [
        "sleep",
        "breastfeed",
        "bottle",
        "diaper",
        "pumping",
        "reflux",
      ],
      diaper_poop_color: ["black", "green", "yellow", "brown", "red", "white"],
      diaper_poop_texture: ["liquid", "seedy", "soft", "formed", "hard"],
      event_kind: ["occasion", "life_stage", "medical"],
      item_condition: ["new", "secondhand"],
      milestone_type: [
        "first_steps",
        "first_tooth",
        "first_word",
        "first_smile",
        "first_laugh",
        "birthday",
        "other",
      ],
      notification_type: [
        "new_post",
        "new_comment",
        "new_pronostic",
        "new_member",
        "new_reaction",
        "new_life_stage",
        "circle_access_granted",
        "new_story",
        "new_anecdote",
        "new_comment_reaction",
        "new_story_reaction",
        "new_recap",
        "new_photo_submission",
        "photo_submission_approved",
      ],
      reflux_severity: ["small", "medium", "large"],
      role: ["admin", "viewer", "contributor"],
    },
  },
} as const

