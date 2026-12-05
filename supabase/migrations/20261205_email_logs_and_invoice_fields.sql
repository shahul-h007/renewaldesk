-- ============================================================================
-- MIGRATION: 20261205_email_logs_and_invoice_fields.sql
-- DESCRIPTION:
--   1. Creates public.email_logs audit & cron-idempotency table with strict
--      RLS (ENABLE + FORCE ROW LEVEL SECURITY, SELECT-only for business
--      members, zero client write privileges, service_role only writes).
--   2. Adds optional business contact & invoice/banking columns to
--      public.businesses (email, gstin, pan, bank_name, account_number,
--      ifsc_code, upi_id).
--   3. Safely recreates public.create_business_and_owner with optional
--      7th parameter p_email TEXT DEFAULT '' so both legacy 6-arg calls
--      and new 7-arg calls succeed cleanly.
--
-- RUN ORDER: Run AFTER 20261106_security_hardening_billing_and_rpcs.sql.
--
-- ROLLBACK INSTRUCTIONS:
--   1. DROP POLICY IF EXISTS "Members can view business email logs" ON public.email_logs;
--   2. DROP TABLE IF EXISTS public.email_logs;
--   3. ALTER TABLE public.businesses
--        DROP COLUMN IF EXISTS gstin,
--        DROP COLUMN IF EXISTS pan,
--        DROP COLUMN IF EXISTS bank_name,
--        DROP COLUMN IF EXISTS account_number,
--        DROP COLUMN IF EXISTS ifsc_code,
--        DROP COLUMN IF EXISTS upi_id;
--   4. DROP FUNCTION IF EXISTS public.create_business_and_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
--      Then re-run create_business_and_owner from 20261020_business_services_and_templates.sql.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EMAIL LOGS TABLE & STRICT TENANT-ISOLATED RLS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'pending')),
  provider_message_id TEXT,
  error_message TEXT,
  dedupe_key TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.email_logs ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

