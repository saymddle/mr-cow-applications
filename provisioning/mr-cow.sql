-- Mr. Cow on TOGIVA: organization, stores and the launch rewards program.
--
-- Run once against a TOGIVA database migrated through 0012 (service role /
-- SQL editor). It does nothing if the "mr-cow" organization already exists.
-- Staff access is granted separately (grant-staff.sql), after people have
-- signed up.
--
-- Program (decided 2026-11-30):
--   100 points per $1 of food and drink, before tax and tip; no tiers
--   3,000 = $3 off; 5,000 = Classic, any side or regular milk tea;
--   6,500 = any corn dog or large milk tea
--   Sign-up gift: any regular milk tea, one use, within 7 days of joining
--   Points expire after 12 months with no visit
-- Stores: website/src/data.mjs in the Mr-Cow website repo.

do $$
declare
  org uuid;
  prog uuid;
  ver uuid;
begin
  if exists (select 1 from togiva.organizations where slug = 'mr-cow') then
    raise notice 'mr-cow already provisioned; nothing to do';
    return;
  end if;

  insert into togiva.organizations (slug, name, status, industry, default_currency, default_timezone)
  values ('mr-cow', 'Mr. Cow', 'active', 'restaurant', 'USD', 'America/New_York')
  returning id into org;
  insert into togiva.organization_settings (organization_id) values (org);

  insert into togiva.locations (organization_id, store_code, name, status, loyalty_participating, timezone, city, region_code, country_code)
  select org, s.code, s.name, 'active', true, s.tz, s.name, s.state, 'US'
  from (values
    ('HI-ALAMOANA',   'Ala Moana',           'HI', 'Pacific/Honolulu'),
    ('HI-PEARLRIDGE', 'Pearlridge',          'HI', 'Pacific/Honolulu'),
    ('HI-EWABEACH',   'Ewa Beach',           'HI', 'Pacific/Honolulu'),
    ('HI-WAIKELE',    'Waikele',             'HI', 'Pacific/Honolulu'),
    ('HI-BIGISLAND',  'Big Island',          'HI', 'Pacific/Honolulu'),
    ('HI-MAUI',       'Maui',                'HI', 'Pacific/Honolulu'),
    ('GA-MORROW',     'Morrow',              'GA', 'America/New_York'),
    ('GA-SUGARLOAF',  'Sugarloaf Mills',     'GA', 'America/New_York'),
    ('GA-CUMBERLAND', 'Cumberland',          'GA', 'America/New_York'),
    ('GA-PEACHTREE',  'Peachtree Mall',      'GA', 'America/New_York'),
    ('GA-AUGUSTA',    'Augusta Mall',        'GA', 'America/New_York'),
    ('GA-ARBORPLACE', 'Arbor Place Mall',    'GA', 'America/New_York'),
    ('IL-GURNEE',     'Gurnee Mills',        'IL', 'America/Chicago'),
    ('IL-ORLAND',     'Orland Square',       'IL', 'America/Chicago'),
    ('NY-ATLASPARK',  'Atlas Park',          'NY', 'America/New_York'),
    ('VA-POTOMAC',    'Potomac Mills',       'VA', 'America/New_York'),
    ('FL-SAWGRASS',   'Sawgrass Mills',      'FL', 'America/New_York'),
    ('SC-HAYWOOD',    'Haywood Mall',        'SC', 'America/New_York'),
    ('SC-COLUMBIANA', 'Columbiana Centre',   'SC', 'America/New_York'),
    ('TN-HAMILTON',   'Hamilton Place Mall', 'TN', 'America/New_York')
  ) as s(code, name, state, tz);

  insert into togiva.loyalty_programs (organization_id, name, status, currency)
  values (org, 'Mr. Cow Rewards', 'active', 'USD') returning id into prog;

  insert into togiva.loyalty_program_versions (organization_id, loyalty_program_id, version, status, config, effective_from, published_at)
  values (org, prog, 1, 'published',
    '{"rounding": "floor", "qualification": {"metric": "qualifying_spend", "period": "calendar_year"}, "eligibleAmount": {"include": ["subtotal", "discount"], "excludeCategories": [], "excludeProductRefs": []}, "earningLocations": "all_participating", "pendingPeriodSeconds": 0, "inactivityExpiryMonths": 12, "pointsExpireAfterMonths": null}'::jsonb,
    now(), now())
  returning id into ver;

  insert into togiva.loyalty_earning_rules (organization_id, program_version_id, rule_type, name, priority, points_per_unit)
  values (org, ver, 'base_rate', 'Points per purchase', 100, 100);

  insert into togiva.rewards (organization_id, loyalty_program_id, name, description, category, points_cost, status, redemption_ttl_seconds)
  values
    (org, prog, '$3 Off Your Order', 'Three dollars off any order.', 'discount', 3000, 'active', 1800),
    (org, prog, 'Mr. Cow Classic', 'Our original corn dog. Paid add-ons are extra.', 'food', 5000, 'active', 1800),
    (org, prog, 'Any Side', 'Fries, Garlic Parmesan, Snow Sweet Potato, Cajun Ranch or Flaming Cheesy Cheeto.', 'side', 5000, 'active', 1800),
    (org, prog, 'Regular Milk Tea', 'Any regular milk tea. Toppings are extra.', 'drink', 5000, 'active', 1800),
    (org, prog, 'Any Corn Dog', 'Any corn dog on the menu. Paid add-ons are extra.', 'food', 6500, 'active', 1800),
    (org, prog, 'Large Milk Tea', 'Any large milk tea. Toppings are extra.', 'drink', 6500, 'active', 1800);

  insert into togiva.deals (organization_id, name, description, deal_type, currency, min_purchase_minor, audience, valid_days_after_join, per_customer_limit, per_customer_limit_period, hold_ttl_seconds, status)
  values (org, 'Free Milk Tea', 'Welcome to Mr. Cow! Any regular milk tea with any purchase.', 'free_item', 'USD', 0, 'new_members', 7, 1, 'lifetime', 1800, 'active');

  perform togiva.write_audit(org, 'organization.provisioned', 'organization', org::text,
    jsonb_build_object('source', 'mr-cow-applications/provisioning/mr-cow.sql', 'locations', 20), null);
end $$;
