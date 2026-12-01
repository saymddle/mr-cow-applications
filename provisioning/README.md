# Provisioning Mr. Cow on TOGIVA

SQL run once against a TOGIVA database (migrated through 0012) to set up
Mr. Cow's real configuration. It is data, not schema, so it lives here with
the rest of Mr. Cow's brand-specific setup rather than in togiva-core.

| File | What it does |
| --- | --- |
| `mr-cow.sql` | Organization `mr-cow`, the 20 stores from the website, the Mr. Cow Rewards program (100 points per $1, no tiers, 12-month inactivity expiry), the six rewards and the Free Milk Tea sign-up gift. Does nothing if `mr-cow` already exists. |
| `grant-staff.sql` | Gives a signed-up account a corporate role and/or a store role. |

Applied to the hosted TOGIVA Supabase project on 2026-12-01.
