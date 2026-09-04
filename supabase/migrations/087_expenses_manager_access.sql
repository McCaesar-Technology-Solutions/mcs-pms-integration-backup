-- Managers may read/write property expenses for their active hotel (profiles.hotel_id).
-- Owners may access expenses for any hotel they own (portfolio), matching other finance tables.
-- App writes still go through server actions (service role); RLS is defence in depth.

DROP POLICY IF EXISTS expenses_owner ON expenses;
DROP POLICY IF EXISTS expenses_owner_manager ON expenses;

CREATE POLICY expenses_owner_manager ON expenses
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = auth.uid()
        AND (
          (
            p.role = 'manager'
            AND p.hotel_id = expenses.hotel_id
          )
          OR (
            p.role = 'owner'
            AND (
              p.hotel_id = expenses.hotel_id
              OR EXISTS (
                SELECT 1 FROM hotels h
                WHERE h.id = expenses.hotel_id
                  AND h.owner_id = auth.uid()
              )
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.id = auth.uid()
        AND (
          (
            p.role = 'manager'
            AND p.hotel_id = expenses.hotel_id
          )
          OR (
            p.role = 'owner'
            AND (
              p.hotel_id = expenses.hotel_id
              OR EXISTS (
                SELECT 1 FROM hotels h
                WHERE h.id = expenses.hotel_id
                  AND h.owner_id = auth.uid()
              )
            )
          )
        )
    )
  );

COMMENT ON TABLE expenses IS
  'Property operating expenses. Managers (active hotel) and owners (portfolio) may manage via RLS; writes preferred through server actions.';
