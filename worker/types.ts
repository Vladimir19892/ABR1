import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';

export type AppEnvironment = 'local' | 'staging' | 'production';

export const SYSTEM_ROLES = [
  'MANAGER',
  'ACCOUNTANT',
  'MAINTENANCE_STAFF',
  'PROPERTY_OWNER',
  'TENANT_RESIDENT',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

export type ApartmentRelationshipType =
  | 'owner'
  | 'co_owner'
  | 'tenant'
  | 'family_member'
  | 'authorized_representative';

export const APARTMENT_OCCUPANCY_STATUSES = [
  'unknown',
  'vacant',
  'owner_occupied',
  'rented',
  'temporarily_unoccupied',
  'under_renovation',
] as const;

export type ApartmentOccupancyStatus = (typeof APARTMENT_OCCUPANCY_STATUSES)[number];

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ATTACHMENTS_BUCKET: R2Bucket;
  APP_ENV: AppEnvironment;
  COMPLEX_ID: string;
  COMPLEX_NAME: string;
  API_VERSION: string;
  DEFAULT_TIMEZONE: string;
  SUPPORTED_LANGUAGES: string;
  ALLOWED_ORIGINS?: string;
}

export interface ApiMeta {
  requestId: string;
  timestamp: string;
  apiVersion: string;
  environment: AppEnvironment;
}

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  ok: false;
  error: ApiErrorDetail;
  meta: ApiMeta;
}

export interface RequestContext {
  requestId: string;
  startedAtMs: number;
  url: URL;
}
