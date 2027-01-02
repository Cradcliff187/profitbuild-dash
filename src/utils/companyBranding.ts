import { supabase } from '@/integrations/supabase/client';

export interface CompanyBranding {
  id: string;
  logo_full_url: string | null;
  logo_icon_url: string | null;
  logo_stacked_url: string | null;
  logo_report_header_url: string | null;
  company_name: string;
  company_legal_name: string | null;
  company_abbreviation: string | null;
  company_address: string | null;
  company_phone: string | null;
  company_license: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  light_bg_color: string;
  created_at: string;
  updated_at: string;
}

// --- Cache -----------------------------------------------------------------
// Branding is one row that almost never changes, but it is asked for by the
// app shell, the sidebar and the sign-in page. Uncached, one page load made
// 8–9 identical requests. (The loading symbol used to ask too, once per
// loader; it draws the cube itself now and asks for nothing.)
//
// - A successful result is kept for BRANDING_MAX_AGE_MS.
// - Callers that ask while a request is in flight share that request.
// - "No row" / an error is NOT kept, so the signed-out sign-in page (which may
//   not be allowed to read the row) cannot poison the cache for the signed-in
//   app that follows it.
export const BRANDING_MAX_AGE_MS = 10 * 60 * 1000;

let cached: { value: CompanyBranding; at: number } | null = null;
let inFlight: Promise<CompanyBranding | null> | null = null;

/** Forget the cached branding (after an edit, and in tests). */
export function clearCompanyBrandingCache(): void {
  cached = null;
  inFlight = null;
}

async function fetchCompanyBranding(): Promise<CompanyBranding | null> {
  try {
    const { data, error } = await supabase
      .from('company_branding_settings')
      .select('*')
      .maybeSingle();

    if (error) {
      console.error('Error fetching company branding:', error);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Exception fetching company branding:', error);
    return null;
  }
}

export async function getCompanyBranding(): Promise<CompanyBranding | null> {
  if (cached && Date.now() - cached.at < BRANDING_MAX_AGE_MS) return cached.value;
  if (inFlight) return inFlight;

  const request = fetchCompanyBranding()
    .then((value) => {
      // Only keep it if nothing cleared the cache while we were waiting.
      if (value && inFlight === request) cached = { value, at: Date.now() };
      return value;
    })
    .finally(() => {
      if (inFlight === request) inFlight = null;
    });
  inFlight = request;
  return request;
}

export async function updateCompanyBranding(
  branding: Partial<CompanyBranding>
): Promise<{ error: any }> {
  const { error } = await supabase
    .from('company_branding_settings')
    .update(branding)
    .eq('id', branding.id);

  if (!error) clearCompanyBrandingCache();
  return { error };
}

export async function uploadLogo(
  file: File,
  variant: 'full' | 'icon' | 'stacked' | 'report-header'
): Promise<string | null> {
  const fileName = `logo-${variant}-${Date.now()}.${file.name.split('.').pop()}`;
  
  const { data, error } = await supabase.storage
    .from('company-branding')
    .upload(fileName, file);
  
  if (error) {
    console.error('Error uploading logo:', error);
    return null;
  }
  
  const { data: { publicUrl } } = supabase.storage
    .from('company-branding')
    .getPublicUrl(data.path);
  
  return publicUrl;
}

export async function getLogoSignedUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('company-branding')
    .createSignedUrl(path, 3600); // 1 hour expiry
  
  if (error) {
    console.error('Error getting signed URL:', error);
    return null;
  }
  
  return data.signedUrl;
}
