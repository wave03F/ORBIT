-- ORBIT invariants migration (Task 2.6): CHECK constraints, partial unique
-- constraints, and deferred/immediate triggers that Prisma cannot express.
-- Named constraints map to stable API error codes (Requirement 2.2.26-2.2.29).

-- ===========================================================================
-- 1. CHECK constraints — patterns, lengths, numeric ranges, temporal ordering
-- ===========================================================================

-- Users: normalized email, E.164 phone, name lengths, non-negative token version
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_normalized_chk"
    CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  ADD CONSTRAINT "users_phone_e164_chk"
    CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT "users_first_name_len_chk"
    CHECK (char_length(first_name) BETWEEN 1 AND 100),
  ADD CONSTRAINT "users_last_name_len_chk"
    CHECK (char_length(last_name) BETWEEN 1 AND 100),
  ADD CONSTRAINT "users_token_version_nonneg_chk"
    CHECK (token_version >= 0);

-- Customers: optional company name length
ALTER TABLE "customers"
  ADD CONSTRAINT "customers_company_name_len_chk"
    CHECK (company_name IS NULL OR char_length(company_name) BETWEEN 1 AND 150);

-- Couriers: employee code pattern, vehicle plate length/uppercase
ALTER TABLE "couriers"
  ADD CONSTRAINT "couriers_employee_code_chk"
    CHECK (employee_code ~ '^ORB-C-[A-Z0-9]{6}$'),
  ADD CONSTRAINT "couriers_vehicle_plate_chk"
    CHECK (
      vehicle_plate IS NULL
      OR (char_length(vehicle_plate) BETWEEN 2 AND 20 AND vehicle_plate = upper(vehicle_plate))
    );

