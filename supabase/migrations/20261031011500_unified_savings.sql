-- Goals become funded Savings targets; original planning records are preserved.
ALTER TABLE public.savings_vaults ADD COLUMN IF NOT EXISTS target_date date;
ALTER TABLE public.savings_vaults ADD COLUMN IF NOT EXISTS legacy_goal_id uuid;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='savings_vaults_legacy_goal_owner_fkey' AND conrelid='public.savings_vaults'::regclass) THEN
  ALTER TABLE public.savings_vaults ADD CONSTRAINT savings_vaults_legacy_goal_owner_fkey FOREIGN KEY(legacy_goal_id,user_id) REFERENCES public.savings_goals(id,owner_id) ON DELETE RESTRICT;
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS savings_vaults_legacy_goal_idx ON public.savings_vaults(legacy_goal_id) WHERE legacy_goal_id IS NOT NULL;
INSERT INTO public.savings_vaults(user_id,name,target_amount,target_date,legacy_goal_id,current_balance,exclude_from_liquidity,color,icon,created_at,updated_at)
SELECT g.owner_id,g.name,g.target_amount,g.target_date,g.id,0,true,'emerald','vault',g.created_at,now()
FROM public.savings_goals g WHERE NOT EXISTS(SELECT 1 FROM public.savings_vaults v WHERE v.legacy_goal_id=g.id);

CREATE OR REPLACE FUNCTION public.list_savings_planning_history(p_vault_id uuid)
RETURNS TABLE(id uuid,amount numeric,contributed_on date,note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c.id,c.amount,c.contributed_on,c.note FROM public.savings_vaults v
 JOIN public.savings_goals g ON g.id=v.legacy_goal_id AND g.owner_id=v.user_id
 JOIN public.savings_goal_contributions c ON c.goal_id=g.id AND c.owner_id=g.owner_id
 WHERE v.id=p_vault_id AND v.user_id=(SELECT auth.uid())
 ORDER BY c.contributed_on DESC,c.id;
$$;
REVOKE ALL ON FUNCTION public.list_savings_planning_history(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_savings_planning_history(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_savings_planning_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.legacy_goal_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.savings_goal_contributions WHERE goal_id=OLD.legacy_goal_id) THEN
  RAISE EXCEPTION 'Savings with recorded planning history are retained.' USING ERRCODE='55000';
 END IF;
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_savings_planning_history() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS savings_planning_history_guard ON public.savings_vaults;
CREATE TRIGGER savings_planning_history_guard BEFORE DELETE ON public.savings_vaults FOR EACH ROW EXECUTE FUNCTION public.guard_savings_planning_history();
NOTIFY pgrst,'reload schema';