CREATE INDEX IF NOT EXISTS idx_email_logs_business_id ON public.email_logs(business_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_sent_at ON public.email_logs(sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_template_key ON public.email_logs(template_key);
CREATE INDEX IF NOT EXISTS idx_email_logs_status ON public.email_logs(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_logs_dedupe_sent
  ON public.email_logs(dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status = 'sent';

ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_logs FORCE ROW LEVEL SECURITY;

-- Drop any legacy permissive policies before creating hardened policy
DROP POLICY IF EXISTS "Users can view email logs for their business" ON public.email_logs;
DROP POLICY IF EXISTS "System can insert email logs" ON public.email_logs;
DROP POLICY IF EXISTS "Members can view business email logs" ON public.email_logs;

CREATE POLICY "Members can view business email logs"
  ON public.email_logs
  FOR SELECT
  USING (public.is_business_member(business_id));

-- Strictly revoke all write access from client roles; only service_role writes
REVOKE ALL ON TABLE public.email_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.email_logs TO authenticated;
GRANT ALL ON TABLE public.email_logs TO service_role;

-- ----------------------------------------------------------------------------
-- 2. BUSINESS INVOICE & BANKING FIELDS
-- ----------------------------------------------------------------------------
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS gstin TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS pan TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS account_number TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS ifsc_code TEXT;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS upi_id TEXT;

COMMENT ON TABLE public.email_logs IS 'Audit log & idempotency ledger of transactional emails (service_role write only)';
COMMENT ON COLUMN public.businesses.email IS 'Business contact email for invoices and notifications';
COMMENT ON COLUMN public.businesses.gstin IS 'GST Identification Number for invoices';
COMMENT ON COLUMN public.businesses.pan IS 'PAN number for tax purposes';
COMMENT ON COLUMN public.businesses.bank_name IS 'Bank name for payment details on invoices';
COMMENT ON COLUMN public.businesses.account_number IS 'Bank account number for payment details';
COMMENT ON COLUMN public.businesses.ifsc_code IS 'IFSC code for bank transfers';
COMMENT ON COLUMN public.businesses.upi_id IS 'UPI ID for digital payments';

-- ----------------------------------------------------------------------------
-- 3. ONBOARDING RPC WITH OPTIONAL 7TH PARAMETER p_email
--    Dropping the 6-arg signature and recreating with trailing DEFAULT ''
--    prevents overload ambiguity while staying 100% compatible with 6-arg calls.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_business_and_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_business_and_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_business_and_owner(
  p_name TEXT,
  p_business_type TEXT DEFAULT 'Air Conditioning Maintenance',
  p_phone TEXT DEFAULT '',
  p_city TEXT DEFAULT 'Kochi',
  p_timezone TEXT DEFAULT 'Asia/Kolkata',
  p_currency TEXT DEFAULT '₹',
  p_email TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_business_id UUID;
  v_created_biz public.businesses%ROWTYPE;
  v_norm_type TEXT;
BEGIN
  -- 0. Require authenticated caller
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Validate business name
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Business name is required';
  END IF;

  -- 1. Create Business
  INSERT INTO public.businesses (
    name,
    business_type,
    phone,
    email,
    address,
    timezone,
    currency
  ) VALUES (
    trim(p_name),
    COALESCE(NULLIF(trim(p_business_type), ''), 'Air Conditioning Maintenance'),
    COALESCE(p_phone, ''),
    NULLIF(trim(COALESCE(p_email, '')), ''),
    COALESCE(p_city, 'Kochi'),
    COALESCE(p_timezone, 'Asia/Kolkata'),
    COALESCE(p_currency, '₹')
  )
  RETURNING * INTO v_created_biz;

  v_business_id := v_created_biz.id;

  -- 2. Create Owner Membership (Atomic - sets caller as owner)
  INSERT INTO public.business_members (business_id, user_id, role)
  VALUES (v_business_id, v_user_id, 'owner')
  ON CONFLICT (business_id, user_id) DO UPDATE SET role = 'owner';

  -- 3. Seed Category-Specific Service Types and WhatsApp Message Templates
  v_norm_type := lower(trim(COALESCE(p_business_type, '')));

  IF v_norm_type LIKE '%vehicle%' OR v_norm_type LIKE '%auto%' OR v_norm_type LIKE '%car%' OR v_norm_type LIKE '%motor%' OR v_norm_type LIKE '%bike%' OR v_norm_type LIKE '%garage%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Periodic Vehicle Maintenance', 'Comprehensive periodic service, fluids top-up & multi-point safety check', 6, 'MONTHS', 3000, true),
      (v_business_id, 'Engine Oil & Filter Replacement', 'Synthetic/mineral engine oil drain and genuine oil filter change', 6, 'MONTHS', 1800, true),
      (v_business_id, 'Brake System Inspection & Service', 'Brake pads, fluid test, disc resurfacing & caliper check', 6, 'MONTHS', 1200, true),
      (v_business_id, 'Tyre Rotation & Wheel Alignment', 'Computerized wheel alignment, wheel balancing & tyre rotation', 6, 'MONTHS', 800, true),
      (v_business_id, 'Comprehensive Vehicle Safety Audit', 'Multipoint safety inspection including battery, suspension & electricals', 12, 'MONTHS', 1500, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, greetings from {{business_name}}! Your {{service_name}} for {{asset_name}} is due on {{due_date}}. Would you like to reserve a service bay this week? Reply with your preferred date and time.'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we book your vehicle in today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} for {{asset_name}} is overdue by {{days_overdue}} days. Delaying routine servicing can cause engine wear or unexpected breakdowns. Reply to schedule your visit!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your vehicle service appointment with {{business_name}} is confirmed for {{booking_date}}. Please drive in at your scheduled time or call us if you need pickup.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is completed. Your next periodic maintenance is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%pest%' OR v_norm_type LIKE '%termite%' OR v_norm_type LIKE '%rodent%' OR v_norm_type LIKE '%bug%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'General Pest Control Treatment', 'Quarterly spray and gel baiting for cockroaches, ants & insects', 3, 'MONTHS', 1200, true),
      (v_business_id, 'Termite Inspection & Protection', 'Annual structural drilling, barrier injection & wood inspection', 12, 'MONTHS', 4500, true),
      (v_business_id, 'Rodent Control & Exclusion', 'Traps, bait stations & rodent entry proofing audit', 3, 'MONTHS', 1500, true),
      (v_business_id, 'Preventive Disinfestation Spray', 'Broad-spectrum odorless mist spray for preventive hygiene', 6, 'MONTHS', 1800, true),
      (v_business_id, 'Quarterly Follow-up Inspection', 'Follow-up visit to inspect bait stations and reapply treatments', 3, 'MONTHS', 1000, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, this is {{business_name}}. Your {{service_name}} for {{asset_name}} is due on {{due_date}}. Would you like us to schedule our technician visit this week?'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your scheduled {{service_name}} with {{business_name}} is due today. Would today or tomorrow be convenient for our technician to visit?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Timely preventive treatment prevents pest resurgence. Reply to confirm your visit!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your pest treatment visit with {{business_name}} is confirmed for {{booking_date}}. Our specialist will arrive with protective gear.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is complete. Your next protective cycle is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%purifier%' OR v_norm_type LIKE '%water%' OR v_norm_type LIKE '% ro %' OR v_norm_type LIKE 'ro %' OR v_norm_type LIKE '%ro' OR v_norm_type = 'ro' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Periodic Filter Replacement', 'Sediment, pre-carbon & post-carbon cartridge replacement', 6, 'MONTHS', 1200, true),
      (v_business_id, 'RO Membrane Inspection & Cleaning', 'Membrane flush, TDS verification & pure water flow test', 12, 'MONTHS', 2000, true),
      (v_business_id, 'TDS Check & Leakage Audit', 'Water purity measurement, valve pressure test & leak sealing', 3, 'MONTHS', 500, true),
      (v_business_id, 'Complete Purifier Sanitization', 'Full tank sterilization, tube flushing & pump health audit', 12, 'MONTHS', 2500, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, this is {{business_name}}. Your {{service_name}} for {{asset_name}} is due on {{due_date}}. Regular filter replacement ensures safe and pure drinking water. Reply to book your visit!'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we dispatch a service technician today?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Overdue filters can affect drinking water quality and water output. Reply to book a quick filter change!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your purifier service with {{business_name}} is confirmed for {{booking_date}}. Our technician will call you before arrival.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is completed. Your next maintenance is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%appliance%' OR v_norm_type LIKE '%refrigerator%' OR v_norm_type LIKE '%washing machine%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Comprehensive Appliance Health Check', 'Electrical inspection, motor calibration & diagnostic check', 6, 'MONTHS', 999, true),
      (v_business_id, 'Refrigerator Coil & Compressor Service', 'Condenser coil cleaning, defrost test & gas pressure check', 6, 'MONTHS', 1200, true),
      (v_business_id, 'Washing Machine Descaling & Tub Clean', 'High-temperature descaling, drum balance & filter clean', 6, 'MONTHS', 1100, true),
      (v_business_id, 'Microwave & Oven Performance Check', 'Magnetron safety test, door seal audit & heating verification', 12, 'MONTHS', 800, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, this is {{business_name}}. Your scheduled {{service_name}} for {{asset_name}} is due on {{due_date}}. Would you like us to schedule a home visit this week?'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we send our technician today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Preventive maintenance protects appliance lifespan and prevents breakdown. Reply to book your slot!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your service appointment with {{business_name}} is confirmed for {{booking_date}}. Our technician will call before arriving.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is complete. Your next periodic maintenance is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%clean%' OR v_norm_type LIKE '%wash%' OR v_norm_type LIKE '%housekeeping%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Deep Home Sanitization & Cleaning', 'Full deep cleaning of floors, windows, balconies & high touchpoints', 3, 'MONTHS', 3500, true),
      (v_business_id, 'Kitchen & Chimney Degreasing', 'Deep degreasing of chimney filters, stovetop, tiles & countertops', 6, 'MONTHS', 1800, true),
      (v_business_id, 'Bathroom Deep Disinfection', 'Tile scrubbing, descaling, sanitaryware polishing & sanitization', 3, 'MONTHS', 1200, true),
      (v_business_id, 'Sofa & Mattress Shampooing', 'Fabric steam extraction, stain treatment & deodorization', 6, 'MONTHS', 1500, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, greetings from {{business_name}}! Your {{service_name}} for {{asset_name}} is due on {{due_date}}. Shall we reserve our cleaning crew for your preferred slot this week?'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your scheduled {{service_name}} with {{business_name}} is due today. Shall we schedule our crew today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Keep your spaces fresh, sanitized, and hygienic. Reply to schedule our team!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your cleaning service with {{business_name}} is confirmed for {{booking_date}}. Our crew will arrive fully equipped.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is finished. Your next cleaning cycle is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%solar%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Routine Panel Cleaning & De-dusting', 'De-ionized water wash, dust removal & visual crack inspection', 3, 'MONTHS', 1500, true),
      (v_business_id, 'Inverter & Electrical Wiring Audit', 'Inverter efficiency test, junction box check & DC cable inspection', 6, 'MONTHS', 2000, true),
      (v_business_id, 'Annual Solar Performance Check', 'Comprehensive generation yield test, earthing & structural integrity audit', 12, 'MONTHS', 3500, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, this is {{business_name}}. Your {{service_name}} for your solar installation is due on {{due_date}}. Clean panels generate up to 25% more power. Reply to schedule our team visit!'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we schedule our service team for today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Dust buildup reduces solar generation daily. Reply to confirm your maintenance slot!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your solar maintenance visit with {{business_name}} is confirmed for {{booking_date}}. Our crew will arrive as scheduled.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is complete. Your next maintenance cycle is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%electric%' OR v_norm_type LIKE '%plumb%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Routine Electrical Safety Inspection', 'MCB test, switchboard thermal check & earthing resistance test', 6, 'MONTHS', 1000, true),
      (v_business_id, 'Plumbing Pipe & Leakage Audit', 'Pressure check, pipe joint inspection & drainage clearance', 6, 'MONTHS', 1200, true),
      (v_business_id, 'Water Tank Inspection & Cleaning', 'Overhead tank draining, mechanical scrubbing & UV sanitization', 6, 'MONTHS', 1800, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, greetings from {{business_name}}! Your scheduled {{service_name}} is due on {{due_date}}. Would you like us to schedule our technician to visit this week?'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we send our technician today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Timely maintenance prevents electrical hazards and plumbing leaks. Reply to book your visit!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your service appointment with {{business_name}} is confirmed for {{booking_date}}. Our technician will call you before arriving.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} is complete. Your next maintenance cycle is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSIF v_norm_type LIKE '%air%' OR v_norm_type LIKE '%ac%' OR v_norm_type LIKE '%hvac%' OR v_norm_type LIKE '%cooling%' OR v_norm_type LIKE '%chill%' THEN
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'AC Periodic General Service', 'Standard filter wash, coil inspection & drainage flush', 6, 'MONTHS', 1200, true),
      (v_business_id, 'Deep Jet Chemical Foam Wash', 'High-pressure foam jet wash for heavy cooling restoration', 12, 'MONTHS', 1800, true),
      (v_business_id, 'Refrigerant Gas Leak & Top-up', 'Pressure test, leak sealing & Freon gas top-up', 12, 'MONTHS', 2200, true),
      (v_business_id, 'Annual Maintenance Contract (AMC)', 'Comprehensive quarterly routine visits & emergency breakdowns', 3, 'MONTHS', 3500, true),
      (v_business_id, 'Coil & Condenser Clean', 'Indoor evaporator & outdoor condenser coil decontamination', 6, 'MONTHS', 950, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, this is {{business_name}}. Your {{service_name}} for {{asset_name}} is due on {{due_date}}. Would you like us to schedule a technician visit this week?'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your {{service_name}} with {{business_name}} is due today. Shall we send our technician today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Delaying service may lead to higher electricity bills or cooling loss. Reply to book your slot!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your service appointment with {{business_name}} is confirmed for {{booking_date}}. Our technician will call you before arriving.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} has been completed. Your next periodic maintenance is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;

  ELSE
    INSERT INTO public.service_types (business_id, name, description, interval_value, interval_unit, typical_fee, is_active)
    VALUES
      (v_business_id, 'Periodic Routine Service', 'Standard scheduled maintenance and routine operational check', 6, 'MONTHS', 1500, true),
      (v_business_id, 'Comprehensive Annual Inspection', 'In-depth diagnostic check and preventive servicing', 12, 'MONTHS', 2500, true),
      (v_business_id, 'Quarterly Preventive Health Check', 'Regular preventive checkup and performance tuning', 3, 'MONTHS', 1000, true),
      (v_business_id, 'Annual Contract Service (AMC)', 'Priority routine visits and emergency breakdown support', 12, 'MONTHS', 3500, true)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.message_templates (business_id, name, template_type, message_body)
    VALUES
      (v_business_id, 'Service Due Soon', 'DUE_SOON', 'Hi {{customer_name}}, greetings from {{business_name}}! Your scheduled {{service_name}} is due on {{due_date}}. Would you like us to arrange a service visit this week? Reply with your preferred day.'),
      (v_business_id, 'Service Due Today', 'DUE_TODAY', 'Good morning {{customer_name}}! Your scheduled {{service_name}} with {{business_name}} is due today. Shall we confirm an appointment for today or tomorrow?'),
      (v_business_id, 'Service Overdue', 'OVERDUE', 'Hello {{customer_name}}, your {{service_name}} is overdue by {{days_overdue}} days. Timely servicing keeps everything running smoothly and prevents costly repairs. Reply to book your slot!'),
      (v_business_id, 'Booking Confirmation', 'BOOKING_CONFIRMATION', 'Hi {{customer_name}}, your service appointment with {{business_name}} is confirmed for {{booking_date}}. We look forward to serving you.'),
      (v_business_id, 'Service Completed', 'SERVICE_COMPLETED', 'Thank you {{customer_name}} for choosing {{business_name}}! Your {{service_name}} has been completed. Your next periodic maintenance is scheduled for {{next_due_date}}.')
    ON CONFLICT DO NOTHING;
  END IF;

  -- 4. Record activity
  INSERT INTO public.activities (business_id, actor_user_id, action_type, description)
  VALUES (v_business_id, v_user_id, 'BUSINESS_CREATED', 'Created business account and initialized service catalog');

  RETURN to_jsonb(v_created_biz);
END;
$$;

REVOKE ALL ON FUNCTION public.create_business_and_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_business_and_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
