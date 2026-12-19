Ledger

A small budget tracker that runs in the browser and works offline. Add it to your phone's home screen and it behaves like an app.

Everything you enter is saved in the browser on the phone or computer you're using, and nothing is sent to a server.

How to use it:

- Home shows what's left this month, bills coming up in the next 10 days, and how each budget is doing.
- Tap + to log a purchase or a payday.
- Bills lists every subscription and bill with its monthly cost. Mark items to review or cancelled and the app shows how much you've cut.
- Plan is where you set budgets and your expected income.
- Settings has export and import. Export a backup now and then, and use it to move your data to another device.

To add it to your home screen on iPhone, open the site in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome and tap Install app from the menu.

The site also holds a locked copy of my starting data (data.vault), encrypted with a passphrase only I know. On a new device, the app asks for the passphrase and loads it. To refresh that copy, export a backup from Settings and run: node tools/lock-data.mjs path/to/backup.json

Clearing your browser's site data erases what's stored, so keep a backup. Don't commit backup files to this repo. The .gitignore already blocks .json files.
