CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Stay"
  ADD CONSTRAINT "stay_checkout_after_checkin"
    CHECK ("checkOut" > "checkIn"),
  ADD CONSTRAINT "stay_no_overlapping_dates"
    EXCLUDE USING gist (
      "propertyId" WITH =,
      daterange("checkIn", "checkOut", '[)') WITH &&
    );
