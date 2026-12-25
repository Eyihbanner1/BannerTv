# New & Upcoming on LG

New & Upcoming follows films, series and the profile's existing Library calendar. Discover → Streaming opens the same browser with weekly trends first. The Streaming control sits alongside the add-on selectors. Normal add-on navigation and playback still work independently. Kids' profiles never show or request the new catalogue.

## Dates and providers

- Set the streaming country at the top right. It starts from the device locale where supported and otherwise uses GB. The country is saved per profile.
- Select one service for its page, more than one to include any of them, or All services to clear the selection. Netflix, Prime Video, HBO Max, Disney+, Apple TV+ and Paramount+ use TMDB's provider IDs. Availability is regional and includes subscription and ad-supported offers. Data provided by JustWatch via TMDB. A provider listing does not grant streaming access.
- Coming soon uses movie premiere or series first-air dates. Returning series shows dated episodes including season premieres. Original networks is a TV production network filter. Network affiliation alone cannot establish where a title is streaming.
- Streaming dates and Leaving soon use Watchmode when configured. Otherwise the TV looks for a matching non-adult installed catalogue, reports its source and does not infer service dates from movie metadata. No matching feed means no confirmed dates.
- OK opens title options. A reminder uses the local calendar date shown when saved. A silent notice on Home announces a due date and never interrupts the player. Saved reminders remain in My upcoming until removed. Changing the release date at a source does not automatically move a saved reminder.
- For you and Unseen only are applied locally, using the active profile. The Worker receives catalogue filters only. TV pages are kept in a bounded in-memory cache. Leaving this screen cancels pending client requests.

## Operations

Deploy the API from the merged commit before publishing the LG build. GET /status advertises releases when the Worker's existing TMDB_API_KEY is configured. Existing clients ignore the new status fields. The default requires no new keys or subscription.

For optional dated streaming events configure WATCHMODE_API_KEY only as a Worker secret on an eligible plan. Confirm country coverage and credit limits first. The service requests regional release and leaving dates, matches provider IDs with the source directory, and maps Watchmode IDs to TMDB IDs before fetching details. Schedule responses are cached at the edge for 12 hours. Removing the secret returns new clients to installed catalogues. Never put a provider key in the TV app.

Smoke-test the public /releases resource with type=movie, country=GB and mode=popular. Then try services=netflix,prime, mode=soon and type=series with mode=returning. Check the new app from Home, the profile boundary, platform filters, remote paging and Back from Details. A failed catalogue request must not affect the player.
