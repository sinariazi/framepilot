CREATE TABLE native_workload_reservation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  token uuid NOT NULL UNIQUE,
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
