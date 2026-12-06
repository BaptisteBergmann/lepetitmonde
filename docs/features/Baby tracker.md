---
tags: [lepetitmonde/feature]
---

# Baby tracker

Up: [[Le petit monde]] · Route: `/baby/[babyId]/tracker` · Code: `tracker/`, `actions/care_events.ts`, `care-*.ts`

Logs daily care, built for one-handed use at night.

- Kinds (`care_event_kind`): **sleep** (start/stop timer or entered afterwards), **breastfeed** (left / right / both, optional timer), **bottle** (ml) and **diaper** (pee and/or poop, see [[Diaper changes]]), **pumping** (tire-lait: optional amount and side) and **reflux** (optional severity), see [[Pumping and reflux]].
- Every entry records who logged it.
- A "now" panel shows running timers and the time since the last feed or sleep; a day log with navigation lists entries.
- At most one running timer per kind per baby (unique index): if two parents tap "start" together, the second gets "already running".
- Timers and entries sync live between phones through the [[Realtime]] relay.
- Times are stored UTC and each entry is displayed in the zone it was logged in; "today" is the device's zone ([[Tracker time zones]], [[Internationalization]]).
- The model is one polymorphic table so new kinds (medication, temperature...) are cheap to add; diaper, pumping and reflux were added this way.
- [[MCP server]] tools: `get_tracker_status`, `list_tracker_entries`, `add_tracker_entry`, `start_tracker_timer`, `stop_tracker_timer`, `delete_tracker_entry`.

Diaper and sleep (start/stop) can also be logged while the server is unreachable, see [[Offline tracker]]; every other kind needs a connection.

Trends over days and weeks live on a sub-route, see [[Tracker analytics]] (`/baby/[babyId]/tracker/analytics`, linked from the page header).

The Suivi page also shows an estimate of the next nap and next feed, see [[Sleep window]].

Table: `care_events` (RLS on, column-level update grants; see [[Row Level Security]]).