-- Addresses: field length boundaries
ALTER TABLE "addresses"
  ADD CONSTRAINT "addresses_contact_name_len_chk"
    CHECK (char_length(contact_name) BETWEEN 1 AND 100),
  ADD CONSTRAINT "addresses_contact_phone_e164_chk"
    CHECK (contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT "addresses_line1_len_chk"
    CHECK (char_length(line1) BETWEEN 1 AND 200),
  ADD CONSTRAINT "addresses_line2_len_chk"
    CHECK (line2 IS NULL OR char_length(line2) BETWEEN 1 AND 200),
  ADD CONSTRAINT "addresses_city_len_chk"
    CHECK (char_length(city) BETWEEN 1 AND 100),
  ADD CONSTRAINT "addresses_state_len_chk"
    CHECK (char_length(state_or_province) BETWEEN 1 AND 100),
  ADD CONSTRAINT "addresses_postal_len_chk"
    CHECK (char_length(postal_code) BETWEEN 1 AND 20),
  ADD CONSTRAINT "addresses_country_code_chk"
    CHECK (country_code ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "addresses_instructions_len_chk"
    CHECK (instructions IS NULL OR char_length(instructions) BETWEEN 1 AND 500);

-- Shipments: tracking pattern, package ranges, currency, version, lifecycle bounds
ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_tracking_number_chk"
    CHECK (tracking_number ~ '^ORB-[A-Z0-9]{12}$'),
  ADD CONSTRAINT "shipments_description_len_chk"
    CHECK (char_length(description) BETWEEN 1 AND 500),
  ADD CONSTRAINT "shipments_weight_chk"
    CHECK (weight_grams BETWEEN 1 AND 100000),
  ADD CONSTRAINT "shipments_length_chk"
    CHECK (length_mm BETWEEN 1 AND 3000),
  ADD CONSTRAINT "shipments_width_chk"
    CHECK (width_mm BETWEEN 1 AND 3000),
  ADD CONSTRAINT "shipments_height_chk"
    CHECK (height_mm BETWEEN 1 AND 3000),
  ADD CONSTRAINT "shipments_declared_value_chk"
    CHECK (declared_value_cents BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "shipments_currency_chk"
    CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "shipments_special_instructions_len_chk"
    CHECK (special_instructions IS NULL OR char_length(special_instructions) BETWEEN 1 AND 500),
  ADD CONSTRAINT "shipments_version_chk"
    CHECK (version >= 1),
  ADD CONSTRAINT "shipments_lifecycle_within_bounds_chk"
    CHECK (
      (confirmed_at IS NULL OR (confirmed_at >= created_at AND confirmed_at <= updated_at))
      AND (assigned_at IS NULL OR (assigned_at >= created_at AND assigned_at <= updated_at))
      AND (picked_up_at IS NULL OR (picked_up_at >= created_at AND picked_up_at <= updated_at))
      AND (in_transit_at IS NULL OR (in_transit_at >= created_at AND in_transit_at <= updated_at))
      AND (out_for_delivery_at IS NULL OR (out_for_delivery_at >= created_at AND out_for_delivery_at <= updated_at))
      AND (delivered_at IS NULL OR (delivered_at >= created_at AND delivered_at <= updated_at))
      AND (cancelled_at IS NULL OR (cancelled_at >= created_at AND cancelled_at <= updated_at))
      AND (delivery_failed_at IS NULL OR (delivery_failed_at >= created_at AND delivery_failed_at <= updated_at))
      AND (returned_at IS NULL OR (returned_at >= created_at AND returned_at <= updated_at))
    );

-- Refresh tokens: hash pattern and temporal ordering
ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_hash_hex_chk"
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "refresh_tokens_expiry_after_create_chk"
    CHECK (expires_at > created_at),
  ADD CONSTRAINT "refresh_tokens_revoked_after_create_chk"
    CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  ADD CONSTRAINT "refresh_tokens_reuse_after_revoke_chk"
    CHECK (reuse_detected_at IS NULL OR (revoked_at IS NOT NULL AND reuse_detected_at >= revoked_at)),
  ADD CONSTRAINT "refresh_tokens_replacement_not_self_chk"
    CHECK (replaced_by_token_id IS NULL OR replaced_by_token_id <> id);

-- Delivery events: positive sequence, description length, STATUS_CHANGED needs
-- toStatus, and reason code is constrained to the target-specific domain.
ALTER TABLE "delivery_events"
  ADD CONSTRAINT "delivery_events_sequence_chk"
    CHECK (sequence >= 1),
  ADD CONSTRAINT "delivery_events_description_len_chk"
    CHECK (char_length(description) BETWEEN 1 AND 500),
  ADD CONSTRAINT "delivery_events_location_text_len_chk"
    CHECK (location_text IS NULL OR char_length(location_text) BETWEEN 1 AND 200),
  ADD CONSTRAINT "delivery_events_status_changed_requires_to_chk"
    CHECK (type <> 'STATUS_CHANGED' OR to_status IS NOT NULL),
  ADD CONSTRAINT "delivery_events_reason_domain_chk"
    CHECK (
      reason_code IS NULL
      OR (to_status = 'CANCELLED' AND reason_code IN ('CUSTOMER_REQUEST', 'ADDRESS_ERROR', 'DUPLICATE', 'OPERATIONAL', 'OTHER'))
      OR (to_status = 'DELIVERY_FAILED' AND reason_code IN ('RECIPIENT_UNAVAILABLE', 'ADDRESS_NOT_FOUND', 'ACCESS_BLOCKED', 'DAMAGED', 'OTHER'))
      OR (to_status = 'RETURNED' AND reason_code IN ('DELIVERY_ATTEMPTS_EXHAUSTED', 'CUSTOMER_REFUSED', 'DAMAGED', 'OTHER'))
    );

-- Assignments: ending-field consistency and non-negative duration
ALTER TABLE "assignments"
  ADD CONSTRAINT "assignments_ending_consistency_chk"
    CHECK (
      (ended_at IS NULL AND end_reason IS NULL AND ended_by_user_id IS NULL)
      OR (ended_at IS NOT NULL AND end_reason IS NOT NULL)
    ),
  ADD CONSTRAINT "assignments_ended_after_assigned_chk"
    CHECK (ended_at IS NULL OR ended_at >= assigned_at);

-- Courier locations: coordinate and measurement ranges
ALTER TABLE "courier_locations"
  ADD CONSTRAINT "courier_locations_latitude_chk"
    CHECK (latitude >= -90 AND latitude <= 90),
  ADD CONSTRAINT "courier_locations_longitude_chk"
    CHECK (longitude >= -180 AND longitude <= 180),
  ADD CONSTRAINT "courier_locations_accuracy_chk"
    CHECK (accuracy_meters >= 0 AND accuracy_meters <= 10000),
  ADD CONSTRAINT "courier_locations_heading_chk"
    CHECK (heading_degrees IS NULL OR (heading_degrees >= 0 AND heading_degrees < 360)),
  ADD CONSTRAINT "courier_locations_speed_chk"
    CHECK (speed_meters_per_second IS NULL OR (speed_meters_per_second >= 0 AND speed_meters_per_second <= 100));

-- Notifications: title/body length boundaries
ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_title_len_chk"
    CHECK (char_length(title) BETWEEN 1 AND 120),
  ADD CONSTRAINT "notifications_body_len_chk"
    CHECK (char_length(body) BETWEEN 1 AND 500),
  ADD CONSTRAINT "notifications_dedup_len_chk"
    CHECK (char_length(deduplication_key) BETWEEN 1 AND 200);

-- Audit: server-controlled field length boundaries
ALTER TABLE "audit_records"
  ADD CONSTRAINT "audit_action_len_chk"
    CHECK (char_length(action) BETWEEN 1 AND 100),
  ADD CONSTRAINT "audit_entity_type_len_chk"
    CHECK (char_length(entity_type) BETWEEN 1 AND 80),
  ADD CONSTRAINT "audit_entity_id_len_chk"
    CHECK (char_length(entity_id) BETWEEN 1 AND 100),
  ADD CONSTRAINT "audit_request_id_len_chk"
    CHECK (char_length(request_id) BETWEEN 1 AND 100);

-- ===========================================================================
-- 2. Partial unique constraint — at most one active assignment per shipment
-- ===========================================================================

CREATE UNIQUE INDEX "assignments_one_active_per_shipment_uq"
  ON "assignments" ("shipment_id")
  WHERE ended_at IS NULL;

-- ===========================================================================
-- 3. Trigger functions and triggers (deferred where cross-row)
-- ===========================================================================

-- 3a. Customer must relate to a CUSTOMER user.
CREATE OR REPLACE FUNCTION orbit_customer_role_check() RETURNS trigger AS $$
DECLARE
  user_role "Role";
BEGIN
  SELECT role INTO user_role FROM "users" WHERE id = NEW.user_id;
  IF user_role IS DISTINCT FROM 'CUSTOMER' THEN
    RAISE EXCEPTION 'customer_role_violation: related user must have role CUSTOMER'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "customers_role_chk_trg"
  AFTER INSERT OR UPDATE ON "customers"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_customer_role_check();

-- 3b. Courier must relate to a COURIER user.
CREATE OR REPLACE FUNCTION orbit_courier_role_check() RETURNS trigger AS $$
DECLARE
  user_role "Role";
BEGIN
  SELECT role INTO user_role FROM "users" WHERE id = NEW.user_id;
  IF user_role IS DISTINCT FROM 'COURIER' THEN
    RAISE EXCEPTION 'courier_role_violation: related user must have role COURIER'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "couriers_role_chk_trg"
  AFTER INSERT OR UPDATE ON "couriers"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_courier_role_check();

-- 3c. Assignment assignedBy must be an ADMIN user.
CREATE OR REPLACE FUNCTION orbit_assignment_admin_check() RETURNS trigger AS $$
DECLARE
  user_role "Role";
BEGIN
  SELECT role INTO user_role FROM "users" WHERE id = NEW.assigned_by_user_id;
  IF user_role IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'assignment_admin_violation: assigned_by_user must have role ADMIN'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "assignments_admin_chk_trg"
  AFTER INSERT OR UPDATE ON "assignments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_assignment_admin_check();

-- 3d. shipment.current_courier_id must equal the courier of the single active
-- assignment, or be null when none is active (deferred cross-row invariant).
CREATE OR REPLACE FUNCTION orbit_shipment_current_courier_check() RETURNS trigger AS $$
DECLARE
  active_count INT;
  active_courier UUID;
  current_courier UUID;
  shipment_exists INT;
BEGIN
  -- Re-read the committed row state rather than trusting NEW, because a
  -- deferred trigger queued by an earlier statement captures a stale NEW.
  SELECT count(*) INTO shipment_exists FROM "shipments" WHERE id = NEW.id;
  IF shipment_exists = 0 THEN
    RETURN NULL;
  END IF;
  SELECT current_courier_id INTO current_courier FROM "shipments" WHERE id = NEW.id;
  SELECT count(*) INTO active_count
    FROM "assignments"
    WHERE shipment_id = NEW.id AND ended_at IS NULL;
  SELECT courier_id INTO active_courier
    FROM "assignments"
    WHERE shipment_id = NEW.id AND ended_at IS NULL
    LIMIT 1;
  IF current_courier IS NULL THEN
    IF active_count <> 0 THEN
      RAISE EXCEPTION 'current_courier_violation: active assignment exists but current_courier_id is null'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF active_count <> 1 OR active_courier IS DISTINCT FROM current_courier THEN
      RAISE EXCEPTION 'current_courier_violation: current_courier_id must match the sole active assignment'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "shipments_current_courier_chk_trg"
  AFTER INSERT OR UPDATE ON "shipments"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_shipment_current_courier_check();

-- 3e. Exactly one PICKUP and one DELIVERY address per shipment (deferred).
CREATE OR REPLACE FUNCTION orbit_shipment_addresses_check() RETURNS trigger AS $$
DECLARE
  target_shipment UUID;
  pickup_count INT;
  delivery_count INT;
  shipment_exists INT;
BEGIN
  target_shipment := COALESCE(NEW.shipment_id, OLD.shipment_id);
  SELECT count(*) INTO shipment_exists FROM "shipments" WHERE id = target_shipment;
  IF shipment_exists = 0 THEN
    -- Shipment was deleted in the same transaction; nothing to enforce.
    RETURN NULL;
  END IF;
  SELECT
    count(*) FILTER (WHERE kind = 'PICKUP'),
    count(*) FILTER (WHERE kind = 'DELIVERY')
    INTO pickup_count, delivery_count
    FROM "addresses" WHERE shipment_id = target_shipment;
  IF pickup_count <> 1 OR delivery_count <> 1 THEN
    RAISE EXCEPTION 'shipment_address_violation: shipment must have exactly one PICKUP and one DELIVERY address'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "addresses_pair_chk_trg"
  AFTER INSERT OR UPDATE OR DELETE ON "addresses"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_shipment_addresses_check();

-- 3f. Notification deliveryEvent/shipment agreement (deferred).
CREATE OR REPLACE FUNCTION orbit_notification_event_check() RETURNS trigger AS $$
DECLARE
  event_shipment UUID;
BEGIN
  IF NEW.delivery_event_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT shipment_id INTO event_shipment FROM "delivery_events" WHERE id = NEW.delivery_event_id;
  IF NEW.shipment_id IS NOT NULL AND NEW.shipment_id IS DISTINCT FROM event_shipment THEN
    RAISE EXCEPTION 'notification_event_violation: shipment_id must match the referenced delivery event shipment'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "notifications_event_chk_trg"
  AFTER INSERT OR UPDATE ON "notifications"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION orbit_notification_event_check();

-- 3g. Courier location must reference an assignment with the same shipment and
-- courier that is active at acceptance (immediate insertion trigger).
CREATE OR REPLACE FUNCTION orbit_courier_location_check() RETURNS trigger AS $$
DECLARE
  a_shipment UUID;
  a_courier UUID;
  a_ended TIMESTAMPTZ;
BEGIN
  SELECT shipment_id, courier_id, ended_at INTO a_shipment, a_courier, a_ended
    FROM "assignments" WHERE id = NEW.assignment_id;
  IF a_shipment IS NULL THEN
    RAISE EXCEPTION 'location_assignment_violation: assignment not found'
      USING ERRCODE = 'check_violation';
  END IF;
  IF a_shipment IS DISTINCT FROM NEW.shipment_id
     OR a_courier IS DISTINCT FROM NEW.courier_id
     OR a_ended IS NOT NULL THEN
    RAISE EXCEPTION 'location_assignment_violation: location must match an active assignment shipment and courier'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "courier_locations_assignment_chk_trg"
  BEFORE INSERT ON "courier_locations"
  FOR EACH ROW EXECUTE FUNCTION orbit_courier_location_check();
