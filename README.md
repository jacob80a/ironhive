# Ironhive

A guided lifting app that runs on the free Stronger By Science spreadsheets. The spreadsheet stays the plan. The app shows you one set at a time, times your rest and writes your results back. It opens with no signal and syncs later. Your data stays in your own Google Sheet.

To try it, open the app and tap **Try the demo**.

## Spreadsheets it reads

Use any of these from the SBS program bundle as it comes, on any "days a week" tab:

- Strength: sets until your reps-in-reserve cutoff, last set RIR, or reps to failure
- Hypertrophy
- Linear Progression
- Novice Hypertrophy
- Program Builder. Type "Day 1", "Day 2" and so on in column A above each day's lifts, so the app knows where a day starts.

If the spreadsheet has more than one training tab showing, the app asks once which one you train from. You can change it in **Settings**.

The app never overwrites the template's weight formulas. If you lift a different weight than planned, it writes "Used 300 lb." in that lift's Notes.

## Use it with your own sheet

1. Get the free SBS program bundle from strongerbyscience.com/program-bundle and make a copy of the program you want in your Google Drive. Fill in the Quick Setup tab, if it has one.
2. In your copy, open Extensions > Apps Script. Replace everything there with the contents of `script.txt` and save.
3. Choose `setup` in the toolbar and click Run. Approve access. Copy the key from the Execution log.
4. Click Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the web app URL.
5. On your iPhone, open the app in Safari and tap Share > Add to Home Screen. Open it from the Home Screen and paste the URL and key. The app remembers them.

To start another program, do the same steps in the new spreadsheet, then change the URL and key in **Settings**.

## Skip, swap or add an exercise

For a day at home, or when a machine is taken.

- **Swap:** tap **Swap** next to a lift, then tap the exercise you want. That is all. To undo it, tap **Swap** again. Your planned lift is at the top of the list.
- **Skip:** tap the name of a lift, then **Skip it this time**.
- **Add:** **Add an exercise** is at the end of the list.
- **During the workout:** tap **Swap** at the bottom of the screen to change the lift you are on, even when you already did a set. Go home to swap one that comes later. The menu at the top right lets you skip a lift, stop early and keep the sets you did, or add an exercise.
- **Afterwards:** open the day from **All days** to correct, remove or add one.

Scroll or search the list, or narrow it to exercises without machines. If yours is not there, type its name and tap **Use**. Exercises you did before come up first and start with the sets, reps and weight from last time. For a new one, the app takes the sets and reps of the lift it replaces and asks for the weight at the first set. To change them earlier, tap the exercise's name.

Your program does not change. The app leaves that lift's cell in the plan empty, and the template then keeps the same training max for the next week. What you did instead goes in the Sets tab.

## Everything is in your spreadsheet

If the app or your phone is gone, open the app again, enter the URL and key, and everything comes back.

| What | Where |
| --- | --- |
| Reps on the last set, and "Used 300 lb." notes | Your training tab |
| Every set, with skipped, swapped and added exercises | Sets |
| Cardio | Cardio |
| Rest times in seconds, and reminder times. You can change them here or in the app | App settings |
| The reminders you got and did not clear yet, 20 at most | Reminders |
| What went to Strava, with a link to each | Strava |

To see the URL and key again, run `setup` in Extensions > Apps Script. Only a workout you are in the middle of, and entries waiting for a signal, are on the phone alone.

## Reminders

Your sheet can send notifications to your phone. No other service is involved, and it costs nothing.

- **Workout today:** on a training day at 7:00 AM, with the exercises, weights, sets, the reps to beat and about how long it takes.
- **Not done yet:** the same evening at 8:30 PM, only while lifts are still open. If you did some of them, it names the ones left.
- **Make-up on a day off:** once, for a workout you missed that week.
- **Rest is over:** during a workout, when a rest ends while the app is not on your screen. It names the next set, with its weight and reps.

Nothing is sent for a workout that is done, also when you typed the results into the spreadsheet yourself, or on a day you already trained.

To turn them on, open the app from your Home Screen, go to Settings and tap **Turn on reminders**. A test arrives right away. Change the times or turn one off in the same place, or in the App settings tab. The first three may come up to five minutes late, because the sheet looks every five minutes.

A new reminder also stands on top of the home screen, so you can read it after you tap the notification. Tap it to see the workout: the main lifts with their pictures, sets and weights, what comes after, and how long it takes. **Start workout** begins it right there. If you swapped or finished something since the reminder came, you see the plan as it is now. **Clear** takes the reminder away. The ones you did not clear are under **Reminders** on the home screen. The red number on the app's icon goes away when you open the app.

