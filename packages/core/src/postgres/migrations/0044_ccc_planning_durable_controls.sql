-- FNXC:CccPlanningControl 2026-10-16-09:40:
-- J03 supersedes the I2 pause refusal. A held prebuild workflow resumes to its
-- previous state rather than acquiring build authority by being resumed.
CREATE OR REPLACE FUNCTION project.ccc_planning_run_transition_allowed(from_state text, to_state text)
RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  -- 65 pairs. v2 adds ('admitted','blocked_prerequisite') for CCC_PLANNING_RUNTIME_NOT_PERMITTED before the first
  -- stage (D44) and ('awaiting_execution_authority','failed') for a campaign that ends before any approved writer call (D43).
  -- Adjudication item 38 adds ('importing','budget_exhausted'): the Build fit check (CCC_PLANNING_BUILD_FIT_INSUFFICIENT)
  -- runs after specready has already moved the run to importing.
  SELECT from_state = to_state OR (from_state, to_state) IN (
    ('admitted', 'running'), ('admitted', 'cancelling'), ('admitted', 'failed'), ('admitted', 'blocked_prerequisite'),
    ('running', 'awaiting_intent'), ('running', 'awaiting_budget'), ('running', 'blocked_prerequisite'),
    ('running', 'blocked_provider'), ('running', 'budget_exhausted'), ('running', 'unknown_effect'),
    ('running', 'paused'), ('running', 'cancelling'), ('running', 'spec_ready'), ('running', 'failed'),
    ('awaiting_intent', 'running'), ('awaiting_intent', 'cancelling'),
    ('awaiting_budget', 'running'), ('awaiting_budget', 'building'), ('awaiting_budget', 'cancelling'),
    ('blocked_prerequisite', 'running'), ('blocked_prerequisite', 'building'), ('blocked_prerequisite', 'cancelling'),
    ('blocked_provider', 'running'), ('blocked_provider', 'building'), ('blocked_provider', 'cancelling'),
    ('budget_exhausted', 'awaiting_budget'), ('budget_exhausted', 'cancelling'), ('budget_exhausted', 'failed'),
    ('unknown_effect', 'running'), ('unknown_effect', 'building'), ('unknown_effect', 'cancelling'),
    ('paused', 'importing'), ('paused', 'awaiting_execution_authority'),
    ('importing', 'paused'), ('awaiting_execution_authority', 'paused'),
    ('paused', 'running'), ('paused', 'building'), ('paused', 'cancelling'),
    ('cancelling', 'cancelled'),
    ('spec_ready', 'importing'), ('spec_ready', 'cancelling'), ('spec_ready', 'paused'),
    ('spec_ready', 'blocked_prerequisite'), ('spec_ready', 'budget_exhausted'), ('spec_ready', 'failed'),
    ('importing', 'awaiting_execution_authority'), ('importing', 'building'),
    ('importing', 'blocked_prerequisite'), ('importing', 'budget_exhausted'), ('importing', 'cancelling'),
    ('importing', 'failed'),
    ('awaiting_execution_authority', 'building'), ('awaiting_execution_authority', 'cancelling'),
    ('awaiting_execution_authority', 'failed'),
    ('building', 'verification_failed'), ('building', 'accepted'), ('building', 'paused'),
    ('building', 'cancelling'), ('building', 'blocked_prerequisite'), ('building', 'blocked_provider'),
    ('building', 'budget_exhausted'), ('building', 'unknown_effect'), ('building', 'failed'),
    ('verification_failed', 'cancelling'), ('verification_failed', 'failed'),
    ('accepted', 'delivering'), ('accepted', 'cancelling'),
    ('delivering', 'delivered'), ('delivering', 'failed'))
$$;

UPDATE project.ccc_planning_runs
   SET state_code = CASE state
     WHEN 'awaiting_intent' THEN 'CCC_PLANNING_AWAITING_INTENT'
     WHEN 'awaiting_execution_authority' THEN 'CCC_PLANNING_AWAITING_EXECUTION_AUTHORITY'
   END
 WHERE state IN ('awaiting_intent', 'awaiting_execution_authority') AND state_code IS NULL;

ALTER TABLE project.ccc_planning_runs DROP CONSTRAINT ccc_planning_runs_state_code_check;
ALTER TABLE project.ccc_planning_runs ADD CONSTRAINT ccc_planning_runs_state_code_check CHECK (
  (state_code IS NULL OR state_code ~ '^CCC_[A-Z0-9_]{1,120}$')
  AND (state NOT IN ('awaiting_intent', 'awaiting_execution_authority', 'awaiting_budget',
    'blocked_prerequisite', 'blocked_provider', 'budget_exhausted', 'unknown_effect',
    'verification_failed', 'failed') OR state_code IS NOT NULL));
