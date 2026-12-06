-- Micro-migración aditiva: vincula órdenes de mantenimiento a cargo del propietario
-- con la liquidación (`financial_entries` tipo `owner_settlement`) en la que fueron descontadas,
-- eliminando la acumulación histórica en `pendingOwnerMaintenanceTotal`.

ALTER TABLE public.work_orders
  ADD COLUMN IF NOT EXISTS settled_in_entry_id UUID
  REFERENCES public.financial_entries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_work_orders_org_owner_unsettled
  ON public.work_orders(organization_id, contract_id, currency)
  WHERE charged_to = 'owner'
    AND status = 'completed'
    AND settled_in_entry_id IS NULL;
