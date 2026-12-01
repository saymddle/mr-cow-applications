-- Give a signed-up account staff access. The person must have signed in to
-- any Mr. Cow app once (that creates their TOGIVA profile).
--   :email     their sign-in email
--   :org_role  corporate_admin | corporate_analyst | (empty for none)
--   :store     a store_code from mr-cow.sql, or empty for none
--   :store_role general_manager | store_employee
-- Example (psql):
--   \set email 'owner@example.com' \set org_role 'corporate_admin' \set store 'GA-MORROW' \set store_role 'general_manager'
--   \i grant-staff.sql

with o as (select id from togiva.organizations where slug = 'mr-cow'),
     u as (select id from togiva.user_profiles where lower(email) = lower(:'email'))
insert into togiva.organization_memberships (organization_id, user_id, role_id)
select o.id, u.id, (select id from togiva.role_definitions where key = nullif(:'org_role', '') and organization_id is null)
from o, u
where not exists (select 1 from togiva.organization_memberships m where m.organization_id = o.id and m.user_id = u.id and m.status = 'active');

with o as (select id from togiva.organizations where slug = 'mr-cow'),
     u as (select id from togiva.user_profiles where lower(email) = lower(:'email')),
     l as (select l.id, l.organization_id from togiva.locations l join o on o.id = l.organization_id where l.store_code = nullif(:'store', ''))
insert into togiva.location_memberships (organization_id, location_id, user_id, role_id)
select l.organization_id, l.id, u.id, (select id from togiva.role_definitions where key = :'store_role' and organization_id is null)
from l, u
where not exists (select 1 from togiva.location_memberships m where m.location_id = l.id and m.user_id = u.id and m.status = 'active');
