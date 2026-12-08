export type AccountType = "buyer" | "seller" | "both";

export type AppRole = "buyer" | "seller" | "admin" | "super_admin";

export type IdentityStatus =
  | "not_started"
  | "pending_review"
  | "under_review"
  | "needs_resubmission"
  | "verified"
  | "rejected"
  | "escalated";

export type IdDocumentType =
  | "us_drivers_license"
  | "us_state_id"
  | "us_passport"
  | "us_passport_card"
  | "permanent_resident_card";

export type IdDocumentSide = "front" | "back" | "identity_page";

export interface SignedAgreementRecord {
  accepted: boolean;
  signature: string;
  signed_at: string;
  version: string;
  summary: string;
}

export interface ProfileAgreements {
  buyer_agreement?: SignedAgreementRecord;
  seller_agreement?: SignedAgreementRecord;
  pdf_path?: string | undefined;
  pdf_file_name?: string | undefined;
}

export type ProfilePreferences = {
  /** 2-letter US state code the Buyer/Seller enrolled in at registration. */
  state_code?: string | undefined;
  agreements?: ProfileAgreements;
} & Record<string, unknown>;

export interface Profile {
  id: string;
  display_name?: string | null;
  full_legal_name: string | null;
  email: string;
  account_type: AccountType;
  e_signature?: string | null;
  preferences?: ProfilePreferences | null;
  terms_accepted_at: string | null;
  privacy_acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRoleRow {
  user_id: string;
  role_id: number;
  assigned_by: string | null;
  assigned_at: string;
  revoked_at: string | null;
  roles?: { code: AppRole } | null;
}

export interface IdentitySubmission {
  id: string;
  user_id: string;
  document_type: IdDocumentType;
  status: IdentityStatus;
  attestation_confirmed: boolean;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_id: string | null;
  decision_reason: string | null;
  user_instructions: string | null;
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface IdentityDocument {
  id: string;
  submission_id: string;
  user_id: string;
  document_side: IdDocumentSide;
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
}

export interface IdentityReviewAudit {
  id: string;
  submission_id: string;
  reviewer_id: string | null;
  previous_status: IdentityStatus | null;
  new_status: IdentityStatus;
  reason: string | null;
  user_instructions: string | null;
  internal_notes: string | null;
  created_at: string;
}

export interface BuyerProfile {
  user_id: string;
  buying_as: "individual" | "company";
  first_time_buyer: "yes" | "no";
  purchase_method: "cash" | "financing" | "both" | "not_sure";
  funds_available: "yes" | "no" | "prefer_not_to_say";
  mortgage_preapproval: "yes" | "no" | "not_applicable" | "in_progress";
  created_at: string;
  updated_at: string;
}

export interface BuyerPropertyPreferences {
  user_id: string;
  property_types: string[];
  min_budget_usd: number | null;
  max_budget_usd: number | null;
  acceptable_conditions: string[];
  bedrooms_preference: string;
  bathrooms_preference: string;
  size_preference: string;
  created_at: string;
  updated_at: string;
}

export interface SellerProfile {
  user_id: string;
  registering_as: "individual" | "company";
  full_name: string;
  company_name: string | null;
  business_email: string;
  associated_with_auction_company: "yes" | "no";
  property_types: string[];
  operating_states: string[];
  created_at: string;
  updated_at: string;
}

export interface SellerPortfolioProfile {
  user_id: string;
  has_available_properties: "yes" | "no" | "planning";
  property_count_range: string | null;
  relationship_to_properties: string | null;
  portfolio_property_types: string[];
  scheduled_for_auction: string | null;
  portfolio_states: string[];
  request_onboarding_contact: "yes" | "no";
  created_at: string;
  updated_at: string;
}

export interface UserLocation {
  user_id: string;
  entry_mode: "gps" | "manual";
  location_label: string;
  state_code: string;
  city: string;
  zip_code: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_miles: number;
  location_confirmed: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuctionProperty {
  id: string;
  title: string;
  is_demo: boolean;
  source_label: string;
  address_line: string;
  city: string;
  state_code: string;
  zip_code: string;
  latitude: number | null;
  longitude: number | null;
  property_type: string;
  auction_status: "active" | "upcoming" | "scheduled";
  starting_bid_usd: number | null;
  auction_date: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  condition: string | null;
  summary: string | null;
  created_at: string;
  property_images?: PropertyImage[];
}

export interface PropertyImage {
  id: string;
  property_id: string;
  image_url: string;
  alt_text: string | null;
  sort_order: number;
}

export interface AppSettingsRow {
  key: string;
  value_json: Record<string, unknown>;
  updated_at: string;
}

export type RegionalAdType = "hero" | "carousel";

export interface RegionalAdvertisement {
  id: string;
  state_code: string;
  city: string | null;
  ad_type: RegionalAdType;
  headline: string;
  subheadline: string | null;
  description: string;
  image_url: string;
  cta_label: string;
  cta_url: string;
  priority: number;
  is_active: boolean;
  published_at: string;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type RegionalStatCategory =
  | "estimated_home_value"
  | "median_sale_price"
  | "residential_land_value"
  | "agricultural_land_value"
  | "commercial_land_value"
  | "price_trend"
  | "appreciation"
  | "fact";

export interface RegionalMarketStat {
  id: string;
  state_code: string;
  city: string | null;
  stat_category: RegionalStatCategory;
  stat_label: string;
  stat_value: string;
  stat_detail: string | null;
  source_name: string;
  observation_date: string;
  priority: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RegionalDataSyncRun {
  id: string;
  trigger_type: "scheduled" | "manual";
  source_name: string;
  status: "success" | "partial" | "failed";
  records_updated: number;
  details: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface RegionalFeaturedProperty {
  id: string;
  title: string;
  is_demo: boolean;
  source_label: string;
  city: string;
  state_code: string;
  zip_code: string;
  property_type: string;
  auction_status: string;
  starting_bid_usd: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  image_url: string;
}