## During a workout

A sign at the top shows that a set is running, and for how long. On a set to failure the screen gets a pulse that speeds up while you hold on. The last three seconds of a rest tick softly before the chime. An iPhone on silent plays neither. **Start next set** ends a rest early, and **+30 s** makes it longer.

**Finish about** at the top is the time you will be done. It counts the sets, warm-ups and rests you still have, with 40 seconds for a set, 30 for a warm-up and 45 to change exercises, and it adjusts to your own pace as you go.

If you switch to another app or lock the phone during a rest, you get a notification when the rest is over. Come back before that and it is called off. For this the app tells your sheet, as you leave, how much of the rest is left, so it needs a signal at that moment and reminders turned on. It can arrive a few seconds late. A rest with more than five and a half minutes left when you leave gets none, because a script in Google Sheets cannot run longer than six minutes. Turn it off under **Settings > Reminders > Rest is over**.

### The announcer

Turn on **Settings > Announcer > Call out my next set**, and a deep voice says the weight and reps when a rest starts, so you can load the bar, and again when it ends. It says when a set is the last one, when to go to failure, and which number of reps to beat. After the workout it reads out your rank and new bests. Tap **Hear it** for a sample. Whether it is on is kept on the phone, not in your sheet.

Your music keeps playing while it talks. The phrases are recordings that come with the app, because an iPhone stops the music for its own voice and does not start it again. They are fetched once when you turn the announcer on (about 5 MB) and work with no signal after that. The announcer knows about 250 exercises by name. For one it does not know, such as some you add yourself, it says "Next lift" and then the set, weight and reps.

### Sounds

A finished set, the last three seconds of a rest and the end of a rest always have a sound. The animations have their own: the slam of the gates, plates clanking onto the bar, impacts, and the totals running up. You hear the plates when it is time to load the bar, and otherwise only when the weight changes. Turn those off under **Settings > Sound effects**. The app makes these sounds itself. An iPhone on silent plays none of them, and none of them stop your music.

### After the workout

The results come up as soon as the last set is in: a rank, the pounds, reps and minutes, and every exercise with what it earned you.

- **Max.** A bar shows each training max on its way to the next round number, and how far this workout moved it, up or down. Your sheet works out the new max, so with no signal the app says it is on its way and shows it once the sheet has answered.
- **New best.** Your highest estimated 1-rep max for that lift so far, or your heaviest weight in a program without maxes. The first week has nothing to beat yet.
- **Rank.** S: you hit every target and beat at least half of them. A: you hit every target. B: at least half. C: fewer than half. Lifts you left open count as missed, lifts you skipped do not count. Where a target cannot be beaten, such as "all sets done", hitting it counts as beating it. A workout without targets gets a check mark.

### Motion

Screens, sets, charts and menus are animated: things land hard, glow and cool down, like iron that is struck. A tap opens the steel gates between exercises at once. If you would rather have a still screen, turn on **Reduce Motion** in the iPhone's settings, under Accessibility > Motion, and the app stops all of it.

Each working set is saved to your sheet as soon as you tap **Done**, and two quick notes confirm it. Warm-ups are not saved. They come from the app, not from your sheet or the SBS program: before squat, bench, deadlift and overhead press it suggests the empty bar for 10, then about 50% of the day's weight for 5, 70% for 3 and 85% for 1. **Skip warm-up** goes straight to your first set. A lift you have not finished stands in the Sets tab with **In progress** next to it. Your program tab gets the result after the last set, because the template only has room for that one.

Close the app, refresh it or lose your connection, and you come back to the same set, with the same rest time left. That place is kept on the phone, in the app you started in. Safari, a private tab and the app on your Home Screen do not share it, so always open Ironhive from the Home Screen.

The app asks before it does something you cannot undo, such as canceling or ending a workout early, skipping a lift you already did sets of, or taking a result out of your sheet. For everything else there is **Undo**.

The line under the main button says when the app last heard from your sheet. While the app is open it looks once a minute, and it sends waiting entries by itself as soon as there is a signal. Tap the line to check right away.

If you edit the spreadsheet yourself, tap that line or **Settings > Sync spreadsheet** to see your edits at once. In a workout you already started, new weights and reps reach the lifts you have not begun, unless you changed those in the app. An exercise you took out of the sheet leaves the workout too.

## Which version you have

