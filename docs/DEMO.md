# SOSok five-minute demo

## Setup

Devices: a resident phone, a volunteer phone, the HQ laptop on the projector, and an Android phone with a separate SIM as the SMS gateway.

1. Start HQ with a stable HTTPS URL. A PWA's offline data belongs to its URL, so use Render, Fly.io or a named tunnel, not a quick tunnel ([apps/server/README.md](../apps/server/README.md#deploy-https)).

   ```sh
   STAFF_TOKEN=… SMS_SECRET=<gateway signing key> VITE_SMS_NUMBER=+48… pnpm serve
   ```

2. In SMS Gateway for Android, register the `sms:received` webhook to `https://<hq>/api/sms/inbound` (see the README).
3. Open the URL on both phones while online, go through onboarding and install the app. On the volunteer phone, open `/wolontariusz`.
4. On the laptop, open the hidden page `/sztab/demo`, enter the staff key and press "Restore the presentation state" ("Przywróć stan prezentacji"). It wipes every report, task and announcement and loads the presentation data set: the Mokotów flood, 200 reports that become 36 incidents, checked water points and shelters, 4 tasks, 4 volunteers on duty and one earlier announcement. Phones drop their old data on their next sync. Then open `/sztab` (HQ always runs in the dark theme).
   - On each phone, open the hidden page `/demo`: it shows whether the server, the HQ key and the queue are ready, can clear the phone, and sets it up for recording (Polish, the phone's theme, resident mode, listening for HQ announcements on). Allow the microphone once when the phone asks.
   - Press "Restore" again before every rehearsal: the state is the same each time.
5. Before the demo, put both phones in airplane mode. Change the status of the same water point on both: "empty" on one, "works" on the other. Add +5 people to the same shelter on both.

Present in Polish. Switch to English once, near the end (Settings → Language). Use the counts and scores from the rehearsal.

| Time      | Show                                                                                                                                                                                                                                                                                 | Speaking cue                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:25 | The map on the resident phone, airplane mode visible                                                                                                                                                                                                                                 | When mobile data goes down, a resident still needs to know where to find water and how to get a report through. SOSok keeps the map and the queue on the phone.   |
| 0:25–1:05 | "Nearest water" sheet, then on the point tap "Empty" (or report "No water" in 2 taps); "My reports" says "Waiting for internet"                                                                                                                                                      | No network, and the report is safe in the queue.                                                                                                                  |
| 1:05–1:45 | Laptop: the header says "200 reports → 36 incidents"; open a "Suspicious" blocked road and read "Why we rate it this way"; the fakes stay "Unverified"                                                                                                                               | HQ sees incidents, not 200 messages. Every score is explained: independent devices, reputation, photo, time.                                                      |
| 1:45–2:50 | Resident: "Pass it through someone nearby" → "Show my code"; volunteer: "Pass data by QR code" → "Scan a code" → "Received N changes". Then the resident turns on cellular only: SMS screen, "Your report weighs 21 bytes", send                                                     | Phone to phone, no network. The volunteer carries the reports to HQ. With cellular signal only, one SMS of 21 bytes reaches HQ: watch it appear on the dashboard. |
| 2:50–3:35 | Both phones back online → Settings → "Changes from several phones": "+5 and +5 → 10", and the status the later change set                                                                                                                                                            | Two offline phones changed the same point. Numbers add up, statuses follow the clock, nothing is lost.                                                            |
| 3:35–4:30 | HQ: "Confirm" → "Send the task" (first free volunteer) → volunteer phone: "I'll take it" → "Mark as done"; HQ: "Close the case"; the incident turns "Confirmed"; the resident's report advances                                                                                      | The loop closes: report → verification → response → confirmation.                                                                                                 |
| 4:30–5:00 | HQ "Announcement" → "Publish" "Water is back at …" → banner "Signed by HQ" on the phones. Bonus: "Publish and play as sound" next to an offline phone with the app open: it catches the sound by itself, vibrates and shows the alarm full screen, no button pressed. Switch PL → EN | Only messages signed by HQ are shown. No app store needed; HQ runs on a laptop, SMS on an old Android phone.                                                      |

## Backup recording

Record the phone screens and the HQ laptop during the same rehearsal. Capture:

- the airplane-mode icon, the offline "Nearest" result and the queued report;
- the QR sender and receiver in one shot, and the received count;
- the SMS weight and the SMS app, then the report arriving at HQ;
- the conflicts screen, the volunteer task, and the signed banner.

Hide real phone numbers, notification previews and tokens. Use the table as the voiceover, and keep the exported MP4 on the presentation laptop. Save legible frames as README screenshots.
