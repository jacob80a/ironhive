# Ironhive

A guided lifting app for the free Stronger By Science strength spreadsheet, using the 4 days a week tab. It opens with no signal and syncs later. Your data stays in your own Google Sheet.

To try it, open the app and tap **Try the demo**.

## Use it with your own sheet

1. Get the free SBS program bundle from strongerbyscience.com/program-bundle and make a copy of "SBS Strength Program reps to failure" in your Google Drive. Fill in the Quick Setup tab.
2. In your copy, open Extensions > Apps Script. Replace everything there with the contents of `script.txt` and save.
3. Choose `setup` in the toolbar and click Run. Approve access. Copy the key from the Execution log.
4. Click Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the web app URL.
5. On your iPhone, open the app in Safari and tap Share > Add to Home Screen. Open it from the Home Screen and paste the URL and key.

Never share your key. To replace it, run `resetKey`, then `setup`.

## Changing the app

After uploading changed files, raise the version number at the top of `sw.js` so phones pick them up.