Open **Settings**. The date and time under **Check for updates** say when the version on your phone was finished. Tap that button to get the newest version. The app downloads it, starts again and tells you when it is done. A workout in progress is kept. The app also looks for updates by itself: opening it twice does the same, because the first time downloads the new version and the second time shows it. If the script changed too, see [Updating the script](#updating-the-script).

## Cardio from a Garmin watch

Optional. Your sheet can collect cardio from Garmin Connect each time you open the app, so you do not type it in.

1. Sign in at https://connect.garmin.com/app/settings/personalApiToken, select **Create Key** and pick one year. Copy the key; Garmin shows it only once. Treat it like a password.
2. In your spreadsheet open **Extensions > Apps Script**. If your script is older than this feature, replace it with the current `script.txt` and save.
3. Open **Project Settings** (the gear), scroll to **Script Properties**, select **Add script property**, enter `GARMIN_KEY` as the property and your key as the value, and save. Never put the key in the code, in this repository or in the app.
4. Back in the editor, run `setup`. Google asks for one more permission, to connect to an external service. The log should say "Garmin: connected".
5. If you replaced the script: **Deploy > Manage deployments > pencil > New version > Deploy**. The address and the app's key stay the same.

What to expect:

- Runs, rides, walks, hikes, swims, rowing, elliptical, stairs, cross-country skiing and cardio sessions come in, with minutes, miles and average heart rate. Strength training and anything under five minutes is left out.
- Effort comes from where your heart rate spent the most time: zones 1 and 2 are Easy, 3 is Steady, 4 and 5 are Hard. You can change it in the sheet.
- The first time it adds the past week. After that it catches up on what is new, up to 90 days back.
- If you also type a workout in, it is kept once: same day, same type and about the same length count as one.
- A row you delete from the Cardio tab does not come back.
- The key lasts a year at most. Garmin emails you a week before. Make a new one and repeat steps 3 and 4.

## Send workouts to Strava

Optional. Your spreadsheet sends every finished workout to Strava by itself: your lifts with each exercise, set, rep and weight, together with the heart rate and calories from your Garmin, and everything else the watch recorded in its original file.

You need a paid Strava subscription, because Strava asks for one to use its API. For heart rate and cardio, connect Garmin first (above).

1. In Ironhive open **Settings > Strava > Send workouts to Strava**.
2. Follow the link to https://www.strava.com/settings/api and create an app. Any name and website will do. **Authorization Callback Domain** must be `script.google.com`. If Strava asks for an icon, use `icon-512.png` from this repository.
3. Copy the Client ID and Client Secret into Ironhive and tap **Next**, then **Open Strava** and allow it with every box ticked. The secret is kept in your script's properties. It is not stored on the phone and never comes back to it.
4. Back in Ironhive, wait for the Garmin check. Then turn off **Activities** for Strava in Garmin Connect, under your connected apps. Garmin only has one switch for everything, and with both on you would get each workout twice.
5. Tap **I turned it off, start sending**.

What to expect:

- Record your lifting as a **Strength** activity on the watch. Ironhive matches it to your sets by time. Other kinds of recordings are sent as they are.
- A timer in your script looks every 15 minutes. Cardio goes a few minutes after the watch has synced. Lifts go 10 minutes after you and the watch are both done.
- No recording from the watch? Your lifts go without heart rate after six hours. A strength recording without any sets in Ironhive goes as it is after three hours.
- Only workouts that start after you turn this on are sent. The Strava tab keeps what was sent, so nothing goes twice.
- Strava has its own list of exercises. Yours are matched to the closest one, and the description lists them under your own names.
- Strava takes sets only when a workout is uploaded. If you change a set afterwards, change it on Strava too.
- Activities that reached Garmin from another service, such as Zwift, are left out.

To stop, tap **Stop sending to Strava** in Settings and turn Garmin's sharing back on.

## Exercise pictures

Tap a lift's name, or **How to** during a set, to see it move. A lift whose name the app does not recognize has no picture. The pictures for your plan are kept on the phone.

For 24 exercises there are also short clips of real people, up to three each, that play by themselves beside the drawing and take turns. Tap a clip for the next one. They have no sound, so your music plays on. The clips for your plan, about 200 KB each, are fetched once and then work without a signal. An iPhone in Low Power Mode does not start videos by itself, and with **Reduce Motion** on the app leaves them out: you see the drawing alone.

The drawings come from [Workout Guide](https://github.com/bryllim/workout-guide) by Bryl Lim, based on [Everkinetic](https://github.com/everkinetic/data), and are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See `moves/CREDITS.md` for what was changed.

The clips come from videos by Goulart in the open exercise library [wger](https://wger.de), also licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `clips/CREDITS.md` lists every original. To add a clip, save it in `clips` under the name of the drawing and a number, such as `leg-extension-1.mp4`, and set how many there are under `CLIPS` in `app.js`. Save it as H.264, level 3.1 or lower, without sound: an iPhone refuses to play a file marked with a higher level, even when a computer plays it.

## The announcer's voice

A synthetic voice made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). See `voice/CREDITS.md`.

## iPhone and iPhone Duo

Folded, the app shows one column. Open flat or turned sideways it shows two, with nothing important across the crease: the current set on the left, the exercise and the day's lifts on the right. Open and upright, the rest timer sits above the crease and its buttons below.

## Which workout comes up

The home screen follows the day of the week. In a four-day plan, Day 1 is Monday, Day 2 Tuesday, Day 3 Thursday and Day 4 Friday.

- On a training day you get that day's workout.
- On a day off you get the latest one you still have to do from this week. If there is none, you get the next one planned.
- Tap **Change** under the day to pick another. Your pick lasts until you start it or the day ends.

Each training day keeps its own place in the program, so a missed workout is not skipped. If you miss Tuesday in week 3, the next Tuesday is still week 3. To skip ahead, start the later week from **All days**.

## Progress

Tap **Progress** on the home screen. The card at the top says whether you are on track, in one line:

- **Workouts** compares what you have done with the days your plan had since your first workout. Being behind on two or more from the last four weeks counts as behind. The bar shows all workouts in the program, with a mark for where the plan would be today, and the date you finish.
- **Lifts** compares the last three hard weeks with their targets. Beating them by one or more on average is ahead. Missing two of the three, or falling two or more short in total, is behind. Easy weeks do not count. A lift you skipped or swapped the last two times is on hold.

Below it are the training calendar, every main lift with its trend, strength by week, last sets against their targets, weekly volume, cardio and best sets. Tap any day on the calendar to see what you did or what is planned: each exercise with its weight, sets and reps. Swipe down to close it, as with every window that slides up. If you scrolled down in it, pull the bar at the top. The arrows go up to the program's last month, and later weights can still change with your workouts. Hexagons are workouts; today just says Today. Tap a lift to see its chart, and slide a finger over a chart to read a week. The dates come from the Sets and Cardio tabs in your sheet.

- Planned days follow the number of training days in your plan. For four days they are Monday, Tuesday, Thursday and Friday. Training on another day in the same week, or up to two days before, makes up for one, so it does not count as missed. On a day off, a workout you still have to do from this week shows as planned for today.
- Estimated 1-rep max uses the Epley formula: weight x (1 + reps / 30). Single weeks jump around, so the line is the average of three.

## Updating the script

When `script.txt` changes, replace the code in Extensions > Apps Script and save. Run `setup` and approve what Google asks, before you deploy. The version with reminders needs one more permission, to run on a timer. Then open Deploy > Manage deployments, edit the deployment, choose New version and click Deploy. The URL and key stay the same.

Never share your key. To replace it, run `resetKey`, then `setup`.

### Without pasting

On a Mac with [Node](https://nodejs.org), every push to `main` can do all of that for you. `deploy/sheet.mjs` puts the pushed `script.txt` into your spreadsheet's Apps Script, makes a new version and points the web app at it. If the web app does not answer afterwards, it goes back to the version before. If the script cannot be deployed, nothing is pushed.

One-time setup:

1. Turn on the Google Apps Script API at https://script.google.com/home/usersettings.
2. Run `npx @google/clasp login` and choose the Google account that owns the spreadsheet. This saves a key to your scripts in `~/.clasprc.json`. Treat it like a password.
3. Make the file `~/.config/ironhive/deploy.env` with two lines. The Script ID is in Apps Script under Project Settings. The Deployment ID is under Deploy > Manage deployments.
   ```
   IRONHIVE_SCRIPT_ID=...
   IRONHIVE_DEPLOYMENT_ID=...
   ```
4. In this folder, run `git config core.hooksPath deploy/hooks`.

When a new script needs another permission from Google, the push stops and says so. Run `setup` once in Apps Script and approve it, run `node deploy/sheet.mjs --approved`, then push again.

This runs on your own Mac on purpose. Do not add a self-hosted GitHub runner to this repo: it is public, so a stranger's pull request could run code on your computer.

## Changing the app

After changing files, set `VERSION` at the top of `sw.js` and `RELEASED` at the top of `app.js` to the current date and time, so phones pick them up. Both must be the same. If you change a file in `moves`, `clips` or `voice`, raise its number under `KEPT` there too.
